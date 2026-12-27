"""Importa los ríos y los lagos de cada época para la app (base/aguas/).

Natural Earth (base/fisica/, de importar_natural_earth.py) da los ríos y los
lagos de hoy. Aquí se les ponen los años en que existen y se añaden los de
otras épocas:

- Lagos (cada uno con 'desde' y 'hasta', años astronómicos; uno con varios
  tramos de años sale varias veces):
  - los de Natural Earth no se ven mientras los cubre el hielo de la época
    (base/hielo/), el mar de la época (base/costas/) o un lago mayor de la
    prehistoria; herramientas/lagos_fechas.csv les pone además fechas a mano
    (el IJsselmeer, desde 1932; el lago Victoria, seco hace unos 16 000 años);
  - herramientas/lagos_historicos.csv añade los de otras épocas: los «lagos
    históricos» de Natural Earth (el mar de Aral hacia 1960, los lagos del
    valle de México en 1519…), los de la prehistoria con la orilla en la curva
    de nivel de GEBCO de su nivel de entonces (el Megachad, el lago
    Bonneville, el Lisán…) y unos pocos dibujados a mano
    (herramientas/lagos_a_mano.geojson).
- Costas locales (herramientas/costas_locales.geojson): lo que el mar
  cubría o dejaba al aire en algunos sitios con fechas, además de la subida
  general del mar de base/costas/: el golfo Pérsico hasta Nasiriya hace unos
  6000 años, el golfo de Latmos con Mileto en la costa, el delta del Po, el
  Zuiderzee, el Caspio de la prehistoria… Cada una es un polígono de mar (o
  de tierra) con sus años; la app los dibuja encima del mar de cada época,
  con su costa. Algunas son la curva de nivel de GEBCO de un nivel del agua
  (el Caspio jvalínico, a +48 m) o la parte baja de una llanura (la de
  Mesopotamia, hasta 7 m) dentro del alcance de cada época; las demás, a mano.
- Ríos de otras épocas (herramientas/rios_a_mano.geojson): brazos que ya no
  existen, dibujados a mano con sus años (el pelusíaco y el canópico del
  Nilo). Los que pasan por una costa local de tierra llevan
  sobre_costa_local = true (solo lo usaba la app 0.14).
- Ríos: los de hoy que llegan al mar siguen, en la prehistoria, por la
  plataforma que estaba al aire hasta la costa más baja de entonces (los del
  canal de la Mancha, de la Sonda, del golfo Pérsico…). El cauce sale de la
  topografía de GEBCO: hacia dónde corre el agua desde cada desembocadura
  (herramientas/cauces.c, en C porque son decenas de millones de celdas).
  Los ríos que se juntan siguen por el mismo cauce. Estos tramos solo se
  ven antes del año desde el que valen las costas de hoy; el mar de cada
  época, que la app dibuja encima de los ríos, tapa lo que entonces estaba
  bajo el agua.

Uso, desde la raíz del repositorio de la app:

    python3 herramientas/importar_aguas.py relieve-gebco.zip

(el zip de herramientas/extraer_relieve.py, el mismo que usan
importar_relieve.py e importar_costas.py). Escribe base/aguas/rios.geojson,
lagos.geojson, costas.geojson y FUENTES.md. Necesita base/fisica/, base/hielo/ y base/costas/;
numpy, scipy, shapely, OpenCV y gcc. Descarga los lagos históricos de
Natural Earth (o los lee de --historicos). Al acabar, la anchura de cada río
(herramientas/anchura_rios.py, que parte los ríos en tramos).
"""

import argparse
import collections
import csv
import datetime
import hashlib
import json
import math
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

import cv2
import numpy as np
import shapely
from scipy import ndimage
from shapely.geometry import LineString, Polygon, mapping, shape

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importar_costas as ic  # noqa: E402
import tierra_emergida as te  # noqa: E402
import vectorizar  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
HERRAMIENTAS = Path(__file__).resolve().parent
FISICA = RAIZ / 'base' / 'fisica'
SALIDA = RAIZ / 'base' / 'aguas'
VERSION_NE = 'v5.1.2'
URL_HISTORICOS = f'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/{VERSION_NE}/geojson/ne_10m_lakes_historic.geojson'
CUBIERTO = 0.5          # un lago cubierto en más de esta parte (por hielo, mar u otro lago) no se ve
DECIMALES = 3           # como el resto de base/: unos 110 m
SIMPLIFICAR = 0.01      # grados: los lagos históricos de Natural Earth vienen a 1:10 millones; el mapa es de 1:50 millones
FINO_CURVA = 0.006      # grados: cuánto se simplifica la orilla que sale de una curva de nivel
MAX_ALTURA_CAUCE = 50   # m: los cauces de la plataforma no pasan por tierra más alta (no hace falta)
DESEMBOCADURA = 0.07    # grados: un extremo de río a menos de esto del mar es su desembocadura (dos celdas de 2′)
MIN_CELDAS_CAUCE = 3    # un tramo de la prehistoria más corto que esto (en celdas de 2′, unos 4 km) no se dibuja
RANGO_POR_DEFECTO = 3


# ── Tramos de años ───────────────────────────────────────────────────────────
# Una lista ordenada de [desde, hasta) sin solapes; -inf y +inf son «siempre».

def normalizar(tramos):
    salida = []
    for d, h in sorted((d, h) for d, h in tramos if d < h):
        if salida and d <= salida[-1][1]:
            salida[-1][1] = max(salida[-1][1], h)
        else:
            salida.append([d, h])
    return salida


def restar(tramos, quitar):
    salida = []
    for d, h in tramos:
        trozos = [[d, h]]
        for qd, qh in quitar:
            nuevos = []
            for a, b in trozos:
                if qh <= a or b <= qd:
                    nuevos.append([a, b])
                    continue
                if a < qd:
                    nuevos.append([a, qd])
                if qh < b:
                    nuevos.append([qh, b])
            trozos = nuevos
        salida.extend(trozos)
    return normalizar(salida)


def cortar(tramos, d, h):
    return normalizar([[max(a, d), min(b, h)] for a, b in tramos])


def tramos_cercanos(anios, hasta=math.inf):
    """Para cada año de una lista ordenada, los años en que es el más cercano (como hacen la app con el hielo y las costas)."""
    salida = []
    for k, a in enumerate(anios):
        d = -math.inf if k == 0 else (anios[k - 1] + a) / 2
        h = math.inf if k + 1 == len(anios) else (a + anios[k + 1]) / 2
        salida.append([d, min(h, hasta)])
    return salida


def anio(texto):
    texto = (texto or '').strip()
    return float(texto) if texto else None


# ── Lagos ────────────────────────────────────────────────────────────────────

def redondear(geo):
    return shapely.set_precision(geo, 10 ** -DECIMALES)


def leer_historicos(ruta):
    """Los lagos históricos de Natural Earth (de --historicos o descargados): {nombre: forma}, y de dónde salen."""
    if ruta:
        texto = Path(ruta).read_bytes()
        origen = str(ruta)
    else:
        with urllib.request.urlopen(URL_HISTORICOS, timeout=120) as respuesta:
            texto = respuesta.read()
        origen = URL_HISTORICOS
    datos = json.loads(texto)
    return {f['properties']['name']: shape(f['geometry']) for f in datos['features']}, origen, hashlib.sha256(texto).hexdigest()


def region_de(texto):
    """'oeste sur este norte' (una caja) o 'lon lat; lon lat; …' (un polígono) → Polygon."""
    if ';' in texto:
        return Polygon([tuple(float(x) for x in p.split()) for p in texto.split(';')])
    oeste, sur, este, norte = (float(x) for x in texto.split())
    return shapely.box(oeste, sur, este, norte)


def lago_por_curva(altura, paso, region, semilla, nivel):
    """
    Un lago de la prehistoria con la orilla en la curva de nivel `nivel` (m) de
    la topografía: la parte de la región por debajo de esa altura que está
    unida (por celdas vecinas) a la semilla. El contorno pasa entre las
    celdas, por donde la altura (interpolada) es justo el nivel.
    """
    oeste, sur, este, norte = region.bounds
    c0, c1 = int(math.floor((oeste + 180) / paso)), int(math.ceil((este + 180) / paso))
    f0, f1 = int(math.floor((90 - norte) / paso)), int(math.ceil((90 - sur) / paso))
    sub = altura[f0:f1, c0:c1]
    lons = -180 + (np.arange(c0, c1) + 0.5) * paso
    lats = 90 - (np.arange(f0, f1) + 0.5) * paso
    malla_lon, malla_lat = np.meshgrid(lons, lats)
    dentro = shapely.contains_xy(region, malla_lon, malla_lat)
    bajo = (sub <= nivel) & dentro
    etiquetas, _ = ndimage.label(bajo, structure=np.ones((3, 3)))
    fs, cs = int((90 - semilla[1]) / paso) - f0, int((semilla[0] + 180) / paso) - c0
    if not etiquetas[fs, cs]:
        sys.exit(f'Lago por curva de nivel: la semilla {semilla} no está por debajo de {nivel} m')
    componente = etiquetas == etiquetas[fs, cs]
    # Un campo que vale 0,5 justo en el nivel (y más dentro), solo junto a esta parte: así el contorno sigue la curva
    # de nivel y no se juntan otras hoyas de la región. Suavizado y con cuatro puntos por celda, para que no se vean
    # las celdas al acercarse.
    campo = (np.clip((nivel - sub) / 4.0 + 0.5, 0, 1) * ndimage.binary_dilation(componente, iterations=2)).astype(np.float32)
    campo = ndimage.zoom(cv2.GaussianBlur(campo, (0, 0), 0.8), 2, order=3, mode='nearest', grid_mode=True)
    fino = paso / 2
    forma = vectorizar.curva_de_nivel(campo, -180 + c0 * paso + (np.arange(campo.shape[1]) + 0.5) * fino, 90 - f0 * paso - (np.arange(campo.shape[0]) + 0.5) * fino, 0.5)
    return ic.solo_poligonos(vectorizar.limpiar(forma.simplify(FINO_CURVA), 20).intersection(region))


def leer_lagos_extra(historicos, altura, paso, lagos_ne):
    """
    Los lagos de herramientas/lagos_historicos.csv, con su forma: [{id, nombres,
    rango, desde, hasta, geo, origen, motivo}]. La columna `origen` dice de dónde
    sale: «ne:…» (un lago histórico de Natural Earth), «hoy:…» (uno de los de
    hoy, por su id), «mano» (el de esa id en lagos_a_mano.geojson, o «mano:…»,
    otra) o «curva» (la curva de nivel `nivel`). Con `parte`, solo esa parte de su
    superficie, encogida desde las orillas: así son los pasos intermedios de los
    que no se conoce otra cosa.
    """
    a_mano = {f['properties']['id']: shape(f['geometry'])
              for f in json.loads((HERRAMIENTAS / 'lagos_a_mano.geojson').read_text(encoding='utf-8'))['features']}
    de_hoy = {f['properties']['id']: shape(f['geometry']) for f in lagos_ne}
    lagos, curvas = [], {}
    with open(HERRAMIENTAS / 'lagos_historicos.csv', encoding='utf-8') as f:
        for fila in csv.DictReader(f):
            origen = fila['origen'].strip()
            if origen.startswith('ne:'):
                geo = historicos[origen[3:]].simplify(SIMPLIFICAR)
                texto_origen = f'Natural Earth, lagos históricos («{origen[3:]}»)'
            elif origen.startswith('hoy:'):
                geo = de_hoy[origen[4:]]
                texto_origen = 'la forma de hoy (Natural Earth)'
            elif origen == 'curva':
                clave = tuple(fila[c] for c in ('nivel', 'region', 'semilla'))
                if clave not in curvas:
                    curvas[clave] = lago_por_curva(altura, paso, region_de(fila['region']), tuple(float(x) for x in fila['semilla'].split()), float(fila['nivel']))
                geo = curvas[clave]
                texto_origen = f'curva de nivel de {float(fila["nivel"]):g} m de GEBCO'.replace('.', ',')
            elif origen == 'mano' or origen.startswith('mano:'):
                geo = vectorizar.redondear_esquinas(a_mano[origen[5:] or fila['id']])
                texto_origen = 'dibujado a mano (`herramientas/lagos_a_mano.geojson`)'
            else:
                sys.exit(f'lagos_historicos.csv: origen desconocido «{origen}»')
            if fila['parte']:
                geo = vectorizar.encoger(geo, float(fila['parte']))
                texto_origen += f', encogido al {float(fila["parte"]) * 100:.0f} % de su superficie'
            geo = ic.solo_poligonos(redondear(shapely.make_valid(geo)))
            if geo.is_empty:
                sys.exit(f'lagos_historicos.csv: {fila["id"]} ({origen}) sale vacío')
            lagos.append({
                'id': fila['id'], 'nombres': {'es': fila['nombre_es'], 'en': fila['nombre_en'], 'de': fila['nombre_de']},
                'rango': int(fila['rango'] or RANGO_POR_DEFECTO),
                'tramos': [[anio(fila['desde']) if anio(fila['desde']) is not None else -math.inf,
                            anio(fila['hasta']) if anio(fila['hasta']) is not None else math.inf]],
                'geo': geo, 'origen': texto_origen, 'motivo': fila['motivo'],
            })
    return lagos


def leer_fechas():
    """herramientas/lagos_fechas.csv: id → tramos de años en que se ve (y los motivos)."""
    tramos, motivos = collections.defaultdict(list), collections.defaultdict(list)
    with open(HERRAMIENTAS / 'lagos_fechas.csv', encoding='utf-8') as f:
        for fila in csv.DictReader(f):
            d, h = anio(fila['desde']), anio(fila['hasta'])
            tramos[fila['id']].append([d if d is not None else -math.inf, h if h is not None else math.inf])
            if fila['motivo'] not in motivos[fila['id']]:
                motivos[fila['id']].append(fila['motivo'])
    return {k: normalizar(v) for k, v in tramos.items()}, motivos


def cobertura(etiquetas, puntos, n, mascara):
    """Qué parte de cada lago (etiqueta k + 1 en la rejilla de Mercator) cae en la máscara; los diminutos, por su punto."""
    total = np.bincount(etiquetas.ravel(), minlength=n + 1)[1:]
    dentro = np.bincount(etiquetas[mascara], minlength=n + 1)[1:]
    fraccion = np.where(total > 0, dentro / np.maximum(total, 1), 0.0)
    for k in np.nonzero(total == 0)[0]:
        y, x = puntos[k]
        fraccion[k] = float(mascara[y, x])
    return fraccion


def tramos_lagos(lagos_ne, extra, costas, fechas, mares_locales):
    """
    Los años en que se ve cada lago de Natural Earth: los de sus fechas (las
    de herramientas/lagos_fechas.csv o, si es obra moderna, desde que existe)
    menos los que lo cubre el hielo, el mar de la prehistoria, el mar de una
    costa local (`mares_locales`: [(forma, tramos)]) o un lago mayor. Devuelve
    una lista de tramos por lago y cuántas veces se ha ocultado por cada motivo.
    """
    n = len(lagos_ne)
    etiquetas = np.zeros((te.LADO, te.LADO), np.int32)
    puntos = []
    for k, f in enumerate(lagos_ne):
        geo = shape(f['geometry'])
        te.rasterizar(geo, etiquetas, k + 1)
        p = geo.representative_point()
        x, y = te.a_pixeles(p.x, p.y)
        puntos.append((min(te.LADO - 1, int(y)), min(te.LADO - 1, int(x))))
    ocultar = [[] for _ in range(n)]
    cuenta = collections.Counter()
    # El hielo: cada mapa, en los años en que es el más cercano (la app funde uno con el siguiente).
    indice_hielo = json.loads((RAIZ / 'base' / 'hielo' / 'indice.json').read_text(encoding='utf-8'))
    hielo = ic.leer_hielo()
    anios_hielo = [p['anio'] for p in indice_hielo['pasos']]
    for (d, h), a in zip(tramos_cercanos(anios_hielo), anios_hielo):
        fraccion = cobertura(etiquetas, puntos, n, te.rasterizar(hielo[a]).astype(bool))
        for k in np.nonzero(fraccion >= CUBIERTO)[0]:
            ocultar[k].append([d, h])
            cuenta['hielo'] += 1
    # El mar de cada costa de la prehistoria, en los años en que es la más cercana.
    pasos = costas['pasos']
    anillos = ic.anillos_de_hoy()
    mares = {}
    for (d, h), paso in zip(tramos_cercanos([p['anio'] for p in pasos], costas['hasta']), pasos):
        if paso['forma'] not in mares:
            datos = json.loads((RAIZ / 'base' / 'costas' / f'costa-{paso["forma"]}.json').read_text(encoding='utf-8'))
            mares[paso['forma']] = cobertura(etiquetas, puntos, n, te.rasterizar(ic.armar(datos['mar'], anillos)).astype(bool))
        for k in np.nonzero(mares[paso['forma']] >= CUBIERTO)[0]:
            ocultar[k].append([d, h])
            cuenta['mar'] += 1
    # Dentro de un lago mayor de la prehistoria o de otra época, o bajo el mar de una costa local, mientras se ven.
    arbol = shapely.STRtree([shape(f['geometry']) for f in lagos_ne])
    cubren = [(l['geo'], l['tramos'], 'otro lago') for l in extra] + [(g, t, 'costa local') for g, t in mares_locales]
    for forma, tramos, motivo in cubren:
        for k in arbol.query(forma, predicate='intersects'):
            geo = shape(lagos_ne[k]['geometry'])
            if geo.intersection(forma).area >= CUBIERTO * geo.area:
                ocultar[k].extend(tramos)
                cuenta[motivo] += 1
    salida = []
    for k, f in enumerate(lagos_ne):
        p = f['properties']
        base = fechas.get(p['id']) or [[p['desde'] if p.get('desde') is not None else -math.inf, math.inf]]
        salida.append(restar(base, normalizar(ocultar[k])))
    return salida, cuenta


# ── Costas locales ───────────────────────────────────────────────────────────

MARGEN_COSTA = 0.02     # grados que un polígono local entra en lo de hoy del otro lado (tapa la costa de hoy que queda dentro)
COSTA_DE_HOY = 0.004    # grados: un tramo de costa local a menos de esto de la de hoy es la de hoy (ya se dibuja)


def campo_por_altura(altura, paso, region, umbral, por_debajo=True):
    """La parte de la región por debajo (o por encima) de una altura, con el borde por donde la altura es justo esa."""
    oeste, sur, este, norte = region.bounds
    c0, c1 = int(math.floor((oeste + 180) / paso)), int(math.ceil((este + 180) / paso))
    f0, f1 = int(math.floor((90 - norte) / paso)), int(math.ceil((90 - sur) / paso))
    sub = altura[f0:f1, c0:c1]
    campo = np.clip(((umbral - sub) if por_debajo else (sub - umbral)) / 2.0 + 0.5, 0, 1).astype(np.float32)
    forma = vectorizar.contornos(campo, -180 + c0 * paso, 90 - f0 * paso, paso, sigma=0.5, escala=4,
                                 tolerancia=paso / 4, minimo_km2=10, vuelta=False)
    return ic.solo_poligonos(forma.intersection(region))


def rios_a_mano(rasgos_costas):
    """
    Los ríos de herramientas/rios_a_mano.geojson, listos para la app: con su
    id, nombres, rango y años (astronómicos), y sobre_costa_local si cruzan una
    costa local de tierra en sus años (la marca que usaba la app 0.14 para que
    esa tierra no los tapara). Devuelve (features, lista
    para FUENTES.md).
    """
    datos = json.loads((HERRAMIENTAS / 'rios_a_mano.geojson').read_text(encoding='utf-8'))
    tierras = [(shape(r['geometry']), r['properties']['desde'], r['properties']['hasta']) for r in rasgos_costas
               if r['properties']['tipo'] == 'tierra']
    salida, lista = [], []
    for f in datos['features']:
        p = f['properties']
        linea = shape(f['geometry'])
        props = {'id': p['id'], 'rango': p['rango'], 'nombre_es': p['nombre_es'], 'nombre_en': p['nombre_en'], 'nombre_de': p['nombre_de'],
                 'desde': p['desde'], 'hasta': p['hasta'], 'a_mano': 1}
        if any(linea.intersects(g) and d < p['hasta'] and p['desde'] < h for g, d, h in tierras):
            props['sobre_costa_local'] = True
        salida.append({'type': 'Feature', 'properties': props, 'geometry': mapping(redondear(linea))})
        lista.append({'id': p['id'], 'nombre': p['nombre_es'], 'desde': p['desde'], 'hasta': p['hasta'], 'motivo': p['motivo']})
    return salida, lista


def costas_locales(altura, paso, lagos_ne):
    """
    Los rasgos de herramientas/costas_locales.geojson, listos para la app: un
    polígono de mar (o de tierra) por rasgo, recortado a lo que cambia (más
    un margen que tapa la costa de hoy de debajo), y la costa nueva, en líneas.
    Devuelve los rasgos para base/aguas/costas.geojson y la lista para FUENTES.md.
    """
    datos = json.loads((HERRAMIENTAS / 'costas_locales.geojson').read_text(encoding='utf-8'))
    oceano = ic.solo_poligonos(ic.fisica('oceano'))
    costa_hoy = ic.fisica('costa')
    lagos = {f['properties']['id']: shape(f['geometry']) for f in lagos_ne}
    salida, lista = [], []
    for rasgo in datos['features']:
        p = rasgo['properties']
        region = shape(rasgo['geometry'])
        if 'curva' in p:
            geo = lago_por_curva(altura, paso, region, tuple(p['semilla']), p['curva'])
            origen = f'la curva de nivel de {p["curva"]:g} m de GEBCO unida al centro, dentro del alcance dibujado a mano'
        elif 'bajo' in p:
            geo = campo_por_altura(altura, paso, region, p['bajo'])
            origen = f'lo que hoy está por debajo de {p["bajo"]:g} m (GEBCO) dentro del alcance dibujado a mano'
        elif 'sobre' in p:
            geo = campo_por_altura(altura, paso, region, p['sobre'], por_debajo=False)
            origen = f'lo que hoy está por encima de {p["sobre"]:g} m (GEBCO) dentro del alcance dibujado a mano'
        else:
            geo = region
            origen = 'dibujado a mano'
        if p.get('con_lago'):
            geo = shapely.union_all([geo, lagos[p['con_lago']]])
            origen += f', con el lago de Natural Earth `{p["con_lago"]}`'
        geo = shapely.make_valid(geo)
        cerca = shapely.box(*geo.buffer(0.5).bounds)
        oceano_aqui = oceano.intersection(cerca)
        if p['tipo'] == 'mar':
            mar = shapely.union_all([oceano_aqui, geo])
            cambia = geo.difference(oceano_aqui.buffer(-MARGEN_COSTA))
        else:
            mar = oceano_aqui.difference(geo)
            cambia = geo.intersection(oceano_aqui.buffer(MARGEN_COSTA))
        # La costa nueva: el borde del mar de entonces que no va por la costa de hoy (ni por el borde de la zona).
        borde = mar.boundary.difference(costa_hoy.buffer(COSTA_DE_HOY)).difference(cerca.boundary.buffer(0.01))
        cambia = ic.solo_poligonos(redondear(cambia))
        if cambia.is_empty:
            sys.exit(f'costas_locales.geojson: «{p["nombre"]}» no cambia nada')
        comunes = {'id': p['id'], 'nombre': p['nombre'], 'desde': p['desde'], 'hasta': p['hasta']}
        salida.append({'type': 'Feature', 'properties': {**comunes, 'tipo': p['tipo']}, 'geometry': mapping(cambia)})
        lineas = [g for g in getattr(borde, 'geoms', [borde]) if g.geom_type == 'LineString' and g.length > COSTA_DE_HOY]
        if lineas:
            salida.append({'type': 'Feature', 'properties': {**comunes, 'tipo': 'costa'},
                           'geometry': mapping(redondear(shapely.MultiLineString(lineas).simplify(0.002)))})
        lista.append({**p, 'origen': origen, 'km2': round(vectorizar.km2(cambia))})
    return salida, lista


# ── Ríos de la prehistoria ───────────────────────────────────────────────────

def compilar_cauces(carpeta):
    programa = carpeta / 'cauces'
    subprocess.run(['gcc', '-O3', '-o', str(programa), str(HERRAMIENTAS / 'cauces.c')], check=True)
    return programa


def rasterizar_rejilla(forma, filas, columnas, paso):
    """Una forma (en grados) en la rejilla de `paso` grados (filas desde 90° N, columnas desde 180° O): las celdas cuyo centro cae dentro."""
    mascara = np.zeros((filas, columnas), np.uint8)
    escala = 1 << 4
    for p in getattr(forma, 'geoms', [forma]):
        if p.is_empty or p.geom_type != 'Polygon':
            continue
        anillos = []
        for a in [p.exterior] + list(p.interiors):
            xy = np.asarray(a.coords)
            x = (xy[:, 0] + 180) / paso - 0.5
            y = (90 - xy[:, 1]) / paso - 0.5
            anillos.append(np.round(np.column_stack([x, y]) * escala).astype(np.int32))
        cv2.fillPoly(mascara, anillos, 1, lineType=cv2.LINE_8, shift=4)
    return mascara.astype(bool)


def suavizar_linea(xy, vueltas=2):
    """Chaikin para una línea abierta: corta las esquinas y deja los extremos donde están."""
    for _ in range(vueltas):
        if len(xy) < 3:
            return xy
        q = 0.75 * xy[:-1] + 0.25 * xy[1:]
        r = 0.25 * xy[:-1] + 0.75 * xy[1:]
        medio = np.empty((2 * (len(xy) - 1), 2))
        medio[0::2], medio[1::2] = q, r
        xy = np.vstack([xy[:1], medio[1:-1], xy[-1:]])
    return xy


def rios_de_la_prehistoria(rios_ne, altura, paso, costas, programa, carpeta):
    """
    Los tramos de los ríos por la plataforma que estuvo al aire: desde cada
    desembocadura de hoy, por donde corre el agua en la topografía de GEBCO,
    hasta la costa más baja de la prehistoria. Devuelve las líneas (con el
    rango de su río) y unas cuentas para FUENTES.md.
    """
    filas, columnas = altura.shape
    # El mar de todas las épocas a la vez: lo que nunca estuvo al aire. Lo demás pudo ser tierra.
    anillos = ic.anillos_de_hoy()
    siempre_mar = None
    for forma in sorted({p['forma'] for p in costas['pasos']}):
        datos = json.loads((RAIZ / 'base' / 'costas' / f'costa-{forma}.json').read_text(encoding='utf-8'))
        mar = rasterizar_rejilla(ic.armar(datos['mar'], anillos), filas, columnas, paso)
        siempre_mar = mar if siempre_mar is None else siempre_mar & mar
    oceano_hoy = rasterizar_rejilla(ic.fisica('oceano'), filas, columnas, paso)
    siempre_mar &= oceano_hoy
    dominio = ~siempre_mar & (altura < MAX_ALTURA_CAUCE)
    vecino_de_mar = cv2.dilate(siempre_mar.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    salidas = dominio & vecino_de_mar
    plataforma = dominio & oceano_hoy  # lo que estuvo al aire y hoy es mar
    archivos = {n: carpeta / n for n in ('altura.i16', 'dominio.u8', 'salidas.u8', 'destino.i32')}
    np.clip(np.round(altura), -32768, 32767).astype('<i2').tofile(archivos['altura.i16'])
    dominio.astype(np.uint8).tofile(archivos['dominio.u8'])
    salidas.astype(np.uint8).tofile(archivos['salidas.u8'])
    subprocess.run([str(programa), str(filas), str(columnas)] + [str(archivos[n]) for n in ('altura.i16', 'dominio.u8', 'salidas.u8', 'destino.i32')],
                   check=True)
    destino = np.fromfile(archivos['destino.i32'], '<i4')
    for archivo in archivos.values():
        archivo.unlink()

    def celda(lon, lat):
        return min(filas - 1, int((90 - lat) / paso)), int((lon + 180) / paso) % columnas

    # Las desembocaduras: el extremo de un río que está junto al mar de hoy (y el otro extremo, no).
    radio = max(1, round(DESEMBOCADURA / paso))
    junto_al_mar = cv2.dilate(oceano_hoy.astype(np.uint8), np.ones((2 * radio + 1,) * 2, np.uint8)).astype(bool)
    desembocaduras = []
    for f in rios_ne:
        g = f['geometry']
        partes = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']
        for parte in partes:
            for extremo, otro in ((parte[-1], parte[0]), (parte[0], parte[-1])):
                if junto_al_mar[celda(*extremo[:2])] and not junto_al_mar[celda(*otro[:2])]:
                    desembocaduras.append((f['properties'].get('rango', 9), tuple(extremo[:2])))
                    break
    desembocaduras.sort(key=lambda x: x[0])

    usadas = {}  # celda → tramo que pasa por ella
    tramos, cuenta = [], collections.Counter()
    for rango, (lon, lat) in desembocaduras:
        f, c = celda(lon, lat)
        # La celda de la desembocadura, o la más baja de alrededor que esté en el dominio.
        if not dominio[f, c]:
            cerca = [(altura[ff, cc % columnas], ff, cc % columnas) for ff in range(max(0, f - 1), min(filas, f + 2))
                     for cc in range(c - 1, c + 2) if dominio[ff, cc % columnas]]
            if not cerca:
                cuenta['desembocadura fuera'] += 1
                continue
            _, f, c = min(cerca)
        camino, i = [], f * columnas + c
        en_plataforma = 0
        while i >= 0:
            if i in usadas:
                camino.append(i)  # se junta con otro río: hasta ahí
                break
            camino.append(i)
            en_plataforma += plataforma.flat[i]
            i = int(destino[i])
        if en_plataforma < MIN_CELDAS_CAUCE:
            cuenta['sin plataforma'] += 1
            continue
        for i in camino:
            usadas.setdefault(i, len(tramos))
        ff, cc = np.divmod(np.array(camino), columnas)
        xy = np.column_stack([-180 + (cc + 0.5) * paso, 90 - (ff + 0.5) * paso])
        # Las celdas de la rejilla dan la vuelta al mundo: un tramo que cruza el antimeridiano se parte ahí.
        saltos = np.nonzero(np.abs(np.diff(xy[:, 0])) > 180)[0]
        trozos = np.split(xy, saltos + 1)
        trozos[0] = np.vstack([[lon, lat], trozos[0]])
        for trozo in trozos:
            if len(trozo) < 2:
                continue
            linea = LineString(suavizar_linea(trozo)).simplify(paso * 0.3)
            tramos.append({'type': 'Feature', 'properties': {'rango': rango, 'hasta': costas['hasta'], 'prehistoria': 1},
                           'geometry': mapping(redondear(linea))})
        cuenta['tramos'] += 1
    cuenta['desembocaduras'] = len(desembocaduras)
    cuenta['km2 de plataforma'] = int(plataforma.sum() * (paso * 111.32) ** 2 * 0.7)  # aproximado (coseno medio)
    return tramos, cuenta


# ── Principal ────────────────────────────────────────────────────────────────

def propiedades_lago(p, d, h):
    salida = {k: v for k, v in p.items() if k not in ('desde', 'hasta')}
    if d > -math.inf:
        salida['desde'] = round(d, 2)
    if h < math.inf:
        salida['hasta'] = round(h, 2)
    return salida


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('relieve', type=Path, help='relieve-gebco.zip (de herramientas/extraer_relieve.py)')
    p.add_argument('--historicos', help='ne_10m_lakes_historic.geojson ya descargado (si no, se descarga de Natural Earth)')
    args = p.parse_args()

    costas = json.loads((RAIZ / 'base' / 'costas' / 'indice.json').read_text(encoding='utf-8'))
    meta, altura, _ = ic.leer_relieve(args.relieve)
    paso = meta['elevacion']['paso_grados']
    historicos, origen_historicos, sha_historicos = leer_historicos(args.historicos)
    lagos_ne = json.loads((FISICA / 'lagos.geojson').read_text(encoding='utf-8'))['features']
    rios_ne = json.loads((FISICA / 'rios.geojson').read_text(encoding='utf-8'))['features']

    extra = leer_lagos_extra(historicos, altura, paso, lagos_ne)
    fechas, motivos_fechas = leer_fechas()
    desconocidas = set(fechas) - {f['properties']['id'] for f in lagos_ne}
    if desconocidas:
        sys.exit(f'lagos_fechas.csv: no hay lagos {sorted(desconocidas)} en base/fisica/lagos.geojson')
    rasgos_costas, lista_costas = costas_locales(altura, paso, lagos_ne)
    mares_locales = [(shape(r['geometry']), [[r['properties']['desde'], r['properties']['hasta']]]) for r in rasgos_costas
                     if r['properties']['tipo'] == 'mar']
    tramos_ne, ocultados = tramos_lagos(lagos_ne, extra, costas, fechas, mares_locales)
    # Los lagos de otras épocas, tampoco bajo el mar de una costa local.
    for lago in extra:
        for forma, tramos in mares_locales:
            if lago['geo'].intersects(forma) and lago['geo'].intersection(forma).area >= CUBIERTO * lago['geo'].area:
                lago['tramos'] = restar(lago['tramos'], tramos)

    lagos = []
    for f, tramos in zip(lagos_ne, tramos_ne):
        for d, h in tramos:
            lagos.append({'type': 'Feature', 'properties': propiedades_lago(f['properties'], d, h), 'geometry': f['geometry']})
    for lago in extra:
        props = {'id': lago['id'], 'rango': lago['rango'], 'zoom_min': lago['rango'] + 1,
                 **{f'nombre_{k}': v for k, v in lago['nombres'].items()}}
        for d, h in lago['tramos']:
            lagos.append({'type': 'Feature', 'properties': propiedades_lago(props, d, h), 'geometry': mapping(lago['geo'])})

    with tempfile.TemporaryDirectory() as tmp:
        programa = compilar_cauces(Path(tmp))
        tramos_rios, cuenta_rios = rios_de_la_prehistoria(rios_ne, altura, paso, costas, programa, Path(tmp))

    SALIDA.mkdir(parents=True, exist_ok=True)
    escribir = lambda nombre, features: (SALIDA / nombre).write_text(
        json.dumps({'type': 'FeatureCollection', 'features': features}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    escribir('lagos.geojson', lagos)
    rios_hechos_a_mano, lista_rios = rios_a_mano(rasgos_costas)
    escribir('rios.geojson', rios_ne + tramos_rios + rios_hechos_a_mano)
    escribir('costas.geojson', rasgos_costas)
    escribir_fuentes(meta, origen_historicos, sha_historicos, extra, fechas, motivos_fechas, ocultados, cuenta_rios, costas, lista_costas, lista_rios)
    # La anchura de los ríos: parte rios.geojson en tramos y añade su sección a FUENTES.md.
    subprocess.run([sys.executable, str(HERRAMIENTAS / 'anchura_rios.py')], check=True)
    con_fechas = sum(1 for t in tramos_ne if t != [[-math.inf, math.inf]])
    print(f'{len(lagos_ne)} lagos de Natural Earth ({con_fechas} con años: {dict(ocultados)}), {len(extra)} formas de otras épocas; '
          f'{len(rios_ne)} ríos y {len(tramos_rios)} tramos de la prehistoria ({dict(cuenta_rios)}); {len(lista_costas)} costas locales')


def fecha(a):
    if a == -math.inf:
        return 'siempre'
    if a < -9999:
        return f'hace {round((1950 - a) / 100) * 100:,} años'.replace(',', ' ')
    return f'{round(1 - a)} a. C.' if a <= 0 else str(math.floor(a))  # 1932,41 (el 28 de mayo de 1932) → 1932


def escribir_fuentes(meta, origen_historicos, sha_historicos, extra, fechas, motivos_fechas, ocultados, cuenta_rios, costas, lista_costas, lista_rios):
    def tramo(d, h):
        if d == -math.inf and h == math.inf:
            return 'siempre'
        if d == -math.inf:
            return f'hasta {fecha(h)}'
        if h == math.inf:
            return f'desde {fecha(d)}'
        return f'de {fecha(d)} a {fecha(h)}'
    lineas_extra = '\n'.join(
        f'  - `{l["id"]}` ({l["nombres"]["es"]}), {tramo(*l["tramos"][0])}: {l["origen"]}. {l["motivo"][0].upper() + l["motivo"][1:].rstrip(".")}.'
        for l in extra)
    lineas_fechas = '\n'.join(
        f'  - `{id_}`: se ve {", y ".join(tramo(d, h) for d, h in tramos)}. {" ".join(m[0].upper() + m[1:].rstrip(".") + "." for m in motivos_fechas[id_])}'
        for id_, tramos in fechas.items())
    lineas_rios = '\n'.join(
        f'- `{r["id"]}` ({r["nombre"]}), {tramo(r["desde"], r["hasta"])}: {r["motivo"][0].upper() + r["motivo"][1:].rstrip(".")}.'
        for r in lista_rios)

    def linea_costa(c):
        km2 = f'{c["km2"]:,}'.replace(',', ' ')
        clase = 'mar' if c['tipo'] == 'mar' else 'tierra'
        return (f'  - {c["nombre"][0].upper() + c["nombre"][1:]} ({clase}, {tramo(c["desde"], c["hasta"])}; cambian unos {km2} km²): '
                f'{c["origen"]}. {c["motivo"][0].upper() + c["motivo"][1:].rstrip(".")}.')
    lineas_costas = '\n'.join(linea_costa(c) for c in lista_costas)
    fuente = meta['fuente']
    (SALIDA / 'FUENTES.md').write_text(f"""# Ríos y lagos de cada época

Generado por `herramientas/importar_aguas.py` el {datetime.date.today().isoformat()}. No se edita a mano.

- `lagos.geojson`: los lagos con los años en que se ven (`desde` y `hasta`, años astronómicos; sin ellos, siempre). Un lago que se ve en varios tramos de años sale una vez por tramo.
- `rios.geojson`: los ríos de Natural Earth (`../fisica/rios.geojson`) y los tramos que seguían por la plataforma que estaba al aire en la prehistoria (con `prehistoria` = 1 y `hasta` = {costas['hasta']}, el año desde el que valen las costas de hoy). La app los dibuja como una curva suave que pasa por esos puntos (`js/curvas.js`), para que no se vean esquinas; el archivo conserva los de Natural Earth.

## Lagos

- **Los de hoy**, de Natural Earth (`../fisica/lagos.geojson`). No se ven:
  - mientras los cubre el hielo de la época (más de la mitad del lago, en el mapa de hielo más cercano: `../hielo/`);
  - mientras están bajo el mar de una época de la prehistoria (más de la mitad, con la costa más cercana: `../costas/`);
  - mientras están dentro de un lago mayor de los de abajo (el Gran Lago Salado dentro del lago Bonneville).

  Se han ocultado así {ocultados.get('hielo', 0)} veces por el hielo, {ocultados.get('mar', 0)} por el mar y {ocultados.get('otro lago', 0)} por otro lago (lago y época). Los embalses no están (ver `../fisica/FUENTES.md`) y los lagos que son obra moderna se ven desde que existen.
- **Con fechas a mano** (`herramientas/lagos_fechas.csv`):
{lineas_fechas}
- **De otras épocas** (`herramientas/lagos_historicos.csv`): los «lagos históricos» de Natural Earth ({VERSION_NE}, escala 1:10 millones, simplificados a unos {SIMPLIFICAR * 111:.0f} km; dominio público; `{origen_historicos}`, SHA-256 `{sha_historicos[:16]}…`); los de la prehistoria, con la orilla en la curva de nivel de su nivel de entonces en la topografía de GEBCO (la de `../relieve/`: `{fuente['archivo']}`, en celdas de 2′, unos 3,7 km; solo la parte unida al centro del lago, dentro de una región que evita los valles vecinos); y unos pocos dibujados a mano, aproximados y con las esquinas redondeadas, donde no hay otra fuente. Los niveles y las fechas son los de las reconstrucciones publicadas, redondeados; un lago tenía un nivel que cambiaba, y aquí se dibujan unos pocos. Para que no aparezcan ni desaparezcan de golpe, entre uno y otro hay **pasos intermedios**: los que dicen «interpolado» no salen de ninguna reconstrucción, solo reparten el cambio en el tiempo (con otra curva de nivel, o con la misma forma encogida desde las orillas, porque son lagos poco hondos):
{lineas_extra}

## Costas locales

`costas.geojson`: lo que el mar cubría o dejaba al aire en algunos sitios, con sus años (`desde`, `hasta`), además de la subida general del mar de la prehistoria (`../costas/`). Por cada cambio, un polígono (`tipo` = `mar` o `tierra`: solo lo que cambia, más {MARGEN_COSTA * 111:.0f} km de lo de hoy del otro lado, para tapar la costa de hoy que queda debajo) y la costa de entonces que no va por la de hoy (`tipo` = `costa`). La app los dibuja encima del mar de cada época, así que tapan también los colores, los ríos y los lagos de debajo. Son aproximados: donde la topografía de 2′ no basta (los golfos pequeños de Turquía, las Termópilas, el Po, el Zuiderzee) están dibujados a mano a partir de las reconstrucciones citadas, con un error de varios km, y una costa que avanzó poco a poco va a saltos, de época en época:
{lineas_costas}

No están (todavía) otras costas que cambiaron en tiempos históricos, como las Marismas de Inglaterra o la costa de Frisia.

## Ríos de otras épocas

Brazos de ríos que ya no existen, dibujados a mano en `herramientas/rios_a_mano.geojson` a partir de los yacimientos que estaban en su orilla, con un error de varios km; cada uno se ve en sus años (`desde`, `hasta`, años astronómicos) y lleva `a_mano` = 1. Los que cruzan una costa local de tierra en sus años llevan `sobre_costa_local`, que solo usaba la app 0.14 (desde la 0.15 se ven encima de ella sin la marca):
{lineas_rios}

Del delta del Nilo están los dos brazos de los extremos, los mejor conocidos; los de en medio (sebenítico, mendesio, tanítico) no, porque su curso es mucho más incierto. Los brazos de Rosetta y Damieta de Natural Earth se ven siempre: en la Antigüedad eran el bolbitino y el fatnítico, menores, y la app les da esos nombres hasta el año 900 (`../nombres.csv`).

## Ríos de la prehistoria

Cuando el mar estaba más bajo (`../costas/`), los ríos seguían por la plataforma que estaba al aire: el Rin, el Támesis y el Sena se juntaban en el canal de la Mancha; el Tigris y el Éufrates corrían por el golfo Pérsico hasta Ormuz. Para dibujarlos:

1. El dominio: las celdas de la topografía (las de 2′ de GEBCO) que estuvieron al aire en alguna época de `../costas/` y no están a más de {MAX_ALTURA_CAUCE} m. Las salidas: las que tocan el mar de todas las épocas.
2. Hacia dónde corre el agua en cada celda: el método «Priority-Flood + ε» de Barnes, Lehman y Mulla (2014), en `herramientas/cauces.c`: desde las salidas, se inunda el dominio de lo más bajo a lo más alto, y cada celda desagua en la celda desde la que se alcanzó. Las hoyas se rellenan, así que el agua acaba siempre en el mar (en una hoya de la plataforma había a veces un lago, como el de Carpentaria; aquí, el río la cruza).
3. Desde cada desembocadura de hoy (el extremo de un río de Natural Earth a menos de unos {DESEMBOCADURA * 111:.0f} km del mar, si el otro extremo no lo está), el camino del agua hasta la salida. Los ríos van de mayor a menor: uno que llega al cauce de otro se queda ahí, como su afluente. Los tramos de menos de {MIN_CELDAS_CAUCE} celdas de plataforma no se dibujan.
4. El camino, de celda en celda, se suaviza (Chaikin) y se simplifica.

De {cuenta_rios.get('desembocaduras', 0)} desembocaduras salen {cuenta_rios.get('tramos', 0)} ríos de la prehistoria. Son aproximados: la topografía es la de hoy (el fondo del mar ha cambiado con los sedimentos), las celdas miden unos 3,7 km y los cauces de verdad serpenteaban.
""", encoding='utf-8')


if __name__ == '__main__':
    main()
