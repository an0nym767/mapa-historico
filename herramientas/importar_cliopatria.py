"""Importa los estados de Cliopatria (Seshat) del 3400 a. C. a 1800 a base/fronteras/.

Uso:
    python3 herramientas/importar_cliopatria.py [--fuente RUTA]

RUTA es cliopatria.geojson, el cliopatria.geojson.zip del repositorio o una
copia del repositorio; sin --fuente, se clona.

Cliopatria (https://github.com/Seshat-Global-History-Databank/cliopatria, del
proyecto Seshat; licencia CC BY 4.0) tiene más de 1600 entidades políticas, del
3400 a. C. a hoy, en filas: cada una, las fronteras de una entidad durante unos
años (la mitad de las filas, 8 años o menos). Antes de 1800 es mucho más fina
en el tiempo que historical-basemaps, que tiene un mapa cada uno o varios
siglos. Este script:

- toma las entidades hasta 1800 (desde ahí manda OpenHistoricalMap), no las
  relaciones (como «alianza entre Elam y Babilonia»);
- las agrupaciones (nombre entre paréntesis, como «(Holy Roman Empire)») no se
  pintan, porque sus miembros las cubren enteras: solo ponen su nombre y, si
  son un mismo estado o imperio (no un conjunto de reinos rivales, como las
  taifas), el color de todos sus miembros;
- junta las formas de todas las filas en una sola topología con mapshaper
  (cada frontera se guarda una vez), simplificada a unos 500 m;
- traduce los nombres con herramientas/cliopatria_nombres.csv (y, si no están
  ahí, con los de historical-basemaps);
- corrige los años de las filas de herramientas/cliopatria_correcciones.csv,
  donde Cliopatria (que va por siglos en la Antigüedad) se equivoca claramente
  (el Egipto de las pirámides de Guiza no es del período dinástico temprano),
  y con herramientas/cliopatria_partes.csv pasa a otra entidad la parte de
  algunas filas que no era suya (Ática y Beocia, de la Corona de Aragón al
  Ducado de Atenas después de 1388);
- da a cada fila una id («clio-neo-assyrian-empire-700ac»: nombre y primer año
  de la fila), un color (el que tiene en historical-basemaps si se llama igual,
  y distinto del de sus vecinos) y un punto para escribir su nombre;
- marca qué líneas son costa, cuáles caen dentro de otro estado y cuáles
  tienen otro estado a pocos km al otro lado (por tierra: el de enfrente de
  un estrecho no cuenta), como en importar_ohm.py.

Los colores de las filas que ya estaban en base/fronteras/clio.topo.json se
conservan (--colores-nuevos los vuelve a repartir de cero).

Escribe base/fronteras/clio.topo.json, clio-indice.json, FUENTES-CLIOPATRIA.md y
LICENSE-CLIOPATRIA.txt, y deja en tmp/clio-formas.pkl las formas de cada fila
para importar_fronteras.py, que rellena con historical-basemaps lo que
Cliopatria no cubre. Necesita Node (usa mapshaper con npx), shapely 2 y, sin
--fuente, git.
"""

import argparse
import base64
import collections
import csv
import io
import json
import pickle
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

import shapely
from shapely.geometry import mapping, shape

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fronteras_comun import (Rejilla, arcos_topojson, bitset, clasificar_lineas, colorear, colores_de_historical_basemaps,  # noqa: E402
                             etiquetas_por_tiempo, partir_topologia, punto_para_nombre, rangos, se_solapan)
from importar_fronteras import (astronomico, etiqueta_anio, forma_de, leer_traducciones, legible, mapshaper,  # noqa: E402
                                slug, solo_poligonos)

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'fronteras'
TMP = RAIZ / 'tmp'
REPOSITORIO = 'https://github.com/Seshat-Global-History-Databank/cliopatria.git'
HASTA = 1800                 # desde aquí, OpenHistoricalMap
PRECISA_DESDE = 1500         # antes, las fronteras se dibujan como aproximadas (difuminadas)
# Las costas de Cliopatria son toscas: un borde de una sola entidad a menos de estos km de la costa es costa
# (no un borde contra tierra sin estado, que se desvanecería); la app rellena con su color lo que queda hasta el mar.
CERCA_COSTA_CLIO = 20
# Nombres que Cliopatria da a una fila de otra entidad: el Imperio neoasirio de 650 a 616 a. C.,
# con Egipto, sale como «Assyrian Egypt» (con la misma id de Wikidata que el imperio).
ALIAS = {'Assyrian Egypt': 'Neo-Assyrian Empire'}
# Agrupaciones que son un mismo estado o imperio: sus miembros llevan su color. Si una fila es
# miembro de varias, manda la primera de esta lista (la más concreta: Austria, en el Imperio y
# en la monarquía de los Habsburgo, lleva el color de los Habsburgo).
PARAGUAS_COLOR = [
    '(Habsburg Monarchy)', '(Kingdom of Bohemia)', '(Kingdom of England)', '(Kingdom of France)', '(Kingdom of Poland)',
    '(Duchies of Poland)', '(Polish-Lithuania Kingdom)', '(Kalmar Union)', '(Spanish Empire)', '(Portuguese Empire)',
    '(Dutch Republic)', '(British Empire)', '(Batavian Republic)', '(French First Republic)', '(French Directory)', '(Bahrain)',
    '(Delhi Sultanate)', '(Merovingian Empire)', '(Kingdom of the Franks)', '(Carolingian Empire)', '(Macedonian Empire)',
    '(Phoenician Empire)', '(Holy Roman Empire)',
]


def leer_correcciones():
    """
    Años corregidos de algunas filas: {id: (desde, hasta, motivo)}, en años
    históricos como los de Cliopatria (desde, el primero; hasta, el último), o
    None si no cambia.
    """
    with open(Path(__file__).with_name('cliopatria_correcciones.csv'), encoding='utf-8') as f:
        return {fila['id']: (int(fila['desde']) if fila['desde'] else None, int(fila['hasta']) if fila['hasta'] else None, fila['motivo'])
                for fila in csv.DictReader(f)}


def leer_partes():
    """
    Partes de filas que eran de otra entidad (herramientas/cliopatria_partes.csv):
    [{filas, desde, hasta, zona, entidad, motivo}], con los años en astronómicos
    ([desde, hasta), como las filas) y la zona como forma de shapely. `filas` es
    una id o el principio de varias acabado en «*»; `zona`, una caja («lon0 lat0
    lon1 lat1») o un polígono («lon lat, lon lat, …»).
    """
    partes = []
    with open(Path(__file__).with_name('cliopatria_partes.csv'), encoding='utf-8') as f:
        for fila in csv.DictReader(f):
            numeros = [float(x) for x in re.split(r'[\s,]+', fila['zona'].strip())]
            if len(numeros) == 4:
                zona = shapely.box(*numeros)
            else:
                zona = shapely.Polygon(list(zip(numeros[::2], numeros[1::2])))
            partes.append({'filas': fila['filas'], 'desde': astronomico(int(fila['desde'])), 'hasta': astronomico(int(fila['hasta'])) + 1,
                           'años': (int(fila['desde']), int(fila['hasta'])), 'zona': zona, 'entidad': fila['entidad'], 'motivo': fila['motivo']})
    return partes


def historico(anio):
    """Año astronómico → histórico (sin año 0): el 0 es el 1 a. C."""
    return anio - 1 if anio <= 0 else anio


def aplicar_partes(filas, partes):
    """
    Pasa a otra entidad la parte de las filas que cae en la zona de cada
    corrección, en sus años: si la fila dura más, se parte en el tiempo (antes
    y después sigue igual). El resto de la fila conserva su id en sus años (o
    la id con el año en que empieza, si la fila se partió); la parte es una
    fila nueva con la id del resto y el nombre de la entidad. Devuelve las
    filas y cuántas filas cambió cada corrección.
    """
    cuantas = collections.Counter()
    for k, parte in enumerate(partes):
        patron = parte['filas']
        coincide = (lambda i: i.startswith(patron[:-1])) if patron.endswith('*') else (lambda i: i == patron)
        plantilla = next((f for f in filas if f['nombre_en'] == parte['entidad']), None)
        nuevas = []
        for fila in filas:
            a, b = max(fila['desde'], parte['desde']), min(fila['hasta'], parte['hasta'])
            trozo = solo_poligonos(fila['geo'].intersection(parte['zona'])) if coincide(fila['id']) and a < b else None
            if trozo is None or trozo.is_empty or trozo.area < 1e-6:
                nuevas.append(fila)
                continue
            if fila['desde'] < a:
                nuevas.append({**fila, 'hasta': a})
            if b < fila['hasta']:
                nuevas.append({**fila, 'desde': b, 'anio': historico(b), 'id': f"{fila['id']}-{etiqueta_anio(historico(b))}"})
            id_resto = fila['id'] if fila['desde'] >= a else f"{fila['id']}-{etiqueta_anio(historico(a))}"
            resto = solo_poligonos(fila['geo'].difference(parte['zona']))
            if not resto.is_empty:
                nuevas.append({**fila, 'desde': a, 'hasta': b, 'anio': historico(a), 'id': id_resto, 'geo': resto})
            nuevas.append({
                **fila, 'original': parte['entidad'], 'nombre_en': parte['entidad'], 'desde': a, 'hasta': b, 'anio': historico(a),
                'id': f"{id_resto}-{slug(parte['entidad'])}", 'geo': trozo,
                'miembro_de': list(plantilla['miembro_de']) if plantilla else [], 'wikidata': plantilla['wikidata'] if plantilla else '',
            })
            cuantas[k] += 1
        filas = nuevas
    ids = [f['id'] for f in filas]
    assert len(ids) == len(set(ids)), 'cliopatria_partes.csv: dos filas con la misma id'
    return filas, cuantas


def colores_previos(filas):
    """{clave de color: color} de las filas que ya estaban en base/fronteras/clio.topo.json (por su id)."""
    ruta = SALIDA / 'clio.topo.json'
    if not ruta.exists():
        return {}
    anteriores = {g['id']: g['properties'].get('c', 0) for o in json.loads(ruta.read_text(encoding='utf-8'))['objects'].values()
                  for g in o['geometries'] if g.get('id')}
    previos = {}
    for f in filas:
        if f['id'] in anteriores:
            previos.setdefault(f['clave'], anteriores[f['id']])
    return previos


def corregir_anios_ya_importados():
    """
    Aplica herramientas/cliopatria_correcciones.csv al base/fronteras/clio.topo.json
    que ya hay (solo los años, «d» y «h», de esas filas), sin volver a importar:
    así no cambia nada más (volver a importarlo todo repartiría los colores de
    otra manera si han cambiado los de historical-basemaps, que hacen de
    semilla).
    """
    ruta = SALIDA / 'clio.topo.json'
    topo = json.loads(ruta.read_text(encoding='utf-8'))
    correcciones = leer_correcciones()
    vistas = set()
    for g in next(iter(topo['objects'].values()))['geometries']:
        if g.get('id') not in correcciones:
            continue
        desde, hasta, _ = correcciones[g['id']]
        if desde is not None:
            g['properties']['d'] = astronomico(desde)
        if hasta is not None:
            g['properties']['h'] = min(astronomico(hasta) + 1, HASTA)
        vistas.add(g['id'])
    if set(correcciones) - vistas:
        sys.exit(f'cliopatria_correcciones.csv: no hay ninguna fila {sorted(set(correcciones) - vistas)}')
    ruta.write_text(json.dumps(topo, separators=(',', ':')), encoding='utf-8')
    print(f'{len(vistas)} filas corregidas en {ruta.relative_to(RAIZ)}')


def leer_nombres():
    """Traducciones propias de los nombres de Cliopatria: inglés → (español, alemán)."""
    with open(Path(__file__).with_name('cliopatria_nombres.csv'), encoding='utf-8') as f:
        return {fila['en']: (fila['es'], fila['de']) for fila in csv.DictReader(f)}


def leer_fuente(ruta):
    """Las features de Cliopatria desde un .geojson, el .zip o la carpeta del repositorio."""
    if ruta.is_dir():
        ruta = ruta / 'cliopatria.geojson.zip'
    if ruta.suffix == '.zip':
        with zipfile.ZipFile(ruta) as z:
            nombre = next(n for n in z.namelist() if n.endswith('.geojson'))
            return json.load(io.TextIOWrapper(z.open(nombre), encoding='utf-8'))['features']
    return json.loads(ruta.read_text(encoding='utf-8'))['features']


def version_de(carpeta):
    """Versión (etiqueta de git) y fecha del último commit de la copia del repositorio, si lo es."""
    if not (carpeta / '.git').exists():
        return '', ''
    git = lambda *a: subprocess.run(['git', '-C', str(carpeta), *a], capture_output=True, text=True).stdout.strip()  # noqa: E731
    return git('describe', '--tags', '--always'), git('log', '-1', '--format=%cs')


def visible(nombre):
    """El nombre sin los paréntesis de las agrupaciones: «(Holy Roman Empire)» → «Holy Roman Empire»."""
    return nombre[1:-1] if nombre.startswith('(') and nombre.endswith(')') else nombre


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--fuente', type=Path, help='cliopatria.geojson, su .zip o la carpeta del repositorio (si no, se clona)')
    parser.add_argument('--solo-correcciones', action='store_true',
                        help='aplica cliopatria_correcciones.csv al clio.topo.json que ya hay, sin volver a importar')
    parser.add_argument('--colores-nuevos', action='store_true',
                        help='reparte los colores de cero (si no, cada fila conserva el que tenía en base/fronteras/clio.topo.json)')
    args = parser.parse_args()
    if args.solo_correcciones:
        corregir_anios_ya_importados()
        return
    propios, de_hb = leer_nombres(), leer_traducciones()

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        fuente = args.fuente
        if fuente is None:
            fuente = tmp / 'cliopatria'
            subprocess.run(['git', 'clone', '--depth', '1', '-q', REPOSITORIO, str(fuente)], check=True)
        version, fecha = version_de(fuente if fuente.is_dir() else fuente.parent)
        licencia = next((p for p in ((fuente if fuente.is_dir() else fuente.parent) / n for n in ('LICENSE.md', 'LICENSE', 'LICENSE.txt')) if p.exists()), None)
        features = leer_fuente(fuente)

        # 1. Filas: entidades hasta 1800, con años astronómicos ([desde, hasta): la fila de -700 a -676 es [-699, -675)).
        filas, agrupaciones, descartadas = [], [], collections.Counter()
        usadas = collections.Counter()
        for f in features:
            p = f['properties']
            if p.get('Type') != 'POLITY':
                descartadas['relaciones entre entidades'] += 1
                continue
            if p['FromYear'] >= HASTA:
                continue
            nombre = ALIAS.get(p['Name'], p['Name'])
            fila = {
                'original': p['Name'], 'nombre_en': visible(nombre), 'desde': astronomico(p['FromYear']),
                'hasta': min(astronomico(p['ToYear']) + 1, HASTA), 'anio': p['FromYear'],
                'miembro_de': [m.strip() for m in (p.get('MemberOf') or '').split(';') if m.strip()],
                'wikidata': p.get('Wikidata') or '',
            }
            geo = solo_poligonos(shape({'type': f['geometry']['type'], 'coordinates': quitar_z(f['geometry']['coordinates'])}))
            if geo.is_empty:
                descartadas['sin forma'] += 1
                continue
            fila['geo'] = geo
            # Las agrupaciones no tienen forma en la app, solo nombre, y su id lleva «grupo» para no chocar con la de
            # un miembro que se llama igual («(Kingdom of France)» y «Kingdom of France» empiezan el mismo año).
            base = f'clio-{"grupo-" if nombre.startswith("(") else ""}{slug(fila["nombre_en"])}-{etiqueta_anio(p["FromYear"])}'
            usadas[base] += 1
            fila['id'] = base if usadas[base] == 1 else f'{base}-{usadas[base]}'
            (agrupaciones if nombre.startswith('(') else filas).append(fila)
        print(f'{len(filas)} filas de {len({f["nombre_en"] for f in filas})} entidades y {len(agrupaciones)} de agrupaciones, '
              f'del {min(f["anio"] for f in filas)} al {HASTA}')
        # Años corregidos donde Cliopatria se equivoca claramente (la id de la fila no cambia).
        correcciones = leer_correcciones()
        for fila in filas:
            if fila['id'] in correcciones:
                desde, hasta, _ = correcciones[fila['id']]
                fila['años_cliopatria'] = (fila['desde'], fila['hasta'])  # para los colores (paso 7)
                if desde is not None:
                    fila['desde'] = astronomico(desde)
                if hasta is not None:
                    fila['hasta'] = min(astronomico(hasta) + 1, HASTA)
        sin_fila = sorted(set(correcciones) - {f['id'] for f in filas})
        if sin_fila:
            sys.exit(f'cliopatria_correcciones.csv: no hay ninguna fila {sin_fila}')
        # Partes de filas que eran de otra entidad (Ática y Beocia no eran de la Corona de Aragón después de 1388).
        partes = leer_partes()
        filas, cuantas = aplicar_partes(filas, partes)
        for k, parte in enumerate(partes):
            if not cuantas[k]:
                sys.exit(f"cliopatria_partes.csv: «{parte['filas']}» no tiene ninguna fila con algo en su zona en {parte['años']}")
        print(f'  partes pasadas a otra entidad: {sum(cuantas.values())} filas')

        # 2. Topología: todas las filas en un TopoJSON con las fronteras compartidas, simplificado a unos 500 m.
        capa = tmp / 'clio.geojson'
        capa.write_text(json.dumps({'type': 'FeatureCollection', 'features': [
            {'type': 'Feature', 'properties': {'id': f['id']}, 'geometry': mapping(f['geo'])} for f in filas]}), encoding='utf-8')
        topo = mapshaper([str(capa)], tmp / 'clio.topo.json', simplificar=True)
        geometrias = topo['objects']['clio']['geometries']
        assert [g.get('id') for g in geometrias] == [f['id'] for f in filas], 'mapshaper ha cambiado el orden de las filas'

    # 3. Nombres, identidad (por nombre) y clave de color (la de su agrupación si es un mismo estado).
    nombres, num = [], {}

    def numero(en):
        if en not in num:
            es, de = propios.get(en) or de_hb.get(en) or (en, en)
            num[en] = len(nombres)
            nombres.append([legible(en), legible(es), legible(de)])
        return num[en]
    for f in filas + agrupaciones:
        f['n'] = numero(f['nombre_en'])
        f['identidad'] = f['nombre_en']
        grupo = next((g for g in PARAGUAS_COLOR if g in f['miembro_de']), None)
        f['clave'] = f'grupo-{grupo}' if grupo else f'nombre-{f["nombre_en"]}'
    traducidos = sum(1 for n in nombres if n[1] != n[0] or n[2] != n[0])

    # 4. Formas simplificadas (las que verá la app) y sus celdas, para los cálculos de abajo y los rellenos.
    arcos = arcos_topojson(topo)
    rejilla = Rejilla()
    for f, g in zip(filas, geometrias):
        f['forma'] = forma_de(g, arcos)
        f['celdas'] = rejilla.celdas(f['forma'])
        f['centros'] = []

    # 5. Qué hay al otro lado de cada punto de cada arco: el mar, otra entidad que lo contiene u otra con su línea
    #    a pocos km (dos vecinas no suelen compartir su línea). Los arcos se parten donde cambia, para que la app lo
    #    decida tramo a tramo. Costa: en el agua o pegados a ella; los de una sola entidad, también a menos de
    #    CERCA_COSTA_CLIO km si no tienen ninguna vecina cerca.
    por_arco = arcos_por_pieza(geometrias, filas)
    entre = [any(a['identidad'] != b['identidad'] and se_solapan(a, b) for i, a in enumerate(por_arco.get(k, [])) for b in por_arco[k][i + 1:])
             for k in range(len(arcos))]
    indice = {id(f): k for k, f in enumerate(filas)}
    duenos = [[indice[id(f)] for f in por_arco.get(k, [])] for k in range(len(arcos))]
    etiquetas = partir_topologia(topo, clasificar_lineas(arcos, duenos, filas, entre, CERCA_COSTA_CLIO, por_tierra=True))
    arcos = arcos_topojson(topo)
    costa = [e[0] for e in etiquetas]
    dentro = {a: list(e[1]) for a, e in enumerate(etiquetas) if not e[0] and e[1]}
    paralelos = {a: rangos(e[3]) for a, e in enumerate(etiquetas) if not e[0] and e[3]}
    costa_posible = [not e[0] and e[4] for e in etiquetas]

    # 6. Nombres del mayor cuando tiene otro menor dentro.
    por_tiempo = etiquetas_por_tiempo(filas)
    print(f'  {len(arcos)} líneas ({sum(costa)} de costa); {len(dentro)} dentro de otra entidad; {len(paralelos)} con otra al lado; '
          f'{len(por_tiempo)} entidades con otra dentro a la vez')

    # 7. Colores: distintos entre vecinos a la vez (a menos de ~2 km); el de historical-basemaps si se llama igual.
    #    Con los años de Cliopatria, sin las correcciones: así una corrección no cambia los colores de todo el mapa
    #    (el reparto es en cadena), y una fila corregida ocupa los años de otra fila del mismo sitio.
    def a_la_vez(a, b):
        (ad, ah), (bd, bh) = a.get('años_cliopatria', (a['desde'], a['hasta'])), b.get('años_cliopatria', (b['desde'], b['hasta']))
        return ad < bh and bd < ah
    vecinos = collections.defaultdict(set)
    arbol = shapely.STRtree([f['forma'] for f in filas])
    for k, f in enumerate(filas):
        vecinos[f['clave']]
        for j in arbol.query(f['forma'], predicate='dwithin', distance=0.02):
            o = filas[j]
            if j != k and o['clave'] != f['clave'] and a_la_vez(f, o):
                vecinos[f['clave']].add(o['clave'])
                vecinos[o['clave']].add(f['clave'])
    color_hb = colores_de_historical_basemaps()
    semillas = {}
    for f in filas:
        nombre_es = nombres[f['n']][1] if f['clave'].startswith('nombre-') else nombres[numero(visible(f['clave'][6:]))][1]
        if f['clave'] not in semillas and nombre_es in color_hb:
            semillas[f['clave']] = color_hb[nombre_es]
    # Los de la importación anterior se conservan tal cual: el reparto va en cadena, y sin esto cualquier cambio (una
    # corrección, una versión nueva de Cliopatria) cambiaría los colores de miles de filas.
    previos = {} if args.colores_nuevos else colores_previos(filas)
    colores = colorear(vecinos, {**semillas, **previos}, forzar=bool(previos))
    print(f'  colores: {len(previos)} de {len(vecinos)} estados con el de la importación anterior')

    # 8. Nombres: uno por fila (salvo si es el mismo que el de su agrupación, que ya lo pone) y uno por agrupación.
    etiquetas = [punto_para_nombre(f['forma']) for f in filas]
    sin_nombre = [k for k, f in enumerate(filas) if any(visible(g) == f['nombre_en'] for g in f['miembro_de'])]
    nombres_grupos = []
    for g in agrupaciones:
        punto = punto_para_nombre(g['geo'])
        if punto:
            nombres_grupos.append([g['desde'], g['hasta'], g['n'], *punto, g['id']])

    for g, f in zip(geometrias, filas):
        g['properties'] = {'d': f['desde'], 'h': f['hasta'], 'n': f['n'], 'c': colores.get(f['clave'], 0),
                           'p': 3 if f['anio'] >= PRECISA_DESDE else 1}
    SALIDA.mkdir(parents=True, exist_ok=True)
    (SALIDA / 'clio.topo.json').write_text(json.dumps(topo, separators=(',', ':')), encoding='utf-8')
    indice = {
        'fuente': {'nombre': 'Cliopatria (Seshat Global History Databank)', 'url': 'https://github.com/Seshat-Global-History-Databank/cliopatria',
                   'version': version, 'fecha': fecha, 'licencia': 'CC BY 4.0'},
        'desde': min(f['desde'] for f in filas), 'hasta': HASTA, 'nombres': nombres, 'etiquetas': etiquetas,
        'etiquetasPorTiempo': {str(k): v for k, v in por_tiempo.items()},
        'dentro': {str(k): v for k, v in sorted(dentro.items())},
        # Arcos con líneas de otra entidad a pocos km (arco → esos arcos): la app dibuja una sola de las dos.
        'paralelos': {str(k): v for k, v in sorted(paralelos.items())},
        'costa': base64.b64encode(bitset(costa)).decode('ascii'),
        # Líneas junto a la costa con otras entidades al lado (de otros años o pequeñas): costa si no se ve ninguna.
        'costaPosible': base64.b64encode(bitset(costa_posible)).decode('ascii'),
        # Nombres de las agrupaciones: [desde, hasta, nombre, lon, lat, z, tam, id] (la id, para las correcciones).
        'agrupaciones': nombres_grupos,
        # Filas que no escriben su nombre porque es el de su agrupación («Kingdom of France» en «(Kingdom of France)»).
        'sinNombre': sin_nombre,
    }
    (SALIDA / 'clio-indice.json').write_text(json.dumps(indice, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    if licencia:
        (SALIDA / 'LICENSE-CLIOPATRIA.txt').write_text(licencia.read_text(encoding='utf-8'), encoding='utf-8')
    TMP.mkdir(exist_ok=True)
    with open(TMP / 'clio-formas.pkl', 'wb') as fp:
        pickle.dump({'formas': [{'id': f['id'], 'desde': f['desde'], 'hasta': f['hasta'], 'nombre': nombres[f['n']], 'forma': f['forma'],
                                 'celdas': f['celdas']} for f in filas]}, fp)
    escribir_fuentes(version, fecha, filas, agrupaciones, len(nombres), traducidos, descartadas, len(arcos), partes, cuantas)
    tam = sum((SALIDA / a).stat().st_size for a in ('clio.topo.json', 'clio-indice.json'))
    print(f'{len(filas)} filas, {len(nombres)} nombres ({traducidos} traducidos), {tam / 1e6:.1f} MB')
    sin = sorted({n[0] for n in nombres if n[1] == n[0] and n[2] == n[0] and re.search(r'[a-z]', n[0])})
    if sin:
        print(f'  sin traducir ({len(sin)}): ' + ', '.join(sin[:20]) + (' …' if len(sin) > 20 else ''))


def quitar_z(c):
    """Coordenadas sin altura (por si alguna la trae)."""
    return c[:2] if c and isinstance(c[0], (int, float)) else [quitar_z(x) for x in c]


def arcos_por_pieza(geometrias, filas):
    """Arco → filas que lo usan."""
    por_arco = collections.defaultdict(list)
    for g, f in zip(geometrias, filas):
        for a in {a if a >= 0 else ~a for a in iterar_arcos(g.get('arcs') or [])}:
            por_arco[a].append(f)
    return por_arco


def iterar_arcos(x):
    if isinstance(x, int):
        yield x
    else:
        for y in x:
            yield from iterar_arcos(y)


def zona_legible(zona):
    """«la caja 21.5–24.4° E, 37.5–39.2° N» (o el polígono, si no es una caja)."""
    x0, y0, x1, y1 = zona.bounds
    caja = f'{x0:g}–{x1:g}° E, {y0:g}–{y1:g}° N'
    return f'la caja {caja}' if zona.equals(shapely.box(x0, y0, x1, y1)) else f'un polígono dentro de {caja}'


def escribir_fuentes(version, fecha, filas, agrupaciones, n_nombres, traducidos, descartadas, n_arcos, partes, cuantas):
    lineas = '\n'.join(f'  - {motivo}: {n} filas.' for motivo, n in descartadas.items())
    años = lambda d, h: f'{"desde el " + str(d) if d is not None else ""}{" " if d is not None and h is not None else ""}{"hasta el " + str(h) if h is not None else ""}'  # noqa: E731
    años_corregidos = '\n'.join(f'  - `{id_}`: {años(d, h)} (años históricos: el negativo, antes de Cristo), porque {motivo}'
                                 for id_, (d, h, motivo) in leer_correcciones().items())
    partes_corregidas = '\n'.join(f"  - `{p['filas']}`, de {p['años'][0]} a {p['años'][1]}: lo que cae en {zona_legible(p['zona'])} pasa a «{p['entidad']}» "
                                   f"({cuantas[k]} {'fila' if cuantas[k] == 1 else 'filas'}), porque {p['motivo']}" for k, p in enumerate(partes))
    (SALIDA / 'FUENTES-CLIOPATRIA.md').write_text(f"""# Fronteras del 3400 a. C. a 1800: Cliopatria

- Fuente: [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria), del Seshat Global History Databank, versión {version or '¿?'} ({fecha or 'fecha desconocida'}). Descripción: Bennett, J. S. et al. (2025), «Cliopatria – A geospatial database of world-wide political entities from 3400BCE to 2024CE», *Scientific Data* 12, 247.
- Licencia: **CC BY 4.0** (ver `LICENSE-CLIOPATRIA.txt`): se puede usar y transformar citando la fuente. La app la cita en la atribución del mapa (el botón ⓘ).
- Qué es: entidades políticas en filas; cada fila, las fronteras de una entidad durante un intervalo de años. Sus autores advierten de que es una versión posible de esos territorios, no la única.
- Generado con `herramientas/importar_cliopatria.py`: {len(filas)} filas de {len({f['nombre_en'] for f in filas})} entidades hasta {HASTA} (desde ese año manda OpenHistoricalMap), con las formas de todas las filas en una sola topología ({n_arcos} líneas, simplificadas a unos 500 m). Las líneas que van por el mar o pegadas a la costa (las de una sola entidad, a menos de {CERCA_COSTA_CLIO} km: las costas de Cliopatria son toscas) se marcan como costa, y la app rellena con el color de la entidad lo que queda hasta el mar. Cada línea se mira cada 10 km: si va por la costa, si cae dentro de otra entidad o si tiene a menos de 25 km una línea de otra que existe a la vez (dos vecinas no suelen compartir su línea: cada una dibujó la suya), y se parte donde eso cambia. Una línea al otro lado del mar o de un lago no cuenta como vecina (si la recta hasta ella va por el agua): si no, la costa tosca de un lado de un estrecho o de un golfo se dibujaba como frontera con el estado de enfrente. Con eso la app decide tramo a tramo qué se dibuja: de dos líneas paralelas, solo la de la entidad mayor si se dibuja; si no, la de la menor, para que ningún contorno quede abierto. Junto a la costa, una línea con la de otra entidad al lado (casi siempre, la costa de otra entidad de otros años) cuenta como costa si en el año que se ve esa otra no está.
- Agrupaciones (nombres entre paréntesis, como «(Holy Roman Empire)»): {len(agrupaciones)} filas. Sus miembros las cubren enteras, así que no se pintan: ponen su nombre y, las que son un mismo estado o imperio (lista en el script), el color de sus miembros.
- Corregido al importar: el Imperio neoasirio de 650 a 616 a. C. viene como «Assyrian Egypt»; se le da su nombre. Y los años de estas filas (`herramientas/cliopatria_correcciones.csv`; la id no cambia):
{años_corregidos}
- Y estas partes de filas, que eran de otra entidad (`herramientas/cliopatria_partes.csv`; la fila se parte en el tiempo si hace falta, y la parte es una fila nueva con la id del resto y el nombre de la entidad):
{partes_corregidas}
- Colores: cada fila conserva el de la importación anterior (si no, el reparto en cadena los cambiaría al volver a importar); las nuevas, distinto del de sus vecinas.
- Descartado:
{lineas}
- Nombres: {n_nombres}, en inglés en el original; {traducidos} traducidos al español y al alemán con `herramientas/cliopatria_nombres.csv` (traducción propia) o, si no están ahí, con los de historical-basemaps. Los demás se escriben igual en los tres idiomas.
- Precisión: las fronteras anteriores a {PRECISA_DESDE} se dibujan como aproximadas (difuminadas); las posteriores, nítidas.
- Donde Cliopatria no tiene ninguna entidad (pueblos sin estado, regiones sin datos), la app pone lo que tiene historical-basemaps (`FUENTES.md`).
""", encoding='utf-8')


if __name__ == '__main__':
    main()
