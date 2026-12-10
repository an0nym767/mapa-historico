"""Piezas comunes de importar_fronteras.py (historical-basemaps) e importar_ohm.py (OpenHistoricalMap).

- La física de la capa base (tierra, agua y costa de Natural Earth) como formas de shapely.
- Una rejilla de celdas de tierra para comparar coberturas rápido.
- Los colores de los estados: 8, distintos entre vecinos y, si se puede, tampoco parecidos.
- Qué líneas son costa (o van por el mar): las fronteras «contra nada» que no lo son
  se dibujan como un borde que se desvanece.
- Dónde escribir el nombre de un estado.
"""

import collections
import json
import math
from functools import lru_cache
from pathlib import Path

import numpy as np
import shapely
import shapely.affinity
from shapely.geometry import shape
from shapely.ops import polylabel, unary_union

RAIZ = Path(__file__).resolve().parent.parent
COLORES = 8               # tamaño de la paleta de la app (js/fronteras.js)
# Pares de colores de la paleta que, mezclados con el papel del mapa, casi no se distinguen
# (diferencia de color CIELAB menor que 7,5): dos vecinos con colores así parecen el mismo estado.
PARECIDOS = {(0, 3), (0, 4), (0, 6), (1, 3), (1, 7), (2, 6), (3, 4)}
CERCA_COSTA = 3           # un punto a menos de 3 km de la costa cuenta como costa…
CERCA_FRONTERA = 1        # …o a menos de 1 km, si la línea separa dos estados
PASO_REJILLA = 0.25       # celdas de la rejilla, en grados
MAX_ISLOTE = 2500         # un anillo cerrado de menos de ~2500 km² (un islote, una isla de una fuente que no está en la otra) cuenta como costa


@lru_cache(maxsize=None)
def fisica(nombre):
    """Una capa de base/fisica (tierra, oceano, lagos, costa) como una sola forma válida."""
    datos = json.loads((RAIZ / 'base' / 'fisica' / f'{nombre}.geojson').read_text(encoding='utf-8'))
    return shapely.make_valid(unary_union([shape(f['geometry']) for f in datos['features']]))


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


def colorear(vecinos, semillas=None):
    """
    Un color (0–7) por clave de {clave: set(vecinas)}: distinto del de sus
    vecinas y, si se puede, no parecido. Las `semillas` ({clave: color}) se
    respetan si no chocan con nada (así un estado conserva el color que ya
    tenía en la otra fuente).
    """
    def choca(a, b):
        return a == b or (min(a, b), max(a, b)) in PARECIDOS

    colores, uso = {}, collections.Counter()
    for clave in sorted(semillas or {}, key=lambda k: (-len(vecinos.get(k, ())), k)):
        color = semillas[clave]
        if clave in vecinos and not any(choca(colores[v], color) for v in vecinos[clave] if v in colores):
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


def clasificar_costa(lineas, entre_estados=None):
    """
    Para cada línea ([[lon, lat], …] como array), sus trozos y si cada uno es
    costa: puntos en el mar (o en un lago), en el antimeridiano o cerca de la
    costa o de la orilla de un lago: a menos de 3 km (las costas de las fuentes
    no son las de Natural Earth) o, si la línea separa dos estados, a menos de
    1 km (para no comerse el final de las fronteras). Las líneas se parten donde cambian,
    sin dejar trozos sueltos de un solo segmento.
    """
    agua = shapely.make_valid(unary_union([fisica('oceano'), fisica('lagos')]))
    orilla = unary_union([fisica('costa'), fisica('lagos').boundary])  # la costa del mar y las orillas de los lagos
    zonas = {d: shapely.make_valid(unary_union([agua, buffer_km(orilla, d)])) for d in (CERCA_COSTA, CERCA_FRONTERA)}
    for zona in zonas.values():
        shapely.prepare(zona)
    resultado = []
    for i, c in enumerate(lineas):
        if es_islote(c):
            resultado.append(([c], [True]))
            continue
        zona = zonas[CERCA_FRONTERA if entre_estados is not None and entre_estados[i] else CERCA_COSTA]
        es = shapely.contains_xy(zona, c[:, 0], c[:, 1]) | (np.abs(c[:, 0]) >= 179.999)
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


def partir_arcos(topo, entre_estados=None):
    """
    Parte los arcos de un TopoJSON donde dejan de ser costa (las referencias de
    las geometrías se cambian por las de sus trozos) y devuelve la lista de
    clases (True = costa) de los arcos nuevos.
    """
    arcos = arcos_topojson(topo)
    nuevos_de, nuevos, clases = [], [], []
    for trozos, cls in clasificar_costa(arcos, entre_estados):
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
