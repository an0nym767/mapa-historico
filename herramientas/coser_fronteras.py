"""Encaja las fronteras de antes de 1800 en un solo mosaico: base/fronteras/cosidas.json.

Uso (después de los importadores; ver docs/desarrollo.md):
    python3 herramientas/importar_ohm.py CARPETA_OHM --antes
    python3 herramientas/coser_fronteras.py [--procesos 2]

Ninguna fuente trae las fronteras de la Antigüedad y la Edad Media bien
cerradas. En Cliopatria, cada estado se dibujó por su cuenta: entre dos vecinos
queda un hueco o se pisan, y sus líneas van a escalones, porque salen de
imágenes con píxeles de unos 8 km. Lo que se añade de historical-basemaps
encaja aún peor. Este script lo une todo, en cada año en que cambia algo:

1. Pinta las formas del año en una rejilla de Mercator (40 píxeles por grado:
   2,8 km en el ecuador, 1,8 a 50° de latitud): cada píxel, de un solo estado.
2. Cose: la tierra sin estado de menos de 50 km de ancho entre dos estados, o
   entre uno y el mar, es del estado más cercano, y también las bolsas pequeñas.
   La costa es la del mapa en esa época: cada estado llega justo hasta ella.
3. Ríos: una frontera que sigue a un río grande a pocos km de él pasa a ir por
   él, por la línea con la que lo dibuja la app.
4. Traza las líneas que separan estados distintos, de un cruce a otro. Cada una
   sale una sola vez, así que no puede quedar ningún contorno abierto.
5. Suaviza cada línea con una media de sus vecinos (de unos 7 km), que quita los
   escalones; ningún punto se mueve más de 6,5 km.
6. En Europa, de 1649 a 1800, usa OpenHistoricalMap (OHM) en lugar de
   Cliopatria: herramientas/ohm_antes_de_1800.csv dice qué estados y por qué no
   los demás. Esas líneas son exactas y van tal cual, sin suavizar: lo que se
   adapta a ellas es lo que tienen al lado. Los vasallos que OHM no separa
   (herramientas/encima_de_ohm.csv) van encima, con la forma de Cliopatria.

El resultado no son formas, sino líneas: cada una, con los años en que se ve y
qué estado hay a cada lado (js/fronteras-cosidas.js arma las formas). Al final
comprueba que todas cierren.

Lee de tmp/ lo que dejan los importadores: clio.topo.json y clio-indice.json
(importar_cliopatria.py), pueblos.pkl (importar_pueblos.py), rellenos.topo.json
y rellenos-indice.json (importar_fronteras.py) y ohm-antes.pkl (importar_ohm.py
--antes). Escribe base/fronteras/cosidas.json y FUENTES-COSIDAS.md. Con dos
procesos tarda unos tres cuartos de hora y usa unos 4 GB de memoria. Necesita
gcc (las partes que más se repiten están en coser.c), node (los ríos), numpy y
shapely 2. Si solo han cambiado nombres, colores o clases, --solo-nombres los pone en el
cosidas.json que ya hay, en medio minuto.
"""

import argparse
import base64
import collections
import csv
import ctypes
import heapq
import json
import math
import multiprocessing
import pickle
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import shapely
import shapely.ops

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fronteras_comun import CLASES, arcos_topojson, bitset, clase_de, colorear, cuantizar, punto_para_nombre, rios_en_curva  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'fronteras'
TMP = RAIZ / 'tmp'
HASTA = 1800              # desde aquí, OpenHistoricalMap en todo el mundo (importar_ohm.py)
PX = 40                   # píxeles por grado de longitud: 2,8 km en el ecuador, 1,8 a 50° de latitud
NORTE, SUR = 84.0, -57.0  # entre estas latitudes
VACIO, MAR = -1, -2       # valores de la rejilla: tierra sin estado y mar (los estados, desde 0)
ANCHO = 50                # km: la tierra sin estado más estrecha que esto entre dos estados, o entre uno y el mar, se reparte…
CERCA = 35                # …si está a menos de estos km de un estado
CHICO = 12000             # km²: y las bolsas más pequeñas que esto pegadas a un estado
RESTO = 100               # km²: los trozos sueltos más pequeños que esto (restos de dibujos que se cruzan) pasan al de al lado
RESTO_PUEBLO = 0.15, 10000  # y los de un pueblo antiguo que tapa un estado, si son menos que esta parte de su territorio, y que estos km²
MAR_ADENTRO = 15          # km: cada estado sigue mar adentro hasta aquí (lo tapa el mar), para que llegue siempre a la orilla
LAGO_GRANDE = 3000        # km²: los lagos mayores que esto cuentan como mar
RENDIJA = 8               # km: entre dos formas exactas (OHM), que no crecen, solo se reparten las rendijas de menos que esto
JUNTO_A_EXACTA = 90, 70   # km: junto a una forma exacta, lo mismo que ANCHO y CERCA: las dos fuentes no ponen la misma frontera en el mismo sitio
VASALLO = 12              # km: un vasallo dentro de una forma exacta llega hasta el borde de ella si está a menos del doble de esto
SUAVE = 7                 # km: la anchura (sigma) de la media con que se quitan los escalones
TOPE = 6.5                # km: ningún punto se mueve más que esto
CELDAS = 260              # km²: un trozo suelto de Cliopatria más pequeño que esto son unas pocas celdas de su rejilla (de 6 × 7 km): se deja en un óvalo
MOTA = 30                 # km²: un anillo más pequeño que esto entre dos trozos de tierra (unos pocos píxeles) es un resto de la rejilla: se quita
RIO_CERCA = 16            # km: una frontera que va a menos de esto de un río grande…
RIO_LARGO = 60            # …durante al menos estos km…
RIO_DESVIO = 7, 10        # …y que de media (con su signo y sin él) no se aparta de él más que esto, va por el río
RIO_HUECO = 40, 400       # km: y si entre dos tramos así, con el mismo estado en una orilla, se aleja hasta 40 durante menos de 400, también ahí
CALLADO = 12, 5000        # años y km²: un sitio que las fuentes dejan sin nadie menos que esos años, entre uno que lo tenía y el siguiente, sigue siendo del primero, si no es más pequeño que eso
GRUESO = 8                # y para buscarlos, una rejilla con píxeles de tantos de los otros (22 km en el ecuador)
TESELA = 64               # píxeles: de un año a otro solo se cose otra vez a menos de 3 teselas de aquellas en las que cambia algo
FINO = 64                 # partes de un píxel a las que se redondean los puntos ya suaves (unos 40 m)

T0 = time.time()


def decir(*a):
    print(f'[{time.time() - T0:6.1f} s]', *a, flush=True)


# ── La rejilla ───────────────────────────────────────────────────────────────

def mercator(lat):
    return np.degrees(np.log(np.tan(np.pi / 4 + np.radians(np.clip(lat, -89, 89)) / 2)))


Y_NORTE = float(mercator(NORTE))
ANCHURA, ALTURA = 360 * PX, int(math.ceil((Y_NORTE - float(mercator(SUR))) * PX))


def a_pixeles(c):
    """[lon, lat] → [x, y] en la rejilla (la y crece hacia el sur)."""
    c = np.asarray(c, dtype=np.float64)
    return np.column_stack([(c[:, 0] + 180) * PX, (Y_NORTE - mercator(c[:, 1])) * PX])


def a_grados(p):
    lat = np.degrees(2 * np.arctan(np.exp(np.radians(Y_NORTE - p[:, 1] / PX))) - np.pi / 2)
    return np.column_stack([p[:, 0] / PX - 180, lat])


def km_por_pixel(y):
    """Lo que mide un píxel en la fila y (Mercator es conforme: lo mismo a lo ancho que a lo alto)."""
    return 111.32 / PX / np.cosh(np.radians(Y_NORTE - np.asarray(y, dtype=np.float64) / PX))


KM = km_por_pixel(np.arange(ALTURA) + 0.5).astype(np.float32)


def biblioteca():
    """coser.c, compilado."""
    destino = Path(tempfile.mkdtemp()) / 'coser.so'
    subprocess.run(['gcc', '-O3', '-march=native', '-shared', '-fPIC', '-o', str(destino), str(Path(__file__).with_name('coser.c')), '-lm'], check=True)
    c = ctypes.CDLL(str(destino))
    c.contornos.restype = c.partes.restype = ctypes.c_int32
    return c


C = biblioteca()


def dir_(a):
    return a.ctypes.data_as(ctypes.c_void_p)


def pintar(r, forma, valor, x0=0, y0=0):
    """`forma`: (vértices de todos los anillos en píxeles, dónde acaba cada uno)."""
    xy, fin = forma
    C.pintar(dir_(r), r.shape[1], r.shape[0], int(x0), int(y0), dir_(xy), dir_(fin), len(fin), int(valor))


def distancias(fuente, cual=True):
    """Distancia en píxeles al más cercano de `fuente` y, si se pide, cuál es (su índice)."""
    d = np.empty(fuente.shape, np.float32)
    i = np.empty(fuente.shape, np.int32) if cual else None
    C.distancias(dir_(fuente), fuente.shape[1], fuente.shape[0], dir_(d), dir_(i) if cual else None)
    np.sqrt(d, out=d)
    return d, i


# ── Lo que hay que coser ─────────────────────────────────────────────────────

def anillos_de(g, arcos):
    """Los anillos de una geometría de TopoJSON, ya en píxeles, como los quiere pintar()."""
    if not g.get('arcs'):
        return None
    lista = []
    for poligono in ([g['arcs']] if g['type'] == 'Polygon' else g['arcs']):
        for refs in poligono:
            trozos = [arcos[a] if a >= 0 else arcos[~a][::-1] for a in refs]
            lista.append(np.concatenate([trozos[0]] + [t[1:] for t in trozos[1:]]))
    return np.ascontiguousarray(np.concatenate(lista)), np.cumsum([len(a) for a in lista]).astype(np.int64)


def leer_csv(nombre):
    with open(Path(__file__).with_name(nombre), encoding='utf-8') as f:
        return list(csv.DictReader(f))


def a_anillos(g):
    """Los anillos de una forma de shapely, como los quiere pintar(): todos los vértices y dónde acaba cada anillo."""
    lista = [np.asarray(a.coords)[:, :2] for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and not p.is_empty for a in (p.exterior, *p.interiors)]
    return (np.ascontiguousarray(np.concatenate(lista)), np.cumsum([len(a) for a in lista]).astype(np.int64)) if lista else None


def a_forma(anillos):
    """Y al revés: la forma de shapely (en píxeles) de unos anillos con la regla par-impar (un anillo puede tocarse a sí mismo: por eso node())."""
    xy, fin = anillos
    return shapely.make_valid(shapely.build_area(shapely.node(shapely.MultiLineString([shapely.LineString(xy[a:b]) for a, b in zip([0, *fin[:-1]], fin) if b - a > 3]))))


def cajas_de(texto):
    """«oeste sur este norte, …» → la unión de esas cajas, en grados."""
    return shapely.union_all([shapely.box(*map(float, c.split())) for c in texto.split(',')])


def leer_piezas(fuentes=TMP):
    """
    Las formas que se ven antes de HASTA, de mayor a menor: las de Cliopatria,
    los rellenos de historical-basemaps y, desde que OHM manda en Europa, las
    suyas en lugar de las de Cliopatria de los mismos estados. Cada una:
    fuente, id, años [d, h), nombre (en, es, de), clase (su número en CLASES),
    precisión, color, etiqueta y forma (en píxeles); las de OHM, `exacta`; un
    vasallo que va encima de una de ellas, `dentro_de`: los nombres de las que
    puede tapar. Y los pueblos de la Antigüedad de importar_pueblos.py, cada uno
    con su territorio aproximado (sin etiqueta: la pone la app, en lo que se ve
    de él).
    """
    leer = lambda a: json.loads((fuentes / a).read_text(encoding='utf-8'))  # noqa: E731
    clio, ind_clio, rell, ind = leer('clio.topo.json'), leer('clio-indice.json'), leer('rellenos.topo.json'), leer('rellenos-indice.json')
    piezas = []
    for fuente, topo, indice, rotulos in (('clio', clio, ind_clio, ind_clio), ('relleno', rell, ind, ind)):
        arcos = [a_pixeles(a) for a in arcos_topojson(topo)]
        for i, g in enumerate(next(iter(topo['objects'].values()))['geometries']):
            p = g['properties']
            forma = anillos_de(g, arcos) if p['d'] < HASTA else None
            if forma is None:
                continue
            etiqueta = rotulos['etiquetas'][i]
            clase = clase_de('cliopatria', indice['nombres'][p['n']][0]) if fuente == 'clio' else ind['clases'][p['n']]
            piezas.append({'fuente': fuente, 'clase': clase, 'id': g['id'], 'd': p['d'], 'h': HASTA if p.get('h') is None else min(p['h'], HASTA), 'nombre': tuple(indice['nombres'][p['n']]), 'p': p.get('p', 1), 'c': p.get('c', 0),
                           'etiqueta': etiqueta, 'tam': (etiqueta or [0] * 4)[3], 'forma': forma, 'por_tiempo': (rotulos.get('etiquetasPorTiempo') or {}).get(str(i)),
                           'sin_nombre': fuente == 'clio' and i in set_de(ind_clio, 'sinNombre'), 'unida': 'mismo' in p, 'exacta': False, 'dentro_de': ()})
    if (fuentes / 'ohm-antes.pkl').exists():
        piezas = con_ohm(piezas, pickle.loads((fuentes / 'ohm-antes.pkl').read_bytes()))
    for p in pickle.loads((fuentes / 'pueblos.pkl').read_bytes()):
        tam = punto_para_nombre(p['forma'])[3]
        piezas.append({'fuente': 'pueblo', 'clase': CLASES.index(p['clase']), 'id': p['id'], 'd': p['desde'], 'h': p['hasta'], 'nombre': tuple(p['nombre']), 'p': 1, 'c': None, 'etiqueta': None, 'tam': tam,
                       'forma': a_anillos(shapely.transform(p['forma'], a_pixeles)), 'por_tiempo': None, 'sin_nombre': False, 'a_mano': not p['pleiades'], 'exacta': False, 'dentro_de': ()})
    ordenar(piezas)
    piezas += llenar_callados(piezas)
    ordenar(piezas)
    poner_pistas(piezas)
    return piezas


def ordenar(piezas):
    """
    En el orden en que se pintan: debajo, lo que llena los años sueltos sin nadie;
    después, lo que no es un estado (lo de historical-basemaps, los pueblos y lo de
    Cliopatria); encima, los estados: una trama solo se ve donde no hay ninguno.
    """
    nivel = lambda p: -1 if p.get('callada') else 3 if p['clase'] == 0 else {'relleno': 0, 'pueblo': 1}.get(p['fuente'], 2)  # noqa: E731
    piezas.sort(key=lambda p: (bool(p['dentro_de']), p['exacta'], nivel(p), -p['tam']))


def llenar_callados(piezas):
    """
    Las fuentes van por fechas sueltas, y entre una y la siguiente dejan a veces
    un territorio sin nadie: un estado acaba en el 850 y el que viene empieza en
    el 851. Si son como mucho CALLADO años, el sitio sigue siendo del que lo
    tenía hasta que llega el siguiente. Devuelve las piezas que hacen falta:
    copias de la de antes en esos años, solo en lo que se queda sin nadie y
    después es de alguien. Como van debajo de todas, no le quitan nada a nadie.
    """
    alto, ancho = -(-ALTURA // GRUESO), ANCHURA // GRUESO
    km2 = np.repeat((km_por_pixel((np.arange(alto) + 0.5) * GRUESO) * GRUESO) ** 2, ancho)
    formas = [(np.ascontiguousarray(p['forma'][0] / GRUESO), p['forma'][1]) for p in piezas]
    antes = np.full(alto * ancho, VACIO, np.int16)  # de qué pieza es cada píxel…
    de, desde = antes.copy(), np.full(alto * ancho, -1, np.int32)  # …y, si se queda sin nadie, de quién era y desde qué corte
    callados = collections.defaultdict(list)  # (pieza, desde) → [(hasta, píxeles)]
    cortes = sorted({x for p in piezas for x in (p['d'], p['h']) if x < HASTA})
    anios = np.array(cortes)
    for j, t in enumerate(cortes):
        hoja = np.full((alto, ancho), VACIO, np.int16)
        for k, p in enumerate(piezas):
            if p['d'] <= t < p['h'] and not p['dentro_de']:  # un vasallo solo se ve dentro de la forma en la que va
                pintar(hoja, formas[k], k)
        hoy = hoja.ravel()
        llegan = np.flatnonzero((antes < 0) & (hoy >= 0) & (de >= 0) & (t - anios[desde] <= CALLADO[0]))
        for k, i in {*zip(de[llegan].tolist(), desde[llegan].tolist())}:
            suyos = llegan[(de[llegan] == k) & (desde[llegan] == i)]
            if km2[suyos].sum() >= CALLADO[1] and not piezas[k]['exacta']:
                callados[k, cortes[i]].append((t, suyos))
        se_van = (antes >= 0) & (hoy < 0)
        de[se_van], desde[se_van] = antes[se_van], j
        de[hoy >= 0] = VACIO
        antes = hoy
    nuevas, ids = [], {p['id'] for p in piezas}
    for (k, a), tramos in sorted(callados.items()):
        p, entera = piezas[k], None
        for i, (b, _) in enumerate(tramos):  # de un tramo al siguiente queda menos sin nadie
            pixeles = np.concatenate([x for _, x in tramos[i:]])
            x, y = pixeles % ancho, pixeles // ancho
            bultos = shapely.union_all(shapely.box(x, y, x + 1, y + 1))
            bultos = shapely.MultiPolygon([g for g in getattr(bultos, 'geoms', [bultos]) if not g.buffer(-0.7).is_empty])  # sin tiras de un píxel
            entera = a_forma(p['forma']) if entera is None else entera
            forma = shapely.intersection(entera, shapely.transform(bultos.buffer(1, join_style='mitre'), lambda c: c * GRUESO))
            anillos = a_anillos(forma)
            if bultos.is_empty or anillos is None:
                continue
            d = tramos[i - 1][0] if i else a
            etiqueta = punto_para_nombre(shapely.transform(forma, a_grados))
            id_, n = f"{p['id']}-sigue", 1
            while id_ in ids:
                n += 1
                id_ = f"{p['id']}-sigue-{n}"
            ids.add(id_)
            nuevas.append({**p, 'id': id_, 'd': d, 'h': b, 'forma': anillos, 'etiqueta': etiqueta, 'tam': etiqueta[3], 'por_tiempo': None, 'callada': True,
                           'sin_nombre': p['sin_nombre'] or any(o['nombre'] == p['nombre'] and o['d'] < b and d < o['h'] for o in piezas)})
    return nuevas


def poner_pistas(piezas):
    """
    Reparte las piezas en «pistas»: las filas de un mismo estado, una detrás de
    otra en el tiempo. En la rejilla y en las líneas, un estado es el número de
    su pista: donde sigue igual cuando cambia en otra parte (y empieza otra
    fila), no cambia nada.
    """
    por_estado = collections.defaultdict(list)
    for p in piezas:
        por_estado[p['nombre'], p['fuente'] == 'relleno'].append(p)
    n = 0
    for clave in sorted(por_estado, key=lambda c: (min(p['d'] for p in por_estado[c]), c)):
        ultimas = {}  # pista → su última fila
        for p in sorted(por_estado[clave], key=lambda p: (p['d'], -p['tam'], p['id'])):
            libres = [q for q, u in ultimas.items() if u['h'] <= p['d']]
            if libres:  # la que acaba justo antes y, si hay varias, la más cercana
                sitio = lambda q: (ultimas[q]['h'] < p['d'], math.dist((ultimas[q]['etiqueta'] or [0, 0])[:2], (p['etiqueta'] or [0, 0])[:2]))  # noqa: B023, E731
                q = min(libres, key=sitio)
            else:
                q, n = n, n + 1
            p['pista'], ultimas[q] = q, p


def set_de(indice, clave, _guardado={}):  # noqa: B006
    return _guardado.setdefault((id(indice), clave), frozenset(indice.get(clave) or ()))


def juntar_fechas(formas, cerca=0.03):
    """
    Las fechas de OHM que distan menos de unos diez días son la misma: un
    estado que acaba el día antes de que empiece el siguiente no deja un hueco,
    y hay menos cortes en el tiempo.
    """
    fechas = sorted({t for f in formas for t in (f['desde'], f['hasta'])})
    cual, grupo = {}, None
    for t in fechas:
        grupo = grupo if grupo is not None and t - grupo < cerca else t
        cual[t] = grupo
    for f in formas:
        f['desde'], f['hasta'] = cual[f['desde']], cual[f['hasta']]
    formas[:] = [f for f in formas if f['desde'] < f['hasta']]


TAPADA = 0.85  # una forma que las de OHM tapan en más de esta parte sobra
# El mismo estado con otro nombre en Cliopatria o en historical-basemaps que en OHM.
OTRO_NOMBRE = {'Scotland': 'Kingdom of Scotland', 'French Directory': 'French First Republic'}


def con_ohm(piezas, ohm):
    """
    Las piezas, con las de OHM desde ohm['desde'] y sin las de Cliopatria (y de
    historical-basemaps) de los mismos estados mientras OHM las tiene, salvo lo
    que a OHM le falta: las partes sueltas y lejanas (los Países Bajos
    españoles, las Azores) y lo que queda fuera de la zona en la que se usa.
    """
    desde = ohm['desde']
    juntar_fechas(ohm['formas'])
    clio = [p for p in piezas if p['fuente'] == 'clio']
    nombre_de = {p['nombre'][0]: p['nombre'] for p in clio}
    color_de = {p['nombre'][0]: p['c'] for p in clio}
    nuevas, por_estado = [], collections.defaultdict(list)
    for f in ohm['formas']:
        forma = shapely.intersection(f['forma'], cajas_de(f['zona'])) if f['zona'] else f['forma']
        etiqueta = punto_para_nombre(forma)
        en_pixeles = shapely.transform(forma, lambda c: np.round(a_pixeles(c) * FINO) / FINO)  # como quedan los puntos de todas las líneas
        pieza = {'fuente': 'ohm', 'clase': 0, 'id': f['id'], 'd': f['desde'], 'h': f['hasta'], 'nombre': nombre_de[f['estado']] if f['estado'] else (f['nombre'], f['es'], f['de']), 'p': 3,
                 'c': color_de.get(f['color'] or f['estado']), 'etiqueta': etiqueta, 'tam': etiqueta[3], 'forma': a_anillos(en_pixeles), 'por_tiempo': None, 'sin_nombre': False, 'exacta': True, 'dentro_de': (),
                 'zona': f['zona'], 'poligono': shapely.make_valid(en_pixeles)}
        nuevas.append(pieza)
        por_estado[f['estado'] or f['nombre']].append(pieza)
    encima = {f['estado']: tuple(f['dentro_de'].split('|')) for f in leer_csv('encima_de_ohm.csv')}
    salida = []
    for p in piezas:
        if p['d'] < desde:
            salida.append({**p, 'h': min(p['h'], desde)})
        if p['h'] <= desde:
            continue
        p = {**p, 'd': max(p['d'], desde)}
        en = p['nombre'][0]
        if en in encima:
            salida.append({**p, 'dentro_de': encima[en]})
            continue
        entera = a_forma(p['forma'])
        if entera.is_empty:
            continue
        x0, y0, x1, y1 = entera.bounds
        cerca = [o for o in nuevas if o['d'] < p['h'] and p['d'] < o['h'] and shapely.box(x0, y0, x1, y1).intersects(o['poligono'])]
        cubre = {id(o): shapely.intersection(entera, o['poligono']).area for o in cerca}
        partes_ = [g for g in getattr(entera, 'geoms', [entera]) if g.geom_type == 'Polygon' and g.area > 60]
        cortes = sorted({p['d'], p['h'], *(t for o in cerca for t in (o['d'], o['h']) if p['d'] < t < p['h'])})
        for d, h in zip(cortes, cortes[1:]):
            de_ohm = [o for o in cerca if o['d'] <= d < o['h']]
            suyas = [o for o in de_ohm if any(o is x for x in por_estado.get(OTRO_NOMBRE.get(en, en), ()))]
            trozo = {**p, 'd': d, 'h': h}
            if not de_ohm:
                salida.append(trozo)
                continue
            if not suyas:
                if sum(cubre[id(o)] for o in de_ohm) < TAPADA * entera.area:
                    salida.append(trozo)
                continue
            if suyas[0]['zona']:
                quedan = shapely.difference(entera, shapely.transform(cajas_de(suyas[0]['zona']), a_pixeles))
            else:
                quedan = shapely.MultiPolygon([g for g in partes_ if all(g.distance(o['poligono']) > 4 for o in suyas)
                                                and sum(shapely.intersection(g, o['poligono']).area for o in de_ohm) < 0.3 * g.area])
            resto = a_anillos(quedan)
            if resto is not None:
                salida.append({**trozo, 'forma': resto, 'sin_nombre': True})
    return salida + nuevas


class Mares:
    """El mar de cada época en la rejilla: el de hoy, con las costas y los lagos que han cambiado."""

    def __init__(self):
        leer = lambda a: json.loads((RAIZ / 'base' / a).read_text(encoding='utf-8'))['features']  # noqa: E731
        ve = lambda f, t: f['properties'].get('desde', -math.inf) <= t < f['properties'].get('hasta', math.inf)  # noqa: E731
        self.ve = ve
        self.costas = [f for f in leer('aguas/costas.geojson') if f['properties'].get('tipo') in ('mar', 'tierra')]
        self.lagos = [f for f in leer('aguas/lagos.geojson') if self.km2(f['geometry']) > LAGO_GRANDE]
        self.base = np.zeros((ALTURA, ANCHURA), np.int16)
        for f in leer('fisica/oceano.geojson'):
            pintar(self.base, self.forma(f['geometry']), 1)
        self.epoca, self.hoy = None, None

    @staticmethod
    def km2(g):
        s = shapely.geometry.shape(g)
        return s.area * 111.32 ** 2 * math.cos(math.radians(s.centroid.y))

    @staticmethod
    def forma(g):
        lista = [a_pixeles(np.asarray(a)[:, :2]) for pol in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']) for a in pol]
        return np.ascontiguousarray(np.concatenate(lista)), np.cumsum([len(a) for a in lista]).astype(np.int64)

    def en(self, t):
        """El mar del año t (1: mar), y si es otro que el de la última vez."""
        epoca = tuple(i for i, f in enumerate(self.costas + self.lagos) if self.ve(f, t))
        cambia = epoca != self.epoca
        if cambia:
            mar = self.base.copy()
            for i in epoca:
                f = (self.costas + self.lagos)[i]
                pintar(mar, self.forma(f['geometry']), 0 if f['properties'].get('tipo') == 'tierra' and i < len(self.costas) else 1)
            self.epoca, self.hoy = epoca, mar.astype(np.uint8)
        return self.hoy, cambia


# ── Coser ────────────────────────────────────────────────────────────────────

def coser(r, mar, km, sueltas=(), exactas=None, vasallos=()):
    """
    Una ventana de la rejilla, cosida. r: los estados tal como vienen (y VACIO);
    mar: 1 en el mar; km: lo que mide un píxel en cada fila; sueltas: ver
    sin_restos(). Devuelve la misma ventana con cada píxel de tierra de su
    estado, y del más cercano:
    - la tierra sin estado de menos de ANCHO km de ancho entre dos estados, o
      entre un estado y el mar, y las bolsas pequeñas pegadas a uno;
    - el mar hasta MAR_ADENTRO km de la orilla. Más allá, MAR.
    Las formas exactas (`exactas`: en cada píxel, la suya o VACIO) no crecen: lo
    que queda junto a ellas es del vecino que no lo es, salvo las rendijas de
    menos de RENDIJA km entre dos de ellas y los islotes. `vasallos`: los
    estados que van encima de una (ver arrimar()).
    """
    tierra = mar == 0
    if not tierra.any():
        return np.full(r.shape, MAR, np.int16)
    ancho = np.broadcast_to(km[:, None], r.shape)
    for v in vasallos:
        r = arrimar(r, v, exactas, ancho)
    con = r >= 0
    if not con.any():
        return np.where(tierra, np.int16(VACIO), np.int16(MAR))
    s = np.where(con, r, VACIO).astype(np.int16)
    vacio = tierra & ~con
    if vacio.any():
        # Estrecho: lo que no toca ningún círculo de ANCHO km de ancho sin estados ni mar dentro.
        def estrecho(km_):
            lejos, _ = distancias((con | ~tierra).astype(np.uint8), False)
            fuera, _ = distancias((lejos * ancho > km_ / 2).astype(np.uint8), False)
            return vacio & (fuera * ancho > km_ / 2)
        crece = con if exactas is None else con & (exactas < 0)
        d, cual = distancias(crece.astype(np.uint8))
        d *= ancho
        lleno = estrecho(ANCHO) & (d < CERCA)
        if exactas is not None and (exactas >= 0).any():
            ex, _ = distancias((exactas >= 0).astype(np.uint8), False)
            lleno |= estrecho(JUNTO_A_EXACTA[0]) & (d < JUNTO_A_EXACTA[1]) & (ex * ancho < JUNTO_A_EXACTA[0] / 2)
        # Y las bolsas pequeñas que quedan, si tocan a algún estado, o a lo que se le acaba de dar (las que siguen fuera de la ventana no son pequeñas).
        n, parte, valor = partes(np.where(vacio & ~lleno, 1, 0).astype(np.int16))
        area = np.bincount(parte.ravel(), weights=(ancho * ancho).ravel(), minlength=n)
        toca, _ = distancias((crece | lleno).astype(np.uint8), False)
        chicas = (valor == 1) & (area < CHICO) & (np.bincount(parte[toca * ancho < 5], minlength=n) > 0)
        for lado in (parte[0], parte[-1], parte[:, 0], parte[:, -1]):
            chicas[lado] = False
        lleno |= chicas[parte]
        s[lleno] = r.ravel()[cual[lleno]]
        if exactas is not None and (exactas >= 0).any():
            d, cual = distancias((con & (exactas >= 0)).astype(np.uint8))
            islotes = (valor == 1) & (area < 3 * RESTO)
            de = r.ravel()[np.maximum(cual, 0)]
            quedan = vacio & ~lleno & (d * ancho < CERCA) & estrecho(RENDIJA)
            # Una rendija está entre dos: una muesca en el borde de una sola no es nada que coser.
            m, trozo, _ = partes(np.where(quedan, 1, 0).astype(np.int16))
            menor, mayor = np.full(m, np.iinfo(np.int16).max), np.full(m, -1)
            np.minimum.at(menor, trozo[quedan], de[quedan])
            np.maximum.at(mayor, trozo[quedan], de[quedan])
            quedan &= (menor < mayor)[trozo]
            quedan |= vacio & ~lleno & (d * ancho < CERCA) & islotes[parte]
            s[quedan] = de[quedan]
    s[~tierra] = MAR
    s = sin_restos(s, tierra, ancho, dict(sueltas), exactas)
    # Mar adentro, cada orilla sigue como es; más lejos, el mar.
    d, cual = distancias(tierra.astype(np.uint8))
    cerca = ~tierra & (d * ancho < MAR_ADENTRO)
    s[cerca] = s.ravel()[cual[cerca]]
    if exactas is not None:
        suyo = cerca & (exactas >= 0)  # las aguas que una forma exacta tiene como suyas
        s[suyo] = exactas[suyo]
    return s


def arrimar(r, vasallo, exactas, ancho):
    """
    Un vasallo dibujado por otra fuente dentro de una forma exacta no llega
    justo al borde de ella: la franja que queda entre los dos es del vasallo.
    """
    suyo = r == vasallo
    if not suyo.any():
        return r
    de = np.unique(exactas[suyo])
    sobra = np.isin(r, de[de >= 0])  # lo que queda de las formas en las que está
    lejos, _ = distancias((~sobra).astype(np.uint8), False)
    fuera, _ = distancias((lejos * ancho > VASALLO).astype(np.uint8), False)
    d, _ = distancias(suyo.astype(np.uint8), False)
    return np.where(sobra & (fuera * ancho > VASALLO) & (d * ancho < 2 * VASALLO), np.int16(vasallo), r)


def partes(r):
    """Partes conexas de píxeles del mismo valor: cuántas, cuál es cada píxel y qué valor tiene cada una."""
    parte = np.empty(r.shape, np.int32)
    n = C.partes(dir_(r), r.shape[1], r.shape[0], dir_(parte))
    valor = np.empty(n, np.int32)
    valor[parte.ravel()] = r.ravel()
    return n, parte, valor


def sin_restos(s, tierra, ancho, sueltas, exactas=None, recorte=False):
    """
    Donde se cruzan los contornos de dos vecinos quedan trozos sueltos de unos
    pocos píxeles: los de menos de RESTO km² pasan a lo que tengan al lado, si
    está a menos de CERCA km (un islote en medio del océano se queda como está).
    No los que ya vienen así, sueltos y pequeños (una colonia, una ciudad), que
    están en `sueltas`: los estados y las cajas, en píxeles de la ventana. Las
    formas exactas ni pierden los suyos ni ganan otros. recorte: los que tocan
    el borde de la ventana siguen fuera, y se quedan.
    """
    n, parte, valor = partes(s)
    area = np.bincount(parte.ravel(), weights=(ancho * ancho).ravel(), minlength=n)
    fuera = (area < RESTO) & (valor != MAR)
    if recorte:
        for lado in (parte[0], parte[-1], parte[:, 0], parte[:, -1]):
            fuera[lado] = False
    for k in np.nonzero(fuera)[0].tolist():
        y, x = divmod(int(np.argmax(parte.ravel() == k)), s.shape[1])
        cajas = sueltas.get(int(valor[k]))
        if (exactas is not None and exactas[y, x] >= 0) or (
                cajas is not None and ((cajas[:, 0] <= x + 2) & (x - 2 <= cajas[:, 2]) & (cajas[:, 1] <= y + 2) & (y - 2 <= cajas[:, 3])).any()):
            fuera[k] = False
    malo = fuera[parte]
    if malo.any():
        d, cual = distancias((tierra & ~malo & (True if exactas is None else exactas < 0)).astype(np.uint8))
        malo &= d * ancho < CERCA
        s[malo] = s.ravel()[cual[malo]]
    return s


class Anios:
    """Las formas de cada año, cosidas en la rejilla: de un año al siguiente solo se rehace lo que cambia."""

    BLOQUE, MARGEN = 8 * TESELA, 4 * TESELA

    def __init__(self, piezas):
        self.piezas, self.mares = piezas, Mares()
        self.antes = np.full((ALTURA, ANCHURA), VACIO, np.int16)  # sin coser, con la pista de cada pieza
        self.cosido = np.full((ALTURA, ANCHURA), MAR, np.int16)
        self.exactas = None  # la forma exacta de cada píxel (desde que hay alguna)
        self.primera = True
        for p in piezas:
            p['sueltas'] = partes_pequenas(p['forma'])
            if p['fuente'] == 'pueblo':
                xy = p['forma'][0]
                (x0, y0), (x1, y1) = np.maximum(np.floor(xy.min(axis=0)), 0).astype(int), np.ceil(xy.max(axis=0)).astype(int) + 1
                hoja = np.zeros((y1 - y0, x1 - x0), np.int16)
                pintar(hoja, p['forma'], 1, x0, y0)
                p['ventana'], p['pixeles'] = np.s_[y0:y1, x0:x1], int(hoja.sum())
                p['resto'] = min(RESTO_PUEBLO[0] * p['pixeles'], RESTO_PUEBLO[1] / float(km_por_pixel((y0 + y1) / 2)) ** 2)  # en píxeles

    @staticmethod
    def quitar_restos(crudo, p):
        """
        El territorio de un pueblo antiguo es aproximado: cuando un estado lo
        ocupa, a veces asoman tiras de él en la costa o por la frontera.
        """
        hoja = crudo[p['ventana']]
        suyo = hoja == p['pista']
        if 0 < suyo.sum() < p['pixeles']:
            n, parte, _ = partes(np.ascontiguousarray(suyo).astype(np.int16))
            hoja[suyo & (np.bincount(parte.ravel(), minlength=n)[parte] < p['resto'])] = VACIO

    def en(self, t):
        """El año t, cosido: (rejilla con la pista de cada pieza, mar, cuántos bloques se han rehecho)."""
        mar, otro_mar = self.mares.en(t)
        crudo = np.full((ALTURA, ANCHURA), VACIO, np.int16)
        visibles = [k for k, p in enumerate(self.piezas) if p['d'] <= t < p['h']]  # primero las que no son exactas y, en cada grupo, de mayor a menor
        exactas, vasallos = None, [self.piezas[k]['pista'] for k in visibles if self.piezas[k]['dentro_de']]
        for k in visibles:
            p = self.piezas[k]
            if p['exacta'] and exactas is None:
                exactas = np.full((ALTURA, ANCHURA), VACIO, np.int16)
            if p['dentro_de']:  # solo donde está la forma en la que va
                suya = np.zeros((ALTURA, ANCHURA), np.int16)
                pintar(suya, p['forma'], 1)
                de = [self.piezas[j]['pista'] for j in visibles if self.piezas[j]['exacta'] and self.piezas[j]['nombre'][0] in p['dentro_de']]
                crudo[(suya == 1) & (np.isin(exactas, de) if exactas is not None and de else False)] = p['pista']
                continue
            pintar(crudo, p['forma'], p['pista'])
            if p['exacta']:
                pintar(exactas, p['forma'], p['pista'])
        for k in visibles:
            if self.piezas[k]['fuente'] == 'pueblo':
                self.quitar_restos(crudo, self.piezas[k])
        cambia = np.ones((ALTURA, ANCHURA), bool) if self.primera or otro_mar else crudo != self.antes
        self.primera, self.antes = False, crudo
        alto, ancho = -(-ALTURA // TESELA), -(-ANCHURA // TESELA)
        borde = np.zeros((alto * TESELA, ancho * TESELA), bool)
        borde[:ALTURA, :ANCHURA] = cambia
        teselas = borde.reshape(alto, TESELA, ancho, TESELA).any(axis=(1, 3))
        # Y las de alrededor: lo que cambia en una puede coser de otra manera las cercanas (a unos 200 km).
        cuantas = np.pad(teselas.astype(np.int32), ((4, 3), (4, 3))).cumsum(axis=0).cumsum(axis=1)
        ampliadas = cuantas[7:, 7:] - cuantas[:-7, 7:] - cuantas[7:, :-7] + cuantas[:-7, :-7] > 0
        self.sueltas = sueltas = {self.piezas[k]['pista']: self.piezas[k]['sueltas'] for k in visibles if len(self.piezas[k]['sueltas'])}
        hechos = 0
        for y in range(0, ALTURA, self.BLOQUE):
            for x in range(0, ANCHURA, self.BLOQUE):
                if not ampliadas[y // TESELA:(y + self.BLOQUE) // TESELA, x // TESELA:(x + self.BLOQUE) // TESELA].any():
                    continue
                y0, y1, x0, x1 = max(0, y - self.MARGEN), min(ALTURA, y + self.BLOQUE + self.MARGEN), max(0, x - self.MARGEN), min(ANCHURA, x + self.BLOQUE + self.MARGEN)
                hoja = coser(np.ascontiguousarray(crudo[y0:y1, x0:x1]), np.ascontiguousarray(mar[y0:y1, x0:x1]), KM[y0:y1], {k: c - (x0, y0, x0, y0) for k, c in sueltas.items()},
                             None if exactas is None else np.ascontiguousarray(exactas[y0:y1, x0:x1]), vasallos)
                self.cosido[y:y + self.BLOQUE, x:x + self.BLOQUE] = hoja[y - y0:y - y0 + self.BLOQUE, x - x0:x - x0 + self.BLOQUE]
                hechos += 1
        self.exactas = exactas
        return self.cosido, mar, hechos


def partes_pequenas(forma):
    """
    Las cajas (oeste, norte, este, sur, en píxeles) de las partes de una forma
    de menos de 3 × RESTO km². Dos anillos que se tocan en un punto (en
    Cliopatria, dos píxeles en diagonal) son la misma parte.
    """
    xy, fin = forma
    ini = np.r_[0, fin[:-1]]
    c = xy - xy[0]
    cruz = np.r_[c[:-1, 0] * c[1:, 1] - c[1:, 0] * c[:-1, 1], 0]
    cruz[fin - 1] = 0
    alto = np.add.reduceat(xy[:, 1], ini) / (fin - ini)
    area = np.abs(np.add.reduceat(cruz, ini)) / 2 * km_por_pixel(alto) ** 2
    if (area >= 3 * RESTO).all():
        return np.empty((0, 4))
    parte = list(range(len(fin)))

    def raiz(i):
        while parte[i] != i:
            i = parte[i]
        return i
    vertice = np.unique(np.round(xy * 16).astype(np.int64), axis=0, return_inverse=True)[1].ravel()
    anillo = np.repeat(np.arange(len(fin)), fin - ini)
    orden = np.lexsort((anillo, vertice))
    junto = np.flatnonzero((np.diff(vertice[orden]) == 0) & (np.diff(anillo[orden]) != 0))
    for i, j in zip(anillo[orden[junto]].tolist(), anillo[orden[junto + 1]].tolist()):
        parte[raiz(i)] = raiz(j)
    de = np.array([raiz(i) for i in range(len(fin))])
    total = np.bincount(de, weights=area, minlength=len(fin))
    return np.array([(*xy[ini[i]:fin[i]].min(axis=0), *xy[ini[i]:fin[i]].max(axis=0)) for i in np.flatnonzero(total[de] < 3 * RESTO)]).reshape(-1, 4)


class Rios:
    """
    Muchas fronteras van por un río, pero las fuentes las dibujan a unos
    kilómetros de él. Aquí, donde una frontera sigue a un río grande (los de la
    capa base), pasa a ir justo por él: en la rejilla, cada orilla es del estado
    que tiene detrás; y la línea, después, es la del río.
    """

    def __init__(self):
        por_id, lineas, self.nombres = collections.defaultdict(list), [], []
        for i, f in enumerate(rios_en_curva()['features']):
            por_id[f['properties'].get('id') or i].append(shapely.LineString(f['geometry']['coordinates']))
        for k, trozos in por_id.items():
            unidos = shapely.ops.linemerge(trozos) if len(trozos) > 1 else trozos[0]
            for linea in getattr(unidos, 'geoms', [unidos]):
                lineas.append(shapely.LineString(np.round(a_pixeles(linea.simplify(0.001).coords) * FINO) / FINO))
                self.nombres.append(k)
        self.lineas = np.array(lineas)
        self.arbol = shapely.STRtree(self.lineas)
        # Una muestra por píxel de río: a qué río pertenece, por dónde va y cuántos km son.
        largo = shapely.length(self.lineas)
        n = np.maximum(np.ceil(largo).astype(np.int64), 1)
        self.desde = np.r_[0, np.cumsum(n + 1)]
        self.rio = np.repeat(np.arange(len(n)), n + 1)
        paso = (largo / n)[self.rio]
        self.sitio = shapely.get_coordinates(shapely.line_interpolate_point(self.lineas[self.rio], (np.arange(self.desde[-1]) - self.desde[self.rio]) * paso))
        self.km_px = km_por_pixel(self.sitio[:, 1])
        self.km = self.km_px * paso
        # La banda de cada río: los píxeles a menos de RIO_HUECO km de él, con su muestra, su orilla (-1 izquierda, 1 derecha) y su distancia.
        bandas = [self.banda(i, largo[i] / n[i], n[i]) for i in range(len(n))]
        self.px, self.muestra, self.d, self.orilla = (np.concatenate(x) for x in zip(*bandas))
        self.junto = self.d / km_por_pixel(self.px // ANCHURA + 0.5) < 1.5  # los píxeles de la misma orilla
        self.n = int(self.desde[-1])
        self.fin = np.searchsorted(self.muestra, np.arange(self.n + 1))  # los de cada muestra van seguidos
        # En cada muestra, el último píxel a cada lado a menos de RIO_CERCA y de RIO_HUECO (en las curvas, por dentro, faltan los más lejanos: el de otra cercana)…
        self.finales = {(ancho, lado): self.ultimos(ancho, lado) for ancho in (RIO_CERCA, RIO_HUECO[0]) for lado in (-1, 1)}
        # …y si por ese lado llega lejos: entonces se sabe qué estado hay detrás.
        self.llega = {lado: np.zeros(self.n, bool) for lado in (-1, 1)}
        for lado in (-1, 1):
            self.llega[lado][self.muestra[(self.orilla == lado) & (self.d > 0.6 * RIO_HUECO[0])]] = True
        self.marca = np.zeros((ALTURA, ANCHURA), np.uint8)
        self.marcados = []
        self.guardados = {}

    def ultimos(self, ancho, lado):
        """En cada muestra, el píxel más lejano de un lado de una banda de esos km (o el de una muestra a menos de 8 de ella, o -1)."""
        q = np.flatnonzero((self.orilla == lado) & (self.d <= ancho) & (self.d > 0.6 * ancho))
        ultimo = np.full(self.n, -1, np.int64)
        ultimo[self.muestra[q]] = q
        hay, yo = np.flatnonzero(ultimo >= 0), np.arange(self.n)
        i = np.searchsorted(hay, yo)
        antes, luego = hay[np.maximum(i - 1, 0)], hay[np.minimum(i, len(hay) - 1)]
        mejor = np.where((self.rio[antes] == self.rio) & ((np.abs(yo - antes) <= np.abs(luego - yo)) | (self.rio[luego] != self.rio)), antes, luego)
        return np.where((self.rio[mejor] == self.rio) & (np.abs(mejor - yo) <= 8), ultimo[mejor], -1)

    def banda(self, i, paso, n):
        """Los píxeles cercanos al río i: (cuáles, de qué muestra, a qué distancia en km, de qué orilla), por muestra y distancia."""
        a, b = self.desde[i], self.desde[i + 1]
        x, y = np.floor(self.sitio[a:b]).astype(np.int64).T
        r = int(math.ceil(RIO_HUECO[0] / self.km_px[a:b].min())) + 2
        x0, x1, y0, y1 = max(x.min() - r, 0), min(x.max() + r + 1, ANCHURA), max(y.min() - r, 0), min(y.max() + r + 1, ALTURA)
        hoja = np.zeros((y1 - y0, x1 - x0), np.uint8)
        q = (x >= 0) & (x < ANCHURA) & (y >= 0) & (y < ALTURA)
        hoja[y[q] - y0, x[q] - x0] = 1
        km = KM[y0:y1, None]
        yy, xx = np.nonzero(distancias(hoja, False)[0] * km <= RIO_HUECO[0] + 2 * km)
        p = np.column_stack([xx + x0, yy + y0]) + 0.5
        c = shapely.get_coordinates(self.lineas[i])
        v = np.diff(c, axis=0)
        l = np.hypot(*v.T)
        u = v / l[:, None]
        s = shapely.STRtree(shapely.linestrings(np.stack([c[:-1], c[1:]], axis=1))).query_nearest(shapely.points(p), all_matches=False)[1]
        t = np.clip(((p - c[s]) * u[s]).sum(axis=1), 0, l[s])
        w = p - c[s] - t[:, None] * u[s]
        d = np.hypot(*w.T) * km_por_pixel(p[:, 1])
        hacia = u[s].copy()  # en un vértice, la dirección media de sus dos segmentos
        for q, otro in ((np.flatnonzero((t == 0) & (s > 0)), -1), (np.flatnonzero((t == l[s]) & (s < len(l) - 1)), 1)):
            hacia[q] += u[s[q] + otro]
        derecha = hacia[:, 0] * w[:, 1] - hacia[:, 1] * w[:, 0] > 0  # la y crece hacia el sur
        muestra = a + np.minimum(np.round((np.r_[0, np.cumsum(l)][s] + t) / paso).astype(np.int64), n)
        orden = np.lexsort((d, derecha, muestra))
        orden = orden[d[orden] <= RIO_HUECO[0]]
        px = (yy + y0) * ANCHURA + xx + x0
        return px[orden], muestra[orden].astype(np.int32), d[orden].astype(np.float32), np.where(derecha[orden], 1, -1).astype(np.int8)

    def medir(self, a, b):
        """
        Las muestras de la a a la b en la rejilla de ahora: qué estado hay a cada
        lado del río, si hay una frontera entre los dos (que no vaya ya por otro
        río, ni sea exacta) y a cuántos km del río pasa (con signo: a la derecha, +).
        """
        n, s = b - a, slice(self.fin[a], self.fin[b])
        cerca = self.d[s] <= RIO_CERCA
        px, m, o = self.px[s][cerca], self.muestra[s][cerca] - a, self.orilla[s][cerca]
        v = self.plano[px]
        izq, der, izq_lejos, der_lejos = (np.where(i >= 0, self.plano[self.px[i]], MAR) for i in (self.finales[ancho, lado][a:b] for ancho in (RIO_CERCA, RIO_HUECO[0]) for lado in (-1, 1)))
        bien = (izq != der) & (izq != MAR) & (der != MAR) & (self.firme[izq] | self.firme[der])
        contar = lambda q: np.bincount(m[q], minlength=n)  # noqa: E731
        desvio = (contar((o > 0) & (v == izq[m])) - contar((o < 0) & (v == der[m]))) * self.km_px[a:b]
        bien &= contar((v != izq[m]) & (v != der[m])) <= 0.3 * np.bincount(m, minlength=n)
        no = self.marca.ravel()[px] > 0
        if self.exactas is not None:
            no |= self.exactas[px] >= 0
        franja = (izq_lejos == der_lejos) & (izq_lejos != MAR)
        return izq, der, bien & (contar(no) == 0), desvio, franja

    def seguidos(self, bien, desvio, franja, a):
        """
        Los tramos en los que la frontera va por el río (con huecos de unos
        pocos km): sus muestras. No es así si más lejos hay lo mismo en las dos
        orillas: es un estado que ocupa una franja a lo largo del río (el valle
        del Nilo), y el río va por dentro.
        """
        hay = np.flatnonzero(bien)
        salida = []
        for g in np.split(hay, np.flatnonzero((np.diff(hay) > 4) | (np.diff(self.rio[a + hay]) != 0)) + 1) if len(hay) else ():
            x = desvio[g]
            if (self.km[a + g[0]:a + g[-1] + 1].sum() >= RIO_LARGO and abs(x.mean()) <= RIO_DESVIO[0] and math.sqrt((x * x).mean()) <= RIO_DESVIO[1]
                    and franja[g].mean() < 0.4):
                salida.append(a + g)
        return salida

    def poner(self, px, valor):
        """Cambia unos píxeles (los exactos, no) y apunta lo que había."""
        if self.exactas is not None:
            q = self.exactas[px] < 0
            px, valor = px[q], np.broadcast_to(valor, px.shape)[q]
        self.cambios.append((px, self.plano[px].copy()))
        self.plano[px] = valor

    def marcar(self, activas):
        """Apunta las orillas de unas muestras: la frontera ya va por ahí."""
        q = np.zeros(self.n, bool)
        q[activas] = True
        s = slice(self.fin[activas[0]], self.fin[activas[-1] + 1])
        i = np.flatnonzero(self.junto[s] & q[self.muestra[s]]) + s.start
        self.marca.ravel()[self.px[i]] = np.where(self.orilla[i] < 0, 1, 2)
        self.marcados.append(self.px[i])

    def pegar(self, r, mar, exactas, firme, sueltas):
        """
        Busca en la rejilla r las fronteras que van por un río y las lleva a él,
        una a una, empezando por la que menos se aparta. Una frontera exacta no
        se toca, ni las que no separan a ningún estado `firme`. Marca las
        orillas en self.marca (1 la izquierda, 2 la derecha) y devuelve los
        tramos; soltar() deja la rejilla como estaba.
        """
        self.plano, self.exactas, self.firme, self.cambios = r.ravel(), None if exactas is None else exactas.ravel(), firme, []
        for px in self.marcados:
            self.marca.ravel()[px] = 0
        self.marcados = []
        izq, der, bien, desvio, franja = self.medir(0, self.n)
        activa, hechos = np.zeros(self.n, bool), []
        for g in sorted(self.seguidos(bien, desvio, franja, 0), key=lambda g: float(np.abs(desvio[g]).mean())):
            a, b = int(g[0]), int(g[-1]) + 1
            i, d, si, x, franja = self.medir(a, b)
            for h in self.seguidos(si, x, franja, a):
                # En las puntas, donde la frontera ya se va, el estado de un lado puede ser otro durante unos pocos km: no cuentan.
                cortes = np.r_[0, np.flatnonzero((np.diff(i[h - a]) != 0) | (np.diff(d[h - a]) != 0)) + 1, len(h)]
                medida = np.r_[0, np.cumsum(self.km[h])]
                while len(cortes) > 2 and medida[cortes[1]] - medida[cortes[0]] < RIO_LARGO / 2:
                    cortes = cortes[1:]
                while len(cortes) > 2 and medida[cortes[-1]] - medida[cortes[-2]] < RIO_LARGO / 2:
                    cortes = cortes[:-1]
                h = h[cortes[0]:cortes[-1]]
                # De cada lado del río, lo del otro pasa a ser suyo.
                izq[h], der[h], activa[h] = i[h - a], d[h - a], True
                s = slice(self.fin[h[0]], self.fin[h[-1] + 1])
                m, o = self.muestra[s], self.orilla[s]
                de, otro = np.where(o < 0, izq[m], der[m]), np.where(o < 0, der[m], izq[m])
                q = (self.d[s] <= RIO_CERCA) & np.isin(m, h) & (self.plano[self.px[s]] == otro)
                self.poner(self.px[s][q], de[q])
                self.marcar(h)
                hechos.append((self.nombres[self.rio[a]], float(self.km[h[0]:h[-1] + 1].sum()), float(x[h - a].mean()), collections.Counter(zip(izq[h].tolist(), der[h].tolist())).most_common(1)[0][0]))
        puntas = np.flatnonzero(activa)
        for a, b in zip(puntas.tolist(), puntas[1:].tolist()):
            if b - a > 1 and self.rio[a] == self.rio[b] and self.km[a:b].sum() <= RIO_HUECO[1]:
                for lado, x in ((1, der), (-1, izq)):
                    if x[a] == x[b] and self.hueco(a, b, lado, int(x[a])):
                        activa[a + 1:b] = True
                        self.marcar(np.arange(a + 1, b))
                        break
        # Los trozos sueltos de unos pocos píxeles que quedan al lado, a su vecino.
        puntas = np.flatnonzero(activa)
        for g in np.split(puntas, np.flatnonzero((np.diff(puntas) > 1) | (np.diff(self.rio[puntas]) != 0)) + 1) if len(puntas) else ():
            y, x = np.divmod(self.px[self.fin[g[0]]:self.fin[g[-1] + 1]], ANCHURA)
            y0, y1, x0, x1 = max(y.min() - 8, 0), min(y.max() + 9, ALTURA), max(x.min() - 8, 0), min(x.max() + 9, ANCHURA)
            hoja = np.ascontiguousarray(r[y0:y1, x0:x1])
            limpia = sin_restos(hoja.copy(), mar[y0:y1, x0:x1] == 0, np.broadcast_to(KM[y0:y1, None], hoja.shape), {k: d - (x0, y0, x0, y0) for k, d in sueltas.items()},
                                None if exactas is None else exactas[y0:y1, x0:x1], True)
            y, x = np.nonzero(limpia != hoja)
            self.poner((y + y0) * ANCHURA + x + x0, limpia[y, x])
        return hechos

    def soltar(self):
        """La rejilla, como estaba (para el corte siguiente)."""
        for px, antes in self.cambios[::-1]:
            self.plano[px] = antes
        self.plano = self.exactas = None
        self.cambios = []

    def hueco(self, a, b, lado, x):
        """
        Entre las muestras a y b, el estado x está de un lado del río (`lado`)
        en los dos extremos. Si en medio la frontera se aparta, pero no más allá
        de la banda, la lleva también al río. Dice si lo ha hecho.
        """
        s = slice(self.fin[a + 1], self.fin[b])
        n, px, m, o, d = b - a - 1, self.px[s], self.muestra[s] - a - 1, self.orilla[s], self.d[s]
        w = self.plano[px]
        cerca = d <= RIO_CERCA
        if self.exactas is not None and (self.exactas[px[cerca]] >= 0).any():
            return False
        if len(np.unique(m[cerca & (self.marca.ravel()[px] > 0)])) > max(4, 0.1 * n):  # ya va por otro río
            return False
        primero = []
        for de, q in ((lado, (o == lado) & (w == x)), (-lado, (o == -lado) & (w != x) & (w != MAR))):
            q = np.flatnonzero(q)
            p = np.full(n, -1)
            p[m[q][::-1]] = q[::-1]  # el más cercano al río
            primero.append(p)
            faltan = p[self.llega[de][a + 1:b]] < 0
            if n > 10 and (not len(q) or faltan.sum() > 0.1 * len(faltan)):
                return False
        hay = np.flatnonzero(primero[1] >= 0)
        if not len(hay):
            return False
        distancia = [np.where(p >= 0, d[p], np.inf) for p in primero]
        q = (o == lado) & (d < distancia[0][m]) & np.isin(w, np.unique(w[primero[1][hay]]))  # lo de los del otro lado
        self.poner(px[q], x)
        # Lo de x que queda al otro lado es del que está detrás (si ahí no se ve, el de la muestra más cercana en la que sí).
        i = np.clip(np.searchsorted(hay, np.arange(n)), 0, len(hay) - 1)
        i = np.where((i > 0) & (np.abs(hay[np.maximum(i - 1, 0)] - np.arange(n)) < np.abs(hay[i] - np.arange(n))), i - 1, i)
        de = w[primero[1][hay[i]]]
        q = (o == -lado) & (w == x) & (d < distancia[1][m])
        self.poner(px[q], de[m[q]])
        return True

    def esquinas(self, xy, r):
        """Cuáles de esas esquinas de píxel tocan una frontera que va por un río."""
        x, y = np.asarray(xy, np.int64).T
        q = np.zeros(len(x), bool)
        dentro = np.flatnonzero((x > 0) & (x < ANCHURA) & (y > 0) & (y < ALTURA))
        x, y = x[dentro], y[dentro]
        px = [(y - 1, x - 1), (y - 1, x), (y, x), (y, x - 1)]  # alrededor de la esquina, en orden
        for a, b in zip(px, px[1:] + px[:1]):
            q[dentro] |= (self.marca[a] + self.marca[b] == 3) & (r[a] != r[b])
        return q

    def punto(self, p):
        """El punto del río más cercano a una esquina: (río, por dónde va, punto)."""
        clave = (int(p[0]), int(p[1]))
        if clave not in self.guardados:
            sitio = shapely.Point(*clave)
            k = int(self.arbol.nearest(sitio))
            m = self.lineas[k].project(sitio)
            self.guardados[clave] = (k, m, np.round(np.array(self.lineas[k].interpolate(m).coords[0]) * FINO) / FINO)
        return self.guardados[clave]

    def linea(self, xy):
        """La línea del río entre la primera y la última de unas esquinas seguidas de su orilla (si pasan de un río a otro, la de los dos)."""
        clave = (tuple(xy[0].tolist()), tuple(xy[-1].tolist()), len(xy), tuple(xy[len(xy) // 2].tolist()))
        if clave not in self.guardados:
            sitios = [self.punto(p) for p in xy]
            trozos, a = [], 0
            for b in range(1, len(sitios) + 1):
                if b == len(sitios) or sitios[b][0] != sitios[a][0]:
                    (k, m0, p), (_, m1, q) = sitios[a], sitios[b - 1]
                    c = shapely.get_coordinates(self.lineas[k])
                    medida = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
                    dentro = c[(medida > min(m0, m1) + 1e-6) & (medida < max(m0, m1) - 1e-6)]
                    trozos += [p[None], dentro if m0 <= m1 else dentro[::-1], q[None]]
                    a = b
            c = np.concatenate(trozos)
            self.guardados[clave] = c[np.r_[True, (np.diff(c, axis=0) != 0).any(axis=1)]]
        return self.guardados[clave]


def tramos(xy, agua, cerrada, bit):
    """Una cadena, partida donde empieza o acaba de tener ese bit: (puntos, agua, si lo tiene, si es cerrada y sigue entera)."""
    si = (agua[:-1] & bit) > 0
    cortes = [0, *(np.flatnonzero(np.diff(si)) + 1).tolist(), len(si)]
    if cerrada and len(cortes) > 2 and si[0] == si[-1]:  # que empiece en un cambio
        g = cortes[1]
        xy, agua = np.vstack([xy[g:-1], xy[:g + 1]]), np.r_[agua[g:-1], agua[:g], 0].astype(np.uint8)
        si = (agua[:-1] & bit) > 0
        cortes = [0, *(np.flatnonzero(np.diff(si)) + 1).tolist(), len(si)]
    salida = []
    for a, b in zip(cortes, cortes[1:]):
        suya = agua[a:b + 1].copy()
        suya[-1] = 0
        salida.append((xy[a:b + 1], suya, bool(si[a]), bool(cerrada and len(cortes) == 2)))
    return salida


class Cadenas:
    """
    Las líneas de todos los años, cada una guardada una vez aunque dure siglos:
    las cadenas de esquinas de píxel entre dos cruces (ver contornos() en
    coser.c) y las líneas exactas; y por cada corte del tiempo, qué cadenas hay
    y qué piezas tienen a cada lado.
    """

    def __init__(self):
        self.numero, self.xy, self.agua, self.cerrada, self.fija, self.usos = {}, [], [], [], [], []
        self.rios = {}  # río → cuándo va por él alguna frontera: [(año, km, desvío medio, entre qué dos pistas), …]
        self.de_celdas = set()  # las cerradas con una forma de Cliopatria dentro (ver suavizar())
        self.ovalos = 0

    def reservar(self, puntos=8_000_000, cadenas=200_000):
        self.b = {'xy': np.empty((puntos, 2), np.int32), 'agua': np.empty(puntos, np.uint8), 'fin': np.empty(cadenas, np.int64), 'izq': np.empty(cadenas, np.int16),
                  'der': np.empty(cadenas, np.int16), 'cerrada': np.empty(cadenas, np.uint8), 'huella': np.empty(cadenas, np.uint64)}

    def poner(self, clave, xy, agua, cerrada, fija):
        """El número de una cadena: el que ya tenía o, si es nueva, otro. fija: 1, exacta; 2, de un río; 0, de la rejilla."""
        k = self.numero.get(clave)
        if k is None:
            k = self.numero[clave] = len(self.numero)
            self.xy.append(np.array(xy, np.float64))
            self.agua.append(np.array(agua, np.uint8))
            self.cerrada.append(int(cerrada))
            self.fija.append(int(fija))
        return k

    def corte(self, numero, rejilla, mar, red=None, rios=None):
        """
        Las líneas de un corte del tiempo; cuántas hay y cuántas son nuevas.
        red: la de las líneas exactas de ese año (ver Red); rios: los ríos por
        los que va alguna (ver Rios). Las cadenas que pasan por una exacta o
        por un río, o acaban en ellos, se parten ahí.
        """
        b = self.b
        n = C.contornos(dir_(rejilla), dir_(mar), dir_(red.rejilla) if red else None, dir_(rios.marca) if rios else None, ANCHURA, ALTURA, dir_(b['xy']), dir_(b['agua']),
                        ctypes.c_int64(len(b['xy'])), dir_(b['fin']), dir_(b['izq']), dir_(b['der']), dir_(b['cerrada']), len(b['fin']))
        assert n >= 0, 'no caben las líneas'
        C.ordenar(dir_(b['xy']), dir_(b['agua']), dir_(b['fin']), n, dir_(b['izq']), dir_(b['der']), dir_(b['cerrada']), dir_(b['huella']))
        fin = b['fin'][:n]
        ini = np.r_[0, fin[:-1]]
        partir = np.bitwise_or.reduceat(b['agua'][:fin[-1]] & 6, ini) > 0
        for puntas in (b['xy'][ini], b['xy'][fin - 1]):
            for otra in (red, rios):
                if otra:
                    partir |= otra.esquinas(puntas, rejilla)

        def en_su_sitio(p):
            """A dónde va la punta de un trozo: a la línea exacta o al río que toca."""
            if red and red.esquinas(p[None], rejilla)[0]:
                return red.junto(p)
            return rios.punto(p)[2] if rios and rios.esquinas(p[None], rejilla)[0] else p.astype(np.float64)
        antes, usos, nuevas = len(self.numero), [], []
        for c, (huella, i, f, izq, der, cerrada) in enumerate(zip(*(x.tolist() for x in (b['huella'][:n], ini, fin, b['izq'][:n], b['der'][:n], b['cerrada'][:n])))):
            xy, agua = b['xy'][i:f], b['agua'][i:f]
            if not partir[c]:
                usos.append((self.poner(huella, xy, agua, cerrada, 0), izq, der))
                continue
            for trozo, suya, exacto, entera in tramos(xy, agua, cerrada, 2):
                if exacto:
                    continue  # lo que va por una línea exacta lo pone la red
                for linea, w, rio, sola in tramos(trozo, suya, entera, 4):
                    p, q = linea[0], linea[-1]
                    if rio:
                        linea = rios.linea(linea)
                        linea = np.vstack([en_su_sitio(p), linea, en_su_sitio(q)])
                        linea = linea[np.r_[True, (np.diff(linea, axis=0) != 0).any(axis=1)]]
                        w = np.zeros(len(linea), np.uint8)
                    elif not sola:
                        linea = linea.astype(np.float64)
                        linea[0], linea[-1] = en_su_sitio(p), en_su_sitio(q)
                    if len(linea) > 2 or (len(linea) == 2 and (linea[0] != linea[1]).any()):
                        nuevas.append((linea, w & 1, izq, der, sola, 2 if rio else 0))
        if red:
            nuevas += [(linea, np.zeros(len(linea), np.uint8), izq, der, False, 1) for linea, izq, der in red.lineas(nuevas, rejilla, mar)]
        for linea, w, izq, der, sola, tipo in nuevas:
            usos.append((self.poner((linea.tobytes(), w.tobytes(), tipo), linea, w, sola, tipo), izq, der))
        self.usos.append((numero, *np.array(usos, np.int32).T))
        return n, len(self.numero) - antes

    def juntar(self, otra):
        """Añade las de otro proceso (de otros cortes del tiempo)."""
        cual = np.array([self.poner(clave, otra.xy[k], otra.agua[k], otra.cerrada[k], otra.fija[k]) for clave, k in otra.numero.items()], np.int32)
        orden = np.empty(len(cual), np.int32)
        orden[list(otra.numero.values())] = cual
        self.usos += [(numero, orden[c], i, d) for numero, c, i, d in otra.usos]
        for nombre, veces in otra.rios.items():
            self.rios.setdefault(nombre, []).extend(veces)


    def buscar_celdas(self, piezas):
        """Qué contornos cerrados tienen dentro una forma de Cliopatria."""
        de_clio = np.zeros(max(p['pista'] for p in piezas) + 3, bool)  # por pista; los dos últimos, MAR y VACIO (-2 y -1)
        de_clio[[p['pista'] for p in piezas if p['fuente'] == 'clio']] = True
        cerrada = np.array(self.cerrada, bool)
        # Con lo de dentro a la izquierda, el área sale negativa: en la rejilla, la y crece hacia el sur.
        dentro_izq = np.array([c and float(np.sum(p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1])) < 0 for c, p in zip(cerrada, self.xy)])
        for _, cs, izq, der in self.usos:
            suyas = cerrada[cs] & de_clio[np.where(dentro_izq[cs], izq, der)]
            self.de_celdas.update(cs[suyas].tolist())


class Red:
    """
    Las líneas de las formas exactas (OHM) que se ven en un corte, tal como
    vienen. Las de la rejilla no pueden sustituirlas, así que: los trozos de
    cadena que van por una se cambian por ella; los demás acaban justo en ella;
    y cada tramo de ella, entre esos puntos, tiene a los lados lo que hay de
    verdad.
    """

    guardadas = {}

    def __init__(self, piezas, visibles, rejilla):
        self.rejilla = rejilla  # qué forma exacta hay en cada píxel
        self.extremos = {}
        suyas = [k for k in visibles if piezas[k]['exacta']]
        self.piezas = [piezas[k] for k in suyas]
        self.vasallos = {p['pista']: [piezas[v]['pista'] for v in visibles if p['nombre'][0] in piezas[v]['dentro_de']] for p in self.piezas}
        clave = tuple(suyas)
        if clave not in Red.guardadas:
            if len(Red.guardadas) > 3:
                Red.guardadas.clear()
            Red.guardadas[clave] = self.trazar()
        self.tramos, self.arbol = Red.guardadas[clave]
        self.formas = shapely.STRtree([p['poligono'] for p in self.piezas])

    def trazar(self):
        """Los contornos de todas, cada línea común una vez, en tramos entre cruces."""
        bordes, vecinos = set(), collections.defaultdict(list)
        for pieza in self.piezas:
            xy, fin = pieza['forma']
            puntos = [tuple(p) for p in (xy * FINO).astype(np.int64).tolist()]
            a = 0
            for b in fin.tolist():
                for p, q in zip(puntos[a:b - 1], puntos[a + 1:b]):
                    borde = (p, q) if p < q else (q, p)
                    if p != q and borde not in bordes:
                        bordes.add(borde)
                        vecinos[p].append(q)
                        vecinos[q].append(p)
                a = b
        hechos, tramos = set(), []

        def seguir(p, q):
            tramo = [p, q]
            hechos.add((p, q) if p < q else (q, p))
            while len(vecinos[q]) == 2 and q != tramo[0]:
                p, q = q, vecinos[q][0] if vecinos[q][0] != p else vecinos[q][1]
                hechos.add((p, q) if p < q else (q, p))
                tramo.append(q)
            tramos.append(np.array(tramo, np.float64) / FINO)
        for p in sorted(vecinos):
            if len(vecinos[p]) != 2:
                for q in vecinos[p]:
                    if ((p, q) if p < q else (q, p)) not in hechos:
                        seguir(p, q)
        for p, q in sorted(bordes):
            if (p, q) not in hechos:
                seguir(p, q)
        tramos = self.con_cruces(tramos)
        return tramos, shapely.STRtree([shapely.LineString(c) for c in tramos])

    @staticmethod
    def con_cruces(tramos):
        """
        Dos formas que no comparten sus líneas (Dinamarca y el ducado de
        Schleswig-Holstein-Gottorp en 1658) pueden cruzarse donde no hay ningún
        punto: ahí se parten las dos, para que cada tramo separe siempre lo mismo.
        Solo si se separan de verdad (más de 4 píxeles) a los dos lados del cruce:
        una misma frontera dibujada dos veces se cruza consigo misma muchas veces,
        y de esas dos líneas basta con una (ver cuadrar()).
        """
        lineas = np.array([shapely.LineString(c) for c in tramos])

        def se_separan(a, b, p):
            m = lineas[a].project(p)
            return all(max((lineas[b].distance(lineas[a].interpolate(m + lado * x)) for x in (5, 10, 20, 30) if 0 <= m + lado * x <= lineas[a].length), default=0) > 4 for lado in (-1, 1))
        en = collections.defaultdict(set)
        for a, b in zip(*(x.tolist() for x in shapely.STRtree(lineas).query(lineas, predicate='crosses'))):
            if a < b:
                for q in np.round(shapely.get_coordinates(shapely.intersection(lineas[a], lineas[b])) * FINO) / FINO:
                    p = shapely.Point(q)
                    if se_separan(a, b, p) and se_separan(b, a, p):
                        for k in (a, b):
                            en[k].add((lineas[k].project(p), tuple(q.tolist())))
        return [trozo for k, c in enumerate(tramos) for trozo in (Red.partir(c, en[k]) if k in en else [c])]

    @staticmethod
    def partir(c, puntos):
        """Una línea, partida en unos puntos de ella: (a qué distancia de su principio, cuál)."""
        medida = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
        trozos, i, actual = [], 0, [c[0]]
        for m, q in sorted(puntos):
            while i + 1 < len(c) and medida[i + 1] <= m:
                i += 1
                if not np.array_equal(actual[-1], c[i]):
                    actual.append(c[i])
            if not np.array_equal(actual[-1], q):
                actual.append(np.array(q))
            if len(actual) > 1:
                trozos.append(np.array(actual))
            actual = [np.array(q)]
        while i + 1 < len(c):
            i += 1
            if not np.array_equal(actual[-1], c[i]):
                actual.append(c[i])
        if len(actual) > 1:
            trozos.append(np.array(actual))
        return trozos

    def esquinas(self, xy, _=None):
        """En cuáles de esas esquinas de píxel se juntan formas exactas distintas (o una y ninguna)."""
        x, y = np.asarray(xy, np.int64).T
        q = np.zeros(len(x), bool)
        dentro = np.flatnonzero((x > 0) & (x < ANCHURA) & (y > 0) & (y < ALTURA))
        x, y = x[dentro], y[dentro]
        v = [self.rejilla[y - 1, x - 1], self.rejilla[y - 1, x], self.rejilla[y, x], self.rejilla[y, x - 1]]
        q[dentro] = (v[0] != v[1]) | (v[1] != v[2]) | (v[2] != v[3])
        return q

    def junto(self, p):
        """El punto de la línea exacta más cercano a una esquina, donde acaban las cadenas que llegan a ella."""
        clave = (int(p[0]), int(p[1]))
        if clave not in self.extremos:
            punto = shapely.Point(*clave)
            k = int(self.arbol.nearest(punto))
            linea = self.arbol.geometries[k]
            m = linea.project(punto)
            self.extremos[clave] = (k, m, np.round(np.array(linea.interpolate(m).coords[0]) * FINO) / FINO)
        return self.extremos[clave][2]

    def lineas(self, sueltas, rejilla, mar):
        """
        Las líneas exactas, partidas en los puntos a los que llega alguna cadena
        (sueltas: las que las tocan, ya en su sitio): (puntos, izquierda, derecha).
        """
        en = collections.defaultdict(list)
        for k, m, q in self.extremos.values():
            en[k].append((m, tuple(q)))
        trozos = [trozo for k, c in enumerate(self.tramos) for trozo in (self.partir(c, set(en[k])) if k in en else [c])]
        return self.cuadrar(sueltas, self.con_lados(self.por_vecinos(trozos, rejilla), rejilla, mar))

    def por_vecinos(self, trozos, rejilla, paso=1.5, seguidas=4):
        """
        Los trozos, partidos donde cambia lo que tienen a un lado sin que llegue
        ahí ninguna cadena: dos bolsas que se comunican por un paso más estrecho
        que un píxel no se tocan en la rejilla. Cuenta un cambio de verdad
        (`seguidas` muestras iguales a cada lado) entre lo que no es exacto: donde
        cambia la forma exacta de al lado ya acaba una línea.
        """
        exactas = {p['pista'] for p in self.piezas}
        lineas = np.array([shapely.LineString(c) for c in trozos])
        n = np.where(shapely.length(lineas) > 2 * seguidas * paso, shapely.length(lineas) // paso, 0).astype(np.int64)
        cual, k = np.repeat(np.arange(len(trozos)), n), np.concatenate([np.arange(x) for x in n]) + 0.5
        m = k * (shapely.length(lineas) / np.maximum(n, 1))[cual]
        medio, normal = self.medios(lineas[cual], m)
        lados = [self.quien(medio, signo * normal, rejilla) for signo in (1, -1)]
        salida, fin = [], np.cumsum(n)
        for i, c in enumerate(trozos):
            a, b = fin[i] - n[i], fin[i]
            en = set()
            for lado in lados if b > a else ():
                valor = [(v, x) for v, x in zip(lado[a:b].tolist(), m[a:b].tolist()) if v != MAR]
                tiradas = []  # [valor, primera medida, última, cuántas]
                for v, x in valor:
                    if tiradas and tiradas[-1][0] == v:
                        tiradas[-1][2:] = [x, tiradas[-1][3] + 1]
                    else:
                        tiradas.append([v, x, x, 1])
                largas = [t for t in tiradas if t[3] >= seguidas]
                for x, y in zip(largas, largas[1:]):
                    if x[0] != y[0] and x[0] not in exactas and y[0] not in exactas:
                        q = np.round(np.array(lineas[i].interpolate((x[2] + y[1]) / 2).coords[0]) * FINO) / FINO
                        en.add((float(lineas[i].project(shapely.Point(q))), tuple(q.tolist())))
            salida += self.partir(c, en) if en else [c]
        return salida

    @staticmethod
    def medios(lineas, m):
        """Los puntos de esas líneas a esas distancias de su principio, y hacia dónde queda su izquierda."""
        e = np.minimum(0.05, shapely.length(lineas) / 50)
        p, q = (shapely.get_coordinates(shapely.line_interpolate_point(lineas, x)) for x in (m - e, m + e))
        v = q - p
        v /= np.maximum(np.hypot(*v.T), 1e-12)[:, None]
        return (p + q) / 2, np.column_stack([v[:, 1], -v[:, 0]])  # la y crece hacia el sur: a la izquierda según se va, (dy, -dx)

    def con_lados(self, trozos, rejilla, mar):
        """Cada trozo de línea exacta con lo que tiene a cada lado; los que no separan nada no salen."""
        n, fracciones = len(trozos), np.array([0.1, 0.3, 0.5, 0.7, 0.9])
        lineas = np.array([shapely.LineString(c) for c in trozos])
        largo = shapely.length(lineas)
        m = (largo[:, None] * fracciones).ravel()
        medio, normal = self.medios(lineas[np.repeat(np.arange(n), len(fracciones))], m)
        lados = [self.quien(medio, signo * normal, rejilla).reshape(n, -1) for signo in (1, -1)]
        izq, der = (np.array([collections.Counter(f).most_common(1)[0][0] for f in lado.tolist()]) for lado in lados)
        # Por el mar, las líneas son las de la rejilla (no se ven: las tapa el agua).
        x, y = np.clip(np.floor(medio).astype(np.int64), 0, [ANCHURA - 1, ALTURA - 1]).T
        en_mar = (mar[y, x] > 0).reshape(n, -1).mean(axis=1) > 0.5
        usar = (izq != der) & ((izq >= 0) | (der >= 0)) & ~en_mar
        return [[c, int(izq[i]), int(der[i]), bool(usar[i])] for i, c in enumerate(trozos)]

    def cuadrar(self, sueltas, fijas):
        """
        En cada punto, de una pieza sale un número par de líneas. Donde no
        (un trozo exacto muy corto mal clasificado: una muesca de un píxel, una
        orilla), se quita o se pone el trozo que lo arregla.
        """
        cuenta = collections.Counter()

        def contar(c, izq, der, signo):
            for k in (izq, der):
                if k >= 0:
                    cuenta[k, tuple(c[0])] += signo
                    cuenta[k, tuple(c[-1])] += signo
        for c, _, izq, der, *_ in sueltas:
            contar(c, izq, der, 1)
        for c, izq, der, usar in fijas:
            if usar:
                contar(c, izq, der, 1)
        for f in sorted(fijas, key=lambda f: len(f[0])):
            c, izq, der, usar = f
            p, q = tuple(c[0]), tuple(c[-1])
            impar = lambda k: cuenta[k, p] % 2 and cuenta[k, q] % 2  # noqa: B023, E731
            if usar:
                suyas = [k for k in (izq, der) if k >= 0]
                if p != q and all(impar(k) for k in suyas):
                    contar(c, izq, der, -1)
                    f[3] = False
                    continue
                for i, k in ((1, izq), (2, der)):  # o solo un lado
                    if k >= 0 and len(suyas) == 2 and impar(k):
                        contar(c, *((k, -1) if i == 1 else (-1, k)), -1)
                        f[i] = VACIO
            elif p != q:
                faltan = [k for k in {k for (k, x), v in list(cuenta.items()) if x == p and v % 2} if impar(k)]
                if 0 < len(faltan) <= 2:
                    # A qué lado va cada una: la que contiene ese lado del trozo, si alguna; si no, cualquiera.
                    a, b = (faltan + [VACIO])[:2]
                    if b == izq or a == der:
                        a, b = b, a
                    f[1:] = [a, b, True]
                    contar(c, a, b, 1)
        # Lo que aún no casa: de un punto suelto a otro de la misma pieza, por los trozos exactos que haya entre los dos.
        vecinos = collections.defaultdict(list)
        for i, f in enumerate(fijas):
            vecinos[tuple(f[0][0])].append((tuple(f[0][-1]), i))
            vecinos[tuple(f[0][-1])].append((tuple(f[0][0]), i))
        largo = [float(np.hypot(*np.diff(f[0], axis=0).T).sum()) for f in fijas]
        sueltos = collections.defaultdict(set)
        for (k, p), v in cuenta.items():
            if v % 2 and p in vecinos:  # en los demás puntos se juntan también cadenas que no tocan ninguna exacta
                sueltos[k].add(p)
        rectas = collections.defaultdict(list)
        for k, puntos in sueltos.items():
            while puntos:
                p = min(puntos)
                puntos.discard(p)
                camino = self.camino(p, puntos, vecinos, largo, lambda i: k not in fijas[i][1:3] and (not fijas[i][3] or min(fijas[i][1:3]) < 0))  # noqa: B023
                if not camino:  # y si no hay ninguno, en línea recta, si están cerca
                    q = min(puntos, key=lambda q: math.dist(p, q), default=None)  # noqa: B023
                    if q is not None and math.dist(p, q) < 40:
                        puntos.discard(q)
                        rectas[min(p, q), max(p, q)].append(k)
                    continue
                q, por = camino
                puntos.discard(q)
                for i in por:
                    f = fijas[i]
                    if not f[3]:
                        f[1:] = [k, VACIO, True]
                    else:
                        f[1 if f[1] < 0 else 2] = k
        fijas += [[np.array(pq), *(suyas + [VACIO])[:2], True] for pq, suyas in rectas.items()]
        return [(c, izq, der) for c, izq, der, usar in fijas if usar and izq != der]

    @staticmethod
    def camino(p, metas, vecinos, largo, vale, maximo=80):
        """El camino más corto de p a una de las metas por los trozos que valen: (la meta, qué trozos), o None."""
        hechos, cola = set(), [(0.0, 0, p, ())]
        n = 0
        while cola:
            d, _, x, por = heapq.heappop(cola)
            if x in hechos:
                continue
            hechos.add(x)
            if x in metas:
                return x, por
            for y, i in vecinos[x]:
                if y not in hechos and i not in por and d + largo[i] < maximo and vale(i):
                    n += 1
                    heapq.heappush(cola, (d + largo[i], n, y, (*por, i)))
        return None

    def quien(self, puntos, normal, rejilla):
        """Qué hay justo al lado de esos puntos, hacia su normal: la forma exacta que los contiene (o su vasallo) o lo que dice la rejilla."""
        cerca = puntos + normal * 0.03
        i, j = self.formas.query(shapely.points(cerca), predicate='intersects')
        dentro = np.full(len(puntos), -1)
        for a, b in sorted(zip(i.tolist(), j.tolist()), key=lambda x: -self.piezas[x[1]]['tam']):
            dentro[a] = self.piezas[b]['pista']  # la menor, encima
        salida = dentro.copy()

        def pixel(d):
            x, y = np.floor((puntos + normal * d)).astype(np.int64).T
            x, y = np.clip(x, 0, ANCHURA - 1), np.clip(y, 0, ALTURA - 1)
            return rejilla[y, x], self.rejilla[y, x]
        # Dentro de una exacta con vasallos: ella o uno de ellos, lo que diga el píxel más cercano que sea suyo (en una tira
        # más estrecha que un píxel no lo es ninguno de los de al lado).
        for k, suyos in self.vasallos.items():
            for i in np.flatnonzero(dentro == k).tolist() if suyos else ():
                x, y = np.floor(puntos[i] + normal[i] * 1.5).astype(np.int64).tolist()
                x0, y0 = max(x - 4, 0), max(y - 4, 0)
                hoja = rejilla[y0:y + 5, x0:x + 5]
                filas, columnas = np.nonzero(np.isin(hoja, [k, *suyos]))
                if len(filas):
                    j = np.argmin((filas + y0 - y) ** 2 + (columnas + x0 - x) ** 2)
                    salida[i] = hoja[filas[j], columnas[j]]
        # Fuera de todas: el primer píxel que no sea de ninguna.
        falta = np.ones(len(puntos), bool)
        for d in (0.75, 1.5, 2.3, 3.2):
            r, e = pixel(d)
            ya = falta & (dentro < 0) & (e < 0)
            salida[ya] = r[ya]
            falta &= ~ya
        r, e = pixel(1.5)
        ya = falta & (dentro < 0)
        salida[ya] = np.where(e[ya] >= 0, e[ya], r[ya])
        return salida


def mezclar(x):
    """Un número de 64 bits que no se parece a x (para las huellas): splitmix64."""
    x = (x + np.uint64(0x9E3779B97F4A7C15)).astype(np.uint64)
    x = (x ^ (x >> np.uint64(30))) * np.uint64(0xBF58476D1CE4E5B9)
    x = (x ^ (x >> np.uint64(27))) * np.uint64(0x94D049BB133111EB)
    return x ^ (x >> np.uint64(31))


def ovalo(p, km):
    """
    Un contorno cerrado (en píxeles), como una elipse de su misma superficie, en
    su mismo sitio y con su misma orientación, no más de 1,6 veces más larga que
    ancha.
    """
    x, y = p[:-1, 0], p[:-1, 1]
    x1, y1 = p[1:, 0], p[1:, 1]
    cruz = x * y1 - x1 * y
    doble = cruz.sum()
    centro = np.array([((x + x1) * cruz).sum(), ((y + y1) * cruz).sum()]) / (3 * doble)
    dx, dy, dx1, dy1 = x - centro[0], y - centro[1], x1 - centro[0], y1 - centro[1]
    cruz = dx * dy1 - dx1 * dy
    xx, yy = ((dx * dx + dx * dx1 + dx1 * dx1) * cruz).sum(), ((dy * dy + dy * dy1 + dy1 * dy1) * cruz).sum()
    xy = ((dx * dy1 + 2 * dx * dy + 2 * dx1 * dy1 + dx1 * dy) * cruz).sum() / 2
    valores, ejes = np.linalg.eigh(np.array([[xx, xy], [xy, yy]]) / doble)
    largo = min(1.6, math.sqrt(max(valores[1], 1e-9) / max(valores[0], 1e-9)))  # el eje mayor es el segundo
    radio = math.sqrt(abs(doble) / 2 / math.pi)
    n = len(p) - 1
    angulo = np.arange(n) * 2 * math.pi / n
    puntos = centro + np.column_stack([np.cos(angulo) * radio / math.sqrt(largo), np.sin(angulo) * radio * math.sqrt(largo)]) @ ejes.T
    if (np.sum(puntos[:, 0] * np.roll(puntos[:, 1], -1) - np.roll(puntos[:, 0], -1) * puntos[:, 1]) > 0) != (doble > 0):
        puntos = puntos[::-1]  # en el sentido del contorno
    return np.vstack([puntos, puntos[:1]])


def suavizar(cadenas):
    """Los puntos de todas las cadenas, uno detrás de otro, sin escalones; dónde acaba cada una y qué bordes van por el agua."""
    xy, agua = np.ascontiguousarray(np.concatenate(cadenas.xy)), np.concatenate(cadenas.agua)
    fin = np.cumsum([len(c) for c in cadenas.xy]).astype(np.int64)
    cerrada = np.array(cadenas.cerrada, np.uint8)
    km = km_por_pixel(np.arange(ALTURA + 1))
    # Un contorno cerrado pequeño encogería con la media: se hace más estrecha.
    factor = np.ones(len(fin))
    for c in np.nonzero(cerrada)[0].tolist():
        p = cadenas.xy[c].astype(np.float64)
        radio = math.sqrt(abs(float(np.sum(p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1]))) / 2 / math.pi) * km[int(p[0, 1])]
        factor[c] = min(1.0, 0.35 * radio / SUAVE)
    fija = np.array(cadenas.fija, np.uint8)
    factor[fija > 0] = 0
    sal = np.empty((len(xy), 2))
    C.suavizar(dir_(xy), dir_(fin), len(fin), dir_(cerrada), dir_(SUAVE / km), dir_(factor), dir_(TOPE / km), ALTURA + 1, dir_(sal))
    # Un trozo suelto de unas pocas celdas de la rejilla de Cliopatria tiene la forma que dejan las celdas (casi siempre
    # una L), y no dice nada: solo que ahí había algo pequeño. Tierra adentro, se deja en un óvalo.
    for c in np.nonzero((cerrada > 0) & (fija == 0))[0].tolist():
        p = cadenas.xy[c].astype(np.float64)
        area = abs(float(np.sum(p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1]))) / 2 * km[int(p[0, 1])] ** 2
        if area < CELDAS and c in cadenas.de_celdas and not cadenas.agua[c].any():
            sal[fin[c] - len(p):fin[c]] = ovalo(p, km)
            cadenas.ovalos += 1
    oculto = np.empty(len(xy), np.uint8)
    C.tapar(dir_(agua), dir_(fin), len(fin), 6, 3, dir_(oculto))
    en = np.repeat(fija, np.diff(np.r_[0, fin]))
    oculto[en > 0] = agua[en > 0] & 1  # las exactas y las de los ríos ya vienen partidas
    return sal, fin, cerrada, oculto, fija


def topologia(cadenas):
    """
    Parte las cadenas donde empieza o acaba de coincidir con la de otro año, y
    guarda cada trozo («arco») una vez. Devuelve los arcos (en píxeles), cuáles
    van por el agua, de qué tipo son (1, exactos; 2, de un río; 0, los demás) y
    sus usos: (arco, corte, pieza a la izquierda, pieza a la derecha).
    """
    xy, fin, cerrada, oculto, fija = suavizar(cadenas)
    n = len(fin)
    ini = np.r_[0, fin[:-1]]
    de = np.repeat(np.arange(n), fin - ini)
    xy = np.round(xy * 64) / 64  # para que dos puntos que son el mismo lo sean del todo
    q = (xy * 64).astype(np.int64).astype(np.uint64)
    punto = mezclar(q[:, 0] * np.uint64(1 << 32) + q[:, 1])
    hay = np.ones(len(xy), bool)
    hay[fin - 1] = False  # del último punto de una cadena no sale ningún borde
    i = np.nonzero(hay)[0]
    borde = mezclar(np.minimum(punto[i], punto[i + 1])) + np.uint64(3) * mezclar(np.maximum(punto[i], punto[i + 1]))
    # La firma de un borde: en qué cadenas está. Donde cambia a lo largo de una cadena, se parte.
    azar = mezclar(np.arange(1, n + 1).astype(np.uint64))
    orden = np.argsort(borde, kind='stable')
    corte = np.r_[True, borde[orden][1:] != borde[orden][:-1]]
    firma_g = np.add.reduceat(azar[de[i][orden]], np.nonzero(corte)[0])
    firma = np.empty(len(i), np.uint64)
    firma[orden] = firma_g[np.cumsum(corte) - 1]
    firma += oculto[i].astype(np.uint64) * np.uint64(0x5851F42D4C957F2D)
    firma_p, borde_p = np.zeros(len(xy), np.uint64), np.zeros(len(xy), np.uint64)
    firma_p[i], borde_p[i] = firma, borde
    # Una cadena cerrada empieza en cualquier sitio: que empiece donde cambia la firma, si cambia.
    for c in np.nonzero(cerrada)[0].tolist():
        a, b = ini[c], fin[c] - 1
        f = firma_p[a:b]
        k = np.nonzero(f != np.roll(f, 1))[0]
        if len(k) and k[0]:
            for v in (xy, firma_p, borde_p, punto, oculto):
                v[a:b] = np.roll(v[a:b], -int(k[0]), axis=0)
                v[b] = v[a] if v is xy or v is punto else 0
    empieza = hay.copy()
    empieza[1:] &= (firma_p[1:] != firma_p[:-1]) | ~hay[:-1]
    e = np.nonzero(empieza)[0]                       # dónde empieza cada trozo…
    siguiente = np.r_[e[1:], len(xy)]
    f = np.minimum(siguiente, fin[de[e]] - 1)        # …y su último punto
    suma = np.r_[np.uint64(0), np.cumsum(borde_p, dtype=np.uint64)]
    clave = suma[f] - suma[e] + oculto[e].astype(np.uint64)
    _, primero, arco = np.unique(clave, return_index=True, return_inverse=True)
    al_reves = punto[e] != punto[e[primero]][arco]
    arcos = [(xy[e[k]:f[k] + 1]) for k in primero.tolist()]
    ocultos, tipos = oculto[e[primero]] > 0, fija[de[e[primero]]]
    # Los usos de cada trozo: los de su cadena.
    trozos_de = np.split(np.arange(len(e)), np.nonzero(np.diff(de[e]))[0] + 1)  # todas las cadenas tienen alguno, en orden
    cuantos = np.array([len(x) for x in trozos_de])
    desde = np.r_[0, np.cumsum(cuantos)[:-1]]
    usos = []
    for numero, cs, izq, der in cadenas.usos:
        m = cuantos[cs]
        t = np.repeat(desde[cs], m) + np.arange(m.sum()) - np.repeat(np.cumsum(m) - m, m)
        l, r = np.repeat(izq, m), np.repeat(der, m)
        v = al_reves[t]
        usos.append(np.column_stack([arco[t], np.full(len(t), numero), np.where(v, r, l), np.where(v, l, r)]).astype(np.int32))
    return arcos, ocultos, tipos, np.concatenate(usos)


def cortes_de(piezas, mares):
    """Los años en que cambia algo: empieza o acaba una pieza, o cambia la costa o un lago grande."""
    años = {x for p in piezas for x in (p['d'], p['h']) if x < HASTA}
    primero = min(años)
    años |= {x for f in mares.costas + mares.lagos for x in (f['properties'].get('desde'), f['properties'].get('hasta')) if x is not None and primero < x < HASTA}
    return sorted(años)


def calcular(piezas, tiempos, numeros, rios):
    """Las líneas de unos cortes del tiempo."""
    anios, cadenas = Anios(piezas), Cadenas()
    cadenas.reservar()
    firme = np.zeros(max(p['pista'] for p in piezas) + 3, bool)  # por pista; los dos últimos, MAR y VACIO (-2 y -1)
    firme[[p['pista'] for p in piezas if p['fuente'] != 'relleno']] = True
    por_rio = collections.defaultdict(list)
    for j in numeros:
        rejilla, mar, hechos = anios.en(tiempos[j])
        red = Red(piezas, [k for k, p in enumerate(piezas) if p['d'] <= tiempos[j] < p['h']], anios.exactas) if anios.exactas is not None else None
        de_rio = rios.pegar(rejilla, mar, anios.exactas, firme, anios.sueltas)
        for nombre, km, desvio, par in de_rio:
            por_rio[nombre].append((tiempos[j], km, desvio, par))
        n, nuevas = cadenas.corte(j, rejilla, mar, red, rios)
        rios.soltar()
        if (j - numeros[0]) % 10 == 0 or j == numeros[-1]:
            decir(f'{tiempos[j]:.2f}', hechos, 'bloques;', n, 'cadenas;', nuevas, 'nuevas; en total', len(cadenas.numero), '; por ríos', round(sum(x[1] for x in de_rio)), 'km')
    del cadenas.b
    cadenas.rios.update(por_rio)
    return cadenas


# ── Lo que se guarda ─────────────────────────────────────────────────────────

FINO_KM = {0: 0.3, 1: 0, 2: 0.12}  # cuánto se simplifica (km) una línea suavizada, una exacta y la de un río…
FINO_OCULTA = 3                    # …y una que va por el mar


def simplificar(arcos, ocultos, tipos):
    """Los arcos con menos puntos: cada uno, sin separarse más de lo que dice FINO_KM (los que van por el mar, FINO_OCULTA)."""
    km = np.where(ocultos, FINO_OCULTA, np.array([FINO_KM[t] for t in tipos.tolist()]))
    px = km / km_por_pixel(np.array([c[:, 1].mean() for c in arcos]))
    lineas = np.array([shapely.LineString(c) for c in arcos])
    menos = shapely.simplify(lineas, px, preserve_topology=False)
    salida = []
    for c, s, d in zip(arcos, menos, px.tolist()):
        q = shapely.get_coordinates(s) if d > 0 else c
        cerrado = (c[0] == c[-1]).all()
        while cerrado and len(q) < 5 and len(c) > 4 and d > 0.01:  # un anillo pequeño no se queda en una raya
            d /= 2
            q = shapely.get_coordinates(shapely.simplify(shapely.LineString(c), d, preserve_topology=False))
        salida.append(q if len(q) >= 2 else c)
    return salida


def poner_colores(piezas, usos):
    """Un color para los estados de OHM que no lo tienen por Cliopatria: distinto del de sus vecinos."""
    sin = {p['nombre'] for p in piezas if p['c'] is None}
    de_pista = {p['pista']: p for p in piezas}
    if not sin:
        return []
    vecinos, semillas = collections.defaultdict(set), {}
    for a, b in np.unique(np.sort(usos[(usos[:, 2] >= 0) & (usos[:, 3] >= 0)][:, 2:], axis=1), axis=0).tolist():
        p, q = de_pista[a], de_pista[b]
        if p['nombre'] != q['nombre'] and (p['nombre'] in sin or q['nombre'] in sin):
            vecinos[p['nombre']].add(q['nombre'])
            vecinos[q['nombre']].add(p['nombre'])
    for p in piezas:
        if p['c'] is not None and p['nombre'] in vecinos:
            semillas.setdefault(p['nombre'], p['c'])
    for n in sin:
        vecinos[n]  # noqa: B018
    colores = colorear(vecinos, {n: c for n, c in semillas.items() if n not in sin}, forzar=True)
    for p in piezas:
        if p['c'] is None:
            p['c'] = colores[p['nombre']]
    return sorted(n[1] for n in sin)


def comprobar(arcos, usos, cortes):
    """Que en cada corte todas las líneas de todas las piezas cierren: cuántas puntas sueltas hay."""
    punta = {}
    p, q = (np.array([punta.setdefault(tuple(c[i].tolist()), len(punta)) for c in arcos]) for i in (0, -1))
    sueltas = 0
    for lado in (2, 3):
        hay = usos[usos[:, lado] >= 0]
        clave = np.concatenate([np.column_stack([hay[:, 1], hay[:, lado], x[hay[:, 0]]]) for x in (p, q)])
        punta.setdefault('todas', []).append(clave)
    todas, cuantas = np.unique(np.concatenate(punta['todas']), axis=0, return_counts=True)
    sueltas = todas[cuantas % 2 == 1]
    return [(cortes[j], k, n) for j, k, n in sueltas.tolist()]


def tabla_de_nombres():
    """(la tabla, una función que da el número de un nombre y lo añade si no está)."""
    nombres, numero = [], {}

    def num(n):
        if n not in numero:
            numero[n] = len(nombres)
            nombres.append(list(n))
        return numero[n]
    return nombres, num


def leer_agrupaciones():
    indice = json.loads((TMP / 'clio-indice.json').read_text(encoding='utf-8'))
    return [[g[0], g[1], tuple(indice['nombres'][g[2]]), *g[3:]] for g in indice['agrupaciones']]


def quitar_motas(datos):
    """
    Los anillos de menos de MOTA km² en tierra: donde el contorno de una fuente
    casi se cierra sobre sí mismo o dos se cruzan, en la rejilla queda dentro de
    un estado un trozo de otro de unos pocos píxeles. No los de OpenHistoricalMap
    (son enclaves de verdad) ni los que son todo el territorio de alguien. Deja
    esas líneas sin usar en `datos` y devuelve cuántas son.
    """
    arcos, usos, pistas, ids = arcos_topojson(datos), datos['usos'], datos['pistas'], datos['piezas']['id']
    exacta = [any(ids[i].startswith('ohm-') for i in range(a, b)) for a, b in zip(pistas, pistas[1:])]
    de_pista = collections.defaultdict(list)  # pista → sus líneas, con los cortes en que se ven
    for a, u in enumerate(usos):
        for k in range(0, len(u), 4):
            for lado in u[k:k + 2]:
                de_pista[lado].append((a, u[k + 2], u[k + 2] + u[k + 3]))
    motas = []
    for a, u in enumerate(usos):
        c = arcos[a]
        if not u or tuple(c[0]) != tuple(c[-1]) or 0 in {u[i] for k in range(0, len(u), 4) for i in (k, k + 1)}:
            continue
        x, y = c[:, 0] * np.cos(np.radians(c[0, 1])), c[:, 1]
        if abs(np.dot(x[:-1], y[1:]) - np.dot(x[1:], y[:-1])) / 2 * 111.32 ** 2 >= MOTA:
            continue
        lados = {(u[k + j], corte) for k in range(0, len(u), 4) for j in (0, 1) if u[k + j] > 1 for corte in (u[k + 2], u[k + 2] + u[k + 3] - 1)}
        if any(exacta[q - 2] for q, _ in lados):
            continue
        if all(any(otra != a and desde <= corte < hasta for otra, desde, hasta in de_pista[q]) for q, corte in lados):
            motas.append(a)
    for a in motas:
        usos[a] = []
    return len(motas)


def solo_nombres(piezas, destino):
    """
    Los nombres, las ids, los colores y las clases de ahora en un cosidas.json ya
    hecho, sin coser otra vez. Cada fila se reconoce por su id y sus años o, si la id ha
    cambiado con el nombre, por sus años y por dónde va su nombre.
    """
    datos = json.loads(destino.read_text(encoding='utf-8'))
    filas = datos['piezas']
    por_id = {(p['id'], p['d'], p['h']): p for p in piezas}
    suyas = [por_id.pop((id_, d, h), None) for id_, d, h in zip(filas['id'], filas['d'], filas['h'])]
    por_sitio = {(p['d'], p['h'], *p['etiqueta'][:2]): p for p in por_id.values() if p['etiqueta']}
    suyas = [p or por_sitio.pop((d, h, *(e or [0, 0])[:2]), None) for p, d, h, e in zip(suyas, filas['d'], filas['h'], filas['etiquetas'])]
    if None in suyas or len(suyas) != len(piezas):
        sys.exit(f'Hay filas nuevas o que ya no están ({suyas.count(None)} sin encontrar, {len(piezas)} ahora y {len(suyas)} antes): hay que coser (sin --solo-nombres)')
    otras = [filas['id'][i] for i, p in enumerate(suyas) if filas['clases'][i] != str(p['clase'])]
    colores = ''.join(antes if p['c'] is None else str(p['c']) for p, antes in zip(suyas, filas['c']))  # sin color en la fuente: el que se le puso al coser
    de_color = [p['id'] for p, a, b in zip(suyas, filas['c'], colores) if a != b]
    nombres, num = tabla_de_nombres()
    agrupaciones = leer_agrupaciones()
    for g in agrupaciones:
        g[2] = num(tuple(g[2]))
    cambian = sum(tuple(datos['nombres'][n]) != p['nombre'] for n, p in zip(filas['n'], suyas))
    filas.update(id=[p['id'] for p in suyas], n=[num(p['nombre']) for p in suyas], c=colores, clases=''.join(str(p['clase']) for p in suyas), aMano=[i for i, p in enumerate(suyas) if p.get('a_mano')])
    datos.update(nombres=nombres, agrupaciones=agrupaciones)
    motas = quitar_motas(datos)
    destino.write_text(json.dumps(datos, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    fuentes = SALIDA / 'FUENTES-COSIDAS.md'
    fuentes.write_text(''.join(frase_clases(piezas) + '\n' if linea.startswith('- **Qué era cada cosa.**') else linea for linea in fuentes.read_text(encoding='utf-8').splitlines(True)), encoding='utf-8')
    decir(f'{cambian} filas con otro nombre, {len(de_color)} con otro color y {len(otras)} con otra clase', *otras[:20], f'; {motas} motas quitadas' if motas else '')
    if otras:
        decir('Donde una de esas se pisa con otra forma, cuál queda encima depende de la clase: eso solo cambia cosiendo otra vez')


def guardar(piezas, tiempos, cadenas, agrupaciones, destino):
    """base/fronteras/cosidas.json: ver docs/arquitectura.md."""
    arcos, ocultos, tipos, usos = topologia(cadenas)
    nuevos = poner_colores(piezas, usos)
    sueltas = comprobar(arcos, usos, tiempos)
    decir(len(arcos), 'líneas;', sum(map(len, arcos)), 'puntos;', len(usos), 'usos; puntas sueltas:', len(sueltas))
    suyas = sorted(piezas, key=lambda p: (p['pista'], p['d']))
    pistas = np.r_[0, np.cumsum(np.bincount([p['pista'] for p in piezas]))]
    u = usos[:, [0, 2, 3, 1]].astype(np.int64)
    u = u[np.lexsort(u.T[::-1])]
    sigue = np.r_[False, (u[1:, :3] == u[:-1, :3]).all(axis=1) & (u[1:, 3] == u[:-1, 3] + 1)]
    ini = np.flatnonzero(~sigue)
    fin = u[np.r_[ini[1:], len(u)] - 1, 3] + 1
    tramos_ = np.column_stack([u[ini, 1:3] + 2, u[ini, 3], fin - u[ini, 3]])  # izquierda, derecha (0, mar; 1, sin estado), primer corte y cuántos
    por_arco = np.split(tramos_, np.flatnonzero(np.diff(u[ini, 0])) + 1)
    menos = [a_grados(c) for c in simplificar(arcos, ocultos, tipos)]
    transform, arcs = cuantizar(menos)
    nombres, num = tabla_de_nombres()
    for g in agrupaciones:
        g[2] = num(tuple(g[2]))
    datos = {
        'desde': tiempos[0], 'hasta': HASTA, 'cortes': tiempos,
        'piezas': {'id': [p['id'] for p in suyas], 'd': [p['d'] for p in suyas], 'h': [p['h'] for p in suyas], 'n': [num(p['nombre']) for p in suyas],
                   'p': ''.join(str(p['p']) for p in suyas), 'c': ''.join(str(p['c']) for p in suyas), 'clases': ''.join(str(p['clase']) for p in suyas),
                   'etiquetas': [p['etiqueta'] for p in suyas], 'porTiempo': {str(i): p['por_tiempo'] for i, p in enumerate(suyas) if p['por_tiempo']},
                   'sinNombre': [i for i, p in enumerate(suyas) if p['sin_nombre']], 'unidas': [i for i, p in enumerate(suyas) if p.get('unida')],
                   'aMano': [i for i, p in enumerate(suyas) if p.get('a_mano')]},
        'pistas': pistas.tolist(), 'nombres': nombres, 'agrupaciones': agrupaciones,
        'transform': transform, 'arcs': arcs, 'usos': [x.ravel().tolist() for x in por_arco], 'ocultos': base64.b64encode(bitset(ocultos)).decode('ascii'),
        'rios': base64.b64encode(bitset(tipos == 2)).decode('ascii'),
    }
    motas = quitar_motas(datos)
    destino.write_text(json.dumps(datos, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    decir(f'{destino.name}: {destino.stat().st_size / 1e6:.1f} MB; {sum(len(a) for a in arcs)} puntos; {len(tramos_)} tramos; {len(pistas) - 1} pistas; {motas} motas quitadas; sin color antes: {len(nuevos)}')
    return {'lineas': len(arcs), 'sueltas': sueltas, 'colores_nuevos': nuevos}


def frase_clases(piezas):
    """El punto de FUENTES-COSIDAS.md sobre qué era cada cosa."""
    por_clase = collections.Counter(CLASES[clase] for _, clase in {(p['nombre'], p['clase']) for p in piezas})
    dudosas = sum(f['duda'] == 'si' for f in leer_csv('clases.csv'))
    return f"""- **Qué era cada cosa.** Las fuentes mezclan estados con pueblos y con culturas de la arqueología. `herramientas/clases.csv` dice qué era cada nombre, revisados uno a uno a mano y comparados con lo que dice Wikidata de cada uno: un estado ({por_clase['estado']}), una confederación o un imperio de las estepas ({por_clase['confederacion']}), una zona de influencia ({por_clase['influencia']}), un pueblo ({por_clase['pueblo']}), una cultura ({por_clase['cultura']}) o varias ciudades o reinos pequeños sin un gobierno común ({por_clase['ciudades']}). Los {dudosas} dudosos de todas las épocas llevan `duda = si` y el motivo. La app solo da línea y color a los estados; lo demás va con una trama que se apaga hacia el borde. Donde coinciden un estado y algo que no lo era, manda el estado."""


def escribir_fuentes(piezas, tiempos, cadenas, datos):
    """FUENTES-COSIDAS.md: de dónde sale cada cosa y qué se le ha hecho."""
    cuantas = collections.Counter(p['fuente'] for p in piezas)
    por_rio = sorted(((nombre, len({t for t, *_ in v}), max(km for _, km, *_ in v)) for nombre, v in cadenas.rios.items()), key=lambda x: -x[1])
    legible = {f['properties'].get('id'): f['properties'].get('nombre_es') for f in json.loads((RAIZ / 'base' / 'aguas' / 'rios.geojson').read_text(encoding='utf-8'))['features']}
    rios = ', '.join(legible[n] for n, _, _ in por_rio[:12] if legible.get(n))
    es = {p['nombre'][0]: p['nombre'][1] for p in piezas}
    pueblos = leer_csv('pueblos.csv')
    solo_ohm = sorted({f['es'] for f in leer_csv('ohm_antes_de_1800.csv') if not f['estado']})
    encima = '\n'.join(f"  - {es[f['estado']]}, dentro de {' o '.join(es[x] for x in f['dentro_de'].split('|'))}: {f['motivo'].rstrip('.')}." for f in leer_csv('encima_de_ohm.csv'))
    (SALIDA / 'FUENTES-COSIDAS.md').write_text(f"""# Fronteras del 3400 a. C. a 1800, cosidas

- Qué es: `cosidas.json`, las fronteras de todas las fuentes de esos años encajadas en un solo mosaico: {datos['lineas']} líneas, cada una con los años en que se ve (entre {len(tiempos)} fechas en que cambia algo) y con lo que hay a cada lado. Lo escribe `herramientas/coser_fronteras.py`.
- De dónde sale:
  - **Cliopatria** ({cuantas['clio']} piezas: sus filas, algunas partidas desde 1649 donde OpenHistoricalMap ocupa su sitio solo unos años): ver `FUENTES-CLIOPATRIA.md`.
  - **historical-basemaps** ({cuantas['relleno']} piezas), donde Cliopatria no tiene nada: ver `FUENTES.md`.
  - **OpenHistoricalMap** ({cuantas['ohm']} versiones de {len({p['nombre'] for p in piezas if p['fuente'] == 'ohm'})} estados), de 1649 a 1800 y solo en Europa: ver `FUENTES-OHM.md`.
  - **Los pueblos de la Antigüedad** ({len(pueblos)}: galos, britanos, íberos, ilirios, germanos, sármatas, bereberes, árabes…), de `herramientas/pueblos.csv`. {sum(bool(f['pleiades']) for f in pueblos)} están donde los sitúa [Pleiades](https://pleiades.stoa.org) (CC BY 3.0), que toma su situación del Barrington Atlas; los demás, puestos a mano a partir de lo que se sabe de ellos (la columna `pleiades`, vacía). Sus años y sus kilómetros son también aproximados y puestos a mano.
- Licencia: como `cosidas.json` es obra derivada de historical-basemaps, se distribuye con la **GPL-3.0** (ver `LICENSE.txt`), y hay que citar también a Cliopatria (CC BY 4.0, ver `LICENSE-CLIOPATRIA.txt`) y a Pleiades (CC BY 3.0). OpenHistoricalMap es de dominio público.

## Qué se ha hecho

- **Coser.** En las fuentes, muchos contornos no casan: entre dos vecinos hay un hueco o se pisan. Cada año en que cambia algo se pintan todas las formas, de mayor a menor, en una rejilla de Mercator de {PX} píxeles por grado (2,8 km en el ecuador, 1,8 a 50° de latitud), y se reparte lo que queda entre ellas: la tierra sin estado de menos de {ANCHO} km de ancho entre dos estados, o entre uno y el mar, pasa al más cercano (si está a menos de {CERCA} km), y también las bolsas de menos de {CHICO // 1000} 000 km² que tocan a alguno. Los trozos sueltos de menos de {RESTO} km² que quedan donde se cruzan dos contornos pasan a lo que tengan al lado, salvo los que ya venían sueltos (una ciudad, una isla). Y al final se quitan los anillos de menos de {MOTA} km² que quedan en tierra (unos pocos píxeles, donde un contorno casi se cierra sobre sí mismo), menos los de OpenHistoricalMap, que son enclaves de verdad. Las líneas se trazan después en la rejilla, así que entre dos vecinos hay siempre una sola y todas cierran. Los huecos más grandes se quedan: ahí ninguna fuente tiene un estado.
{frase_clases(piezas)}
- **Un territorio para cada pueblo antiguo** (`herramientas/importar_pueblos.py`). De un pueblo se sabe más o menos dónde vivía, no hasta dónde llegaba. A cada uno se le da la tierra que le queda más cerca que a sus vecinos de la misma época, contando la distancia en proporción a su tamaño, y sin saltar brazos de mar. Ese borde no es un dato: por eso no se dibuja, y cuando un estado ocupa casi todo el territorio, lo que asoma (trozos de menos del {RESTO_PUEBLO[0]:.0%} de él) se quita. Sustituyen a lo que historical-basemaps tiene ahí (`herramientas/fronteras_fechas.csv`, con los motivos): a veces, culturas de otra época o de otro sitio.
- **Años sueltos sin nadie.** Las fuentes van por fechas sueltas, y entre una y la siguiente dejan a veces un territorio vacío: un estado acaba en el 850 y el que viene empieza en el 851. Si son como mucho {CALLADO[0]} años y después es de alguien, sigue siendo del que lo tenía hasta que llega el siguiente ({sum(bool(p.get('callada')) for p in piezas)} veces; las ids de esas filas acaban en `-sigue`). Los huecos más largos, o los que se sabe de quién eran, se han mirado uno por uno (`herramientas/cliopatria_copias.csv`), y los demás se quedan.
- **Costa.** La de Natural Earth, con los cambios de cada época (`../aguas/FUENTES.md`): cada estado llega justo hasta el mar.
- **Suavizar.** Las formas de Cliopatria salen de imágenes con píxeles de unos 8 km, y sus líneas van a escalones. Cada línea se suaviza con una media de Gauss de {SUAVE} km; ningún punto se mueve más de {str(TOPE).replace('.', ',')} km, menos de lo que mide uno de esos píxeles. Los sitios donde se juntan tres estados no se mueven. Las de OpenHistoricalMap no se suavizan nunca.
- **Territorios de unas pocas celdas.** Un trozo suelto de Cliopatria de menos de {CELDAS} km² son dos, tres o cuatro celdas de su rejilla (de 6 × 7 km), casi siempre en forma de L: dice que ahí había algo pequeño, no qué forma tenía. Tierra adentro, se deja en un óvalo de la misma superficie y en el mismo sitio ({cadenas.ovalos} líneas). Pasa sobre todo en el Sacro Imperio.
- **Austria Anterior.** Los territorios sueltos de los Habsburgo en Suabia, de 1305 a 1799, son en Cliopatria trozos de tres celdas. Se han comparado con la situación de 33 de sus ciudades: 11 de los 13 caen en una posesión de verdad o a menos de 10 km. Se han quitado los que no corresponden a ninguna y se han puesto con la forma de OpenHistoricalMap (relación 2830626, CC0) los que ahí están bien: la Baja Hohenberg (Rottenburg y Horb), Oberndorf con Schramberg y Villingen. Está en `herramientas/cliopatria_partes.csv`.
- **Ríos.** Una frontera que va a menos de {RIO_CERCA} km de un río de la capa base durante al menos {RIO_LARGO} km (y de media, con su signo, a menos de {RIO_DESVIO[0]}) pasa a ir por él; y entre dos tramos así, también donde se aparta hasta {RIO_HUECO[0]} km, si en una orilla sigue el mismo estado. No, si en las dos orillas acaba habiendo lo mismo: entonces el estado ocupa una franja a lo largo del río, como en el valle del Nilo. La app dibuja esas líneas encima del río, y el color del estado llega hasta él aunque en la otra orilla no haya ninguno. Pasa en {len(por_rio)} ríos; en los que más años, {rios}.
- **OpenHistoricalMap en Europa, de 1649 a 1800.** Sus líneas son exactas y van tal cual; lo que se adapta a ellas es lo que tienen al lado. Está en `herramientas/ohm_antes_de_1800.csv`, con los motivos. Fuera de Europa no se usa antes de 1800, porque ahí tiene estados con uno o dos siglos de adelanto (el reino de Imerina en todo Madagascar en 1650, territorios británicos en el Ártico) y otros con fronteras que nadie controlaba (un virreinato del Perú de 14 millones de km²). Los miembros del Sacro Imperio siguen siendo los de Cliopatria. Los estados que también están en Cliopatria llevan su nombre y su color; solo de OpenHistoricalMap son: {', '.join(solo_ohm)}.
- **Encima de OpenHistoricalMap**, con la forma de Cliopatria (`herramientas/encima_de_ohm.csv`), los que ahí no están separados:
{encima}
- **Menos puntos.** Las líneas suavizadas se simplifican a unos {round(FINO_KM[0] * 1000)} m; las de los ríos, a unos {round(FINO_KM[2] * 1000)}; las de OpenHistoricalMap se quedan como vienen (unos 500 m). Las coordenadas van a unos 40 m.

## Lo que no arregla

Coser no añade información: un estado que falta en las fuentes sigue faltando, y una frontera mal puesta sigue en su sitio (menos esos pocos km). Las de antes de 1500 son aproximadas en todas las fuentes, y la app las dibuja difuminadas.
""", encoding='utf-8')


def parte(piezas, tiempos, numeros, rios, destino):
    """Lo que hace cada proceso: unos cortes seguidos, a un archivo."""
    destino.write_bytes(pickle.dumps(calcular(piezas, tiempos, numeros, rios), 4))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--procesos', type=int, default=2, help='cuántos a la vez (cada uno usa unos 2 GB de memoria)')
    parser.add_argument('--solo-nombres', action='store_true', help='no coser: poner en cosidas.json los nombres, los colores y las clases de ahora (después de repetir los importadores), si las formas son las mismas')
    args = parser.parse_args()
    faltan = [a for a in ('clio.topo.json', 'clio-indice.json', 'rellenos.topo.json', 'rellenos-indice.json', 'ohm-antes.pkl', 'pueblos.pkl') if not (TMP / a).exists()]
    if faltan:
        sys.exit(f'Faltan en tmp/: {", ".join(faltan)}. Los dejan importar_cliopatria.py, importar_pueblos.py, importar_fronteras.py e importar_ohm.py --antes')
    piezas = leer_piezas()
    if args.solo_nombres:
        return solo_nombres(piezas, SALIDA / 'cosidas.json')
    tiempos = cortes_de(piezas, Mares())
    decir(len(piezas), 'piezas;', len(tiempos), 'fechas en que cambia algo')
    rios = Rios()
    decir(len(rios.lineas), 'ríos')

    # Los cortes, repartidos en partes seguidas (cada corte cuesta unos 4 s, haya muchos estados o pocos).
    limites = [len(tiempos) * i // args.procesos for i in range(args.procesos + 1)]
    contexto = multiprocessing.get_context('fork')  # las piezas y los ríos se comparten sin copiarlos
    archivos = [TMP / f'cosidas-parte-{i}.pkl' for i in range(args.procesos)]
    procesos = [contexto.Process(target=parte, args=(piezas, tiempos, range(a, b), rios, archivo)) for a, b, archivo in zip(limites, limites[1:], archivos)]
    for p in procesos:
        p.start()
    for p in procesos:
        p.join()
    if any(p.exitcode for p in procesos):
        sys.exit('Uno de los procesos ha fallado (¿falta memoria? Prueba con --procesos 1)')
    cadenas = pickle.loads(archivos[0].read_bytes())
    for archivo in archivos[1:]:
        cadenas.juntar(pickle.loads(archivo.read_bytes()))
    cadenas.buscar_celdas(piezas)

    datos = guardar(piezas, tiempos, cadenas, leer_agrupaciones(), SALIDA / 'cosidas.json')
    escribir_fuentes(piezas, tiempos, cadenas, datos)
    if datos['sueltas']:
        sys.exit(f'¡Ojo! Hay líneas que no cierran: {datos["sueltas"][:10]} (lo calculado sigue en tmp/cosidas-parte-*.pkl)')
    for archivo in archivos:
        archivo.unlink()


if __name__ == '__main__':
    main()
