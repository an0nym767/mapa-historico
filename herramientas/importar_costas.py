"""Importa las costas de la prehistoria, cuando el mar estaba más bajo, para la app.

Las costas de hoy (Natural Earth, base/fisica/) valen para los últimos 7000
años. Antes, el mar estuvo mucho más bajo (unos 120 m en el último máximo
glacial) y las plataformas continentales estaban al aire: el Doggerland entre
Gran Bretaña y el continente, Beringia, la Sonda, Sahul, el golfo Pérsico…
Y junto a los casquetes, la corteza que hundía el hielo dejaba bajo el mar
costas que hoy están al aire.

Fuentes:
  - la topografía de hoy, con el fondo del mar, en celdas de 2′: el zip de
    herramientas/extraer_relieve.py (GEBCO o ETOPO 2022);
  - de hace 7500 a hace 26 000 años: cuánto más alto o más bajo estaba cada
    lugar respecto al mar de su época, según ICE-6G_C (VM5a) (hielo-ice6g.zip,
    de herramientas/extraer_hielo.py): la bajada del mar y lo que se hundió o
    se levantó la corteza;
  - antes, hasta hace 120 000 años, solo la bajada del mar, según la curva de
    Spratt y Lisiecki (2016) (el archivo de datos de NOAA, tal cual; sin él,
    solo se hacen las costas de ICE-6G_C).

Para cada época sale el mar de entonces: el de hoy (base/fisica/oceano.geojson),
menos la tierra que estaba al aire, más la tierra de hoy que estaba bajo el mar
conectado con el océano (no la que cubría el hielo). Los lagos y el Caspio
conservan su forma de hoy.

Para que pese poco, cada costa se guarda como piezas: tramos de los anillos
del mar de hoy (que la app ya tiene: [anillo, primer vértice, cuántos], con
el signo de la cuenta según el sentido) y tramos nuevos (coordenadas en
milésimas de grado, en diferencias). Un archivo por costa distinta
(costa-<n>.json), que la app descarga cuando hace falta.

Además, las costas locales de tierra de los tiempos históricos (las de
base/aguas/costas.geojson con `tipo` = tierra, de importar_aguas.py: el
promontorio del brazo canópico del Nilo, hoy bajo el mar): en sus años, el
mar de hoy sin ellas, como una costa más («locales» en el índice). Así lo que
entonces era tierra se ve como la de alrededor, con los colores de debajo.

Uso:
    python3 herramientas/importar_costas.py hielo-ice6g.zip relieve-gebco.zip --nivel-mar spratt2016-noaa.txt
    python3 herramientas/importar_costas.py --solo-locales   (solo las locales, con las de la prehistoria que ya hay)

Escribe base/costas/costa-<n>.json, base/costas/indice.json y
base/costas/FUENTES.md. Necesita base/hielo/ (importar_hielo.py) y
base/biomas/ (los años de sus mapas). Necesita numpy, shapely y OpenCV.
"""

import argparse
import datetime
import gzip
import hashlib
import json
import math
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

import cv2
import numpy as np
import shapely
import shapely.validation
from shapely.geometry import MultiPolygon, Polygon
from shapely.geometry.polygon import orient
from skimage import measure

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fronteras_comun import arcos_topojson, fisica  # noqa: E402
from vectorizar import km2, limpiar  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'costas'
BIOMAS = RAIZ / 'base' / 'biomas'
HIELO = RAIZ / 'base' / 'hielo'
OCEANO = RAIZ / 'base' / 'fisica' / 'oceano.geojson'
COSTAS_LOCALES = RAIZ / 'base' / 'aguas' / 'costas.geojson'
ANIO_PRESENTE = 1950       # «antes del presente» = antes de 1950
DESDE_KA = 7.5             # de aquí hacia atrás, costas de cada época; después, las de hoy
MINIMO_KM2 = 150           # tierras y mares nuevos menores no se dibujan
MIGAJA_KM2 = 5             # en las costas locales de tierra, los trozos de mar menores que quedan junto a esa tierra se quitan
POZA_KM2 = 1000            # un mar de entonces más pequeño, rodeado de tierra (una cubeta de la plataforma), es tierra
ABERTURA_KM = 3            # las tiras más estrechas que el doble (diferencias de detalle con la costa de hoy) se quitan
FONDO_OCEANO = -3000       # una celda más honda es océano abierto: el mar conectado con ella es el océano
MISMO_NIVEL_M = 5          # dos épocas de la curva con el nivel del mar a menos de esto comparten costa
SIGMA_CAMPO = 0.8          # difuminado de la altura antes de cortarla por el nivel del mar, en celdas (los fondos casi planos tienen ruido)
TOLERANCIA = 0.25          # simplificación de las costas, en celdas (después del suavizado, la mitad)
VUELTA = 4                 # columnas del otro lado del mundo que se añaden a cada lado (las costas que cruzan el antimeridiano)
ESCALA = 1000              # coordenadas nuevas en milésimas de grado (como las de Natural Earth)
MUNDO = shapely.box(-180, -90, 180, 90)


def anio_de(edad_ka):
    """Año astronómico de una edad en miles de años antes del presente (1950)."""
    return round(ANIO_PRESENTE - edad_ka * 1000)


def leer_d16(datos, filas, columnas):
    """Enteros de 16 bits guardados como diferencias con el anterior de la fila (ver extraer_hielo.py)."""
    return np.cumsum(np.frombuffer(datos, '<i2').reshape(filas, columnas).astype(np.int32), axis=1)


def zip_entero(ruta):
    """Un zip partido en trozos (.parte-00, .parte-01…) se junta en uno temporal; uno entero se devuelve tal cual."""
    if '.parte-' not in ruta.name:
        return ruta
    base = ruta.name.split('.parte-')[0]
    partes = sorted(ruta.parent.glob(base + '.parte-*'))
    junto = Path(tempfile.mkdtemp()) / base
    with open(junto, 'wb') as salida:
        for parte in partes:
            salida.write(parte.read_bytes())
    return junto


class Rejilla:
    """Una rejilla de valores puntuales: centro de la primera fila (lat0) y columna (lon0), y paso, en grados."""

    def __init__(self, lat0, lon0, paso, filas, columnas):
        self.lat0, self.lon0, self.paso, self.filas, self.columnas = lat0, lon0, paso, filas, columnas


def muestrear(campo, rejilla, lats, lons):
    """Interpolación lineal de un campo de una rejilla mundial en los puntos de una malla (`lats` × `lons`)."""
    margen = 2
    ancho = np.concatenate([campo[:, -margen:], campo, campo[:, :margen]], axis=1).astype(np.float32)
    xs = np.asarray(((lons - rejilla.lon0) / rejilla.paso) % rejilla.columnas + margen, np.float32)[None, :]
    y = np.clip((rejilla.lat0 - lats) / rejilla.paso, 0, rejilla.filas - 1)
    salida = np.empty((len(lats), len(lons)), np.float32)
    for a in range(0, len(lats), 512):  # por bandas: las mallas de coordenadas son grandes
        ys = np.asarray(y[a:a + 512], np.float32)[:, None]
        mx = np.ascontiguousarray(np.broadcast_to(xs, (len(ys), len(lons))))
        my = np.ascontiguousarray(np.broadcast_to(ys, (len(ys), len(lons))))
        salida[a:a + 512] = cv2.remap(ancho, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return salida


def leer_relieve(ruta):
    """La altura en celdas de 2′ (recortada a -400 m) y la profundidad sin recortar en celdas de 10′."""
    with zipfile.ZipFile(zip_entero(ruta)) as z:
        meta = json.loads(z.read('meta.json'))
        r, rp = meta['elevacion'], meta['profundidad']
        altura = leer_d16(z.read('elevacion.d16'), r['filas'], r['columnas']).astype(np.float32)
        hondo = leer_d16(z.read('profundidad.d16'), rp['filas'], rp['columnas'])
    return meta, altura, hondo


def leer_ice6g(ruta):
    """Por edad, cuánto más alto estaba cada lugar respecto al mar de su época (rejilla de 30′), y el meta.json."""
    with zipfile.ZipFile(zip_entero(ruta)) as z:
        meta = json.loads(z.read('meta.json'))
        r = meta['rejilla']
        ny, nx = r['filas'], r['columnas']
        paso = 180.0 / ny
        f = meta['rejilla_dtopo']['factor']
        # Cada celda de dtopo es la media de un bloque de f × f: su centro es el de la celda central del bloque.
        rd = Rejilla(float(r['latitudes'][0]) - (f - 1) / 2 * paso, float(r['longitudes'][0]) + (f - 1) / 2 * paso, paso * f, ny // f, nx // f)
        dtopo = {e: leer_d16(z.read(f'edades/{e:g}/dtopo.d16'), rd.filas, rd.columnas) for e in meta['edades_ka']}
    return meta, rd, dtopo


def leer_curva_nivel(ruta):
    """La curva de Spratt y Lisiecki (2016), del archivo de NOAA tal cual: {edad en miles de años: metros} (SeaLev_shortPC1)."""
    cabecera, curva = None, {}
    for linea in Path(ruta).read_text(encoding='utf-8', errors='replace').splitlines():
        if not linea.strip() or linea.lstrip().startswith('#'):
            continue
        campos = linea.split()
        if cabecera is None:
            if 'age_calkaBP' in campos and 'SeaLev_shortPC1' in campos:
                cabecera = campos
            continue
        try:
            fila = dict(zip(cabecera, (float(c) for c in campos)))
        except ValueError:
            continue
        if math.isfinite(fila.get('SeaLev_shortPC1', math.nan)):
            curva[fila['age_calkaBP']] = fila['SeaLev_shortPC1']
    if not curva:
        sys.exit(f'{ruta}: no encuentro las columnas age_calkaBP y SeaLev_shortPC1 (¿es el archivo de datos del estudio 19982 de NOAA?)')
    return curva


def geometria_topojson(g, arcos):
    """Polygon o MultiPolygon de una geometría de TopoJSON con sus arcos ya decodificados."""
    def anillo(refs):
        puntos = []
        for r in refs:
            a = arcos[r] if r >= 0 else arcos[~r][::-1]
            puntos.extend(a if not puntos else a[1:])
        return puntos
    partes = [g['arcs']] if g['type'] == 'Polygon' else g['arcs'] if g['type'] == 'MultiPolygon' else []
    return shapely.make_valid(MultiPolygon([Polygon(anillo(p[0]), [anillo(h) for h in p[1:]]) for p in partes]))


def leer_hielo():
    """El hielo de cada mapa de base/hielo: {año: forma}."""
    topo = json.loads((HIELO / 'hielo.topo.json').read_text(encoding='utf-8'))
    indice = json.loads((HIELO / 'indice.json').read_text(encoding='utf-8'))
    arcos = arcos_topojson(topo)
    geos = {g['id']: g for g in topo['objects']['hielo']['geometries']}
    return {p['anio']: geometria_topojson(geos[f'paso-{i}'], arcos) for i, p in enumerate(indice['pasos'])}


def conectado_al_oceano(mar, semillas):
    """Las celdas de `mar` conectadas, por mar, con alguna de `semillas` (la rejilla da la vuelta al mundo)."""
    w = mar.shape[1]
    tres = np.concatenate([mar, mar, mar], axis=1).astype(np.uint8)
    n, etiquetas = cv2.connectedComponents(tres, connectivity=8)
    buenas = np.zeros(n, bool)
    s = np.unique(etiquetas[:, w:2 * w][semillas & mar])
    buenas[s[s > 0]] = True
    return buenas[etiquetas[:, :w]] | buenas[etiquetas[:, w:2 * w]] | buenas[etiquetas[:, 2 * w:]]


def chaikin(xy, vueltas):
    """Suaviza un anillo cerrado cortando sus esquinas (Chaikin): cada vuelta, cada tramo da dos puntos a 1/4 y 3/4."""
    for _ in range(vueltas):
        a, b = xy, np.roll(xy, -1, axis=0)
        xy = np.empty((2 * len(a), 2))
        xy[0::2] = 0.75 * a + 0.25 * b
        xy[1::2] = 0.25 * a + 0.75 * b
    return xy


def poligonos(campo, paso):
    """
    La tierra (donde `campo`, la altura sobre el mar de entonces, es >= 0) como
    polígonos en grados, de una rejilla mundial de celdas de `paso` grados
    (filas desde 90° N, columnas desde 180° O). La costa es la curva de nivel 0
    interpolada entre los centros de las celdas, así que sale suave: el
    contorno de las celdas hacía escalones, y en los fondos casi planos (el
    canal de la Mancha) largas rectas con dientes. El mundo da la vuelta: se
    corta con unas columnas del otro lado a cada lado y se recorta justo en el
    antimeridiano.
    """
    f = np.concatenate([campo[:, -VUELTA:], campo, campo[:, :VUELTA]], axis=1).astype(np.float32)
    if SIGMA_CAMPO:
        f = cv2.GaussianBlur(f, (0, 0), SIGMA_CAMPO, borderType=cv2.BORDER_REPLICATE)
    f = np.pad(f, 1, constant_values=-1e4)  # un marco de mar, para que todas las curvas se cierren
    exteriores, huecos = [], []
    # Con «high», cada curva rodea la tierra en el sentido contrario a las agujas del reloj (en lon/lat), y un
    # hueco (un mar o un lago dentro de la tierra), en el de las agujas.
    for c in measure.find_contours(f, 0.0, positive_orientation='high'):
        if len(c) < 4:
            continue
        lon = -180 + (c[:, 1] - 1 - VUELTA + 0.5) * paso
        lat = 90 - (c[:, 0] - 1 + 0.5) * paso
        anillo = shapely.LinearRing(np.column_stack([lon, lat]))
        simple = np.asarray(anillo.simplify(paso * TOLERANCIA).coords)[:-1]
        if len(simple) < 3:
            continue
        # Una vuelta de Chaikin redondea las esquinas que deja la simplificación (de cerca se veían).
        suave = shapely.LinearRing(chaikin(simple, 1)).simplify(paso * TOLERANCIA / 2)
        (exteriores if anillo.is_ccw else huecos).append(Polygon(suave))
    # Cada hueco, a la tierra más pequeña que lo contiene (una isla dentro de un lago es otra tierra).
    arbol = shapely.STRtree(exteriores)
    suyos = [[] for _ in exteriores]
    for h in huecos:
        dentro = arbol.query(h.representative_point(), predicate='within')
        if len(dentro):
            suyos[min(dentro, key=lambda k: exteriores[k].area)].append(h.exterior)
    piezas = [shapely.make_valid(Polygon(e.exterior, hs)) for e, hs in zip(exteriores, suyos)]
    forma = solo_poligonos(shapely.union_all([q for q in piezas if not q.is_empty])) if piezas else MultiPolygon()
    return solo_poligonos(forma.intersection(MUNDO))


def solo_poligonos(forma):
    """Las partes de polígono de una forma (las operaciones dejan a veces líneas o puntos sueltos)."""
    forma = shapely.make_valid(forma)
    partes = []
    for g in getattr(forma, 'geoms', [forma]):
        if g.geom_type == 'Polygon':
            partes.append(g)
        elif g.geom_type in ('MultiPolygon', 'GeometryCollection'):
            partes += [q for q in getattr(g, 'geoms', []) if q.geom_type == 'Polygon']
    return MultiPolygon(partes)


def abrir(forma, km):
    """Quita las partes más estrechas que 2·km (y lo que quede suelto)."""
    if forma.is_empty:
        return forma
    d = km / 111.32
    return solo_poligonos(forma.buffer(-d, join_style='mitre').buffer(d, join_style='mitre').intersection(forma))


# ── El mar de hoy y las piezas ───────────────────────────────────────────────

def anillos_de_hoy():
    """Los anillos del mar de hoy, en el orden en que los lee la app (rasgo, polígono, anillo), sin el punto repetido del final."""
    datos = json.loads(OCEANO.read_text(encoding='utf-8'))
    anillos = []
    for f in datos['features']:
        g = f['geometry']
        for p in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
            for r in p:
                anillos.append([tuple(c) for c in r[:-1]])
    return anillos


def punto(c):
    """Un punto como clave del índice: redondeado a milésimas de grado (la rejilla de las costas y del mar de hoy)."""
    return (round(c[0], 3), round(c[1], 3))


def en_piezas(coords, indice, anillos):
    """
    Un anillo (sin el punto repetido) como piezas: [anillo, primero, ±cuántos]
    para los tramos del mar de hoy y [-1, x, y, dx, dy, …] (en milésimas de
    grado) para los nuevos.
    """
    n = len(coords)
    donde = [indice.get(punto(c)) for c in coords]

    def sigue(k):
        """Si el vértice k+1 continúa el tramo de hoy del k (mismo anillo, el vértice de al lado): +1, -1 o 0."""
        a, b = donde[k], donde[(k + 1) % n]
        if a is None or b is None or a[0] != b[0]:
            return 0
        m = len(anillos[a[0]])
        return 1 if (a[1] + 1) % m == b[1] else -1 if (a[1] - 1) % m == b[1] else 0

    pasos = [sigue(k) for k in range(n)]
    # Se empieza donde se corta un tramo (si el anillo entero es uno del mar de hoy, va en una sola pieza).
    if all(s == pasos[0] and s != 0 for s in pasos):
        r, i = donde[0]
        return [[r, i, pasos[0] * n]]
    inicio = next((k for k in range(n) if pasos[k - 1] == 0 or pasos[k - 1] != pasos[k]), 0)
    piezas, k = [], 0
    nuevos = []

    def cerrar_nuevos():
        if nuevos:
            q = np.round(np.array(nuevos) * ESCALA).astype(np.int64)
            q[1:] = np.diff(q, axis=0)
            piezas.append([-1] + q.ravel().tolist())
            nuevos.clear()

    while k < n:
        j = (inicio + k) % n
        s = pasos[j]
        if s != 0:
            largo = 1
            while k + largo < n and pasos[(inicio + k + largo) % n] == s:
                largo += 1
            if largo >= 2:  # un tramo de hoy de al menos 3 vértices; si no, sale más barato como nuevo
                cerrar_nuevos()
                r, i = donde[j]
                piezas.append([r, i, s * (largo + 1)])
                k += largo + 1
                continue
        nuevos.append(coords[j])
        k += 1
    cerrar_nuevos()
    return piezas


def en_rejilla(mar):
    """
    El mar listo para guardar, tal como lo armará la app: con los puntos en la
    rejilla de milésimas de grado y sin cruces (al redondear, una costa podía
    cruzarse consigo misma, y MapLibre rellenaba mal los triángulos de alguna
    tesela: una cuña de tierra salía como mar), y con los anillos en el sentido
    de GeoJSON (exterior antihorario y huecos horario): MapLibre distingue los
    huecos por el sentido, así que tiene que ser el mismo en todos.
    Los polígonos y sus huecos van de mayor a menor: en las teselas de poco
    zoom, un islote simplificado puede quedar del revés, y MapLibre le da los
    huecos que vienen detrás; si detrás solo hay islotes aún menores, no se nota.
    """
    exacto = solo_poligonos(shapely.set_precision(mar, 1 / ESCALA))
    ordenados = []
    for p in sorted((q for q in exacto.geoms if not q.is_empty), key=lambda q: -q.area):
        huecos = sorted(p.interiors, key=lambda h: -Polygon(h).area)
        ordenados.append(orient(Polygon(p.exterior, huecos), 1.0))
    return MultiPolygon(ordenados)


def a_piezas(mar, indice, anillos):
    """El mar de una época (MultiPolygon, ya en_rejilla) como polígonos de anillos en piezas."""
    salida = []
    for p in getattr(mar, 'geoms', [mar]):
        if p.is_empty:
            continue
        anillos_p = [p.exterior] + list(p.interiors)
        salida.append([en_piezas([tuple(c) for c in a.coords[:-1]], indice, anillos) for a in anillos_p])
    return salida


def armar(piezas_mar, anillos):
    """Lo que arma la app (js/costas.js) con las piezas: el MultiPolygon, para comprobar que es el que se quería guardar."""
    def anillo(piezas):
        puntos = []
        for pieza in piezas:
            if pieza[0] >= 0:
                r, i, n = pieza
                a, paso = anillos[r], 1 if n > 0 else -1
                puntos += [a[(i + paso * k) % len(a)] for k in range(abs(n))]
            else:
                q = np.cumsum(np.array(pieza[1:], np.int64).reshape(-1, 2), axis=0) / ESCALA
                puntos += [tuple(v) for v in q.tolist()]
        return puntos
    return MultiPolygon([Polygon(anillo(p[0]), [anillo(h) for h in p[1:]]) for p in piezas_mar])


def comprobar(mar, piezas_mar, anillos):
    """Que lo que armará la app sea el mismo mar, válido y con todos los anillos en el sentido de GeoJSON."""
    armado = armar(piezas_mar, anillos)
    problemas = []
    if not armado.is_valid:
        problemas.append(shapely.validation.explain_validity(armado))
    if not armado.normalize().equals_exact(mar.normalize(), 1e-9):
        problemas.append('no es el mismo mar que el calculado')
    for p in armado.geoms:
        if not p.exterior.is_ccw or any(h.is_ccw for h in p.interiors):
            problemas.append('anillos en un sentido que no es el de GeoJSON')
            break
    return problemas


def indice_de_puntos(anillos):
    """Cada punto de los anillos del mar de hoy → (anillo, vértice): para encontrar los tramos de hoy."""
    indice = {}
    for k, a in enumerate(anillos):
        for i, c in enumerate(a):
            indice.setdefault(punto(c), (k, i))
    return indice


def costas_locales_de_tierra(hasta, primera, anillos, indice):
    """
    Las costas locales de tierra de los tiempos históricos (desde `hasta`, el
    año en que empiezan las costas de hoy): por cada tramo de años con alguna,
    el mar de hoy sin ellas, guardado como las costas de la prehistoria
    (costa-<n>.json, desde el número `primera`). Devuelve la lista para
    «locales» del índice: [{desde, hasta, forma, ids}], años astronómicos.
    """
    datos = json.loads(COSTAS_LOCALES.read_text(encoding='utf-8'))
    tierras = [(f['properties'], shapely.geometry.shape(f['geometry'])) for f in datos['features']
               if f['properties'].get('tipo') == 'tierra' and f['properties'].get('desde', -1e9) >= hasta]
    cortes = sorted({x for p, _ in tierras for x in (p['desde'], p['hasta'])})
    oceano_hoy = fisica('oceano')
    locales, hechas, n = [], {}, primera
    for desde, fin in zip(cortes, cortes[1:]):
        activas = [(p, g) for p, g in tierras if p['desde'] <= desde and fin <= p['hasta']]
        if not activas:
            continue
        ids = sorted({p['id'] for p, _ in activas})
        if tuple(ids) not in hechas:
            tierra = shapely.union_all([g for _, g in activas])
            # Sin las migajas de mar que deja el borde de esa tierra junto a la costa de hoy (se verían como un punto).
            cerca = tierra.buffer(0.01)
            mar = solo_poligonos(oceano_hoy.difference(tierra))
            mar = en_rejilla(MultiPolygon([q for q in mar.geoms if km2(q) >= MIGAJA_KM2 or not q.intersects(cerca)]))
            piezas_mar = a_piezas(mar, indice, anillos)
            problemas = comprobar(mar, piezas_mar, anillos)
            if problemas:
                sys.exit(f'Costa local {ids}: ' + '; '.join(problemas))
            texto = json.dumps({'mar': piezas_mar}, separators=(',', ':'))
            (SALIDA / f'costa-{n}.json').write_text(texto, encoding='utf-8')
            print(f'  costa local {", ".join(ids)} ({desde}–{fin}): costa-{n}.json, {len(texto) / 1e3:.0f} kB')
            hechas[tuple(ids)] = n
            n += 1
        locales.append({'desde': desde, 'hasta': fin, 'forma': hechas[tuple(ids)], 'ids': ids})
    return locales


def texto_locales(locales):
    """El párrafo de FUENTES.md sobre las costas locales de tierra."""
    if not locales:
        return ''
    tramos = '; '.join(f"{', '.join(x['ids'])}, del {x['desde']} al {x['hasta']}" for x in locales)
    return (f"- **Costas locales de tierra de los tiempos históricos** (`../aguas/costas.geojson`, `tipo` = tierra: {tramos}; años astronómicos): "
            f"en esos años, el mar es el de hoy sin esa tierra (`locales` en `indice.json`, con su `costa-<n>.json`). Así se ve como la tierra de "
            f"alrededor, con los colores de las fronteras, las áreas y los biomas (antes se pintaba encima, del color de la tierra, y quedaba como un parche).\n")


def solo_locales():
    """--solo-locales: rehace solo las costas locales de tierra, con las de la prehistoria que ya hay."""
    indice_json = json.loads((SALIDA / 'indice.json').read_text(encoding='utf-8'))
    for x in indice_json.get('locales', []):
        (SALIDA / f"costa-{x['forma']}.json").unlink(missing_ok=True)
    primera = max(x['forma'] for x in indice_json['pasos']) + 1
    anillos = anillos_de_hoy()
    indice_json['locales'] = costas_locales_de_tierra(indice_json['hasta'], primera, anillos, indice_de_puntos(anillos))
    (SALIDA / 'indice.json').write_text(json.dumps(indice_json, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    fuentes = SALIDA / 'FUENTES.md'
    texto = fuentes.read_text(encoding='utf-8')
    inicio = texto.find('- **Costas locales de tierra')
    if inicio >= 0:
        texto = texto[:inicio] + texto[texto.index('\n', inicio) + 1:]
    limites = texto.index('- Límites:')
    fuentes.write_text(texto[:limites] + texto_locales(indice_json['locales']) + texto[limites:], encoding='utf-8')


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('hielo', type=Path, nargs='?', help='hielo-ice6g.zip (de herramientas/extraer_hielo.py)')
    p.add_argument('relieve', type=Path, nargs='?', help='relieve-gebco.zip o relieve-etopo2022.zip (de herramientas/extraer_relieve.py)')
    p.add_argument('--nivel-mar', type=Path, help='la curva del nivel del mar de Spratt y Lisiecki (2016), para antes de hace 26 000 años')
    p.add_argument('--solo', type=float, nargs='*', help='solo estas edades (miles de años), para probar')
    p.add_argument('--solo-locales', action='store_true', help='solo las costas locales de tierra de los tiempos históricos')
    args = p.parse_args()
    if args.solo_locales:
        solo_locales()
        return
    if not args.hielo or not args.relieve:
        p.error('hacen falta hielo-ice6g.zip y el relieve (o --solo-locales)')

    meta_r, altura, hondo10 = leer_relieve(args.relieve)
    r = meta_r['elevacion']
    paso = r['paso_grados']
    filas, columnas = altura.shape
    print(f'Topografía de hoy: {meta_r["fuente"]["archivo"]}, celdas de {paso * 60:g}′')
    meta6, rejd, dtopo = leer_ice6g(args.hielo)
    lats = 90 - (np.arange(filas) + 0.5) * paso
    lons = -180 + (np.arange(columnas) + 0.5) * paso
    # El océano abierto: lo más hondo que FONDO_OCEANO en la profundidad de 10′, llevado a la rejilla de la altura.
    f10 = round(meta_r['profundidad']['paso_grados'] / paso)
    semillas = np.repeat(np.repeat(hondo10 < FONDO_OCEANO, f10, axis=0), f10, axis=1)

    oceano_hoy = fisica('oceano')
    tierra_hoy = fisica('tierra')
    oceano_mundial = max(getattr(oceano_hoy, 'geoms', [oceano_hoy]), key=lambda g: g.area)  # sin el Caspio
    hielo = leer_hielo()
    anillos = anillos_de_hoy()
    indice = indice_de_puntos(anillos)

    # Las épocas: las de ICE-6G_C desde DESDE_KA y, antes, las de los mapas de los biomas con la curva del mar.
    indice_biomas = json.loads((BIOMAS / 'indice.json').read_text(encoding='utf-8'))
    curva = leer_curva_nivel(args.nivel_mar) if args.nivel_mar else None
    limite = anio_de(max(dtopo))
    epocas = [{'anio': anio_de(e), 'e': e, 'f': 'ice6g'} for e in sorted(dtopo) if e >= DESDE_KA]
    if curva:
        edades_c = sorted(curva)
        for anio in indice_biomas['anios']:
            if anio < limite:
                edad = (ANIO_PRESENTE - anio) / 1000
                epocas.append({'anio': anio, 'e': edad, 'f': 'spratt', 'nivel': round(float(np.interp(edad, edades_c, [curva[x] for x in edades_c])), 1)})
    epocas.sort(key=lambda x: x['anio'])
    if args.solo:
        epocas = [x for x in epocas if x['e'] in args.solo]

    if SALIDA.exists():
        shutil.rmtree(SALIDA)
    SALIDA.mkdir(parents=True)
    hechas, tamanos = {}, []
    for x in epocas:
        clave = ('ice6g', x['e']) if x['f'] == 'ice6g' else ('nivel', round(x['nivel'] / MISMO_NIVEL_M) * MISMO_NIVEL_M)
        if clave in hechas:
            x['forma'] = hechas[clave]
            continue
        campo = altura + muestrear(dtopo[x['e']], rejd, lats, lons) if x['f'] == 'ice6g' else altura - np.float32(clave[1])
        al_aire = campo >= 0
        # La tierra de entonces y, para inundar, la tierra más los mares que no estaban conectados con el océano
        # (la conexión, en celdas del doble de lado: basta un paso estrecho para que dos mares se unan).
        mar2 = ~al_aire[:filas // 2 * 2, :columnas // 2 * 2].reshape(filas // 2, 2, columnas // 2, 2).all(axis=(1, 3))
        conectado = np.repeat(np.repeat(conectado_al_oceano(mar2, semillas[::2, ::2]), 2, axis=0), 2, axis=1)
        tierra = poligonos(campo, paso)
        tierra_o_aislado = poligonos(np.where(conectado, campo, np.maximum(campo, 1)), paso)
        hielo_aqui = hielo.get(x['anio'], MultiPolygon())
        emergida = limpiar(abrir(tierra.intersection(oceano_mundial), ABERTURA_KM), MINIMO_KM2)
        inundada = limpiar(abrir(tierra_hoy.difference(tierra_o_aislado).difference(hielo_aqui), ABERTURA_KM), MINIMO_KM2)
        mar = solo_poligonos(oceano_hoy.difference(emergida).union(inundada))
        # Las cubetas de la plataforma por debajo del mar pero rodeadas de tierra, si son pequeñas, se quedan en tierra
        # (serían lagunas o tierra baja; no se sabe).
        mar = en_rejilla(MultiPolygon([q for q in mar.geoms if km2(q) >= POZA_KM2]))
        n = len(tamanos)
        piezas_mar = a_piezas(mar, indice, anillos)
        problemas = comprobar(mar, piezas_mar, anillos)
        if problemas:
            sys.exit(f'Costa de hace {x["e"]:g} mil años: ' + '; '.join(problemas))
        texto = json.dumps({'mar': piezas_mar}, separators=(',', ':'))
        (SALIDA / f'costa-{n}.json').write_text(texto, encoding='utf-8')
        tamanos.append((len(texto), len(gzip.compress(texto.encode()))))
        hechas[clave] = x['forma'] = n
        x['emergida_km2'], x['inundada_km2'] = round(km2(emergida)), round(km2(inundada))
        print(f'  {x["e"]:>6g} mil años: {km2(emergida) / 1e6:5.2f} millones de km² al aire, {km2(inundada) / 1e3:6.0f} mil bajo el mar; '
              f'{tamanos[-1][0] / 1e3:.0f} kB ({tamanos[-1][1] / 1e3:.0f} comprimido)', flush=True)

    nivel6 = {e['edad_ka']: e.get('nivel_mar_aprox_m') for e in meta6['por_edad']}
    indice_json = {
        'fuentes': {
            'topografia': {'nombre': (meta_r.get('atributos_globales') or {}).get('title') or meta_r['fuente']['archivo'],
                           'archivo': meta_r['fuente']['archivo'], 'sha256': meta_r['fuente']['sha256'], 'extraccion': meta_r['script']},
            'ice6g': {'nombre': 'ICE-6G_C (VM5a)', 'version': '10′ (PMIP4)', 'sha256_zip_original': meta6['fuente'][0].get('sha256'),
                      'extraccion': meta6['script']},
        },
        # Desde este año valen las costas de hoy (base/fisica); antes, las de la época más cercana.
        'hasta': anio_de(DESDE_KA) + 250,
        # Cada época: año (astronómico), edad (miles de años antes de 1950), fuente, nivel del mar (las de la curva) y
        # el número de su costa (costa-<n>.json).
        'pasos': [{k: x[k] for k in ('anio', 'e', 'f', 'nivel', 'forma') if k in x} for x in epocas],
        # Después de `hasta`, las costas locales de tierra (ver costas_locales_de_tierra): sus años y su costa.
        'locales': costas_locales_de_tierra(anio_de(DESDE_KA) + 250, len(tamanos), anillos, indice),
    }
    if curva:
        indice_json['fuentes']['spratt'] = {'nombre': 'Spratt y Lisiecki (2016), Late Pleistocene sea level stack (SeaLev_shortPC1)',
                                            'archivo': args.nivel_mar.name, 'sha256': hashlib.sha256(args.nivel_mar.read_bytes()).hexdigest()}
    (SALIDA / 'indice.json').write_text(json.dumps(indice_json, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    escribir_fuentes(meta_r, meta6, indice_json, epocas, tamanos, curva, nivel6)
    total = sum(t for t, _ in tamanos)
    print(f'{len(epocas)} épocas, {len(tamanos)} costas distintas, {total / 1e6:.1f} MB ({sum(g for _, g in tamanos) / 1e6:.1f} comprimidas)')


def escribir_fuentes(meta_r, meta6, indice, epocas, tamanos, curva, nivel6):
    hoy = datetime.date.today().isoformat()
    t = indice['fuentes']['topografia']
    original6 = meta6['fuente'][0]
    n6 = sum(x['f'] == 'ice6g' for x in epocas)
    if curva:
        s = indice['fuentes']['spratt']
        comparar = [(e, nivel6[e], float(np.interp(e, sorted(curva), [curva[k] for k in sorted(curva)])))
                    for e in (8, 10, 12, 14, 15, 18, 21, 26) if nivel6.get(e) is not None]
        filas = '\n'.join(f'  | {e:g} | {a:+.0f} | {b:+.0f} |' for e, a, b in comparar)
        antes = (f"- **Antes, hasta hace 120 mil años: solo la bajada del mar**, sin los movimientos de la corteza, según la curva de Spratt y "
                 f"Lisiecki (2016), columna `SeaLev_shortPC1` (siete reconstrucciones, hasta hace 430 000 años; `{s['archivo']}`, SHA-256 "
                 f"`{s['sha256']}`; NOAA, estudio 19982, doi:10.25921/rd66-5820), en los años de los mapas de los biomas (cada 2000 años). "
                 f"Cita: Spratt, R. M. y Lisiecki, L. E. (2016). A Late Pleistocene sea level stack. *Climate of the Past*, 12, 1079-1092, "
                 f"doi:10.5194/cp-12-1079-2016. Su incertidumbre es de unos 10 m (1σ). Las épocas con el mar a menos de {MISMO_NIVEL_M} m "
                 f"comparten costa. Comparada con ICE-6G_C donde están las dos (m):\n\n"
                 f"  | edad (miles de años) | ICE-6G_C | Spratt y Lisiecki |\n  |---|---|---|\n{filas}\n")
    else:
        antes = '- Antes de hace 26 000 años no hay costas propias (falta la curva del nivel del mar): la app usa la más antigua.\n'
    (SALIDA / 'FUENTES.md').write_text(f"""# Costas de la prehistoria

Generado por `herramientas/importar_costas.py` el {hoy}. No se edita a mano.

- **Las costas de hoy** (Natural Earth, ver `../fisica/FUENTES.md`) valen para los últimos 7000 años: la app las usa desde el año {indice['hasta']}.
- **Antes**, el mar estaba más bajo. La costa de cada época sale de dónde estaba cada lugar por encima o por debajo del mar de entonces: la topografía de hoy con el fondo del mar, más lo que ha cambiado desde entonces.
  - Topografía de hoy: **{t['nombre']}** (ver `../relieve/FUENTES.md`), reducida a celdas de {meta_r['elevacion']['paso_grados'] * 60:g}′ con `herramientas/extraer_relieve.py` (`{t['archivo']}`, SHA-256 `{t['sha256']}`).
  - **De hace {DESDE_KA:g} mil a hace 26 mil años: ICE-6G_C (VM5a)** (Peltier, Argus y Drummond, 2015; Argus y otros, 2014; ver `../hielo/FUENTES.md`), versión de 10′ de PMIP4 (`{original6.get('archivo')}`, SHA-256 `{original6.get('sha256')}`): cuánto más alto o más bajo estaba cada lugar respecto al mar de su época (la bajada del mar y lo que se hundió o se levantó la corteza por el peso del hielo), en celdas de 30′, interpolado. {n6} épocas: cada 500 años hasta hace 21 000 y cada 1000 hasta hace 26 000.
{antes}
- Proceso, para cada época:
  - Los lugares que estaban por encima del mar de entonces forman la tierra de esa época: la costa es la curva de nivel del mar de entonces, interpolada entre los centros de las celdas de {meta_r['elevacion']['paso_grados'] * 60:g}′ (unos 3,7 km) de la altura (difuminada {f'{SIGMA_CAMPO:g}'.replace('.', ',')} celdas antes, por el ruido de los fondos casi planos), simplificada ({f'{TOLERANCIA:g}'.replace('.', ',')} celdas) y con las esquinas redondeadas (Chaikin).
  - **Tierra que estaba al aire**: la de esa época que en el mapa de hoy es mar (sin el Caspio, cuyo nivel no sigue al del mar). **Mar de entonces**: el de hoy, menos esa tierra, más la tierra de hoy que entonces estaba por debajo del mar y conectada con el océano (no la que ocupaba el hielo). Los mares que quedaban aislados y los lagos conservan su forma de hoy. Se quitan las tiras de menos de {2 * ABERTURA_KM} km de ancho (diferencias de detalle entre la costa de hoy y la rejilla) y las piezas de menos de {MINIMO_KM2} km².
  - La costa es el borde del mar de entonces; bajo el hielo también se dibuja, debajo de él.
  - Cada mar se guarda como tramos del mar de hoy y tramos nuevos: {len(tamanos)} archivos (`costa-<n>.json`, {sum(a for a, _ in tamanos) / 1e6:.1f} MB en total, {sum(b for _, b in tamanos) / 1e6:.1f} MB comprimidos), que la app descarga cuando hacen falta. Pasa de una época a otra a medio camino entre las dos.
{texto_locales(indice['locales'])}- Límites: ICE-6G_C es un modelo ajustado a dataciones de costas antiguas, y sus celdas son de 10′ a 30′; antes de hace 26 000 años no se tiene en cuenta el hundimiento de la corteza junto a los casquetes, y la curva del nivel del mar tiene un margen de unos 10 m. Las costas antiguas son aproximadas: sirven para ver qué estaba al aire, no para trazar una línea de costa exacta.
""", encoding='utf-8')


if __name__ == '__main__':
    main()
