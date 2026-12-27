"""Piezas comunes de los importadores de fronteras: importar_fronteras.py
(historical-basemaps), importar_ohm.py (OpenHistoricalMap) e
importar_cliopatria.py (Cliopatria).

- La física de la capa base (tierra, agua y costa de Natural Earth) como formas de shapely.
- Una rejilla de celdas de tierra para comparar coberturas rápido.
- Los colores de los estados: 8, distintos entre vecinos y, si se puede, tampoco parecidos.
- Qué líneas son costa (o van por el mar): las fronteras «contra nada» que no lo son
  se dibujan como un borde que se desvanece.
- Dónde escribir el nombre de un estado.
- Para las fuentes con versiones fechadas (OHM y Cliopatria): qué versiones
  coinciden en el tiempo y el espacio, qué líneas caen dentro de otro estado o
  tienen otro a pocos km, y dónde va el nombre del mayor cuando otro menor está
  dentro de él.
"""

import collections
import csv
import json
import math
import subprocess
from functools import lru_cache
from pathlib import Path

import numpy as np
import shapely
import shapely.affinity
from shapely.geometry import LineString, shape
from shapely.ops import polylabel, unary_union

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'fronteras'
HOY = 2030                # para medir la vida de los estados que siguen existiendo
COLORES = 8               # tamaño de la paleta de la app (js/fronteras.js)
# Pares de colores de la paleta que, mezclados con el papel del mapa, casi no se distinguen
# (diferencia de color CIELAB menor que 7,5): dos vecinos con colores así parecen el mismo estado.
PARECIDOS = {(0, 3), (0, 4), (0, 6), (1, 3), (1, 7), (2, 6), (3, 4)}
CERCA_COSTA = 3           # un punto a menos de 3 km de la costa cuenta como costa…
CERCA_FRONTERA = 1        # …o a menos de 1 km, si la línea separa dos estados
PASO_REJILLA = 0.25       # celdas de la rejilla, en grados
MAX_ISLOTE = 2500         # un anillo cerrado de menos de ~2500 km² (un islote, una isla de una fuente que no está en la otra) cuenta como costa
VECINO_KM = 25            # otro estado a menos de esto al otro lado de un borde es un vecino (cada uno dibujó su línea)
PASO_KM = 10              # al clasificar, ningún tramo de línea mide más (Cliopatria tiene tramos rectos de cientos de km)
MIN_TROZO_KM = 10         # un trozo más corto se junta con el de al lado

# Qué era cada entidad (herramientas/clases.csv); la app guarda su número en esta lista. Solo un estado tiene línea y
# color; lo demás va con una trama fina que se apaga hacia el borde, y solo donde no hay ningún estado.
CLASES = ('estado', 'confederacion', 'influencia', 'pueblo', 'cultura', 'ciudades')


@lru_cache(maxsize=None)
def leer_clases():
    """
    (fuente, nombre en inglés) → su clase, de herramientas/clases.csv:
    - estado: había un gobierno en ese territorio (también una colonia, un señorío o varios estados dibujados juntos);
    - confederacion: un imperio de las estepas o una confederación, con un jefe pero sin fronteras fijas;
    - influencia: colonias sueltas, alianzas, protectorados, zonas de comercio;
    - pueblo; cultura (arqueológica); ciudades (o reinos pequeños) sin gobierno común.
    Una entidad que no está ahí: de historical-basemaps, un pueblo; de las demás fuentes, un estado.
    """
    with open(Path(__file__).with_name('clases.csv'), encoding='utf-8') as f:
        return {(fila['fuente'], fila['nombre']): fila['clase'] for fila in csv.DictReader(f)}


def clase_de(fuente, nombre):
    """El número en CLASES de una entidad: por su fuente ('cliopatria', 'historical-basemaps' u otra) y su nombre en inglés."""
    return CLASES.index(leer_clases().get((fuente, nombre), 'pueblo' if fuente == 'historical-basemaps' else 'estado'))


@lru_cache(maxsize=None)
def fisica(nombre):
    """Una capa de base/fisica (tierra, oceano, lagos, costa) como una sola forma válida."""
    datos = json.loads((RAIZ / 'base' / 'fisica' / f'{nombre}.geojson').read_text(encoding='utf-8'))
    return shapely.make_valid(unary_union([shape(f['geometry']) for f in datos['features']]))


def rios_en_curva():
    """
    Los ríos de la capa base (base/aguas/rios.geojson, sin los tramos de la
    prehistoria) como los dibuja la app: con su misma función (js/curvas.js).
    """
    coleccion = json.loads((RAIZ / 'base' / 'aguas' / 'rios.geojson').read_text(encoding='utf-8'))
    codigo = f"""import {{ enCurva }} from {json.dumps((RAIZ / 'js' / 'curvas.js').as_uri())};
let texto = ''; for await (const trozo of process.stdin) texto += trozo; process.stdout.write(JSON.stringify(enCurva(JSON.parse(texto))));"""
    curvas = json.loads(subprocess.run(['node', '--input-type=module', '-e', codigo], input=json.dumps(coleccion), capture_output=True,
                                       text=True, encoding='utf-8', check=True).stdout)
    curvas['features'] = [f for f in curvas['features'] if not f['properties'].get('prehistoria')]
    return curvas


class Rejilla:
    """Centros de celdas de tierra; una forma se resume en las celdas cuyo centro cae dentro."""

    def __init__(self, tierra=None, paso=PASO_REJILLA):
        tierra = tierra if tierra is not None else fisica('tierra')
        self.paso = paso
        xs = np.arange(-180 + paso / 2, 180, paso)
        ys = np.arange(-90 + paso / 2, 90, paso)
        xx, yy = np.meshgrid(xs, ys)
        xx, yy = xx.ravel(), yy.ravel()
        shapely.prepare(tierra)
        dentro = shapely.contains_xy(tierra, xx, yy)
        self.xs, self.ys = xx[dentro], yy[dentro]
        # Posición de cada celda de tierra en la rejilla entera (fila * columnas + columna), para buscar vecinas.
        self.columnas, self.filas = len(xs), len(ys)
        self.clave = (np.floor((self.ys + 90) / paso).astype(np.int64) * self.columnas + np.floor((self.xs + 180) / paso).astype(np.int64))

    def alrededor(self, celdas, radio=2):
        """
        Las celdas a menos de `radio` celdas de las dadas (de tierra o de mar),
        como claves de la rejilla entera, y cuáles de ellas son de tierra
        (índices como los de celdas()).
        """
        k = self.clave[celdas]
        x, y = k % self.columnas, k // self.columnas
        dx, dy = (a.ravel() for a in np.meshgrid(np.arange(-radio, radio + 1), np.arange(-radio, radio + 1)))
        xx = (x[:, None] + dx) % self.columnas
        yy = y[:, None] + dy
        claves = np.unique((yy * self.columnas + xx)[(yy >= 0) & (yy < self.filas)])
        tierra = np.nonzero(np.isin(self.clave, claves, assume_unique=False))[0]
        return claves, tierra

    def region(self, claves):
        """La forma de esas celdas (claves de la rejilla entera): la unión de sus cuadrados."""
        x0 = (claves % self.columnas) * self.paso - 180
        y0 = (claves // self.columnas) * self.paso - 90
        return shapely.coverage_union_all(shapely.box(x0, y0, x0 + self.paso, y0 + self.paso))

    def celdas(self, forma):
        """Índices (ordenados) de las celdas de tierra cuyo centro cae dentro de la forma."""
        if forma is None or forma.is_empty:
            return np.zeros(0, np.int32)
        x0, y0, x1, y1 = forma.bounds
        cand = np.nonzero((self.xs >= x0) & (self.xs <= x1) & (self.ys >= y0) & (self.ys <= y1))[0]
        if len(cand) == 0:
            return np.zeros(0, np.int32)
        shapely.prepare(forma)
        return cand[shapely.contains_xy(forma, self.xs[cand], self.ys[cand])].astype(np.int32)


def buffer_km(geometria, km, franja=5):
    """
    Lo que queda a menos de `km` de una forma, en km de verdad (un buffer en
    grados sería la mitad de ancho de este a oeste a 60° de latitud). Se hace
    por franjas de latitud de `franja` grados, en cada una con la longitud
    escalada por el coseno de su latitud media.
    """
    partes = []
    margen = km / 111.32 + 0.01
    for lat0 in range(-90, 90, franja):
        lat1 = lat0 + franja
        trozo = geometria.intersection(shapely.box(-180, max(-90, lat0 - margen), 180, min(90, lat1 + margen)))
        if trozo.is_empty:
            continue
        k = max(math.cos(math.radians((lat0 + lat1) / 2)), 0.05)
        plano = shapely.affinity.scale(trozo, xfact=k, yfact=1, origin=(0, 0))
        ancho = shapely.affinity.scale(plano.buffer(km / 111.32, quad_segs=4), xfact=1 / k, yfact=1, origin=(0, 0))
        partes.append(ancho.intersection(shapely.box(-180, lat0, 180, lat1)))
    return shapely.make_valid(unary_union(partes))


def colorear(vecinos, semillas=None, forzar=False):
    """
    Un color (0–7) por clave de {clave: set(vecinas)}: distinto del de sus
    vecinas y, si se puede, no parecido. Las `semillas` ({clave: color}) se
    respetan si no chocan con nada (así un estado conserva el color que ya
    tenía en la otra fuente). Con `forzar`, se respetan siempre: son los colores
    de la importación anterior de la misma fuente, que ya se eligieron así (y a
    veces, sin otra salida, iguales o parecidos a los de un vecino); solo las
    claves nuevas se colorean.
    """
    def choca(a, b):
        return a == b or (min(a, b), max(a, b)) in PARECIDOS

    colores, uso = {}, collections.Counter()
    for clave in sorted(semillas or {}, key=lambda k: (-len(vecinos.get(k, ())), k)):
        color = semillas[clave]
        if clave in vecinos and (forzar or not any(choca(colores[v], color) for v in vecinos[clave] if v in colores)):
            colores[clave] = color
            uso[color] += 1
    for clave in sorted(vecinos, key=lambda k: (-len(vecinos[k]), k)):
        if clave in colores:
            continue
        suyos = [colores[v] for v in vecinos[clave] if v in colores]
        # Primero sin repetir ni parecerse; si no, sin repetir; si no, el que menos se repite.
        color = min(range(COLORES), key=lambda c: (sum(c == o for o in suyos), sum(choca(c, o) for o in suyos), uso[c], c))
        colores[clave] = color
        uso[color] += 1
    return colores


def clasificar_costa(lineas, entre_estados=None, cerca_costa=CERCA_COSTA, paleo=None, es_tierra_antigua=None):
    """
    Para cada línea ([[lon, lat], …] como array), sus trozos y si cada uno es
    costa: puntos en el mar (o en un lago), en el antimeridiano o cerca de la
    costa o de la orilla de un lago: a menos de `cerca_costa` km (3 por
    defecto: las costas de las fuentes no son las de Natural Earth; más en una
    fuente de costas toscas) o, si la línea separa dos estados, a menos de
    1 km (para no comerse el final de las fronteras). Las líneas se parten donde cambian,
    sin dejar trozos sueltos de un solo segmento.

    Las líneas marcadas en `paleo` (de mapas de la prehistoria, con las
    entidades extendidas por la tierra que estaba al aire) no son costa donde
    `es_tierra_antigua(lon, lat)`: por ahí, en su época, había tierra.
    """
    agua = shapely.make_valid(unary_union([fisica('oceano'), fisica('lagos')]))
    orilla = unary_union([fisica('costa'), fisica('lagos').boundary])  # la costa del mar y las orillas de los lagos
    zonas = {d: shapely.make_valid(unary_union([agua, buffer_km(orilla, d)])) for d in {cerca_costa, CERCA_FRONTERA}}
    for zona in zonas.values():
        shapely.prepare(zona)
    resultado = []
    for i, c in enumerate(lineas):
        if es_islote(c):
            resultado.append(([c], [True]))
            continue
        zona = zonas[CERCA_FRONTERA if entre_estados is not None and entre_estados[i] else cerca_costa]
        es = shapely.contains_xy(zona, c[:, 0], c[:, 1])
        if paleo is not None and paleo[i] and es_tierra_antigua is not None:
            es &= ~es_tierra_antigua(c[:, 0], c[:, 1])
        es |= np.abs(c[:, 0]) >= 179.999  # el antimeridiano corta las formas, pero no es frontera (tampoco en la prehistoria)
        for k in range(1, len(es) - 1):  # un punto suelto distinto de sus dos vecinos es ruido
            if es[k] != es[k - 1] and es[k] != es[k + 1]:
                es[k] = es[k - 1]
        seg = es[:-1] & es[1:]  # un segmento es costa si lo son sus dos extremos
        cortes = [0] + [k for k in range(1, len(seg)) if seg[k] != seg[k - 1]] + [len(seg)]
        trozos = [c[a:b + 1] for a, b in zip(cortes, cortes[1:])]
        clases = [bool(seg[a]) for a in cortes[:-1]]
        if len(trozos) > 1:  # un trozo de un solo segmento se junta con el anterior
            juntos, cls = [trozos[0]], [clases[0]]
            for tr, cl in zip(trozos[1:], clases[1:]):
                if cl == cls[-1] or len(tr) <= 2:
                    juntos[-1] = np.vstack([juntos[-1], tr[1:]])
                else:
                    juntos.append(tr)
                    cls.append(cl)
            trozos, clases = juntos, cls
        resultado.append((trozos, clases))
    return resultado


def rangos(lista):
    """
    Una lista de enteros (≥ 0) ordenada y sin repetidos, con las tiradas de
    seguidos abreviadas: [5, 6, 7, 8, 12, 13] → [5, -3, 12, -1] (un negativo
    -n tras un número son los n siguientes). La app la expande con expandir().
    """
    lista = sorted(set(int(x) for x in lista))
    salida, i = [], 0
    while i < len(lista):
        j = i
        while j + 1 < len(lista) and lista[j + 1] == lista[j] + 1:
            j += 1
        salida.append(lista[i])
        if j > i:
            salida.append(i - j)
        i = j + 1
    return salida


def largos_km(c):
    """Lo que mide cada tramo de una línea [[lon, lat], …], en km (aproximado, para distancias cortas)."""
    d = np.diff(c, axis=0)
    return np.hypot(d[:, 0] * np.cos(np.radians((c[:-1, 1] + c[1:, 1]) / 2)), d[:, 1]) * 111.32


def densificar(c, paso_km=PASO_KM):
    """
    La línea con puntos añadidos en sus tramos para que ninguno mida más de
    paso_km, y cuáles de sus puntos son los originales.
    """
    if len(c) < 2:
        return c, np.ones(len(c), bool)
    n = np.maximum(1, np.ceil(largos_km(c) / paso_km).astype(np.int64))
    if (n == 1).all():
        return c, np.ones(len(c), bool)
    tramo = np.repeat(np.arange(len(c) - 1), n)
    paso = np.arange(int(n.sum())) - np.repeat(np.cumsum(n) - n, n)
    puntos = c[tramo] + (paso / n[tramo])[:, None] * (c[tramo + 1] - c[tramo])
    return np.vstack([puntos, c[-1:]]), np.r_[paso == 0, True]


def clasificar_lineas(lineas, duenos, piezas, entre_estados=None, cerca_costa=CERCA_COSTA, vecino_km=VECINO_KM, por_tierra=False):
    """
    Qué hay al otro lado de cada punto de cada línea, para las fuentes con
    versiones fechadas (Cliopatria, OHM), donde dos vecinos no suelen compartir
    sus líneas. `lineas`: arrays [[lon, lat], …]; `duenos[i]`: índices en
    `piezas` (con forma, desde y hasta) de las que usan la línea i.

    Para cada punto: si es costa (en el mar o en un lago, en el antimeridiano,
    a menos de 1 km de la orilla o, si la línea es de un solo estado y no
    tiene ningún vecino cerca, a menos de `cerca_costa` km), dentro de qué
    otras piezas cae y qué líneas de otras piezas pasan a menos de
    `vecino_km` (las de piezas que viven a la vez que alguna de las suyas).
    Con `por_tierra`, una línea al otro lado del mar o de un lago no cuenta:
    en una fuente de costas toscas, la costa de un lado de un estrecho o de un
    golfo tendría al estado de enfrente «al lado» y se dibujaría como frontera.
    Cada línea se parte donde eso cambia, para que la app lo decida tramo a
    tramo (antes se decidía para la línea entera con tres puntos, y una línea
    con un vecino solo en parte desaparecía o se dibujaba mal).

    Devuelve, por línea, (trozos, etiquetas), con etiqueta = (costa, dentro,
    cerca, paralelos, junto_a_costa): costa, True o False; dentro y cerca,
    tuplas de índices de piezas (las que contienen el trozo y las que tienen
    una línea cerca); paralelos, los trozos de otras piezas que van a su lado,
    numerados como quedan los trozos de todas las líneas uno detrás de otro
    (ver partir_topologia); junto_a_costa, si un trozo que no es costa va
    junto a ella (a menos de `cerca_costa` km, en una línea de un solo
    estado): solo tiene al lado otros estados de otros años o que la app
    puede no dibujar, así que es costa si en el año que se ve no hay ninguno.
    La app dibuja solo una de dos líneas paralelas: la del estado mayor, si se
    dibuja.
    """
    n = len(lineas)
    # Se clasifica cada PASO_KM como mucho (con los puntos de la línea no basta: en un tramo recto largo puede
    # haber un vecino al lado de un extremo y no del otro). Los trozos se quedan luego con sus puntos originales.
    originales = lineas
    lineas, propios = zip(*(densificar(c) for c in originales)) if n else ((), ())
    largos = np.array([len(c) for c in lineas], dtype=np.int64)
    inicio = np.concatenate([[0], np.cumsum(largos)])
    xy = np.concatenate(lineas) if n else np.zeros((0, 2))
    linea_de = np.repeat(np.arange(n), largos)
    puntos = shapely.points(xy)
    num = len(piezas)
    p_desde = np.array([p['desde'] for p in piezas], dtype=float)
    p_hasta = np.array([p['hasta'] if p['hasta'] is not None else math.inf for p in piezas], dtype=float)
    # Las fechas en que vive alguna dueña de cada línea (la envolvente basta: la app mira luego quién se ve).
    l_desde = np.array([min((p_desde[k] for k in d), default=math.inf) for d in duenos])
    l_hasta = np.array([max((p_hasta[k] for k in d), default=-math.inf) for d in duenos])
    es_dueno = set()
    for i, d in enumerate(duenos):
        for k in d:
            es_dueno.add(i * num + k)
    es_dueno = np.fromiter(es_dueno, dtype=np.int64, count=len(es_dueno))
    es_dueno.sort()

    def valen(pt, pz):
        """Las piezas que cuentan para el punto: ni dueñas de su línea ni de otras épocas que la suya."""
        li = linea_de[pt]
        clave = li * num + pz
        pos = np.searchsorted(es_dueno, clave)
        propia = (pos < len(es_dueno)) & (es_dueno[np.minimum(pos, len(es_dueno) - 1)] == clave)
        return ~propia & (p_desde[pz] < l_hasta[li]) & (l_desde[li] < p_hasta[pz])

    def agrupar(pt, otro):
        """Punto → tupla ordenada de los valores que lo acompañan."""
        if not len(pt):
            return {}
        orden = np.lexsort((otro, pt))
        pt, otro = pt[orden], otro[orden]
        cortes = np.flatnonzero(np.diff(pt)) + 1
        return {int(a[0]): tuple(int(x) for x in np.unique(b)) for a, b in zip(np.split(pt, cortes), np.split(otro, cortes))}

    vacio = np.zeros(0, np.int64)
    # Los puntos van en un árbol y se le pregunta con las formas grandes (piezas y líneas), que GEOS prepara: así
    # cada comprobación es rápida aunque una pieza tenga miles de vértices.
    arbol_p = shapely.STRtree(puntos)

    # 1. Dentro de qué piezas cae cada punto (los de su propio contorno no cuentan: están en el borde, no dentro).
    pt_d, pz_d = [vacio], [vacio]
    for a in range(0, num, 500):
        pz, pt = arbol_p.query([p['forma'] for p in piezas[a:a + 500]], predicate='contains')
        pz = pz + a
        ok = valen(pt, pz)
        pt_d.append(pt[ok])
        pz_d.append(pz[ok])
    dentro = agrupar(np.concatenate(pt_d), np.concatenate(pz_d))

    agua = shapely.make_valid(unary_union([fisica('oceano'), fisica('lagos')]))
    shapely.prepare(agua)

    # 2. Qué líneas de otras piezas pasan a menos de vecino_km de cada punto (en grados, más anchos hacia los polos).
    d_ptr = np.zeros(n + 1, np.int64)
    d_ptr[1:] = np.cumsum([len(d) for d in duenos])
    d_idx = np.array([k for d in duenos for k in d], dtype=np.int64)
    geometrias_l = [LineString(c) if len(c) > 1 else shapely.Point(c[0]) for c in originales]
    lineas_g = np.array(geometrias_l, dtype=object)
    grados = np.array([vecino_km / 111.32 / math.sqrt(max(math.cos(math.radians(float(np.mean(c[:, 1])))), 0.3)) for c in lineas])
    pt_c, pz_c, pt_l, li_l = [vacio], [vacio], [vacio], [vacio]
    for a in range(0, n, 2000):
        li, pt = arbol_p.query(geometrias_l[a:a + 2000], predicate='dwithin', distance=grados[a:a + 2000])
        li = li + a
        otra = li != linea_de[pt]
        pt, li = pt[otra], li[otra]
        if por_tierra and len(pt):
            # Una línea al otro lado del agua no es de un vecino: la recta hasta ella va por el mar o un lago (en dos
            # de sus tres puntos interiores). Así la costa tosca de un estrecho o un golfo no se toma por frontera.
            recta = shapely.shortest_line(puntos[pt], lineas_g[li])
            medios = shapely.line_interpolate_point(np.repeat(recta, 3), np.tile([0.25, 0.5, 0.75], len(recta)), normalized=True)
            x, y = shapely.get_coordinates(medios).T
            enfrente = shapely.contains_xy(agua, x, y).reshape(-1, 3).sum(axis=1) >= 2
            pt, li = pt[~enfrente], li[~enfrente]
        # Cada par (punto, línea) pasa a un par por cada dueña de la línea; cuentan las que valen.
        cuantos = d_ptr[li + 1] - d_ptr[li]
        desde = np.repeat(d_ptr[li], cuantos)
        paso = np.arange(int(cuantos.sum())) - np.repeat(np.cumsum(cuantos) - cuantos, cuantos)
        pt3, li3, pz3 = np.repeat(pt, cuantos), np.repeat(li, cuantos), d_idx[desde + paso]
        ok = valen(pt3, pz3)
        pt_c.append(pt3[ok])
        pz_c.append(pz3[ok])
        pt_l.append(pt3[ok])
        li_l.append(li3[ok])
    cerca = agrupar(np.concatenate(pt_c), np.concatenate(pz_c))
    cerca_l = agrupar(np.concatenate(pt_l), np.concatenate(li_l))

    # 3. Costa: en el agua, en el antimeridiano o junto a la orilla (más lejos, solo sin vecinos ni nada alrededor).
    orilla = unary_union([fisica('costa'), fisica('lagos').boundary])
    zonas = {d: shapely.make_valid(unary_union([agua, buffer_km(orilla, d)])) for d in {cerca_costa, CERCA_FRONTERA}}
    en_zona = {d: shapely.contains_xy(z, xy[:, 0], xy[:, 1]) if len(xy) else np.zeros(0, bool) for d, z in zonas.items()}
    junto = en_zona[CERCA_FRONTERA] | (np.abs(xy[:, 0]) >= 179.999) if len(xy) else np.zeros(0, bool)

    def unir(e0, e1):
        """
        La etiqueta de un tramo con dos etiquetas: costa si lo son las dos; si
        no, todo lo de las que no lo son (y junto a la costa si lo son todas).
        """
        if e0[0] and e1[0]:
            return e0
        otras = [e for e in (e0, e1) if not e[0]]
        return ((False,) + tuple(tuple(sorted(set().union(*(e[i] for e in otras)))) for i in (1, 2, 3))
                + (all(e[4] for e in otras),))

    resultado = []
    for i, c in enumerate(lineas):
        if es_islote(originales[i]):
            resultado.append(([originales[i]], [(True, (), (), (), False)]))
            continue
        a, b = inicio[i], inicio[i + 1]
        entre = entre_estados is not None and entre_estados[i]
        etiquetas = []
        for k in range(a, b):
            dn, cr, cl = dentro.get(k, ()), cerca.get(k, ()), cerca_l.get(k, ())
            if dn:
                cr = tuple(x for x in cr if x not in dn)
            zona = not entre and en_zona[cerca_costa][k]
            es_costa = junto[k] or (zona and not dn and not cr)
            etiquetas.append((True, (), (), (), False) if es_costa else (False, dn, cr, cl, bool(zona)))
        for k in range(1, len(etiquetas) - 1):  # un punto suelto distinto de sus dos vecinos es ruido
            if etiquetas[k] != etiquetas[k - 1] and etiquetas[k - 1] == etiquetas[k + 1]:
                etiquetas[k] = etiquetas[k - 1]
        segs = [etiquetas[k] if etiquetas[k] == etiquetas[k + 1] else unir(etiquetas[k], etiquetas[k + 1]) for k in range(len(etiquetas) - 1)]
        if not segs:
            resultado.append(([originales[i]], [etiquetas[0] if etiquetas else (False, (), (), (), False)]))
            continue
        # Trozos donde cambia la etiqueta, como tramos [desde, hasta] de la línea densificada; los de menos de
        # MIN_TROZO_KM se juntan con el anterior (el primero, con el siguiente).
        km = np.concatenate([[0], np.cumsum(largos_km(c))])
        cortes = [0] + [k for k in range(1, len(segs)) if segs[k] != segs[k - 1]] + [len(segs)]
        tramos = [[x, y, segs[x]] for x, y in zip(cortes, cortes[1:])]
        juntos = [tramos[0]]
        for x, y, cl in tramos[1:]:
            if cl == juntos[-1][2] or km[y] - km[x] < MIN_TROZO_KM:
                juntos[-1][1] = y
                juntos[-1][2] = juntos[-1][2] if cl == juntos[-1][2] else unir(juntos[-1][2], cl)
            else:
                juntos.append([x, y, cl])
        if len(juntos) > 1 and km[juntos[0][1]] - km[juntos[0][0]] < MIN_TROZO_KM:
            juntos[1] = [juntos[0][0], juntos[1][1], unir(juntos[0][2], juntos[1][2]) if juntos[0][2] != juntos[1][2] else juntos[1][2]]
            juntos = juntos[1:]
        # Cada trozo, con los puntos originales de la línea y sus dos extremos.
        trozos = []
        for x, y, _ in juntos:
            quedan = propios[i][x:y + 1].copy()
            quedan[0] = quedan[-1] = True
            trozos.append(c[x:y + 1][quedan])
        resultado.append((trozos, [cl for _, _, cl in juntos]))

    # 4. Las líneas cercanas, de líneas de antes de partir a trozos: los trozos de esa línea a menos de vecino_km del
    #    trozo (numerados como quedan todos los trozos uno detrás de otro, que es como los deja partir_topologia).
    #    Solo las de líneas con alguna dueña que viva a la vez que alguna de las de esta (no basta la envolvente:
    #    en Cliopatria una línea la usan a veces entidades de siglos muy distintos).
    primero = np.concatenate([[0], np.cumsum([len(tr) for tr, _ in resultado])])
    trozos_l = [LineString(tr) if len(tr) > 1 else shapely.Point(tr[0]) for trozos, _ in resultado for tr in trozos]
    vidas = [[(p_desde[k], p_hasta[k]) for k in d] for d in duenos]
    a_la_vez = {}

    def comun(i, j):
        if (i, j) not in a_la_vez:
            a_la_vez[i, j] = a_la_vez[j, i] = any(a < d and c < b for a, b in vidas[i] for c, d in vidas[j])
        return a_la_vez[i, j]

    final = []
    for i, (trozos, clases) in enumerate(resultado):
        nuevas = []
        for k, (tr, cl) in enumerate(zip(trozos, clases)):
            lineas_cerca = [li for li in cl[3] if comun(i, li)] if not cl[0] else []
            if not lineas_cerca:
                nuevas.append(cl[:3] + ((), cl[4]))
                continue
            candidatos = [j for li in lineas_cerca for j in range(primero[li], primero[li + 1])]
            distancias = shapely.distance(trozos_l[primero[i] + k], [trozos_l[j] for j in candidatos])
            nuevas.append(cl[:3] + (tuple(int(j) for j, d in zip(candidatos, distancias) if d <= grados[i]), cl[4]))
        final.append((trozos, nuevas))
    return final


def partir_topologia(topo, etiquetado):
    """
    Cambia los arcos de un TopoJSON por los trozos de `etiquetado` (lo que
    devuelve clasificar_lineas con sus arcos): las referencias de las
    geometrías pasan a los trozos. Devuelve las etiquetas de los arcos nuevos.
    """
    nuevos_de, nuevos, etiquetas = [], [], []
    for trozos, cls in etiquetado:
        nuevos_de.append(list(range(len(nuevos), len(nuevos) + len(trozos))))
        nuevos += trozos
        etiquetas += cls

    def cambiar(x):
        if isinstance(x, int):
            return [~k for k in reversed(nuevos_de[~x])] if x < 0 else list(nuevos_de[x])
        if x and isinstance(x[0], int):  # un anillo
            return [k for a in x for k in cambiar(a)]
        return [cambiar(y) for y in x]

    for objeto in topo['objects'].values():
        for g in objeto['geometries']:
            if g.get('arcs'):
                g['arcs'] = cambiar(g['arcs'])
    topo['transform'], topo['arcs'] = cuantizar(nuevos)
    return etiquetas


def es_islote(c):
    """
    Si una línea es un anillo cerrado pequeño: una isla o un islote de un
    estado. Aunque no esté junto a la costa del mapa (porque la fuente lo
    dibuja donde Natural Earth no tiene tierra, o dentro de una isla mayor),
    no es un borde contra tierra sin estado: desvanecerlo lo haría desaparecer.
    """
    if len(c) < 4 or c[0][0] != c[-1][0] or c[0][1] != c[-1][1]:
        return False
    area = abs(float(np.sum(c[:-1, 0] * c[1:, 1] - c[1:, 0] * c[:-1, 1]))) / 2
    return area * 111.32 ** 2 * math.cos(math.radians(float(np.mean(c[:, 1])))) < MAX_ISLOTE


def km2(g):
    return g.area * 111.32 ** 2 * math.cos(math.radians(g.centroid.y)) if not g.is_empty else 0.0


def punto_para_nombre(forma, centros=()):
    """
    [lon, lat, z, tam]: dónde escribir el nombre de un estado (el punto de su
    parte mayor más alejado del borde), desde qué zoom cabe (unos 60 píxeles
    de ancho) y su tamaño (raíz del área en km²). El nombre va en la parte
    donde está su capital (uno de `centros`, si cae en una parte que no sea
    diminuta) o, si no, en la mayor: Francia en 1900 se escribe en Francia, no
    en Argelia.
    """
    partes = [g for g in getattr(forma, 'geoms', [forma]) if g.geom_type == 'Polygon' and not g.is_empty]
    if not partes:
        return None
    mayor = max(partes, key=km2)
    for x, y in centros:
        con_capital = next((g for g in partes if g.covers(shapely.Point(x, y))), None)
        if con_capital is not None and km2(con_capital) >= 0.02 * km2(mayor):
            mayor = con_capital
            break
    lado = math.sqrt(max(km2(mayor), 1))
    p = polylabel(mayor, tolerance=max(0.02, lado / 111 / 40))
    z = max(0.0, min(7.0, math.log2(4680 / lado)))
    return [round(p.x, 3), round(p.y, 3), round(z, 1), round(math.sqrt(sum(km2(g) for g in partes)))]


def bitset(valores):
    datos = bytearray((len(valores) + 7) // 8)
    for i, v in enumerate(valores):
        if v:
            datos[i >> 3] |= 1 << (i & 7)
    return bytes(datos)


def arcos_topojson(topo):
    """Los arcos de un TopoJSON cuantizado, como arrays de [lon, lat]."""
    (sx, sy), (tx, ty) = topo['transform']['scale'], topo['transform']['translate']
    arcos = []
    for a in topo['arcs']:
        q = np.cumsum(np.array(a, dtype=np.int64).reshape(-1, 2), axis=0)
        arcos.append(np.column_stack([q[:, 0] * sx + tx, q[:, 1] * sy + ty]))
    return arcos


def cuantizar(arcos, n=1_000_000):
    """Arcos [[lon, lat], …] → transform y arcos de TopoJSON (enteros, en diferencias)."""
    todos = np.concatenate(arcos)
    x0, y0 = todos.min(axis=0)
    sx, sy = np.maximum(todos.max(axis=0) - (x0, y0), 1e-9) / (n - 1)
    salida = []
    for c in arcos:
        q = np.round((c - (x0, y0)) / (sx, sy)).astype(np.int64)
        q = q[np.concatenate([[True], np.any(q[1:] != q[:-1], axis=1)])]
        if len(q) == 1:
            q = np.vstack([q, q])
        salida.append(np.vstack([q[:1], np.diff(q, axis=0)]).tolist())
    return {'scale': [float(sx), float(sy)], 'translate': [float(x0), float(y0)]}, salida


def partir_arcos(topo, entre_estados=None, cerca_costa=CERCA_COSTA, paleo=None, es_tierra_antigua=None):
    """
    Parte los arcos de un TopoJSON donde dejan de ser costa (las referencias de
    las geometrías se cambian por las de sus trozos) y devuelve la lista de
    clases (True = costa) de los arcos nuevos (ver clasificar_costa).
    """
    arcos = arcos_topojson(topo)
    nuevos_de, nuevos, clases = [], [], []
    for trozos, cls in clasificar_costa(arcos, entre_estados, cerca_costa, paleo, es_tierra_antigua):
        nuevos_de.append(list(range(len(nuevos), len(nuevos) + len(trozos))))
        nuevos += trozos
        clases += cls

    def cambiar(x):
        if isinstance(x, int):
            return [~k for k in reversed(nuevos_de[~x])] if x < 0 else list(nuevos_de[x])
        if x and isinstance(x[0], int):  # un anillo
            return [k for a in x for k in cambiar(a)]
        return [cambiar(y) for y in x]

    for objeto in topo['objects'].values():
        for g in objeto['geometries']:
            if g.get('arcs'):
                g['arcs'] = cambiar(g['arcs'])
    topo['transform'], topo['arcs'] = cuantizar(nuevos)
    return clases


# ── Fuentes con versiones fechadas (OHM, Cliopatria) ─────────────────────────

class Vidas:
    """Cajas y fechas de una lista de versiones, para buscar rápido las que coinciden en el espacio y en el tiempo."""

    def __init__(self, versiones):
        self.versiones = versiones
        self.caja = np.array([v['forma'].bounds if v['forma'] is not None else (0, 0, -1, -1) for v in versiones]).reshape(-1, 4)
        self.desde = np.array([v['desde'] for v in versiones])
        self.hasta = np.array([v['hasta'] if v['hasta'] is not None else math.inf for v in versiones])

    def coinciden(self, v, minimo=0.0):
        """Índices de las versiones que se cruzan con v (por su caja) y viven a la vez que ella al menos `minimo` de la vida de v."""
        x0, y0, x1, y1 = v['forma'].bounds
        hasta = fin_de(v)
        comun = np.minimum(self.hasta, hasta) - np.maximum(self.desde, v['desde'])
        vida = min(hasta, HOY) - v['desde']
        ok = (self.caja[:, 0] <= x1) & (self.caja[:, 2] >= x0) & (self.caja[:, 1] <= y1) & (self.caja[:, 3] >= y0)
        ok &= comun > 0 if minimo == 0 else comun >= minimo * max(vida, 1e-6)
        return np.nonzero(ok)[0]


def fin_de(pieza):
    """Cuándo acaba una pieza. Sin fecha, nunca; 0 es una fecha (el final del 1 a. C.)."""
    return math.inf if pieza['hasta'] is None else pieza['hasta']


def se_solapan(a, b):
    return a['desde'] < fin_de(b) and b['desde'] < fin_de(a)


def parte_cubierta(celdas, otras):
    """Qué parte de `celdas` está también en alguna de las listas `otras`."""
    if len(celdas) == 0:
        return 0.0
    cubierta = np.zeros(len(celdas), bool)
    for o in otras:
        cubierta |= np.isin(celdas, o, assume_unique=True)
    return cubierta.mean()


def pares_solapados(piezas):
    """(menor, mayor, celdas en común) de las piezas que coinciden a la vez en al menos 3 celdas o una quinta parte de la menor."""
    vidas = Vidas(piezas)
    tam = [len(r['celdas']) for r in piezas]
    pares = []
    for k, r in enumerate(piezas):
        if tam[k] == 0:
            continue
        for j in vidas.coinciden(r):
            if j == k or (tam[j], j) < (tam[k], k):
                continue
            comun = len(np.intersect1d(r['celdas'], piezas[j]['celdas'], assume_unique=True))
            if comun >= 3 or comun > 0.2 * tam[k]:
                pares.append((k, j, comun))
    return pares


def etiquetas_por_tiempo(piezas):
    """
    Los estados que tienen otros menores dentro a la vez (los Estados
    Confederados en los Estados Unidos, una ocupación, una reclamación, una
    colonia en una federación): la app pinta encima el menor, y el nombre del
    mayor tiene que ir en lo que queda de él. Devuelve, por pieza, una lista de
    [desde, hasta, lon, lat, z, tam] (o [desde, hasta] si no queda casi nada).
    """
    grupos = collections.defaultdict(list)
    for k, j, comun in pares_solapados(piezas):
        grupos[j].append(k)
    resultado = {}
    for j, menores in grupos.items():
        mayor = piezas[j]
        fin = fin_de(mayor)
        cortes = sorted({mayor['desde'], fin} | {t for k in menores for t in (piezas[k]['desde'], piezas[k]['hasta'])
                                                  if t is not None and mayor['desde'] < t < fin})
        lista = []
        for t0, t1 in zip(cortes, cortes[1:]):
            activos = [piezas[k]['forma'] for k in menores if piezas[k]['desde'] < t1 and fin_de(piezas[k]) > t0]
            if not activos:
                continue
            resto = shapely.make_valid(mayor['forma'].difference(unary_union(activos)))
            punto = punto_para_nombre(resto, mayor['centros']) if resto.area >= 0.15 * mayor['forma'].area else None
            lista.append([round(t0, 4), None if t1 == math.inf else round(t1, 4)] + (punto or []))
        if lista:
            resultado[j] = lista
    return resultado


def piezas_cosidas():
    """
    Las piezas de base/fronteras/cosidas.json (las fronteras del 3400 a. C. a
    1800: ver coser_fronteras.py), si ya está: id, desde y hasta (años
    astronómicos), nombre (en, es, de), precisión, color, clase (su número en
    CLASES), etiqueta y si está unida a un estado de otra fuente (entonces lleva
    el color de él).
    """
    ruta = SALIDA / 'cosidas.json'
    if not ruta.exists():
        return []
    datos = json.loads(ruta.read_text(encoding='utf-8'))
    q, unidas = datos['piezas'], set(datos['piezas']['unidas'])
    return [{'id': q['id'][i], 'desde': q['d'][i], 'hasta': q['h'][i], 'nombre': datos['nombres'][q['n'][i]], 'precision': int(q['p'][i]), 'color': int(q['c'][i]), 'clase': int(q['clases'][i]),
             'etiqueta': q['etiquetas'][i], 'unida': i in unidas} for i in range(len(q['id']))]


def es_relleno(id_):
    """Si una pieza cosida es de historical-basemaps («1500-castilla»), por su id."""
    return not id_.startswith(('clio-', 'ohm-', 'pueblo-'))


def colores_de_historical_basemaps():
    """
    Nombre en español → color en historical-basemaps (los mapas que se ven tal
    cual y los rellenos), si ya está importado: así un estado que también está
    en otra fuente conserva su color.
    """
    if not (SALIDA / 'indice.json').exists():
        return {}
    indice = json.loads((SALIDA / 'indice.json').read_text(encoding='utf-8'))
    colores = {}

    def de_un_topo(archivo):
        if not (SALIDA / archivo).exists():
            return
        topo = json.loads((SALIDA / archivo).read_text(encoding='utf-8'))
        for objeto in topo['objects'].values():
            for g in objeto['geometries']:
                p = g.get('properties') or {}
                if p.get('n', -1) >= 0 and 'c' in p:
                    colores.setdefault(indice['nombres'][p['n']][1], p['c'])
    de_un_topo('fronteras.topo.json')
    for p in piezas_cosidas():
        if es_relleno(p['id']):
            colores.setdefault(p['nombre'][1], p['color'])
    de_un_topo('rellenos.topo.json')
    return colores
