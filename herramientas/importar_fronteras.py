"""Importa las fronteras históricas de historical-basemaps a base/fronteras/.

Uso:
    python3 herramientas/importar_ohm.py CARPETA_OHM        (antes: ver esos scripts)
    python3 herramientas/importar_cliopatria.py
    python3 herramientas/importar_fronteras.py [--fuente CARPETA]
    python3 herramientas/coser_fronteras.py                 (después)

historical-basemaps (https://github.com/aourednik/historical-basemaps, de
André Ourednik, licencia GPL-3.0) trae 59 mapas del mundo, del 123000 a. C. a
2012. Desde el 3400 a. C. la app usa como fuente principal Cliopatria
(importar_cliopatria.py) y desde 1800 OpenHistoricalMap (importar_ohm.py), las
dos mucho más finas en el tiempo; de historical-basemaps toma lo de antes y lo
que esas dos no tienen. Este script:

- limpia los nombres (quita «?» y vacíos), descarta los lagos dibujados como
  estados y, en el mapa de 1492, las reservas y comunidades actuales;
- traduce los nombres con herramientas/fronteras_nombres.csv (los que no
  están ahí se quedan como vienen: casi siempre nombres propios de pueblos);
- da a cada forma una id («1500-castilla», «2000ac-egipto») para poder
  corregirla u ocultarla desde base/propio/fronteras.geojson;
- corrige a mano los errores claros (herramientas/fronteras_correcciones.csv)
  y, en el mapa del 123000 a. C., que se ve hasta el 10 000 a. C., hace llegar
  a Homo sapiens a cada región en su época (herramientas/fronteras_poblamiento.csv);
- tapa los huecos pequeños y vacíos dentro de un estado (casi siempre lagos
  más grandes que los del mapa) y rellena la tierra que queda sin estado
  porque las costas de historical-basemaps son más toscas que las del mapa:
  una bolsa pequeña que solo toca un estado pasa a él, y cada trozo de tierra
  a menos de 20 km de la costa y a menos de 30 km de un estado, al estado más
  cercano (las islas que no tocan ningún estado se quedan sin color);
- cierra las rendijas entre vecinos: muchas fronteras están dibujadas dos
  veces, una por cada lado, y no casan; los solapes pasan al menor y los
  huecos de menos de unos 30 km de ancho entre dos o más estados se reparten
  entre ellos, para que compartan una sola frontera;
- junta los mapas en un solo TopoJSON: cada frontera y cada costa se guarda
  una vez aunque aparezca en muchos mapas. Antes junta los vértices casi
  iguales: en el original, una misma frontera viene a veces con más decimales
  en un lado que en el otro, y sin juntarlos serían dos líneas distintas;
- se queda con los mapas anteriores a Cliopatria y, desde ahí, calcula los
  «rellenos»: año a año, lo que historical-basemaps tiene como estado y
  Cliopatria (o, desde 1800, OHM) no cubre. Los de antes de 1800 los encaja
  después coser_fronteras.py con Cliopatria (los deja en
  tmp/rellenos.topo.json y tmp/rellenos-indice.json); los de 1800 en adelante
  van a base/fronteras/rellenos.topo.json.
  Antes de 1800, un estado de historical-basemaps que Cliopatria ya ocupa en
  buena parte no rellena nada: sería un resto de otra época (un trozo de
  «Asiria» en el 580 a. C.). Y lo que sobra de un estado que la fuente
  principal ya tiene al lado, con otra extensión (el Egipto ancho de
  historical-basemaps junto al Egipto del valle del Nilo de Cliopatria), no se
  dibuja como otro estado: según herramientas/rellenos_mismo_estado.csv, se
  quita (manda la fuente principal) o, donde a ella le falta ese territorio,
  se queda con su nombre y su color;
- elige un color por estado (el mismo en todas las épocas y distinto del de
  sus vecinos; los de la importación anterior se conservan, salvo con
  --colores-nuevos) y un
  punto para su nombre en cada mapa, y marca qué líneas son costa (para la
  app, las demás fronteras con un solo estado son bordes contra tierra sin
  estado).

Escribe base/fronteras/fronteras.topo.json, rellenos.topo.json, indice.json y
la licencia, y en tmp/ los rellenos de antes de 1800. Necesita Node (usa mapshaper con npx), shapely 2 y, sin
--fuente, git; y tmp/ohm-formas.pkl y tmp/clio-formas.pkl, que dejan
importar_ohm.py e importar_cliopatria.py.
"""

import argparse
import base64
import collections
import csv
import json
import math
import pickle
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

import numpy as np
import shapely
import shapely.affinity
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, mapping, shape
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fronteras_comun import (Rejilla, arcos_topojson, bitset, buffer_km, clase_de, colorear, densificar, es_relleno, fisica, km2, largos_km, leer_clases,  # noqa: E402
                             partir_arcos, partir_topologia, piezas_cosidas, punto_para_nombre, rangos)
import tierra_emergida  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'fronteras'
TMP = RAIZ / 'tmp'
REPOSITORIO = 'https://github.com/aourednik/historical-basemaps.git'
HASTA_ANIO = 2026            # último año con rellenos
FRANJA = 30                  # una franja de costa sin estado se rellena hasta 30 km del estado…
BANDA_COSTA = 20             # …si está a menos de 20 km de la costa
MIN_RELLENO = 3              # un relleno tiene que tener al menos 3 celdas de la rejilla (~2000 km²)…
MIN_ANCHO_RELLENO = 8        # …y medir de ancho, de media, al menos 8 km (si no, es una tira entre dos fronteras);
MIN_ANCHO_PEQUENO = 12       # uno pequeño (de 1 o 2 celdas, como la república de Cracovia), al menos 12 km
MAX_HUECO = 5000             # los huecos vacíos de un estado de menos de estos km² se tapan
ANCHO_RENDIJA = 30          # km: un hueco sin estado más estrecho que esto entre dos o más estados se reparte entre ellos
MAX_CUBIERTO = 0.3          # antes de 1800, un estado de hb con más de esta parte ocupada por Cliopatria no rellena nada…
MAX_CUBIERTO_PUEBLO = 0.7   # …y un pueblo o una cultura, con más de esta: siguen viviendo donde no hay ningún estado
FIN_CLIOPATRIA = 1800       # desde aquí, los rellenos son respecto a OHM (que no tiene esa regla)
TOL_MISMO = 0.05            # grados (~5 km): una parte de un relleno a esta distancia de un estado principal lo toca
SIN_NOMBRE = {'', '?'}
# Mapas que en una región se dejan de lado y siguen con lo de otro: (el mapa, el que sigue, la región). El de 1492 tiene
# en América cientos de pueblos, uno por uno, y el de 1530 en Norteamérica también; el de 1500, entre los dos, solo
# «cazadores-recolectores del este» y parecidos. En los Andes, los del 1000 al 1200 siguen poniendo a los huari y a
# Tiahuanaco, que ya habían caído. Y los de 1715 a 1800 se olvidan del reino de Benín, que siguió hasta 1897.
SIGUE = [(1500, 1492, (-180, -60, -25, 84)), *((a, 1279, (-82, -27, -62, -2)) for a in (1000, 1100, 1200)), *((a, 1700, (4.6, 4.2, 7.2, 7.8)) for a in (1715, 1783, 1800))]
MAX_SALTO = 700              # años: un pueblo que falta en unos mapas entre dos en los que está sigue ahí, si son menos que estos…
MIN_SALTO = 5000, 40         # …y donde no hay nadie, si queda libre al menos esto (km², y km de ancho medio)
# Pueblos que esos mapas dejan de dibujar sin que les pase nada (desde el de 1530, en África, Arabia y Siberia solo traen
# estados, y a los árabes, los malayos, los papúes y los nómadas del Sáhara los olvidan siglos enteros): siguen, aunque
# falten más de MAX_SALTO años, y hasta 1800, también solo donde no hay nadie. Tampoco se quitan (MAX_CUBIERTO_PUEBLO).
SIGUEN = ('Arabs', 'Bantu peoples', 'Khoisan', 'Malays', 'Papuans', 'Saharan pastoral nomads', 'Siberians')
POBLAMIENTO_MAPA = -123000   # el mapa al que se aplica fronteras_poblamiento.csv
SAPIENS = 'Homo sapiens'
# Lagos dibujados como si fueran estados: los dibuja ya la capa de lagos.
ES_LAGO = re.compile(r'^Lake |Nuur$')
# En 1492, historical-basemaps incluye reservas y comunidades actuales (de Native Land):
# «Cherokee (Oklahoma)», «… Reservation», «… First Nation», los métis… Son posteriores.
MODERNO_EN_1492 = re.compile(r'\(Oklahoma\)|Reservation|Rancheria|First Nation|Settlement|M[ée]tis|'
                             r'Confederated Tribes|Indian Community|Treaty Group|Tribe of|Tribes of', re.IGNORECASE)


def leer_traducciones():
    with open(Path(__file__).with_name('fronteras_nombres.csv'), encoding='utf-8') as f:
        return {fila['en']: (fila['es'], fila['de']) for fila in csv.DictReader(f)}


def leer_correcciones():
    """
    Las correcciones a mano de herramientas/fronteras_correcciones.csv, solo
    donde el error de historical-basemaps es claro (anacronismos, erratas):
    id → {'nombre': nombre en inglés que se usa en su lugar, '-' para no usar
    la forma o vacío para dejarlo; 'desde' y 'hasta': años astronómicos en que
    se ve, si son más cortos que los de su mapa; 'motivo'}. Van en FUENTES.md.
    """
    with open(Path(__file__).with_name('fronteras_correcciones.csv'), encoding='utf-8') as f:
        return {fila['id']: {'nombre': fila['nombre'].strip(), 'desde': int(fila['desde']) if fila['desde'].strip() else None,
                             'hasta': int(fila['hasta']) if fila['hasta'].strip() else None, 'motivo': fila['motivo']}
                for fila in csv.DictReader(f)}


def leer_fechas():
    """
    Entre qué años vale un nombre de historical-basemaps, en todos sus mapas
    (herramientas/fronteras_fechas.csv): nombre → [{'nuevo': el que se usa en
    su lugar, '-' para no usarlo nunca o vacío para dejarlo; 'desde' y
    'hasta': años astronómicos, sin límite si no hay; 'motivo'}, …]. Fuera de
    esos años, la forma no se dibuja: esos mapas están a uno o varios siglos
    unos de otros, y cada uno se ve hasta el siguiente. En el archivo, los
    años son los de la historia (negativos, a. C.).
    """
    reglas = collections.defaultdict(list)
    anio = lambda texto: astronomico(int(texto)) if texto.strip() else None  # noqa: E731
    with open(Path(__file__).with_name('fronteras_fechas.csv'), encoding='utf-8') as f:
        for fila in csv.DictReader(f):
            reglas[fila['nombre']].append({'nuevo': fila['nuevo'].strip(), 'desde': anio(fila['desde']), 'hasta': anio(fila['hasta']), 'motivo': fila['motivo']})
    return dict(reglas)


def aplicar_fechas(formas, inicio, fin, reglas, numero_de, nombres, traducciones, etiqueta):
    """
    Las formas de un mapa (que se ve de `inicio` a `fin`) después de aplicar
    fronteras_fechas.csv: una forma con varias reglas se reparte en varias, una
    por cada tramo de años; la que cambia de nombre cambia también de id.
    """
    salida, usadas = [], {f['id'] for f in formas}
    for f in formas:
        suyas = reglas.get(nombres[f['n']][0]) if f['n'] >= 0 else None
        if not suyas:
            salida.append(f)
            continue
        for regla in suyas:
            d, h = max(f.get('d', inicio), -math.inf if regla['desde'] is None else regla['desde']), min(f.get('h', fin), math.inf if regla['hasta'] is None else regla['hasta'])
            if regla['nuevo'] == '-' or d >= h:
                continue
            nueva = dict(f)
            if d > inicio:
                nueva['d'] = d
            if h < fin:
                nueva['h'] = h
            if regla['nuevo']:
                nueva['n'] = numero_de(regla['nuevo'])
                nueva['clave'] = traducciones.get(regla['nuevo'], (regla['nuevo'],) * 2)[0]
                base = id_ = f'{etiqueta}-{slug(nombres[nueva["n"]][1])}'
                veces = 1
                while id_ in usadas:
                    veces += 1
                    id_ = f'{base}-{veces}'
                usadas.add(id_)
                nueva['id'] = id_
            salida.append(nueva)
    return salida


def leer_mismos():
    """
    Las parejas revisadas de herramientas/rellenos_mismo_estado.csv: un estado
    de historical-basemaps y uno de la fuente principal (Cliopatria u OHM),
    por sus nombres en inglés, que son el mismo estado con distinta
    extensión. (nombre hb, nombre principal) → 'quitar' (lo que sobra junto a
    él no se dibuja: manda la fuente principal) o 'unir' (se queda, con el
    nombre y el color del estado principal: a la fuente principal le falta ese
    territorio). Las filas con 'no' son parejas revisadas que no son el mismo
    estado (los escitas y los indoescitas).
    """
    ruta = Path(__file__).with_name('rellenos_mismo_estado.csv')
    if not ruta.exists():
        return {}
    with open(ruta, encoding='utf-8') as f:
        return {(fila['historical_basemaps'], fila['principal']): fila['accion']
                for fila in csv.DictReader(f) if fila['accion'] in ('quitar', 'unir')}


def colores_anteriores(claves):
    """
    {clave de color: color} de la importación anterior (base/fronteras), para
    sembrar colorear() (forzados: se conservan tal cual). Sin esto, cualquier
    cambio en los rellenos podía cambiar los colores de cientos de estados (el
    reparto depende del orden y de los vecinos), y con ellos los de Cliopatria y
    OHM, que los toman de aquí. Las piezas unidas a un estado principal
    (propiedad «mismo») llevan su color, no el suyo: no cuentan.
    """
    semillas = {}
    for archivo in ('fronteras.topo.json', 'rellenos.topo.json'):
        ruta = SALIDA / archivo
        if not ruta.exists():
            continue
        for objeto in json.loads(ruta.read_text(encoding='utf-8'))['objects'].values():
            for g in objeto['geometries']:
                props = g.get('properties') or {}
                clave = claves.get(g.get('id'))
                if clave and 'c' in props and 'mismo' not in props:
                    semillas.setdefault(clave, props['c'])
    for p in piezas_cosidas():  # los rellenos de antes de 1800
        if es_relleno(p['id']) and not p['unida'] and claves.get(p['id']):
            semillas.setdefault(claves[p['id']], p['color'])
    return semillas


def leer_poblamiento():
    """
    herramientas/fronteras_poblamiento.csv: dónde y cuándo llega Homo sapiens
    en el mapa del 123 000 a. C. (que se ve hasta el del 10 000 a. C.). Filas
    en orden; para cada parte de una forma sin nombre vale la primera cuya
    caja contiene su punto interior, y para una forma con nombre, la que la
    nombra en `ids`. `llegada`: año astronómico, None si ya estaba al empezar
    el mapa, o '-' si no llega antes del mapa siguiente.
    """
    filas = []
    with open(Path(__file__).with_name('fronteras_poblamiento.csv'), encoding='utf-8') as f:
        for fila in csv.DictReader(f):
            llegada = fila['llegada'].strip()
            filas.append({
                'zona': fila['zona'].strip(),
                'cajas': [tuple(float(x) for x in caja.split()) for caja in fila['cajas'].split(';') if caja.strip()],
                'ids': fila['ids'].split(),
                'llegada': None if not llegada else '-' if llegada == '-' else int(llegada),
                'motivo': fila['motivo'],
            })
    return filas


def poblar(formas, filas, numero_de, clave, prefijo):
    """
    Homo sapiens en el mapa del 123 000 a. C. (ver leer_poblamiento), antes de
    arreglar las costas y las rendijas del mapa: las partes de las formas sin
    nombre que caen en una zona con llegada se juntan en una forma por zona
    («123000ac-homo-sapiens-japon»), que ya se trata como Homo sapiens (así se
    le rellena la costa y se extiende por la tierra que estaba al aire) pero
    que hasta la llegada no tendrá nombre; las formas con nombre de `ids` (los
    neandertales, Homo erectus) serán Homo sapiens desde la llegada. Después
    de arreglarlo todo, separar_poblamiento() parte esas formas en sus tramos
    de años, con la misma forma. Cambia `formas` y devuelve, por zona, cuántas
    formas de antes han tocado.
    """
    n = numero_de(SAPIENS)
    por_zona = {r['zona']: r for r in filas}
    tocadas = collections.Counter()
    partes_de = collections.defaultdict(list)  # zona → partes de formas sin nombre
    modelo = {}                                # zona → una forma de la que se copia el resto (precisión…)
    quedan = []

    def fila_de(punto):
        for fila in filas:
            if any(oeste <= punto.x <= este and sur <= punto.y <= norte for oeste, sur, este, norte in fila['cajas']):
                return fila
        return None

    for f in formas:
        if f['n'] >= 0:
            fila = next((r for r in filas if f['id'].removeprefix(f'{prefijo}-') in r['ids']), None)
            if fila and isinstance(fila['llegada'], int):
                # Se arregla con su nombre en todos sus años; luego, Homo sapiens desde la llegada.
                f['poblamiento'] = {'zona': fila['zona'], 'llegada': fila['llegada'], 'hasta': f.pop('h', None)}
                tocadas[fila['zona']] += 1
            quedan.append(f)
            continue
        # Sin nombre: cada parte, a su zona; las que no tienen llegada se quedan en la forma de siempre.
        resto = []
        partes = list(getattr(f['geo'], 'geoms', [f['geo']]))
        for parte in partes:
            fila = fila_de(parte.representative_point())
            if fila is None or fila['llegada'] == '-':
                resto.append(parte)
                continue
            partes_de[fila['zona']].append(parte)
            modelo.setdefault(fila['zona'], f)
            tocadas[fila['zona']] += 1
        if resto:
            quedan.append(f if len(resto) == len(partes) else {**f, 'geo': MultiPolygon(resto)})
    for zona, partes in partes_de.items():
        llegada = por_zona[zona]['llegada']
        nueva = {**{k: v for k, v in modelo[zona].items() if k not in ('d', 'h')}, 'id': f'{prefijo}-homo-sapiens-{zona}', 'n': n,
                 'clave': clave, 'geo': solo_poligonos(shapely.union_all(partes))}
        if llegada is not None:
            nueva['poblamiento'] = {'zona': zona, 'llegada': llegada, 'sin_nombre': True}
        quedan.append(nueva)
    formas[:] = quedan
    return tocadas


def separar_poblamiento(formas, numero_de, clave, prefijo):
    """
    Las formas marcadas por poblar(), ya arregladas y extendidas, en sus
    tramos de años, con la misma forma (así comparten todas sus líneas): la
    de una zona sin nombre, sin nombre hasta la llegada
    («123000ac-sin-nombre-japon») y Homo sapiens desde ella; los neandertales
    y Homo erectus, con su nombre hasta su fin y una copia que es Homo sapiens
    desde la llegada.
    """
    n = numero_de(SAPIENS)
    salida = []
    usadas = collections.Counter(f['id'] for f in formas if 'poblamiento' not in f)

    def id_nuevo(base):
        usadas[base] += 1
        return base if usadas[base] == 1 else f'{base}-{usadas[base]}'
    for f in formas:
        p = f.pop('poblamiento', None)
        if not p:
            salida.append(f)
            continue
        if p.get('sin_nombre'):
            salida.append({**f, 'id': id_nuevo(f'{prefijo}-sin-nombre-{p["zona"]}'), 'n': -1, 'clave': None, 'h': p['llegada']})
            salida.append({**f, 'id': id_nuevo(f['id']), 'd': p['llegada']})
        else:
            salida.append({**f, **({'h': p['hasta']} if p['hasta'] is not None else {})})
            salida.append({**f, 'id': id_nuevo(f'{prefijo}-homo-sapiens-{p["zona"]}'), 'n': n, 'clave': clave, 'd': p['llegada']})
    formas[:] = salida


def limpiar(nombre):
    nombre = ' '.join((nombre or '').split())
    return None if nombre in SIN_NOMBRE else nombre


def con_glifos(c):
    """Si la letra está en las tipografías de la app (latín, griego, cirílico y signos)."""
    o = ord(c)
    return o <= 0x04FF or 0x1E00 <= o <= 0x1EFF or 0x2000 <= o <= 0x22FF


def legible(nombre):
    """
    Quita del nombre las escrituras que las tipografías de la app no tienen
    (silabarios cheroqui y canadiense, alfabeto osage), que saldrían en blanco:
    «ᏣᎳᎫᏪᏘᏱ Tsalaguwetiyi (Cherokee, East)» → «Tsalaguwetiyi (Cherokee, East)».
    """
    texto = ''.join(c for c in nombre.replace('\ua789', '\u02d0') if con_glifos(c)).replace('^', '')
    texto = re.sub(r'\(\s*\)', '', ' '.join(texto.split()))
    texto = re.sub(r'\(\s+', '(', re.sub(r'\s+\)', ')', texto)).strip(' /-')
    if re.fullmatch(r'\(([^()]*)\)', texto):
        texto = texto[1:-1]
    return texto or nombre


def slug(texto):
    texto = unicodedata.normalize('NFKD', texto)
    texto = ''.join(c for c in texto if not unicodedata.combining(c)).lower()
    return re.sub(r'[^a-z0-9]+', '-', texto).strip('-')[:40].strip('-') or 'sin-nombre'


def etiqueta_anio(anio):
    return f'{-anio}ac' if anio < 0 else str(anio)


def astronomico(anio):
    """Año histórico (sin año 0) → astronómico: el 1 a. C. es el 0."""
    return anio + 1 if anio < 0 else anio


def anio_de(archivo):
    m = re.fullmatch(r'world_(bc)?(\d+)\.geojson', archivo.name)
    return (-int(m.group(2)) if m.group(1) else int(m.group(2))) if m else None


# ── Geometría ────────────────────────────────────────────────────────────────

def partes(g):
    return [x for x in getattr(g, 'geoms', [g]) if x.geom_type == 'Polygon' and not x.is_empty]


def solo_poligonos(g):
    """La parte de área de una forma (make_valid puede devolver también líneas sueltas)."""
    g = shapely.make_valid(g)
    ps = partes(g) if g.geom_type in ('Polygon', 'MultiPolygon') else [x for p in getattr(g, 'geoms', []) for x in partes(p)]
    return MultiPolygon(ps) if len(ps) > 1 else (ps[0] if ps else Polygon())


def quitar_lagos(formas):
    """
    Las formas sin nombre que son casi enteras agua en el mapa (lagos que el
    original dibuja como tierra sin estado, como el Mälaren) sobran: el mapa
    ya tiene sus lagos, y si no, el estado de alrededor tendría un hueco que se
    vería como una mancha blanca desvanecida.
    """
    lagos = fisica('lagos')
    shapely.prepare(lagos)
    quedan = []
    for f in formas:
        if f['n'] < 0 and f['geo'].intersects(lagos) and f['geo'].intersection(lagos).area > 0.5 * f['geo'].area:
            continue
        quedan.append(f)
    formas[:] = quedan


def tapar_huecos(formas):
    """
    Los huecos pequeños (de menos de ~5000 km²) dentro de un estado que no
    tienen nada dentro (ni otro estado ni tierra sin estado: en el original,
    casi siempre un lago dibujado más grande que el del mapa, o un error) pasan
    a ser del estado. Si no, se verían como manchas blancas desvanecidas.
    """
    arbol = shapely.STRtree([f['geo'] for f in formas])
    for i, f in enumerate(formas):
        if f['n'] < 0 or f['geo'].is_empty:
            continue
        nuevas, cambia = [], False
        for pol in partes(f['geo']):
            huecos = []
            for anillo in pol.interiors:
                hueco = Polygon(anillo)
                vacio = km2_hueco(hueco) < MAX_HUECO and not any(
                    j != i and formas[j]['geo'].intersection(hueco).area > 0.01 * hueco.area
                    for j in arbol.query(hueco, predicate='intersects'))
                if vacio:
                    cambia = True
                else:
                    huecos.append(anillo)
            nuevas.append(Polygon(pol.exterior, huecos))
        if cambia:
            f['geo'] = solo_poligonos(MultiPolygon(nuevas) if len(nuevas) > 1 else nuevas[0])


def km2_hueco(g):
    return g.area * 111.32 ** 2 * math.cos(math.radians(g.centroid.y))


def rellenar_costa(formas, tierra, banda):
    """
    La tierra del mapa que queda fuera de todo estado porque las costas de
    historical-basemaps son más toscas que las del mapa (o porque dibuja
    fiordos y lagos que el mapa no tiene):

    - una bolsa pequeña (de menos de ~5000 km²) que solo toca un estado y nada
      de tierra sin estado pasa entera a ese estado;
    - las franjas junto a la costa (a menos de 20 km) pasan al estado más
      cercano: cada trozo se reparte entre los estados que toca por cercanía
      (Voronoi de puntos de sus bordes) y solo hasta 30 km de ellos.

    Los trozos que no tocan ningún estado (islas) se quedan como están.
    """
    estados = [f for f in formas if f['n'] >= 0]
    if not estados:
        return
    todo = unary_union([f['geo'] for f in formas])
    arbol = shapely.STRtree([f['geo'] for f in estados])
    sin_estado = shapely.STRtree([f['geo'] for f in formas if f['n'] < 0] or [Polygon()])
    anadir = collections.defaultdict(list)
    trozos = []
    def bolsa_de(trozo):
        """El estado al que pasa un trozo pequeño que solo toca ese estado (y nada sin estado), o None."""
        cerca = arbol.query(trozo, predicate='dwithin', distance=0.02)
        if len(cerca) == 1 and km2_hueco(trozo) < MAX_HUECO and not len(sin_estado.query(trozo, predicate='dwithin', distance=0.02)):
            return int(cerca[0])
        return None

    for bolsa in partes(solo_poligonos(tierra.difference(todo))):
        if not len(arbol.query(bolsa, predicate='dwithin', distance=0.02)):
            continue  # no toca ningún estado
        dueno = bolsa_de(bolsa)
        if dueno is not None:
            anadir[dueno].append(bolsa)
            continue
        trozos += partes(solo_poligonos(bolsa.intersection(banda)))
        # Lo que queda tierra adentro de una bolsa grande (el fondo de un lago o de un fiordo que el original
        # dibuja como mar): si es pequeño y solo toca un estado, también pasa a él.
        for resto in partes(solo_poligonos(bolsa.difference(banda))):
            dueno = bolsa_de(resto)
            if dueno is not None:
                anadir[dueno].append(resto)
    for trozo in trozos:
        cerca = arbol.query(trozo, predicate='dwithin', distance=0.02)
        if len(cerca) == 0:
            continue
        x0, y0, x1, y1 = trozo.bounds
        escala = max(math.cos(math.radians((y0 + y1) / 2)), 0.05)  # FRANJA en grados de latitud y de longitud
        fy, fx = FRANJA / 111.32, FRANJA / (111.32 * escala)
        caja = shapely.box(x0 - fx, y0 - fy, x1 + fx, y1 + fy)
        semillas, duenos = [], []
        for k in cerca:
            borde = shapely.segmentize(estados[k]['geo'].boundary.intersection(caja), 0.03)
            puntos = shapely.get_coordinates(borde)
            if len(puntos):
                puntos = puntos[shapely.distance(shapely.points(puntos), trozo) < fx]
            semillas += [tuple(p) for p in puntos]
            duenos += [k] * len(puntos)
        if not semillas:
            continue
        unicas = {}
        for p, k in zip(semillas, duenos):
            unicas.setdefault(p, k)
        semillas, duenos = list(unicas), list(unicas.values())
        try:
            celdas = list(shapely.voronoi_polygons(shapely.MultiPoint(semillas), tolerance=1e-7, extend_to=caja, ordered=True).geoms)
            if len(celdas) != len(semillas):
                raise shapely.errors.GEOSException('celdas de menos')
        except shapely.errors.GEOSException:
            # Puntos casi alineados o repetidos: todo el trozo va al estado más cercano.
            k = min(set(duenos), key=lambda k: estados[k]['geo'].distance(trozo))
            celdas, semillas, duenos = [caja], [semillas[duenos.index(k)]], [k]
        for celda, p, k in zip(celdas, semillas, duenos):
            # Hasta FRANJA km de la semilla: una elipse en grados (más ancha de este a oeste lejos del ecuador).
            elipse = shapely.affinity.scale(Point(p).buffer(fy, quad_segs=4), xfact=1 / escala, yfact=1, origin=p)
            try:
                pieza = trozo.intersection(celda).intersection(elipse)
            except shapely.errors.GEOSException:
                try:  # geometrías con algún vértice casi repetido: se reintenta en una rejilla de ~1 mm
                    pieza = shapely.intersection(shapely.intersection(trozo, celda, grid_size=1e-8), elipse, grid_size=1e-8)
                except shapely.errors.GEOSException:
                    continue
            if not pieza.is_empty and pieza.area > 0:
                anadir[k].append(pieza)
    for k, piezas in anadir.items():
        estados[k]['geo'] = solo_poligonos(unary_union([estados[k]['geo'], *piezas]))


def cerrar_rendijas(formas, tierra):
    """
    Muchas fronteras de historical-basemaps están dibujadas dos veces, una por
    cada vecino, y no casan: entre los dos quedan rendijas sin estado (a veces
    de metros, a veces de decenas de km) y pequeños solapes. Como la app
    desvanece el color de un estado hacia la tierra sin estado, una rendija se
    vería como una franja blanca con líneas sueltas. Aquí:

    - un solape entre dos estados pasa al menor (el que la app pinta encima);
    - un hueco sin estado que toca dos o más estados, o su parte estrecha (de
      menos de ANCHO_RENDIJA km de ancho), se reparte entre ellos por cercanía,
      y así comparten una sola frontera. Lo ancho se queda sin estado.
    """
    estados = [f for f in formas if f['n'] >= 0]
    if len(estados) < 2:
        return
    originales = [f['geo'] for f in estados]
    arbol = shapely.STRtree(originales)
    areas = [g.area for g in originales]
    for i, f in enumerate(estados):
        menores = [j for j in arbol.query(originales[i], predicate='intersects')
                   if j != i and (areas[j], j) < (areas[i], i) and originales[i].intersection(originales[j]).area > 1e-9]
        if menores:
            quitar = union_robusta([originales[j] for j in menores])
            try:
                f['geo'] = solo_poligonos(originales[i].difference(quitar))
            except shapely.errors.GEOSException:
                f['geo'] = solo_poligonos(shapely.difference(shapely.make_valid(originales[i]), shapely.make_valid(quitar), grid_size=1e-9))

    arbol = shapely.STRtree([f['geo'] for f in estados])
    huecos = solo_poligonos(tierra.difference(union_robusta([f['geo'] for f in formas])))
    anadir = collections.defaultdict(list)
    for hueco in partes(huecos):
        if len(arbol.query(hueco, predicate='dwithin', distance=1e-6)) < 2:
            continue
        try:
            for trozo in partes(parte_estrecha(hueco, ANCHO_RENDIJA / 2)):
                cerca = [int(k) for k in arbol.query(trozo, predicate='dwithin', distance=1e-6)]
                if len(cerca) >= 2:
                    for k, pieza in repartir(trozo, cerca, estados):
                        anadir[k].append(pieza)
        except shapely.errors.GEOSException as error:  # un hueco que GEOS no puede tratar se queda como está
            print(f'      hueco sin cerrar en {hueco.representative_point().coords[0]}: {error}')
    for k, piezas in anadir.items():
        estados[k]['geo'] = solo_poligonos(union_robusta([estados[k]['geo'], *piezas]))


def anudar(formas):
    """
    Uniones en T: en historical-basemaps, donde se juntan tres estados, el
    vértice de la unión suele estar en el contorno de dos de ellos pero no en
    el del tercero, que sigue de largo con un segmento recto que pasa justo por
    él. Sin ese vértice, mapshaper no ve que la frontera es la misma y guarda
    dos líneas, cada una con un solo estado: para la app, dos bordes contra
    tierra sin estado (franjas blancas y líneas sueltas). Aquí se añade a cada
    contorno los vértices de sus vecinas que caen sobre él.
    """
    geos = [f['geo'] for f in formas]
    arbol = shapely.STRtree(geos)
    coords = [shapely.get_coordinates(g) for g in geos]
    for i, f in enumerate(formas):
        propios = set(map(tuple, coords[i]))
        borde = geos[i].boundary
        shapely.prepare(borde)
        sueltos = []
        for j in arbol.query(geos[i], predicate='dwithin', distance=1e-6):
            if j == i:
                continue
            puntos = coords[j][shapely.dwithin(shapely.points(coords[j]), borde, 1e-6)]
            sueltos += [p for p in map(tuple, puntos) if p not in propios]
        if sueltos:
            try:
                f['geo'] = solo_poligonos(shapely.snap(geos[i], shapely.MultiPoint(sueltos), 1e-6))
            except shapely.errors.GEOSException as error:
                print(f'      {f["id"]}: sin anudar ({error})')


def parte_estrecha(g, radio_km):
    """
    Lo que queda de una forma al quitarle su «apertura» (encogerla `radio_km`
    y volver a hincharla): las partes de menos de dos veces ese radio de
    ancho. Se calcula con la longitud escalada por el coseno de la latitud, para
    medir en km de verdad.
    """
    x0, y0, x1, y1 = g.bounds
    k = max(math.cos(math.radians((y0 + y1) / 2)), 0.05)
    plano = shapely.affinity.scale(g, xfact=k, yfact=1, origin=(0, 0))
    r = radio_km / 111.32
    abierto = plano.buffer(-r, quad_segs=4).buffer(r, quad_segs=4)
    estrecho = plano.difference(abierto) if not abierto.is_empty else plano
    return solo_poligonos(shapely.affinity.scale(estrecho, xfact=1 / k, yfact=1, origin=(0, 0)))


def repartir(trozo, indices, estados):
    """
    Reparte un trozo de tierra entre los estados `indices` por cercanía: cada
    parte va al estado cuyo borde tiene más cerca (Voronoi de puntos de sus
    bordes). Devuelve [(índice del estado, parte)].
    """
    x0, y0, x1, y1 = trozo.bounds
    caja = shapely.box(x0 - 0.5, y0 - 0.5, x1 + 0.5, y1 + 0.5)
    semillas = {}
    for k in indices:
        borde = shapely.segmentize(estados[k]['geo'].boundary.intersection(caja), 0.02)
        for p in shapely.get_coordinates(borde):
            semillas.setdefault(tuple(p), k)
    if len(set(semillas.values())) < 2:
        k = min(indices, key=lambda k: estados[k]['geo'].distance(trozo))
        return [(k, trozo)]
    puntos = list(semillas)
    try:
        celdas = list(shapely.voronoi_polygons(shapely.MultiPoint(puntos), tolerance=1e-7, extend_to=caja, ordered=True).geoms)
        if len(celdas) != len(puntos):
            raise shapely.errors.GEOSException('celdas de menos')
    except shapely.errors.GEOSException:
        k = min(indices, key=lambda k: estados[k]['geo'].distance(trozo))
        return [(k, trozo)]
    por_estado = collections.defaultdict(list)
    for celda, p in zip(celdas, puntos):
        if not celda.intersects(trozo):
            continue
        try:
            pieza = trozo.intersection(celda)
        except shapely.errors.GEOSException:
            try:  # geometrías con algún vértice casi repetido: se reintenta en una rejilla de ~0,1 mm
                pieza = shapely.intersection(trozo, shapely.make_valid(celda), grid_size=1e-9)
            except shapely.errors.GEOSException:
                continue
        if not pieza.is_empty and pieza.area > 0:
            por_estado[semillas[p]].append(pieza)
    return [(k, union_robusta(piezas)) for k, piezas in por_estado.items()]


def union_robusta(formas):
    """La unión de unas formas; si GEOS se atasca con vértices casi iguales, válidas y en una rejilla de ~0,1 mm."""
    try:
        return unary_union(formas)
    except shapely.errors.GEOSException:
        validas = [shapely.make_valid(f) for f in formas]
        try:
            return unary_union(validas)
        except shapely.errors.GEOSException:
            return shapely.union_all(validas, grid_size=1e-9)


PARTE_CON_NOMBRE = 0.05       # una parte de una entidad con al menos esta fracción del área de la mayor…
PARTE_CON_NOMBRE_KM2 = 300000  # …y estos km² lleva también el nombre (Homo sapiens en cada continente)


def puntos_para_nombre(forma):
    """
    Dónde escribir el nombre de una entidad de un mapa de historical-basemaps
    (ver punto_para_nombre): en su parte mayor y, además, en cada parte
    separada muy grande (las islas y las colonias pequeñas, no).
    """
    principal = punto_para_nombre(forma)
    if not principal:
        return []
    partes = [g for g in getattr(forma, 'geoms', [forma]) if g.geom_type == 'Polygon' and not g.is_empty]
    mayor = max(km2(g) for g in partes)
    puntos = [principal]
    for g in partes:
        if km2(g) < max(PARTE_CON_NOMBRE * mayor, PARTE_CON_NOMBRE_KM2) or g.covers(Point(principal[0], principal[1])):
            continue
        punto = punto_para_nombre(g)
        if punto:
            puntos.append(punto)
    return puntos


def leer_mapa(archivo, anio, traducciones, numero_de, nombres, descartadas, correcciones):
    """
    Las formas de un mapa de historical-basemaps: id, número de nombre,
    precisión, clave de color, forma y, si una corrección se las acorta, las
    fechas en que se ve ('d' y 'h', años astronómicos).
    """
    datos = json.loads(archivo.read_text(encoding='utf-8'))
    formas, usadas = [], collections.Counter()
    for f in datos['features']:
        g = f.get('geometry')
        if not g or g.get('type') not in ('Polygon', 'MultiPolygon'):
            descartadas['sin geometría de área'] += 1
            continue
        props = f.get('properties') or {}
        nombre = limpiar(props.get('NAME'))
        if nombre and ES_LAGO.search(nombre):
            descartadas['lagos'] += 1
            continue
        if nombre and anio == 1492 and MODERNO_EN_1492.search(nombre):
            descartadas['reservas y comunidades actuales en 1492'] += 1
            continue
        precision = props.get('BORDERPRECISION')
        precision = int(precision) if str(precision).strip() in ('1', '2', '3') else 1
        n = numero_de(nombre) if nombre else -1
        base = f'{etiqueta_anio(anio)}-{slug(nombres[n][1]) if nombre else "sin-nombre"}'
        usadas[base] += 1
        id_ = base if usadas[base] == 1 else f'{base}-{usadas[base]}'
        dueno = limpiar(props.get('SUBJECTO')) or nombre
        clave = traducciones.get(dueno, (dueno, dueno))[0] if nombre else None
        extra = {}
        correccion = correcciones.get(id_)
        if correccion:
            if correccion['nombre'] == '-':
                descartadas['corregidas a mano: no se usan'] += 1
                continue
            if correccion['nombre']:
                n = numero_de(correccion['nombre'])
                clave = traducciones.get(correccion['nombre'], (correccion['nombre'],) * 2)[0]
            if correccion['desde'] is not None:
                extra['d'] = correccion['desde']
            if correccion['hasta'] is not None:
                extra['h'] = correccion['hasta']
        # Sin alturas (algunas coordenadas las traen) y como MultiPolygon.
        geo = solo_poligonos(shape({'type': 'MultiPolygon', 'coordinates': [[[p[:2] for p in anillo] for anillo in pol] for pol in partes_crudas(g)]}))
        if geo.is_empty:
            continue
        formas.append({'id': id_, 'n': n, 'p': precision, 'clave': clave, 'geo': geo, **extra})
    return formas


def partes_crudas(g):
    return [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']


# ── Topologías ───────────────────────────────────────────────────────────────

def mapshaper(capas, salida, simplificar):
    """Junta las capas GeoJSON en un TopoJSON con arcos compartidos (y, si se pide, simplificado a unos 500 m)."""
    # «-p mapshaper»: el programa mapshaper-xl viene en el paquete mapshaper (npx lo descarga la primera vez).
    orden = ['npx', '--yes', '-p', 'mapshaper', 'mapshaper-xl', '8gb', '-quiet', '-i', 'combine-files', *capas, 'snap']
    if simplificar:
        orden += ['-simplify', 'weighted', 'interval=500', 'keep-shapes']
    orden += ['-o', str(salida), 'format=topojson', 'quantization=1000000', 'id-field=id', 'target=*']
    subprocess.run(orden, check=True)
    return json.loads(Path(salida).read_text(encoding='utf-8'))


def podar(topo, objetos):
    """Deja en el TopoJSON solo esos objetos y los arcos que usan (con las referencias renumeradas). Devuelve qué arcos eran."""
    topo['objects'] = {k: v for k, v in topo['objects'].items() if k in objetos}
    usados = sorted({a if a >= 0 else ~a for o in topo['objects'].values() for g in o['geometries'] for a in arcos_de(g)})
    nuevo = {a: i for i, a in enumerate(usados)}

    def cambiar(x):
        if isinstance(x, int):
            return nuevo[x] if x >= 0 else ~nuevo[~x]
        return [cambiar(y) for y in x]
    for o in topo['objects'].values():
        for g in o['geometries']:
            if g.get('arcs'):
                g['arcs'] = cambiar(g['arcs'])
    topo['arcs'] = [topo['arcs'][a] for a in usados]
    return usados


def arcos_de(g):
    pila, salida = [g.get('arcs') or []], []
    while pila:
        x = pila.pop()
        if isinstance(x, int):
            salida.append(x)
        else:
            pila.extend(x)
    return salida


def forma_de(g, arcos):
    """La forma (shapely) de una geometría de TopoJSON, con los arcos ya en grados."""
    def anillo(refs):
        trozos = [arcos[a] if a >= 0 else arcos[~a][::-1] for a in refs]
        return np.concatenate([trozos[0]] + [t[1:] for t in trozos[1:]])
    if g['type'] == 'Polygon':
        pols = [g['arcs']]
    elif g['type'] == 'MultiPolygon':
        pols = g['arcs']
    else:
        return Polygon()
    return solo_poligonos(MultiPolygon([Polygon(anillo(p[0]), [anillo(h) for h in p[1:]]) for p in pols if len(anillo(p[0])) >= 4]))


def vecinos_por_arcos(topo, clave_de, vecinos):
    """Añade a `vecinos` las claves de color que comparten un arco dentro de un mismo objeto (mapa)."""
    for objeto in topo['objects'].values():
        usos = collections.defaultdict(set)
        for g in objeto['geometries']:
            clave = clave_de(g)
            if not clave:
                continue
            vecinos[clave]
            for a in arcos_de(g):
                usos[a if a >= 0 else ~a].add(clave)
        for juntas in usos.values():
            for a in juntas:
                vecinos[a].update(juntas - {a})


# ── Rellenos: lo que historical-basemaps tiene y Cliopatria u OHM no ──────────

def seguir_con_otro(mapas):
    """Lo de SIGUE: en esa región, las formas de un mapa son las de otro. `mapas`: [(año, formas), …]; las cambia ahí mismo."""
    de = dict(mapas)
    for anio, otro, caja in SIGUE:
        region = shapely.box(*caja)
        dentro = lambda f: f['geo'].representative_point().within(region)  # noqa: E731
        quedan = [f for f in de[anio] if not dentro(f)]
        usadas = {f['id'] for f in quedan}
        for f in de[otro]:
            if not dentro(f) or 'h' in f:  # con «h», lo suyo acaba en su mapa
                continue
            id_ = f['id'].replace(etiqueta_anio(otro), etiqueta_anio(anio), 1)
            quedan.append({**{k: v for k, v in f.items() if k != 'd'}, 'id': id_ if id_ not in usadas else f'{id_}-sigue'})
        de[anio][:] = quedan


def seguir_en_medio(mapas, nombres, rejilla):
    """
    Los mapas de historical-basemaps son de manos distintas, y un pueblo falta a
    veces en uno o en varios seguidos sin que en su sitio haya nadie: al mover el
    tiempo, se iba y volvía. Si está en un mapa y en otro posterior (y entre los
    que faltan y ese no pasan más de MAX_SALTO años), sigue ahí: en lo que ocupa
    en los dos y no es de nadie en el de en medio. Los de SIGUEN, siempre, y desde
    el último mapa en el que están hasta 1800. Solo lo que no era un estado.
    Añade las formas a cada mapa y devuelve {nombre: años de los mapas}.
    """
    pueblos = [collections.defaultdict(list) for _ in mapas]
    for suyos, (_, formas) in zip(pueblos, mapas):
        for f in formas:
            clase = leer_clases().get(('historical-basemaps', nombres[f['n']][0])) if f['n'] >= 0 else None
            if clase and clase != 'estado':
                suyos[nombres[f['n']][1]].append(f)
    hechos = collections.defaultdict(list)
    siguen = {nombre for suyos in pueblos for nombre, formas in suyos.items() if nombres[formas[0]['n']][0] in SIGUEN}
    for nombre in sorted(set().union(*pueblos), key=lambda n: (n in siguen, n)):  # los de SIGUEN, los últimos: son los más vagos
        en = [i for i, suyos in enumerate(pueblos) if nombre in suyos]
        saltos = [(i, j, pueblos[j][nombre]) for i, j in zip(en, en[1:])]
        siempre = nombre in siguen
        if siempre:
            saltos.append((en[-1], sum(1 for a, _ in mapas if a < FIN_CLIOPATRIA), None))
        for i, j, luego in saltos:
            antes = pueblos[i][nombre]
            if j <= i + 1 or any('h' in f for f in antes) or (luego and (not siempre and mapas[j][0] - mapas[i + 1][0] > MAX_SALTO or any('d' in f for f in luego))):
                continue
            comun = unary_union([f['geo'] for f in antes])
            if luego:
                comun = comun.intersection(unary_union([f['geo'] for f in luego]))
            for k in range(i + 1, j):
                anio, formas = mapas[k]
                libre = comun.difference(unary_union([f['geo'] for f in formas if f['n'] >= 0 and f['geo'].intersects(comun)]))
                buenas = [p for p in partes(solo_poligonos(libre)) if km2_hueco(p) > MIN_SALTO[0]
                          and 2 * p.area / p.length * 111.32 * math.cos(math.radians(p.centroid.y)) > MIN_SALTO[1]]
                if not buenas:
                    continue
                geo = solo_poligonos(MultiPolygon(buenas))
                formas.append({'id': f'{etiqueta_anio(anio)}-{slug(nombre)}-sigue', 'n': antes[0]['n'], 'p': 1, 'clave': antes[0]['clave'], 'geo': geo, 'celdas': rejilla.celdas(geo)})
                hechos[nombre].append(anio)
    return dict(hechos)


def calcular_rellenos(mapas, principales, desde, rejilla, nombres=(), mismos=None, cuentas=None, pueblos=0):
    """
    Año a año desde `desde`, las partes de cada estado del mapa de
    historical-basemaps de ese momento que no cubre ningún estado de la fuente
    principal (Cliopatria hasta 1800, OHM desde entonces) en todo el año. Solo
    las que tienen tamaño de estado (al menos ~2000 km² y ~8 km de ancho
    medio: las tiras entre fronteras que no casan no cuentan; o, si es un hueco
    pequeño, de al menos una celda y ~12 km de ancho medio). Antes de 1800, un
    estado de historical-basemaps que la fuente principal ya ocupa en más de
    MAX_CUBIERTO no rellena nada: su mapa es de otra época (los mapas de
    historical-basemaps están a uno o varios siglos), y lo que quedara de él
    sería un resto anacrónico. Un pueblo aguanta más (MAX_CUBIERTO_PUEBLO). Los
    últimos `pueblos` de los principales, que son los de importar_pueblos.py,
    solo ocupan sitio para otros pueblos: un estado va por encima.

    Se calcula con la rejilla: los huecos son las celdas del estado que no
    tiene ningún estado principal, y el relleno es lo que queda del estado,
    alrededor de esos huecos, al quitarle los estados principales vecinos. Si
    un año el hueco y sus vecinos son los mismos que antes, el relleno es el
    mismo (y no se vuelve a calcular); los años seguidos con el mismo relleno
    se juntan en una pieza. Un año en el que no cambia nada (ni el mapa ni los
    estados principales) alarga sin más las piezas del anterior.

    El mismo estado con otra extensión (`mismos`, de leer_mismos(): por el
    nombre en inglés del estado, en `nombres`, y el del principal vecino): con
    'quitar', las partes del relleno que tocan ese estado principal se quitan
    (las que no lo tocan se quedan); con 'unir', el relleno se queda y la pieza lleva `unir`, el
    índice de ese estado principal, para tomar su nombre y su color. En
    `cuentas` ({(nombre hb, nombre principal, acción): partes-año}) se anota
    lo que se ha hecho, para FUENTES.md. Una forma con fechas propias ('d',
    'h': ver aplicar_fechas()) solo cuenta en ellas.
    """
    desdes = np.array([f['desde'] for f in principales])
    hastas = np.array([f['hasta'] if f['hasta'] is not None else math.inf for f in principales])
    anios_mapas = [anio for anio, _ in mapas]
    cache, alrededores, piezas, abiertas = {}, {}, [], {}
    es_pueblo = [leer_clases().get(('historical-basemaps', n[0])) in ('pueblo', 'cultura') for n in nombres]
    tope = [(1 if n[0] in SIGUEN else MAX_CUBIERTO_PUEBLO) if pueblo else MAX_CUBIERTO for n, pueblo in zip(nombres, es_pueblo)]
    firma_anterior, del_anterior, del_anterior_cuentas = None, [], []
    for anio in range(desde, HASTA_ANIO + 1):
        indice_mapa = max(i for i, a in enumerate(anios_mapas) if a <= anio)
        mapa = mapas[indice_mapa][1]
        vivos = np.nonzero((desdes < anio + 1) & (hastas > anio))[0]
        en_fecha = [f.get('d', -math.inf) <= anio < f.get('h', math.inf) for f in mapa]
        firma = (indice_mapa, anio < FIN_CLIOPATRIA, vivos.tobytes(), tuple(en_fecha))
        if firma == firma_anterior:
            for pieza in del_anterior:
                pieza['hasta'] = anio + 1
            if cuentas is not None:
                for pareja, n in del_anterior_cuentas:
                    cuentas[pareja] += n
            continue
        firma_anterior, del_anterior, del_anterior_cuentas = firma, [], []
        # Qué estado principal tiene cada celda este año (todo el año: los que existen en algún momento).
        sin_pueblos = np.full(len(rejilla.xs), -1, np.int64)
        for k in vivos[vivos < len(principales) - pueblos]:
            sin_pueblos[principales[k]['celdas']] = k
        con_pueblos = sin_pueblos.copy()
        for k in vivos[vivos >= len(principales) - pueblos]:
            con_pueblos[principales[k]['celdas']] = k
        for f, vale in zip(mapa, en_fecha):
            if not vale or f['n'] < 0 or not len(f['celdas']):
                continue
            dueno = con_pueblos if es_pueblo[f['n']] else sin_pueblos
            ocupadas = dueno[f['celdas']] >= 0
            if anio < FIN_CLIOPATRIA and ocupadas.mean() > tope[f['n']]:
                continue
            hueco = f['celdas'][~ocupadas]
            if not len(hueco):
                continue
            clave_hueco = (f['id'], hueco.tobytes())
            if clave_hueco not in alrededores:
                alrededores[clave_hueco] = rejilla.alrededor(hueco)
            claves, tierra = alrededores[clave_hueco]
            vecinos = np.unique(dueno[tierra])
            vecinos = vecinos[vecinos >= 0]
            clave = (f['id'], hueco.tobytes(), vecinos.tobytes())
            if clave not in cache:
                zona = f['geo'].intersection(rejilla.region(claves))
                if len(vecinos):
                    zona = zona.difference(unary_union([principales[k]['forma'] for k in vecinos]))
                resto = solo_poligonos(zona)
                buenas = []
                for p in partes(resto):
                    celdas = len(rejilla.celdas(p))
                    ancho = 2 * p.area / max(p.length, 1e-9) * 111.32 * math.cos(math.radians(p.centroid.y))  # ancho medio, en km
                    if (celdas >= MIN_RELLENO and ancho >= MIN_ANCHO_RELLENO) or (celdas >= 1 and ancho >= MIN_ANCHO_PEQUENO):
                        buenas.append(p)
                # El mismo estado que un vecino principal, con otra extensión: ver la doc.
                unir, hechas = None, []
                mio = nombres[f['n']][0] if mismos else None
                for k in vecinos if mismos else ():
                    pareja = (mio, principales[k]['nombre'][0])
                    accion = mismos.get(pareja)
                    if accion == 'quitar':
                        quedan = [p for p in buenas if p.distance(principales[k]['forma']) >= TOL_MISMO]
                        if len(quedan) < len(buenas):
                            hechas.append(((*pareja, 'quitar'), len(buenas) - len(quedan)))
                        buenas = quedan
                    elif accion == 'unir' and unir is None and any(p.distance(principales[k]['forma']) < TOL_MISMO for p in buenas):
                        unir = int(k)
                        hechas.append(((*pareja, 'unir'), len(buenas)))
                cache[clave] = (solo_poligonos(MultiPolygon(buenas)) if buenas else None, unir, hechas)
            geo, unir, hechas = cache[clave]
            if cuentas is not None:
                for pareja, n in hechas:
                    cuentas[pareja] += n
                del_anterior_cuentas.extend(hechas)
            if geo is None:
                continue
            previa = abiertas.get(f['id'])
            if previa and previa['clave'] == clave and previa['hasta'] == anio:
                previa['hasta'] = anio + 1
                del_anterior.append(previa)
            else:
                pieza = {'id': f['id'], 'n': f['n'], 'p': f['p'], 'clave_color': f['clave'], 'clave': clave,
                         'desde': anio, 'hasta': anio + 1, 'geo': geo, 'unir': unir}
                piezas.append(pieza)
                abiertas[f['id']] = pieza
                del_anterior.append(pieza)
    for pieza in piezas:
        if pieza['hasta'] > HASTA_ANIO:
            pieza['hasta'] = None  # sigue hasta hoy
    return piezas


COSTURA = 0.0005  # grados (~50 m): un arco de un relleno a esta distancia de una línea principal va por ella
PASO_COSTURA = 1  # km: cada cuánto se mira si un arco de un relleno va por una línea principal
MIN_COSTURA_KM = 3  # un trozo más corto (de costura o no) se junta con el anterior
MUESTRAS = (0.1, 0.3, 0.5, 0.7, 0.9)  # puntos de un arco (en fracción de su largo) para ver por dónde va


def muestras(arco, fracciones=MUESTRAS):
    """Puntos interiores de un arco (sin sus extremos, que tocan los arcos que se cruzan con él)."""
    if len(arco) < 2:
        return [Point(arco[0])] * len(fracciones)
    linea = LineString(arco)
    return [linea.interpolate(f, normalized=True) for f in fracciones]


def fracciones_cada(arco, km):
    """Fracciones del largo de un arco para tomar un punto cada `km` (sin acercarse a los extremos)."""
    largo = float(largos_km(arco).sum()) if len(arco) > 1 else 0.0
    n = max(len(MUESTRAS), int(math.ceil(largo / km)))
    return np.linspace(0.02, 0.98, n)


def rellenos_desde(topo_r, costa_r, anio):
    """El TopoJSON con solo los rellenos que se ven desde ese año (los que vienen de antes, desde él), cuáles son y la costa de sus arcos."""
    quedan = [i for i, g in enumerate(topo_r['objects']['rellenos']['geometries']) if g['properties'].get('h', math.inf) > anio]
    geometrias = [topo_r['objects']['rellenos']['geometries'][i] for i in quedan]
    nuevo = {**topo_r, 'objects': {'rellenos': {**topo_r['objects']['rellenos'], 'geometries': [
        {**g, 'properties': {**g['properties'], 'd': max(g['properties']['d'], anio)}} for g in geometrias]}}}
    arcos = podar(nuevo, {'rellenos'})
    return nuevo, quedan, [costa_r[a] for a in arcos]


def renumerar_nombres(nombres, topo, topo_r, etiquetas):
    """La tabla de nombres, solo con los que usan los mapas y los rellenos que quedan en base/ (cambia sus números)."""
    propiedades = [g['properties'] for t in (topo, topo_r) for o in t['objects'].values() for g in o['geometries'] if g['properties'].get('n') is not None]
    usados = sorted({p['n'] for p in propiedades} | {q[2] for filas in etiquetas.values() for q in filas})
    nuevo = {n: i for i, n in enumerate(usados)}
    for p in propiedades:
        p['n'] = nuevo[p['n']]
    for filas in etiquetas.values():
        for q in filas:
            q[2] = nuevo[q[2]]
    return [nombres[n] for n in usados]


def partir_por_costuras(topo_r, costa_r, topos_principales):
    """
    Los rellenos se recortan con los estados de las fuentes principales, así que
    su borde con ellos va por las líneas de estas. Parte los arcos de los
    rellenos donde empiezan y acaban de ir por una, para que la app decida tramo
    a tramo cuál de las dos dibuja. Cambia los arcos de topo_r y devuelve la
    costa de los nuevos.
    """
    arcos_r = arcos_topojson(topo_r)
    arboles = [shapely.STRtree([LineString(a) if len(a) > 1 else Point(a[0]) for a in arcos_topojson(topo)]) for topo in topos_principales]

    # Cada PASO_COSTURA km de cada arco del relleno (que no sea de costa), si va por una línea de cada fuente (con los
    # puntos del arco no basta: un tramo largo de historical-basemaps puede ir de una línea a otra sin ir por ninguna).
    densos = [densificar(c, PASO_COSTURA) if not costa_r[i] and len(c) > 1 else (c, np.ones(len(c), bool)) for i, c in enumerate(arcos_r)]
    largos = np.array([len(d) for d, _ in densos], dtype=np.int64)
    inicio = np.concatenate([[0], np.cumsum(largos)])
    puntos = shapely.points(np.concatenate([d for d, _ in densos]))
    junto_a = np.zeros((len(arboles), len(puntos)), bool)
    for s, arbol in enumerate(arboles):
        junto_a[s, arbol.query(puntos, predicate='dwithin', distance=COSTURA)[0]] = True

    # Partir los arcos donde eso cambia (sin hacer caso de un punto suelto ni de trozos de menos de MIN_COSTURA_KM), con
    # sus puntos originales y los de los cortes.
    etiquetado = []
    for i, c in enumerate(arcos_r):
        d, propios = densos[i]
        if costa_r[i] or len(d) < 3:
            etiquetado.append(([c], [costa_r[i]]))
            continue
        clase = [tuple(junto_a[:, k]) for k in range(inicio[i], inicio[i + 1])]
        for k in range(1, len(clase) - 1):
            if clase[k] != clase[k - 1] and clase[k - 1] == clase[k + 1]:
                clase[k] = clase[k - 1]
        # Un segmento va por la línea si van sus dos extremos.
        segs = [tuple(x and y for x, y in zip(clase[k], clase[k + 1])) for k in range(len(clase) - 1)]
        km = np.concatenate([[0], np.cumsum(largos_km(d))])
        cortes = [0] + [k for k in range(1, len(segs)) if segs[k] != segs[k - 1]] + [len(segs)]
        tramos = [[x, y] for x, y in zip(cortes, cortes[1:])]
        juntos = [tramos[0]]
        for x, y in tramos[1:]:
            if km[y] - km[x] < MIN_COSTURA_KM or km[juntos[-1][1]] - km[juntos[-1][0]] < MIN_COSTURA_KM:
                juntos[-1][1] = y
            else:
                juntos.append([x, y])
        trozos = []
        for x, y in juntos:
            quedan = propios[x:y + 1].copy()
            quedan[0] = quedan[-1] = True
            trozos.append(d[x:y + 1][quedan])
        etiquetado.append((trozos, [False] * len(trozos)))
    return partir_topologia(topo_r, etiquetado)


def costuras(topo_r, costa_r, rellenos, topo_ohm):
    """
    Las costuras entre los rellenos y OHM (desde 1800): la frontera la dibuja la
    línea de OHM y el relleno solo si ella no (si es de costa, la tapa otro
    estado…; ver js/fronteras.js). Devuelve {arco del relleno: [líneas de OHM por
    las que va]} y {línea de OHM: [rellenos pegados a ella]} (para que la app sepa
    que al otro lado hay un estado y no tierra vacía; cuenta si la mayoría de los
    puntos de MUESTRAS van por el borde del relleno).
    """
    lineas = arcos_topojson(topo_ohm)
    arbol = shapely.STRtree([LineString(a) if len(a) > 1 else Point(a[0]) for a in lineas])
    # Las líneas que pasan junto a alguno de los puntos del arco, tomados cada 2 km (las de OHM están partidas en muchos
    # trozos y la app tiene que saberlos todos).
    costura = {}
    for i, c in enumerate(arcos_topojson(topo_r)):
        if not costa_r[i]:
            _, k = arbol.query(muestras(c, fracciones_cada(c, 2)), predicate='dwithin', distance=COSTURA)
            if len(k):
                costura[str(i)] = rangos(k)
    junto = collections.defaultdict(set)
    puntos_m = [muestras(a) for a in lineas]
    for i, r in enumerate(rellenos):
        borde = r['geo'].boundary
        for k in arbol.query(borde, predicate='dwithin', distance=COSTURA):
            if sum(borde.distance(m) < COSTURA for m in puntos_m[k]) * 2 > len(MUESTRAS):
                junto[int(k)].add(i)
    return costura, {str(k): sorted(v) for k, v in sorted(junto.items())}


# ── Principal ────────────────────────────────────────────────────────────────

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--fuente', help='carpeta con historical-basemaps ya descargado (si no, se clona)')
    p.add_argument('--colores-nuevos', action='store_true',
                   help='elegir todos los colores de cero (si no, se conservan los de la importación anterior y solo se colorean '
                        'los estados nuevos; con colores nuevos hay que volver a importar Cliopatria y OHM, que se siembran con ellos)')
    p.add_argument('--reusar', action='store_true',
                   help='reutilizar la topología de la última ejecución (tmp/hb-*), para probar cambios en los rellenos sin esperar '
                        'otra vez al relleno de costas (unos 20 minutos)')
    args = p.parse_args()
    traducciones = leer_traducciones()
    correcciones = leer_correcciones()
    poblamiento = leer_poblamiento()
    mismos = leer_mismos()
    fechas = leer_fechas()
    if not (TMP / 'ohm-formas.pkl').exists() or not (SALIDA / 'ohm.topo.json').exists():
        sys.exit('Falta la importación de OpenHistoricalMap: ejecuta antes herramientas/importar_ohm.py')
    if any(not (TMP / a).exists() for a in ('clio-formas.pkl', 'clio.topo.json', 'clio-indice.json')):
        sys.exit('Falta la importación de Cliopatria: ejecuta antes herramientas/importar_cliopatria.py')
    if not (TMP / 'pueblos.pkl').exists():
        sys.exit('Faltan los pueblos de la Antigüedad: ejecuta antes herramientas/importar_pueblos.py')
    # Las fuentes principales: Cliopatria hasta 1800 y OHM desde entonces (no se pisan en el tiempo).
    clio = pickle.loads((TMP / 'clio-formas.pkl').read_bytes())['formas']
    ohm = pickle.loads((TMP / 'ohm-formas.pkl').read_bytes())['formas']
    topo_clio, topo_ohm = (json.loads(a.read_text(encoding='utf-8')) for a in (TMP / 'clio.topo.json', SALIDA / 'ohm.topo.json'))
    desde = json.loads((TMP / 'clio-indice.json').read_text(encoding='utf-8'))['desde']  # el primer año de Cliopatria
    desde_ohm = json.loads((SALIDA / 'ohm-indice.json').read_text(encoding='utf-8'))['desde']
    rejilla = Rejilla()
    tierra = solo_poligonos(fisica('tierra').difference(fisica('lagos')))
    banda = solo_poligonos(tierra.intersection(buffer_km(fisica('costa'), BANDA_COSTA)))

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        fuente = Path(args.fuente) if args.fuente else tmp / 'historical-basemaps'
        if not args.fuente:
            subprocess.run(['git', 'clone', '--depth', '1', '-q', REPOSITORIO, str(fuente)], check=True)
        commit = subprocess.run(['git', '-C', str(fuente), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
        fecha = subprocess.run(['git', '-C', str(fuente), 'log', '-1', '--format=%cs'], capture_output=True, text=True).stdout.strip()

        archivos = sorted((a for a in (fuente / 'geojson').glob('world_*.geojson') if anio_de(a) is not None), key=anio_de)
        nombres, indice_nombre = [], {}
        descartadas = collections.Counter()

        def numero_de(nombre):
            if nombre not in indice_nombre:
                es, de = traducciones.get(nombre, (nombre, nombre))
                indice_nombre[nombre] = len(nombres)
                nombres.append([legible(nombre), legible(es), legible(de)])
            return indice_nombre[nombre]

        # 1. Los 59 mapas, con las franjas de costa rellenas, en una sola topología.
        (tmp / 'capas').mkdir()
        mapas, objeto_de, extendidos = [], {}, set()
        reusar = args.reusar and (TMP / 'hb-todo.topojson').exists() and (TMP / 'hb-mapas.pkl').exists()
        if reusar:
            topo = json.loads((TMP / 'hb-todo.topojson').read_text(encoding='utf-8'))
            mapas, objeto_de, nombres[:], descartadas, extendidos = pickle.loads((TMP / 'hb-mapas.pkl').read_bytes())
            indice_nombre.update({n[0]: i for i, n in enumerate(nombres)})
            # Las traducciones pueden haber cambiado desde entonces (las ids de las formas siguen siendo las guardadas).
            for n in nombres:
                n[1:] = [legible(t) for t in traducciones.get(n[0], n[1:])]
            archivos = []
        # Las costas de la prehistoria: las entidades de los mapas de esas épocas se extienden por la tierra que entonces
        # estaba al aire y hoy es mar (ver tierra_emergida.py).
        costas = tierra_emergida.Costas() if (RAIZ / 'base' / 'costas' / 'indice.json').exists() else None
        if costas is None:
            print('Sin base/costas (importar_costas.py): las entidades de la prehistoria se quedan en la costa de hoy')
        inicios = [astronomico(anio_de(a)) for a in archivos] + [math.inf]
        for orden, archivo in enumerate(archivos):
            anio = anio_de(archivo)
            formas = leer_mapa(archivo, anio, traducciones, numero_de, nombres, descartadas, correcciones)
            clave_sapiens = traducciones.get(SAPIENS, (SAPIENS,))[0]
            if anio == POBLAMIENTO_MAPA:
                tocadas = poblar(formas, poblamiento, numero_de, clave_sapiens, etiqueta_anio(anio))
                print(f'{anio:>7}: Homo sapiens llega a {len(tocadas)} zonas ({sum(tocadas.values())} formas del mapa)')
            antes = sum(f['geo'].area for f in formas if f['n'] >= 0)
            quitar_lagos(formas)
            tapar_huecos(formas)
            rellenar_costa(formas, tierra, banda)
            cerrar_rendijas(formas, tierra)
            anudar(formas)
            if costas is not None and astronomico(anio) < costas.hasta:
                n_ext = tierra_emergida.extender(formas, astronomico(anio), min(inicios[orden + 1], desde), costas)
                if n_ext:
                    anudar(formas)  # las uniones en T nuevas, donde lo extendido llega a otra forma
                    extendidos.add(f'{orden:02d}')
                    print(f'{anio:>7}: {n_ext} entidades extendidas por la tierra que estaba al aire')
            if anio == POBLAMIENTO_MAPA:
                separar_poblamiento(formas, numero_de, clave_sapiens, etiqueta_anio(anio))
            despues = sum(f['geo'].area for f in formas if f['n'] >= 0)
            objeto = f'{orden:02d}'
            objeto_de[anio] = objeto
            (tmp / 'capas' / f'{objeto}.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': [
                {'type': 'Feature', 'properties': {'id': f['id'], 'n': f['n'], 'p': f['p'], **{k: f[k] for k in ('d', 'h') if k in f}},
                 'geometry': mapping(f['geo'])} for f in formas]}),
                encoding='utf-8')
            mapas.append((anio, formas))
            print(f'{anio:>7}: {len(formas)} formas; área de los estados tras costa, rendijas y solapes: {(despues - antes) / max(antes, 1e-9) * 100:+.2f} %')
        if not reusar:
            topo = mapshaper(sorted(str(c) for c in (tmp / 'capas').glob('*.geojson')), tmp / 'todo.topojson', simplificar=True)
            TMP.mkdir(exist_ok=True)
            shutil.copy(tmp / 'todo.topojson', TMP / 'hb-todo.topojson')
            (TMP / 'hb-mapas.pkl').write_bytes(pickle.dumps((mapas, objeto_de, nombres, descartadas, extendidos)))
        # Entre qué años vale cada nombre (fronteras_fechas.csv). En la topología, la forma que se reparte en varias, también.
        anios = [astronomico(anio) for anio, _ in mapas] + [math.inf]
        for i, (anio, formas) in enumerate(mapas):
            quedan = aplicar_fechas(formas, anios[i], anios[i + 1], fechas, numero_de, nombres, traducciones, etiqueta_anio(anio))
            if len(quedan) == len(formas) and all(a is b for a, b in zip(quedan, formas)):
                continue
            de_id = {g['id']: g for g in topo['objects'][objeto_de[anio]]['geometries']}
            de_forma = {id(f['geo']): de_id[f['id']] for f in formas}
            topo['objects'][objeto_de[anio]]['geometries'] = [
                {**de_forma[id(f['geo'])], 'id': f['id'], 'properties': {'id': f['id'], 'n': f['n'], 'p': f['p'], **{k: f[k] for k in ('d', 'h') if k in f}}} for f in quedan]
            mapas[i] = (anio, quedan)
        claves = {f['id']: f['clave'] for _, formas in mapas for f in formas if f['clave']}

        # 2. Los mapas desde el primer año de Cliopatria, ya simplificados, sirven para los rellenos; los anteriores
        #    son la capa de antes de Cliopatria.
        arcos = arcos_topojson(topo)
        posteriores = []
        for anio, formas in mapas:
            if astronomico(anio) < desde and anio != max(a for a, _ in mapas if astronomico(a) <= desde):
                continue  # el último anterior también: es el que está al empezar Cliopatria
            por_id = {f['id']: f for f in formas}
            simplificadas = []
            for g in topo['objects'][objeto_de[anio]]['geometries']:
                f = por_id[g['id']]
                geo = forma_de(g, arcos)
                simplificadas.append({**f, 'geo': geo, 'celdas': rejilla.celdas(geo)})
            posteriores.append((anio, simplificadas))
        seguir_con_otro(posteriores)
        siguen = seguir_en_medio([(a, fs) for a, fs in posteriores if a <= FIN_CLIOPATRIA], nombres, rejilla)
        claves.update({f['id']: f['clave'] for _, formas in posteriores for f in formas if f['clave']})
        print(f'Siguen en {sum(map(len, siguen.values()))} mapas en los que faltaban {len(siguen)} pueblos: '
              + ', '.join(f'{n} ({", ".join(map(str, a))})' for n, a in siguen.items()))
        cuentas = collections.Counter()
        # Los pueblos de la Antigüedad que van uno por uno (importar_pueblos.py) también ocupan su sitio.
        pueblos = [{**p, 'celdas': rejilla.celdas(p['forma'])} for p in pickle.loads((TMP / 'pueblos.pkl').read_bytes())]
        rellenos = calcular_rellenos([(astronomico(a), fs) for a, fs in posteriores], clio + ohm + pueblos, desde, rejilla,
                                     nombres=nombres, mismos=mismos, cuentas=cuentas, pueblos=len(pueblos))
        print(f'Rellenos desde {desde}: {len(rellenos)} piezas de {len({r["id"] for r in rellenos})} estados; el mismo estado que uno '
              f'principal: {sum(n for (_, _, a), n in cuentas.items() if a == "quitar")} partes-año quitadas en '
              f'{len({p for p in cuentas if p[2] == "quitar"})} parejas, {sum(1 for r in rellenos if r["unir"] is not None)} piezas unidas')
        (tmp / 'rellenos.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': [
            {'type': 'Feature', 'properties': {'id': r['id']}, 'geometry': mapping(r['geo'])} for r in rellenos]}), encoding='utf-8')
        topo_r = mapshaper([str(tmp / 'rellenos.geojson')], tmp / 'rellenos.topo.json', simplificar=False)
        for g, r in zip(topo_r['objects']['rellenos']['geometries'], rellenos):
            assert g.get('id') == r['id'], 'mapshaper ha cambiado el orden de los rellenos'

        instantaneas = [{'objeto': objeto_de[anio], 'anio': anio, 'inicio': astronomico(anio)} for anio, _ in mapas if astronomico(anio) < desde]
        podar(topo, {i['objeto'] for i in instantaneas})

        # 3. Colores: por estado (o por quien depende), distintos entre vecinos en todos los mapas y en los rellenos.
        vecinos = collections.defaultdict(set)
        vecinos_por_arcos(topo, lambda g: claves.get(g.get('id')), vecinos)
        vecinos_por_arcos(topo_r, lambda g: claves.get(g.get('id')), vecinos)
        colores = colorear(vecinos, None if args.colores_nuevos else colores_anteriores(claves), forzar=True)
        for objeto in topo['objects'].values():
            for g in objeto['geometries']:
                props = g.get('properties') or {}
                compactas = {'p': props.get('p', 1)}
                if props.get('n', -1) >= 0:
                    compactas['n'] = props['n']
                    compactas['c'] = colores.get(claves.get(g.get('id')), 0)
                for k in ('d', 'h'):  # fechas propias, más cortas que las de su mapa (correcciones)
                    if props.get(k) is not None:
                        compactas[k] = props[k]
                g['properties'] = compactas
        # Las piezas unidas a un estado principal toman su nombre (se añade a la tabla) y su color, y lo dicen («mismo»).
        color_principal = {g['id']: (g.get('properties') or {}).get('c', 0)
                           for t in (topo_clio, topo_ohm) for o in t['objects'].values() for g in o['geometries']}
        indice_de_nombre = {tuple(n): i for i, n in enumerate(nombres)}
        nombres_propios = len(nombres)  # los que vienen después son de la fuente principal (piezas unidas)
        principales = clio + ohm
        for g, r in zip(topo_r['objects']['rellenos']['geometries'], rellenos):
            g['properties'] = {'n': r['n'], 'p': r['p'], 'c': colores.get(r['clave_color'], 0), 'd': r['desde']}
            if r['unir'] is not None:
                otro = principales[r['unir']]
                if tuple(otro['nombre']) not in indice_de_nombre:
                    indice_de_nombre[tuple(otro['nombre'])] = len(nombres)
                    nombres.append(list(otro['nombre']))
                g['properties'].update(n=indice_de_nombre[tuple(otro['nombre'])], c=color_principal.get(otro['id'], 0), mismo=otro['id'])
            if r['hasta'] is not None:
                g['properties']['h'] = r['hasta']

        # 4. Nombres: uno por estado en cada mapa (y por cada parte grande, como Homo sapiens en cada continente); uno
        #    por relleno. Si en un mapa hay formas con fechas propias, por tramos de años: [lon, lat, n, z, tam, d, h].
        etiquetas = {}
        for orden, (anio, formas) in enumerate(mapas):
            if astronomico(anio) >= desde:
                continue
            inicio = astronomico(anio)
            fin = min(astronomico(mapas[orden + 1][0]) if orden + 1 < len(mapas) else desde, desde)
            cortes = sorted({inicio, fin} | {f[k] for f in formas for k in ('d', 'h') if k in f and inicio < f[k] < fin})
            puntos = {}  # (lon, lat, n, z, tam) → [[d, h], …]
            for d, h in zip(cortes, cortes[1:]):
                por_n = collections.defaultdict(list)
                for f in formas:
                    if f['n'] >= 0 and f.get('d', inicio) <= d and h <= f.get('h', fin):
                        por_n[f['n']].append(f.get('geo_hoy', f['geo']))  # el nombre, en la tierra de hoy (no en la plataforma)
                for n, geos in por_n.items():
                    for punto in puntos_para_nombre(unary_union(geos)):
                        tramos = puntos.setdefault((punto[0], punto[1], n, punto[2], punto[3]), [])
                        if tramos and tramos[-1][1] == d:
                            tramos[-1][1] = h  # el mismo nombre en el mismo sitio que en el tramo anterior: uno solo
                        else:
                            tramos.append([d, h])
            filas = []
            for clave, tramos in puntos.items():
                for d, h in tramos:
                    filas.append(list(clave) if (d, h) == (inicio, fin) else [*clave, d, h])
            filas.sort(key=lambda q: -q[4])
            etiquetas[objeto_de[anio]] = filas
        etiquetas_rellenos = [punto_para_nombre(r['geo']) for r in rellenos]

        # 5. Costas y costuras.
        # Las líneas de los mapas extendidos que cruzan la tierra que estaba al aire son fronteras, no costa. Una línea
        # que también usa un mapa sin extender (en él va por la costa de hoy, y es costa) se duplica, y cada copia se
        # clasifica con lo suyo: si no, la costa de un mapa posterior cortaba una frontera de la prehistoria (en el
        # golfo de Suez, seco hace 15 000 años, la frontera de Homo sapiens se quedaba a medias).
        def usos():
            en_extendidos, en_otros = set(), set()
            for objeto, datos_obj in topo['objects'].items():
                for g in datos_obj['geometries']:
                    (en_extendidos if objeto in extendidos else en_otros).update(a if a >= 0 else ~a for a in arcos_de(g))
            return en_extendidos, en_otros
        en_extendidos, en_otros = usos()
        es_tierra_antigua = tierra_emergida.tierra_antigua(costas) if costas and extendidos else None
        arcos_grados = arcos_topojson(topo) if es_tierra_antigua else []
        copia_de = {}
        for a in sorted(en_extendidos & en_otros):
            # Solo si en algún punto cambiaría su clase (si pasa por tierra que estaba al aire).
            if es_tierra_antigua(arcos_grados[a][:, 0], arcos_grados[a][:, 1]).any():
                copia_de[a] = len(topo['arcs'])
                topo['arcs'].append(topo['arcs'][a])

        def a_la_copia(x):
            if isinstance(x, int):
                a = x if x >= 0 else ~x
                return x if a not in copia_de else copia_de[a] if x >= 0 else ~copia_de[a]
            return [a_la_copia(y) for y in x]
        for objeto in extendidos:
            for g in topo['objects'][objeto]['geometries']:
                if 'arcs' in g:
                    g['arcs'] = a_la_copia(g['arcs'])
        en_extendidos, en_otros = usos()
        print(f'Líneas compartidas entre mapas extendidos y sin extender: {len(copia_de)} (duplicadas)')
        paleo = [a in en_extendidos and a not in en_otros for a in range(len(topo['arcs']))]
        costa = partir_arcos(topo, paleo=paleo, es_tierra_antigua=es_tierra_antigua if any(paleo) else None)

        # 6. Los rellenos de antes de 1800, para coser_fronteras.py; en base/, los de 1800 en adelante.
        (TMP / 'rellenos.topo.json').write_text(json.dumps(topo_r, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        # Qué era cada entidad (herramientas/clases.csv); las piezas unidas a un estado principal son de él.
        clases = [clase_de('historical-basemaps' if i < nombres_propios else 'cliopatria', n[0]) for i, n in enumerate(nombres)]
        clase_de_nombre = {tuple(n): c for n, c in zip(nombres, clases)}
        (TMP / 'rellenos-indice.json').write_text(json.dumps({'nombres': nombres, 'clases': clases, 'etiquetas': etiquetas_rellenos}, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        # (Se parten antes de quitar ninguno: donde se cruza el borde de uno de antes, la línea queda también partida, y
        # cuanto más cortos son los tramos, mejor decide la app.)
        costa_r = partir_por_costuras(topo_r, partir_arcos(topo_r), [topo_clio, topo_ohm])
        topo_r, quedan, costa_r = rellenos_desde(topo_r, costa_r, FIN_CLIOPATRIA)
        costura, junto = costuras(topo_r, costa_r, [rellenos[i] for i in quedan], topo_ohm)
        nombres_base = renumerar_nombres(nombres, topo, topo_r, etiquetas)

        SALIDA.mkdir(parents=True, exist_ok=True)
        (SALIDA / 'fronteras.topo.json').write_text(json.dumps(topo, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        (SALIDA / 'rellenos.topo.json').write_text(json.dumps(topo_r, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        indice = {
            'fuente': {'nombre': 'historical-basemaps', 'url': 'https://github.com/aourednik/historical-basemaps',
                       'commit': commit, 'fecha': fecha, 'licencia': 'GPL-3.0'},
            'instantaneas': instantaneas,
            'hasta': desde,  # el último mapa se ve hasta aquí; después, las fronteras cosidas y, desde 1800, OHM y los rellenos
            'nombres': nombres_base,
            'clases': ''.join(str(clase_de_nombre[tuple(n)]) for n in nombres_base),  # de cada nombre: su número en CLASES (fronteras_comun.py)
            'etiquetas': etiquetas,
            'costa': base64.b64encode(bitset(costa)).decode('ascii'),
            'rellenos': {
                'etiquetas': [etiquetas_rellenos[i] for i in quedan],
                'costa': base64.b64encode(bitset(costa_r)).decode('ascii'),
                'costuraOhm': costura,  # arcos de los rellenos que van por una línea de OHM (arco → esas líneas)
                'juntoOhm': junto,      # líneas de OHM con un relleno al otro lado (línea → rellenos)
            },
        }
        (SALIDA / 'indice.json').write_text(json.dumps(indice, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        shutil.copy(fuente / 'LICENSE', SALIDA / 'LICENSE.txt')

    traducidos = sum(1 for n in nombres[:nombres_propios] if n[1] != n[0] or n[2] != n[0])
    escribir_fuentes(commit, fecha, len(instantaneas), nombres_propios, traducidos, descartadas, desde, desde_ohm, len(rellenos),
                     correcciones, sorted(anio for anio, _ in mapas if objeto_de[anio] in extendidos), poblamiento, cuentas, fechas, siguen,
                     len(nombres) - nombres_propios)
    tamano = sum((SALIDA / a).stat().st_size for a in ('fronteras.topo.json', 'rellenos.topo.json', 'indice.json'))
    print(f'{len(instantaneas)} mapas (antes del año {desde}) y {len(rellenos)} rellenos ({len(quedan)} desde {FIN_CLIOPATRIA}), {len(nombres)} nombres '
          f'({traducidos} traducidos), {tamano / 1e6:.1f} MB; ahora, herramientas/coser_fronteras.py')
    for motivo, n in descartadas.items():
        print(f'  descartadas: {n} ({motivo})')


def fecha_legible(anio):
    """Año astronómico → «1500 a. C.» o «1500»; los de antes del 10 000 a. C., en años antes del presente (1950)."""
    if anio < -9999:
        return f'hace {round((1950 - anio) / 1000) * 1000:,} años'.replace(',', ' ')
    return f'{1 - anio} a. C.' if anio <= 0 else str(anio)


def escribir_fuentes(commit, fecha, n_mapas, n_nombres, traducidos, descartadas, desde, desde_ohm, n_rellenos, correcciones, extendidos,
                     poblamiento, cuentas, fechas, siguen, de_principal=0):
    lineas = '\n'.join(f'  - {motivo}: {n} formas.' for motivo, n in descartadas.items())
    quitadas = sorted({(hb, pr) for hb, pr, a in cuentas if a == 'quitar'})
    unidas = sorted({(hb, pr) for hb, pr, a in cuentas if a == 'unir'})
    ejemplos = ', '.join(f'{hb} junto a {pr}' for hb, pr in quitadas if hb in ('Carthaginian Empire', 'Axum', 'Elam'))
    lista_unidas = '; '.join(f'{hb} → {pr}' for hb, pr in unidas) or 'ninguna'

    def cambio(c):
        partes = ['no se usa' if c['nombre'] == '-' else f'se llama «{c["nombre"]}»' if c['nombre'] else '']
        if c['desde'] is not None:
            partes.append(f'se ve desde el {fecha_legible(c["desde"])}')
        if c['hasta'] is not None:
            partes.append(f'se ve hasta {fecha_legible(c["hasta"])}' if c['hasta'] < -9999 else f'se ve hasta el {fecha_legible(c["hasta"])}')
        return ', '.join(x for x in partes if x)
    corregidas = '\n'.join(f'  - `{id_}`: {cambio(c).rstrip(".")}. Por qué: {c["motivo"].rstrip(".")}.' for id_, c in correcciones.items())

    def tramo(regla):
        if regla['nuevo'] == '-':
            return 'no se usa'
        d, h = (None if x is None else fecha_legible(x) for x in (regla['desde'], regla['hasta']))
        años = f'del {d} al {h}' if d and h else f'desde el {d}' if d else f'hasta el {h}' if h else ''
        return ', '.join(x for x in (años, f'se llama «{regla["nuevo"]}»' if regla['nuevo'] else '') if x)
    por_fechas = '\n'.join(f'  - {nombre}: {tramo(regla).rstrip(".")}. Por qué: {regla["motivo"].rstrip(".")}.' for nombre, reglas in fechas.items() for regla in reglas)

    def llegada(fila):
        if fila['llegada'] is None:
            return 'Homo sapiens desde el principio del mapa'
        if fila['llegada'] == '-':
            return 'sin nombre (no llega antes del mapa siguiente)'
        return f'Homo sapiens desde {fecha_legible(fila["llegada"])}'
    pobladas = '\n'.join(f'  - {fila["zona"].replace("-", " ").capitalize()}: {llegada(fila).rstrip(".")}. Por qué: {fila["motivo"].rstrip(".")}.'
                          for fila in poblamiento)
    de_historia = lambda a: f'{-a} a. C.' if a < 0 else str(a)  # noqa: E731
    mapas_extendidos = ', '.join(map(de_historia, extendidos)) or 'ninguno'
    seguidos = '\n'.join(f'  - {nombre}: en {"los mapas" if len(años) > 1 else "el mapa"} de {", ".join(map(de_historia, años)).rstrip(".")}.' for nombre, años in siguen.items())
    inicio = f'{1 - desde} a. C.' if desde <= 0 else str(desde)
    (SALIDA / 'FUENTES.md').write_text(f"""# Fronteras históricas: historical-basemaps

- Fuente: [historical-basemaps](https://github.com/aourednik/historical-basemaps), de André Ourednik y colaboradores, versión del {fecha} (commit `{commit[:12]}`).
- Licencia: **GPL-3.0** (ver `LICENSE.txt`). `fronteras.topo.json`, `rellenos.topo.json` y `cosidas.json` son obras derivadas de esos datos y se distribuyen con la misma licencia; el resto de la app no.
- Qué es: 59 mapas del mundo, del 123000 a. C. a 2012, uno cada uno o varios siglos. El propio autor advierte de que son aproximados, pensados para la escala de un continente.
- Generado con `herramientas/importar_fronteras.py`:
  - {n_mapas} mapas se ven tal cual, hasta el {inicio}, cuando empieza Cliopatria (`FUENTES-CLIOPATRIA.md`).
  - Desde ahí, los «rellenos» ({n_rellenos} piezas): año a año, las partes de los estados de historical-basemaps que no cubre ningún estado de la fuente principal (Cliopatria hasta {desde_ohm}; OpenHistoricalMap desde entonces, ver `FUENTES-OHM.md`). Los de antes de {desde_ohm} se encajan después con Cliopatria (`cosidas.json`: ver `FUENTES-COSIDAS.md`); los de {desde_ohm} en adelante están en `rellenos.topo.json`. Antes de {desde_ohm}, un estado de historical-basemaps ocupado en más de un {round(MAX_CUBIERTO * 100)} % por Cliopatria no rellena nada: su mapa es de otra época y lo que quedara de él sería un resto anacrónico (un pueblo o una cultura, en más de un {round(MAX_CUBIERTO_PUEBLO * 100)} %: la gente sigue viviendo donde no hay ningún estado). Los bordes de los de {desde_ohm} en adelante que van por una línea de OpenHistoricalMap (costuras) se parten donde empiezan y acaban de ir por ella; la app solo los dibuja si esa línea no se dibuja (es costa, la tapa otro estado o no existe en ese año), para que el contorno del relleno no quede abierto.
  - El mismo estado con otra extensión (`herramientas/rellenos_mismo_estado.csv`, parejas revisadas a mano): lo que sobra de un estado de historical-basemaps junto a ese mismo estado en la fuente principal no se dibuja como un estado aparte, con su propio color y una frontera entre los dos. En {len(quitadas)} parejas manda la fuente principal y lo que sobra junto a ella se quita: el Egipto de Cliopatria es el valle del Nilo y el delta, y los desiertos de los lados que historical-basemaps le añade quedan sin estado; otros ejemplos: {ejemplos}. Las partes que no tocan al estado principal se quedan. En {len(unidas)}, a la fuente principal le falta ese territorio y se queda con el nombre y el color de su estado: {lista_unidas}.
  - Costas: la tierra junto a la costa que queda fuera de todo estado (las costas del original son más toscas que las del mapa) pasa al estado más cercano, hasta unos 30 km de él; los huecos pequeños y vacíos dentro de un estado (lagos dibujados más grandes) se tapan.
  - Rendijas entre vecinos: muchas fronteras están dibujadas dos veces, una por cada lado, y no casan. Los solapes pasan al estado menor; los huecos sin estado de menos de unos {ANCHO_RENDIJA} km de ancho entre dos o más estados se reparten entre ellos por cercanía; y en las uniones en T (el vértice donde se juntan tres estados que falta en el contorno del tercero) se añade el vértice. Así los vecinos comparten una sola frontera.
  - Todas las formas de todos los mapas van en una sola topología (cada frontera y cada costa se guarda una vez; antes se juntan los vértices casi iguales), simplificadas a unos 500 m y con las coordenadas a unos 40 m.
- Nombres: {n_nombres}, en inglés en el original; {traducidos} traducidos al español y al alemán con `herramientas/fronteras_nombres.csv`. Los demás (casi siempre nombres propios de pueblos) se escriben igual en los tres idiomas. {f'Además, {de_principal} de la fuente principal, ya en los tres idiomas, para los rellenos que se quedan con el nombre de uno de sus estados.' if de_principal else ''}
- Descartado al importar:
{lineas}
- Corregido a mano (errores claros de historical-basemaps, como anacronismos o erratas; `herramientas/fronteras_correcciones.csv`). Las fechas acortan las del mapa de cada forma, que sin corrección se ve hasta el mapa siguiente:
{corregidas}
- Fechas de cada nombre (`herramientas/fronteras_fechas.csv`): los mapas están a uno o varios siglos unos de otros y cada uno se ve hasta el siguiente, así que muchas culturas salían siglos antes de empezar o después de acabar. En todos los mapas, estos nombres solo se ven en sus años (fuera de ellos, ahí no se dibuja nada):
{por_fechas}
- En los Andes, los mapas del 1000 al 1200 siguen poniendo a los huari y a Tiahuanaco, que ya habían caído: ahí se usa el del 1279 (estados y jefaturas, reinos aimaras). Y los de 1715, 1783 y 1800 se olvidan del reino de Benín, que duró hasta 1897: ahí sigue el de 1700.
- En América, el mapa de 1500 no se usa: sigue el de 1492. El de 1492 tiene cientos de pueblos, uno por uno (historical-basemaps no dice de dónde; por los nombres, seguramente de [Native Land Digital](https://native-land.ca), que recoge los territorios que hoy cuentan como suyos esos pueblos, no fronteras de la época), y el de 1530 también en Norteamérica; el de 1500, entre los dos, volvía a «cazadores-recolectores del este» y parecidos.
- Pueblos que siguen: los mapas son de manos distintas, y un pueblo falta a veces en uno o en varios seguidos sin que en su sitio haya nadie; al mover el tiempo, se iba y volvía. Si está en un mapa y en otro posterior, con menos de {MAX_SALTO} años sin él, sigue ahí en los de en medio: en la tierra que ocupa en los dos y no es de nadie (si queda libre al menos un trozo de {MIN_SALTO[0]} km² y {MIN_SALTO[1]} km de ancho). Y unos pocos siguen siempre, y hasta 1800, porque esos mapas los olvidan durante siglos o dejan de dibujarlos en 1530, cuando en África, Arabia y Siberia solo traen estados ({', '.join(leer_traducciones().get(n, (n,))[0].lower() for n in SIGUEN)}). Eso no está en historical-basemaps, es una interpolación:
{seguidos}
- Qué era cada entidad (`herramientas/clases.csv`, revisado a mano nombre a nombre y comparado con lo que dice Wikidata de cada uno; las dudosas, con el motivo): un estado, una confederación o imperio de las estepas, una zona de influencia, un pueblo, una cultura arqueológica o varias ciudades sin gobierno común. Solo los estados llevan línea y color; lo demás va con una trama fina que se apaga hacia el borde, porque sus límites no se conocen o no existían. Lo que no está en esa lista es un pueblo.
- Homo sapiens en el mapa del 123000 a. C. (`herramientas/fronteras_poblamiento.csv`): ese mapa se ve hasta el del 10 000 a. C. y solo pone a Homo sapiens en el norte y el este de África y en el sur de Arabia (el resto del mundo, sin nombre, salvo los neandertales y Homo erectus). Para que encaje con lo que se sabe, Homo sapiens llega a cada región en su época: las formas sin nombre se parten por regiones (cada parte, por su punto interior, a la primera zona cuya caja lo contiene) y, desde la llegada, son Homo sapiens; los territorios de los neandertales y de Homo erectus tienen una copia que es Homo sapiens desde la llegada. Las fechas son redondeadas, de los yacimientos o fósiles más antiguos aceptados de cada región, y se cuentan en años antes del presente (1950):
{pobladas}
- Prehistoria: los mapas de antes del 5300 a. C. ({mapas_extendidos}) están dibujados con las costas de hoy, pero entonces el mar estaba más bajo (ver `../costas/FUENTES.md`). La tierra que estaba al aire mientras se ve cada mapa (y hoy es mar) se reparte entre sus entidades: cada lugar va a la forma del mapa más cercana de las que están unidas a él por la tierra de entonces y, si es de una entidad, a ella (`herramientas/tierra_emergida.py`, en una rejilla de Mercator de unos 10 km, suavizada; un banco o una isla al otro lado del mar se queda sin entidad); una isla de hoy que el mapa no dibuja (Qeshm, Wrangel…) se reparte con lo de alrededor si entonces estaba unida a ello, y los huecos pequeños que quedan entre entidades (donde se juntan tres, o en un estrecho) van a la que más borde comparte con cada uno. La app dibuja el mar de cada época encima, así que solo se ve lo que entonces estaba al aire. Las líneas de esas entidades que cruzan esa tierra son fronteras, no costa; las que van por su borde con el mar de entonces, costa.
- Precisión: las fronteras marcadas como aproximadas (`BORDERPRECISION` 1 y 2) se dibujan difuminadas; las fijadas por tratados (3), nítidas.
- Correcciones propias: en `base/propio/fronteras.geojson` del repositorio de datos (ver su esquema).
""", encoding='utf-8')


if __name__ == '__main__':
    main()
