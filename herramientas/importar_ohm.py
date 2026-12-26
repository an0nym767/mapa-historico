"""Importa las fronteras de OpenHistoricalMap (OHM) desde 1800 a base/fronteras/.

Uso:
    python3 herramientas/importar_ohm.py CARPETA            (desde 1800)
    python3 herramientas/importar_ohm.py CARPETA --antes    (de 1649 a 1800)

CARPETA tiene lo que saca herramientas/ohm_extraer.sh de un planet de OHM:
ohm-fronteras-1-2.osm.pbf y ohm-fronteras-3-4.osm.pbf (y, si se quiere,
ohm-cronologias.osm.pbf). Necesita pyosmium y shapely 2
(pip install osmium shapely).

OHM (https://www.openhistoricalmap.org, datos CC0) tiene cada estado en
versiones con fecha de inicio y de fin, y sus fronteras son líneas («ways»)
que comparten los estados vecinos. Desde 1800 es mucho más preciso que
historical-basemaps; antes le faltan muchos estados. Este script:

- toma los estados (admin_level 2) que existen desde 1800 y, de los niveles
  3 y 4, solo los que no caen dentro de un estado de nivel 2 (vasallos y
  territorios que OHM no dibuja como estados, como el jedivato de Egipto);
- guarda cada línea de OHM una vez, partida donde se juntan varias y
  simplificada a unos 500 m, y arma con ellas los contornos de cada versión
  (como en un TopoJSON: una frontera común es la misma línea para los dos
  lados y para todas las versiones);
- da a cada estado un color (las colonias, el de su imperio; los demás, el
  que tienen en historical-basemaps si se llaman igual; y distinto del de sus
  vecinos en lo posible), sus nombres en los tres idiomas y un punto para
  escribirlos;
- marca qué líneas son costa (o van por el mar), para que la app no las
  trate como bordes contra tierra sin estado.

Escribe base/fronteras/ohm.topo.json, base/fronteras/ohm-indice.json y
base/fronteras/FUENTES-OHM.md, y deja en tmp/ohm-formas.pkl las formas de
cada versión para importar_fronteras.py, que rellena con historical-basemaps
lo que OHM no cubre. Tarda unos minutos y usa unos 3 GB de memoria.

Con --antes, los estados de Europa de 1649 a 1800 que dice
herramientas/ohm_antes_de_1800.csv: ahí OHM ya los tiene casi todos y con
mucho más detalle que Cliopatria; fuera de Europa, en esa época, no (tiene a
Imerina en todo Madagascar en 1650 o los «Territorios Árticos Británicos»
dos siglos antes de tiempo). Solo escribe tmp/ohm-antes.pkl, que
coser_fronteras.py pone en lugar de los de Cliopatria.
"""

import argparse
import base64
import collections
import csv
import json
import math
import pickle
import re
import sys
from pathlib import Path

import numpy as np
import osmium
import shapely
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fronteras_comun import (Rejilla, Vidas, bitset, clasificar_lineas, colorear, colores_de_historical_basemaps,  # noqa: E402
                             cuantizar, etiquetas_por_tiempo, pares_solapados, parte_cubierta, punto_para_nombre,
                             rangos, se_solapan)
from importar_fronteras import con_glifos, legible, leer_traducciones  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'fronteras'
TMP = RAIZ / 'tmp'
DESDE = 1800             # año desde el que manda OHM en todo el mundo (antes, Cliopatria)
ANTES, HASTA_ANTES = 1649, 1800  # y los años en que manda solo en Europa (--antes)
TOLERANCIA = 0.005       # simplificación de las líneas, en grados (~500 m)
MAX_DENTRO = 0.25        # un nivel 3 o 4 entra si menos de esta parte cae en estados ya elegidos
MAX_SOLAPE = 0.5         # una versión que en vida cae en más de esta parte dentro de otras mayores, sobra
# Imperios coloniales: las colonias (etiquetas colony_of, dependency_of o empire de OHM) y la
# metrópoli (por su nombre en inglés) llevan el mismo color, el de la metrópoli en
# historical-basemaps (el primero de «hb» que encuentre).
METROPOLIS = {
    'británico': {'nombre': r'^(United Kingdom|Great Britain)\b', 'hb': ['United Kingdom', 'Great Britain', 'England']},
    'francés': {'nombre': r'^(France|French (Republic|Empire|Third Republic|Second Republic|First Republic|State)|Kingdom of France|July Monarchy)$', 'hb': ['France']},
    'español': {'nombre': r'^(Spain|Kingdom of Spain|Spanish (Republic|State))$', 'hb': ['Spain', 'Castile']},
    'portugués': {'nombre': r'^(Portugal|Kingdom of Portugal|Portuguese Republic|United Kingdom of Portugal, Brazil and the Algarves)$', 'hb': ['Portugal']},
    'neerlandés': {'nombre': r'^(Netherlands|Kingdom of the Netherlands|Batavian Republic|Kingdom of Holland)$', 'hb': ['Netherlands', 'Dutch Republic', 'United Provinces']},
    'alemán': {'nombre': r'^(German Empire|Germany|German Reich)$', 'hb': ['Germany', 'German Empire', 'Prussia']},
    'italiano': {'nombre': r'^(Italy|Kingdom of Italy)$', 'hb': ['Italy']},
    'belga': {'nombre': r'^(Belgium|Kingdom of Belgium)$', 'hb': ['Belgium']},
    'estadounidense': {'nombre': r'^(United States( of America)?)$', 'hb': ['United States', 'United States of America']},
    'neozelandés': {'nombre': r'^New Zealand$', 'hb': ['New Zealand']},
}
IMPERIOS = {
    'british empire': 'británico', 'britain': 'británico', 'british': 'británico',
    'french empire': 'francés', 'france': 'francés', 'ffe': 'francés',
    'spanish empire': 'español', 'spanish': 'español',
    'portuguese empire': 'portugués', 'portugal': 'portugués',
    'dutch empire': 'neerlandés', 'german empire': 'alemán', 'germany': 'alemán', 'deutsche reich': 'alemán',
    'italy': 'italiano', 'belgium': 'belga', 'united states of america': 'estadounidense', 'new zealand': 'neozelandés',
}


# ── Fechas y nombres ─────────────────────────────────────────────────────────

def fecha(texto):
    """Fecha de OHM (1867, 1899-01, 1856-03-30, -0500) → año astronómico con decimales."""
    m = re.match(r'^\s*~?(-?)(\d{1,4})(?:-(\d{2}))?(?:-(\d{2}))?', texto or '')
    if not m:
        return None
    anio = int(m.group(2)) * (-1 if m.group(1) else 1)
    mes, dia = min(int(m.group(3) or 1), 12), min(int(m.group(4) or 1), 31)
    return round(anio + (mes - 1) / 12 + (dia - 1) / 365, 4)


def limpiar(nombre):
    """
    Quita las fechas entre paréntesis del final («British Empire (1853-1854)»)
    y lo que las tipografías de la app no tienen; si no queda ninguna letra
    que la app sepa escribir (un nombre en árabe o en chino), devuelve ''.
    """
    nombre = ' '.join((nombre or '').split())
    nombre = re.sub(r'\s*\([^()]*\d{3,4}[^()]*\)\s*$', '', nombre)
    if not nombre:
        return ''
    nombre = legible(nombre)
    return nombre if any(c.isalpha() and con_glifos(c) for c in nombre) else ''


def primero(tags, claves):
    return next((n for n in (limpiar(tags.get(k)) for k in claves) if n), '')


def nombres_de(tags, traducciones):
    """[en, es, de]: los de OHM y, si faltan, las traducciones de historical-basemaps o el nombre en inglés."""
    en = primero(tags, ('name:en', 'int_name', 'name', 'name:fr', 'name:es', 'name:de', 'official_name:en')) or f'?{tags.get("wikidata", "")}'
    es = limpiar(tags.get('name:es')) or traducciones.get(en, (None, None))[0] or en
    de = limpiar(tags.get('name:de')) or traducciones.get(en, (None, None))[1] or en
    return [en, es, de]


# ── Lectura del extracto ─────────────────────────────────────────────────────

def leer_relaciones(archivo, niveles):
    rels = {}
    for r in osmium.FileProcessor(str(archivo), osmium.osm.RELATION):
        t = r.tags
        if t.get('admin_level') not in niveles or t.get('boundary') != 'administrative' or t.get('type') not in ('boundary', 'multipolygon', None):
            continue
        desde, hasta = fecha(t.get('start_date')), fecha(t.get('end_date'))
        if desde is None or (hasta is not None and (hasta <= DESDE or hasta <= desde)):
            continue
        rels[r.id] = {
            'id': r.id, 'nivel': int(t.get('admin_level')), 'desde': max(desde, DESDE), 'hasta': hasta,
            'tags': {k: v for k, v in t},
            'ways': sorted({m.ref for m in r.members if m.type == 'w' and m.role in ('outer', 'inner', '')}),
            'centro': next((m.ref for m in r.members if m.type == 'n' and m.role in ('label', 'admin_centre')), None),
        }
    return rels


def leer_nodos(archivo, ids):
    return {n.id: (n.location.lon, n.location.lat) for n in osmium.FileProcessor(str(archivo), osmium.osm.NODE)
            if n.id in ids and n.location.valid()}


def leer_capitales(archivo):
    """Capitales de estado de OHM (capital = yes o 2), con sus fechas, para saber en qué parte de un estado va su nombre."""
    capitales = []
    if archivo.exists():
        for n in osmium.FileProcessor(str(archivo), osmium.osm.NODE):
            if n.tags.get('capital') in ('yes', '2') and n.location.valid():
                capitales.append(((n.location.lon, n.location.lat), fecha(n.tags.get('start_date')) or -math.inf,
                                  fecha(n.tags.get('end_date')) or math.inf))
    return capitales


def leer_ways(archivo, necesarios, ways):
    procesador = (osmium.FileProcessor(str(archivo), osmium.osm.NODE | osmium.osm.WAY)
                  .with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)))
    for w in procesador:
        if w.id not in necesarios or w.id in ways or len(w.nodes) < 2:
            continue
        try:
            coords = np.array([(n.lon, n.lat) for n in w.nodes], dtype=np.float64)
        except osmium.InvalidLocationError:
            continue
        ways[w.id] = (np.fromiter((n.ref for n in w.nodes), np.int64, len(w.nodes)), coords)


def leer_cronologias(archivo):
    """Relación → cronología a la que pertenece (las versiones de un mismo estado)."""
    de = {}
    if archivo.exists():
        for r in osmium.FileProcessor(str(archivo), osmium.osm.RELATION):
            for m in r.members:
                if m.type == 'r':
                    de.setdefault(m.ref, r.id)
    return de


# ── Topología: tramos y anillos ──────────────────────────────────────────────

def partir_en_tramos(ways):
    """
    Parte las ways en tramos que acaban donde se juntan o se separan varias
    líneas (o donde acaba una way), para que una frontera común sea siempre
    el mismo tramo. Devuelve los nodos y coordenadas de cada tramo y, para
    cada way, sus tramos en orden: [(tramo, al revés)].
    """
    # Un nodo es un cruce si en distintos sitios tiene vecinos distintos, o si es el extremo de una way.
    ns, aa, bb, extremos = [], [], [], []
    for nodos, _ in ways.values():
        extremos += [nodos[0], nodos[-1]]
        if len(nodos) > 2:
            antes, despues = nodos[:-2], nodos[2:]
            ns.append(nodos[1:-1])
            aa.append(np.minimum(antes, despues))
            bb.append(np.maximum(antes, despues))
    n, a, b = np.concatenate(ns), np.concatenate(aa), np.concatenate(bb)
    orden = np.lexsort((b, a, n))
    n, a, b = n[orden], a[orden], b[orden]
    distinto = (n[1:] == n[:-1]) & ((a[1:] != a[:-1]) | (b[1:] != b[:-1]))
    cruces = np.unique(np.concatenate([n[1:][distinto], np.array(extremos, dtype=np.int64)]))

    tramos, indice, de_way = [], {}, {}
    for wid, (nodos, coords) in ways.items():
        cortes = np.nonzero(np.isin(nodos, cruces))[0].tolist()
        cortes = sorted(set([0, len(nodos) - 1] + cortes))
        lista = []
        for i, j in zip(cortes, cortes[1:]):
            adelante = (int(nodos[i]), int(nodos[i + 1]), int(nodos[j - 1]), int(nodos[j]), j - i)
            atras = (int(nodos[j]), int(nodos[j - 1]), int(nodos[i + 1]), int(nodos[i]), j - i)
            clave, invertido = (adelante, False) if adelante <= atras else (atras, True)
            if clave not in indice:
                indice[clave] = len(tramos)
                c = coords[i:j + 1]
                tramos.append(c[::-1] if invertido else c)
            lista.append((indice[clave], invertido))
        de_way[wid] = lista
    return tramos, de_way


def simplificar(c):
    """Douglas-Peucker con los extremos fijos (son los cruces que comparten varios tramos)."""
    if len(c) <= 2:
        return c
    s = np.asarray(shapely.simplify(LineString(c), TOLERANCIA, preserve_topology=False).coords)
    return s if len(s) >= 2 else c[[0, -1]]


class Tramos:
    """Los tramos simplificados (con sus extremos) y los que se añaden para cerrar huecos."""

    def __init__(self, simples, extremos):
        self.simples, self.extremos = simples, extremos
        self.sinteticos = {}

    def unir(self, a, b):
        """Un tramo recto de a a b (el mismo para todas las relaciones con ese hueco)."""
        clave = (a, b) if a <= b else (b, a)
        if clave not in self.sinteticos:
            self.sinteticos[clave] = len(self.simples)
            self.simples.append(np.array(clave, dtype=np.float64))
            self.extremos.append(clave)
        return self.sinteticos[clave]


def tramos_de(rel, de_way, tramos):
    """
    Cuántas veces usa la relación cada tramo. Si a sus líneas les falta algún
    trozo (un extremo suelto), se cierra con un tramo recto: un solo hueco de
    hasta ~55 km, o varios de hasta ~11 km. Devuelve None si no se puede cerrar.
    """
    veces = collections.Counter(t for w in rel['ways'] for t, _ in de_way.get(w, []))
    grado = collections.Counter()
    for t, k in veces.items():
        if k % 2:
            for extremo in tramos.extremos[t]:
                grado[extremo] += 1
    sueltos = [p for p, g in grado.items() if g % 2]
    if not sueltos:
        return veces
    limite = 0.5 if len(sueltos) == 2 else 0.1
    puntos = np.array(sueltos)
    libres = set(range(len(sueltos)))
    while libres:
        i = min(libres)
        libres.discard(i)
        otros = sorted(libres, key=lambda j: np.hypot(*(puntos[j] - puntos[i])))
        if not otros or np.hypot(*(puntos[otros[0]] - puntos[i])) > limite:
            return None
        libres.discard(otros[0])
        veces[tramos.unir(sueltos[i], sueltos[otros[0]])] += 1
    rel['reparada'] = True
    return veces


def armar_anillos(veces, extremos_de):
    """
    Une en anillos cerrados los tramos que salen un número impar de veces (uno
    que sale dos veces, como el que comparten un anillo y un hueco que lo toca,
    o dos estados en la resta de uno a otro, no es borde). Devuelve listas de
    (tramo, al revés), o None si algún anillo queda abierto.
    """
    usar = sorted(t for t, k in veces.items() if k % 2 == 1)
    en_nodo = collections.defaultdict(list)
    for t in usar:
        a, b = extremos_de[t]
        en_nodo[a].append(t)
        en_nodo[b].append(t)
    usados, anillos = set(), []
    for t0 in usar:
        if t0 in usados:
            continue
        usados.add(t0)
        inicio, fin = extremos_de[t0]
        anillo = [(t0, False)]
        while fin != inicio:
            siguiente = next((t for t in en_nodo[fin] if t not in usados), None)
            if siguiente is None:
                return None
            usados.add(siguiente)
            al_reves = extremos_de[siguiente][0] != fin
            anillo.append((siguiente, al_reves))
            fin = extremos_de[siguiente][0] if al_reves else extremos_de[siguiente][1]
        anillos.append(anillo)
    return anillos


def puntos_de(anillo, simples):
    partes = [simples[t][::-1] if inv else simples[t] for t, inv in anillo]
    return np.concatenate([partes[0]] + [p[1:] for p in partes[1:]])


def area_con_signo(p):
    return float(np.sum(p[:-1, 0] * p[1:, 1] - p[1:, 0] * p[:-1, 1]) / 2)


def poligonos(anillos, simples):
    """
    Agrupa los anillos en polígonos: los que están dentro de un número par de
    anillos son exteriores (en el sentido de las agujas del reloj, como en
    fronteras.topo.json) y los demás, huecos (al revés) del exterior más
    pequeño que los contiene. Devuelve los anillos orientados de cada polígono
    y la forma de cada uno (shapely, válida).
    """
    datos = []
    for anillo in anillos:
        p = puntos_de(anillo, simples)
        if len(p) < 4 or abs(area_con_signo(p)) < 1e-9:
            continue  # una isla que la simplificación ha dejado sin área
        datos.append({'anillo': anillo, 'p': p, 'pol': shapely.make_valid(Polygon(p)), 'area': abs(area_con_signo(p))})
    if not datos:
        return [], []
    arbol = shapely.STRtree([d['pol'] for d in datos])
    for k, d in enumerate(datos):
        punto = d['pol'].representative_point()
        d['contenedores'] = [] if punto.is_empty else [
            j for j in arbol.query(punto, predicate='intersects') if j != k and datos[j]['area'] > d['area']]
    exteriores = [k for k, d in enumerate(datos) if len(d['contenedores']) % 2 == 0]
    son_exteriores = set(exteriores)
    huecos = collections.defaultdict(list)
    for k, d in enumerate(datos):
        if len(d['contenedores']) % 2 == 1:
            padres = [j for j in d['contenedores'] if j in son_exteriores]
            if padres:
                huecos[min(padres, key=lambda j: datos[j]['area'])].append(k)

    def orientado(d, horario):
        if (area_con_signo(d['p']) < 0) == horario:
            return d['anillo']
        return [(t, not inv) for t, inv in reversed(d['anillo'])]

    partes, formas = [], []
    for k in exteriores:
        partes.append([orientado(datos[k], True)] + [orientado(datos[h], False) for h in huecos[k]])
        formas.append(shapely.make_valid(Polygon(datos[k]['p'], [datos[h]['p'] for h in huecos[k]])))
    return partes, formas


# ── Coberturas en el espacio y en el tiempo ──────────────────────────────────

# ── Principal ────────────────────────────────────────────────────────────────

def antes_de_1800(carpeta):
    """
    Las versiones de OHM de herramientas/ohm_antes_de_1800.csv, con sus formas
    (simplificadas como las de desde 1800), en tmp/ohm-antes.pkl. Columnas:
    nombre (en inglés, el de OHM) y nivel, o la relación concreta; estado: el
    nombre en inglés del estado de Cliopatria que es (para llamarse igual y
    tener su color) o, si no está, es y de: sus nombres; color: el estado de
    Cliopatria cuyo color lleva (un reino del rey de España, el de España);
    desde y hasta: entre qué años (decimales) se usa, y si lleva relación, las
    fechas que tiene, aunque OHM diga otras; zona: solo lo que cae en esas
    cajas (oeste sur este norte, separadas por comas).
    """
    global DESDE
    DESDE = ANTES
    with open(Path(__file__).with_name('ohm_antes_de_1800.csv'), encoding='utf-8') as f:
        filas = list(csv.DictReader(f))
    a12, a34 = carpeta / 'ohm-fronteras-1-2.osm.pbf', carpeta / 'ohm-fronteras-3-4.osm.pbf'
    rels = {**leer_relaciones(a12, {'2'}), **leer_relaciones(a34, {'3', '4'})}
    elegidas = []
    for fila in filas:
        desde, hasta = float(fila['desde'] or ANTES), float(fila['hasta'] or HASTA_ANTES)
        suyas = [r for r in rels.values() if (str(r['id']) == fila['relacion'] if fila['relacion'] else
                                              r['nivel'] == int(fila['nivel']) and nombres_de(r['tags'], {})[0] == fila['nombre'])]
        for r in suyas:
            # Un «hasta» posterior al de OHM alarga su última versión (el ducado de Curlandia).
            alarga = fila['hasta'] and r['hasta'] == max(x['hasta'] or math.inf for x in suyas) and r['hasta'] < hasta
            d = desde if fila['relacion'] else max(desde, r['desde'])
            h = hasta if fila['relacion'] or alarga else min(hasta, r['hasta'] or math.inf)
            if d < h:
                elegidas.append({'rel': r, 'fila': fila, 'desde': d, 'hasta': h})
        if not any(e['fila'] is fila for e in elegidas):
            sys.exit(f"ohm_antes_de_1800.csv: OHM no tiene «{fila['nombre']}» (nivel {fila['nivel']}) en esos años")
    usadas = {e['rel']['id']: e['rel'] for e in elegidas}
    ways = {}
    leer_ways(a12, {w for r in usadas.values() if r['nivel'] == 2 for w in r['ways']}, ways)
    leer_ways(a34, {w for r in usadas.values() for w in r['ways']}, ways)
    tramos, de_way = partir_en_tramos(ways)
    tramos_ = Tramos([simplificar(c) for c in tramos], [(tuple(c[0]), tuple(c[-1])) for c in tramos])
    sin_contorno = []
    for r in usadas.values():
        r['veces'] = tramos_de(r, de_way, tramos_)
        anillos = armar_anillos(r['veces'], tramos_.extremos) if r['veces'] is not None else None
        formas = poligonos(anillos, tramos_.simples)[1] if anillos else []
        r['forma'] = shapely.make_valid(unary_union(formas)) if formas else None
        if r['forma'] is None or r['forma'].is_empty:
            sin_contorno.append(f"{r['id']} ({nombres_de(r['tags'], {})[0]})")
    if sin_contorno:
        print('  sin contorno cerrado (no salen):', ', '.join(sin_contorno))
    elegidas = [e for e in elegidas if e['rel']['forma'] is not None and not e['rel']['forma'].is_empty]
    # Dos versiones del mismo estado que se pisan en el tiempo (fechas que no casan): la anterior acaba cuando empieza la siguiente.
    por_estado = collections.defaultdict(list)
    for e in elegidas:
        por_estado[e['fila']['estado'] or e['fila']['nombre']].append(e)
    for suyas in por_estado.values():
        suyas.sort(key=lambda e: e['desde'])
        for a, b in zip(suyas, suyas[1:]):
            x, y = a['rel']['forma'], b['rel']['forma']
            if b['desde'] < a['hasta'] and x.intersection(y).area > MAX_SOLAPE * min(x.area, y.area):
                a['hasta'] = b['desde']
    salida = [{'id': f"ohm-{e['rel']['id']}", 'desde': e['desde'], 'hasta': e['hasta'], 'forma': e['rel']['forma'],
               **{k: e['fila'][k] for k in ('nombre', 'estado', 'es', 'de', 'color', 'zona')}}
              for e in elegidas if e['desde'] < e['hasta']]
    TMP.mkdir(exist_ok=True)
    with open(TMP / 'ohm-antes.pkl', 'wb') as f:
        pickle.dump({'fecha': leer_fecha_planet(a12), 'desde': ANTES, 'formas': salida}, f)
    print(f'{len(salida)} versiones de {len({(e["nombre"], e["estado"]) for e in salida})} estados, de {ANTES} a {HASTA_ANTES}')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('carpeta', type=Path)
    parser.add_argument('--antes', action='store_true', help=f'los estados de Europa de {ANTES} a {HASTA_ANTES} (ohm_antes_de_1800.csv)')
    args = parser.parse_args()
    if args.antes:
        antes_de_1800(args.carpeta)
        return
    a12, a34 = args.carpeta / 'ohm-fronteras-1-2.osm.pbf', args.carpeta / 'ohm-fronteras-3-4.osm.pbf'
    traducciones = leer_traducciones()

    print('Leyendo relaciones y líneas…')
    rels = {**leer_relaciones(a12, {'2'}), **leer_relaciones(a34, {'3', '4'})}
    cronologia = leer_cronologias(args.carpeta / 'ohm-cronologias.osm.pbf')
    centros = {r['centro'] for r in rels.values() if r['centro']}
    nodos = {**leer_nodos(a12, centros), **leer_nodos(a34, centros)}
    capitales = leer_capitales(args.carpeta / 'ohm-lugares.osm.pbf')
    ways = {}
    leer_ways(a12, {w for r in rels.values() if r['nivel'] == 2 for w in r['ways']}, ways)
    leer_ways(a34, {w for r in rels.values() for w in r['ways']}, ways)
    tramos, de_way = partir_en_tramos(ways)
    del ways
    tramos_ = Tramos([simplificar(c) for c in tramos], [(tuple(c[0]), tuple(c[-1])) for c in tramos])
    del tramos
    print(f'  {len(rels)} versiones de estados desde {DESDE}; {len(tramos_.simples)} tramos, '
          f'{sum(len(c) for c in tramos_.simples)} puntos tras simplificar')

    print('Armando contornos…')
    sin_contorno = []
    for r in rels.values():
        r['veces'] = tramos_de(r, de_way, tramos_)
        anillos = armar_anillos(r['veces'], tramos_.extremos) if r['veces'] is not None else None
        r['partes'], formas = poligonos(anillos, tramos_.simples) if anillos else ([], [])
        r['forma'] = shapely.make_valid(unary_union(formas)) if formas else None
        if not r['partes'] or r['forma'].is_empty:
            sin_contorno.append(r)
    rels = [r for r in rels.values() if r['partes'] and not r['forma'].is_empty]
    print(f'  {len(rels)} con contorno ({sum(1 for r in rels if r.get("reparada"))} cerradas con un tramo recto); '
          f'{len(sin_contorno)} sin contorno cerrado')

    # Identidad: las versiones de un mismo estado (por su cronología de OHM, su Wikidata o su nombre).
    for r in rels:
        r['nombre'] = nombres_de(r['tags'], traducciones)
        if r['id'] in cronologia:
            r['identidad'] = f'cronologia-{cronologia[r["id"]]}'
        elif r['tags'].get('wikidata'):
            r['identidad'] = f'wikidata-{r["tags"]["wikidata"]}'
        else:
            r['identidad'] = 'nombre-' + r['nombre'][0]

    # Qué versiones entran: las de nivel 2 y, de los niveles 3 y 4, las que caen fuera de las ya elegidas.
    rejilla = Rejilla()
    for r in rels:
        r['celdas'] = rejilla.celdas(r['forma'])
    elegidas = [r for r in rels if r['nivel'] == 2]
    for nivel in (3, 4):
        vidas = Vidas(elegidas)
        nuevas = [r for r in rels if r['nivel'] == nivel and len(r['celdas'])
                  and parte_cubierta(r['celdas'], [elegidas[k]['celdas'] for k in vidas.coinciden(r)]) < MAX_DENTRO]
        elegidas += nuevas
    print('  elegidas: ' + ', '.join(f'nivel {n}: {sum(1 for r in elegidas if r["nivel"] == n)}' for n in (2, 3, 4)))
    elegidas = ordenar_sucesiones(elegidas)
    # Dónde está la capital de cada uno (para escribir su nombre en esa parte).
    for r in elegidas:
        r['centros'] = ([nodos[r['centro']]] if r['centro'] in nodos else []) + [
            p for p, d, h in capitales if d < (r['hasta'] or math.inf) and r['desde'] < h and r['forma'].covers(shapely.Point(p))]
    simples = tramos_.simples

    # Nombres y clave de color: las colonias, la de su imperio; los demás, la de su identidad.
    nombres, num_nombre = [], {}
    for r in elegidas:
        r['n'] = num_nombre.setdefault(tuple(r['nombre']), len(num_nombre))
        if r['n'] == len(nombres):
            nombres.append(r['nombre'])
        imperio = imperio_de(r)
        r['clave'] = f'imperio-{imperio}' if imperio else r['identidad']
    color_hb = colores_de_historical_basemaps()
    semillas = {}
    for r in elegidas:
        candidatos = [traducciones.get(n, (n,))[0] for n in METROPOLIS[r['clave'][8:]]['hb']] if r['clave'].startswith('imperio-') else [r['nombre'][1]]
        color = next((color_hb[n] for n in candidatos if n in color_hb), None)
        if r['clave'] not in semillas and color is not None:
            semillas[r['clave']] = color

    # Tramos usados por las elegidas, partidos donde cambia lo que hay al otro lado: el mar, otro estado que lo
    # contiene u otro a pocos km (en OHM, a veces cada lado dibuja su línea). Los que separan dos estados a la vez
    # solo son costa si van por el mar o pegados a él. El orden de las elegidas es ya el de las geometrías.
    elegidas.sort(key=lambda r: (r['desde'], r['id']))
    usuarios = collections.defaultdict(list)
    for k, r in enumerate(elegidas):
        for t in {t for parte in r['partes'] for anillo in parte for t, _ in anillo}:
            usuarios[t].append(k)
    usados = sorted(usuarios)
    entre_estados = [any(elegidas[a]['identidad'] != elegidas[b]['identidad'] and se_solapan(elegidas[a], elegidas[b])
                         for i, a in enumerate(usuarios[t]) for b in usuarios[t][i + 1:]) for t in usados]
    nuevos_de, arcos, lados = {}, [], []
    for t, (trozos, clases) in zip(usados, clasificar_lineas([simples[t] for t in usados], [usuarios[t] for t in usados],
                                                             elegidas, entre_estados)):
        nuevos_de[t] = list(range(len(arcos), len(arcos) + len(trozos)))
        arcos += trozos
        lados += clases
    costa = [e[0] for e in lados]
    dentro = {a: list(e[1]) for a, e in enumerate(lados) if not e[0] and e[1]}
    paralelos = {a: rangos(e[3]) for a, e in enumerate(lados) if not e[0] and e[3]}
    costa_posible = [not e[0] and e[4] for e in lados]

    def refs(anillo):
        lista = []
        for t, inv in anillo:
            lista += [~k for k in reversed(nuevos_de[t])] if inv else nuevos_de[t]
        return lista

    # Vecinos (claves que comparten una línea a la vez) y colores.
    for r in elegidas:
        r['arcos'] = [[refs(anillo) for anillo in parte] for parte in r['partes']]
    # Vecinos: a menos de ~2 km a la vez (no siempre comparten líneas: en OHM, a veces cada lado dibuja la suya).
    vecinos = collections.defaultdict(set)
    arbol = shapely.STRtree([r['forma'] for r in elegidas])
    for k, r in enumerate(elegidas):
        vecinos[r['clave']]
        for j in arbol.query(r['forma'], predicate='dwithin', distance=0.02):
            o = elegidas[j]
            if j != k and o['clave'] != r['clave'] and se_solapan(r, o):
                vecinos[r['clave']].add(o['clave'])
                vecinos[o['clave']].add(r['clave'])
    colores = colorear(vecinos, semillas)

    # TopoJSON: arcos cuantizados y en diferencias, una geometría por versión.
    transform, arcos_q = cuantizar(arcos)
    por_tiempo = etiquetas_por_tiempo(elegidas)
    print(f'  {len(por_tiempo)} versiones con otros estados dentro; {len(dentro)} arcos dentro de otro estado; '
          f'{len(paralelos)} con líneas de otro estado al lado')
    geometrias, etiquetas, formas = [], [], []
    for r in elegidas:
        props = {'d': round(r['desde'], 4), 'n': r['n'], 'c': colores.get(r['clave'], 0), 'p': precision(r['tags'])}
        if r['hasta'] is not None:
            props['h'] = round(r['hasta'], 4)
        poligono = len(r['arcos']) == 1
        geometrias.append({'type': 'Polygon' if poligono else 'MultiPolygon', 'arcs': r['arcos'][0] if poligono else r['arcos'],
                           'id': f'ohm-{r["id"]}', 'properties': props})
        etiquetas.append(punto_para_nombre(r['forma'], r['centros']))
        formas.append({'id': f'ohm-{r["id"]}', 'desde': r['desde'], 'hasta': r['hasta'], 'nombre': r['nombre'],
                       'nivel': r['nivel'], 'forma': r['forma'], 'celdas': r['celdas']})
    topo = {'type': 'Topology', 'transform': transform,
            'objects': {'ohm': {'type': 'GeometryCollection', 'geometries': geometrias}}, 'arcs': arcos_q}
    SALIDA.mkdir(parents=True, exist_ok=True)
    (SALIDA / 'ohm.topo.json').write_text(json.dumps(topo, separators=(',', ':')), encoding='utf-8')
    fecha_planet = leer_fecha_planet(a12)
    indice = {
        'fuente': {'nombre': 'OpenHistoricalMap', 'url': 'https://www.openhistoricalmap.org', 'fecha': fecha_planet, 'licencia': 'CC0-1.0'},
        'desde': DESDE, 'nombres': nombres, 'etiquetas': etiquetas,
        # Nombre del estado mayor en lo que queda de él mientras otro menor está dentro (pieza → [desde, hasta, lon, lat, z, tam]).
        'etiquetasPorTiempo': {str(k): v for k, v in por_tiempo.items()},
        # Arcos que caen dentro de otro estado (arco → piezas que lo tienen dentro); ver js/fronteras.js.
        'dentro': {str(k): v for k, v in sorted(dentro.items())},
        # Arcos con líneas de otro estado a pocos km (arco → esos arcos): una frontera, no un borde contra nada, de
        # la que la app dibuja una sola línea.
        'paralelos': {str(k): v for k, v in sorted(paralelos.items())},
        'costa': base64.b64encode(bitset(costa)).decode('ascii'),
        # Líneas junto a la costa con otros estados al lado (de otros años o pequeños): costa si no se ve ninguno.
        'costaPosible': base64.b64encode(bitset(costa_posible)).decode('ascii'),
    }
    (SALIDA / 'ohm-indice.json').write_text(json.dumps(indice, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    TMP.mkdir(exist_ok=True)
    with open(TMP / 'ohm-formas.pkl', 'wb') as f:
        pickle.dump({'formas': formas}, f)
    escribir_fuentes(fecha_planet, elegidas, len(arcos), sum(costa), len(sin_contorno))
    tam = sum((SALIDA / a).stat().st_size for a in ('ohm.topo.json', 'ohm-indice.json'))
    print(f'{len(geometrias)} versiones, {len(nombres)} nombres, {len(arcos)} arcos ({sum(costa)} de costa), '
          f'{sum(len(c) for c in arcos)} puntos, {tam / 1e6:.1f} MB')
    if sin_contorno:
        print('  sin contorno cerrado (no salen): ' + ', '.join(
            f'{limpiar(r["tags"].get("name"))} ({r["id"]})' for r in sorted(sin_contorno, key=lambda r: r['nivel'])[:15])
            + (' …' if len(sin_contorno) > 15 else ''))


def ordenar_sucesiones(piezas):
    """
    Dos versiones del mismo estado (o dos casi iguales) que se pisan en el
    tiempo, por fechas que no casan en OHM: la anterior acaba cuando empieza
    la siguiente (y, si la siguiente vive dentro de la vida de la anterior,
    la anterior se parte en antes y después). Así no salen dos colores ni dos
    nombres a la vez en el mismo sitio.
    """
    piezas = [dict(r) for r in piezas]
    for _ in range(10):
        cambios = False
        for k, j, comun in pares_solapados(piezas):
            x, y = sorted((piezas[k], piezas[j]), key=lambda r: (r['desde'], r['hasta'] or math.inf))
            menor, mayor = sorted((len(x['celdas']), len(y['celdas'])))
            if x.get('fuera') or y.get('fuera') or not (x['identidad'] == y['identidad'] or (comun >= 0.8 * menor and menor >= 0.8 * mayor)):
                continue
            if (x['hasta'] or math.inf) <= y['desde']:
                continue
            if (y['hasta'] or math.inf) < (x['hasta'] or math.inf):
                piezas.append({**x, 'desde': y['hasta']})
            x['hasta'] = y['desde']
            x['fuera'] = x['hasta'] <= x['desde']
            cambios = True
        piezas = [r for r in piezas if not r.get('fuera')]
        if not cambios:
            return piezas
    return piezas


def imperio_de(r):
    """El imperio de una colonia (por sus etiquetas) o de su metrópoli (por su nombre), si es uno de METROPOLIS."""
    for clave in ('colony_of', 'dependency_of', 'empire'):
        valor = (r['tags'].get(clave) or '').strip().lower()
        if valor in IMPERIOS:
            return IMPERIOS[valor]
    for imperio, datos in METROPOLIS.items():
        if re.search(datos['nombre'], r['nombre'][0]):
            return imperio
    m = re.search(r'\b(British|French|Spanish|Portuguese|Dutch|German|Italian|Belgian)\b', r['nombre'][0])
    if m and not re.search(r'Confederation|Federal|Democratic|East Germany|West Germany', r['nombre'][0]):
        return {'British': 'británico', 'French': 'francés', 'Spanish': 'español', 'Portuguese': 'portugués', 'Dutch': 'neerlandés',
                'German': 'alemán', 'Italian': 'italiano', 'Belgian': 'belga'}[m.group(1)]
    return None


def precision(tags):
    """3 = frontera trazada (la mayoría); 1 = aproximada (territorios supuestos, reclamados o tribales)."""
    tipo = (tags.get('border_type') or '').lower()
    lugar = (tags.get('place') or '').lower()
    return 1 if tipo in ('postulated', 'tribal', 'tribal_kingdom', 'claim') or lugar in ('claim',) else 3


def leer_fecha_planet(archivo):
    cabecera = osmium.io.Reader(str(archivo), osmium.osm.osm_entity_bits.NOTHING).header()
    marca = cabecera.get('osmosis_replication_timestamp') or cabecera.get('timestamp') or ''
    return marca[:10] or 'desconocida'


def escribir_fuentes(fecha_planet, elegidas, n_arcos, n_costa, n_sin_contorno=0):
    niveles = collections.Counter(r['nivel'] for r in elegidas)
    (SALIDA / 'FUENTES-OHM.md').write_text(f"""# Fronteras desde {DESDE}: OpenHistoricalMap

- Fuente: [OpenHistoricalMap](https://www.openhistoricalmap.org) (OHM), planet del {fecha_planet}, recortado con `herramientas/ohm_extraer.sh` (osmium): las fronteras administrativas de los niveles 1 a 4 con sus líneas, las cronologías y los lugares que son capital.
- Licencia: **CC0 1.0** (dominio público). La app lo cita igualmente en la atribución del mapa.
- Qué es: cada estado en versiones (relaciones), cada una con su fecha de inicio y de fin; las fronteras son líneas que comparten los vecinos.
- Generado con `herramientas/importar_ohm.py`:
  - Versiones: {len(elegidas)} que existen desde {DESDE}: {niveles[2]} de nivel 2 y, de los niveles 3 y 4, las que no caen dentro de un estado de nivel 2 ({niveles[3]} y {niveles[4]}: vasallos y territorios que OHM no dibuja como estados).
  - Contornos: se arman con las líneas de cada relación; cada línea se guarda una vez, partida donde se juntan varias y simplificada a unos 500 m ({n_arcos} líneas, {n_costa} de costa o por el mar). Si a un contorno le falta un tramo corto, se cierra con un tramo recto; {n_sin_contorno or 'algunas'} relaciones sin contorno cerrado se descartan.
  - Versiones del mismo estado que se pisan en el tiempo (fechas que no casan): la anterior acaba cuando empieza la siguiente.
  - Un estado dentro de otro a la vez (una ocupación, una reclamación): la app pinta encima el menor y escribe el nombre del mayor en lo que queda de él. Dos vecinos que no comparten línea, a pocos km: se tratan como frontera. Cada línea se mira cada 10 km (costa, dentro de otro estado, línea de otro estado a menos de 25 km) y se parte donde eso cambia; de dos líneas paralelas, la app dibuja solo la del estado mayor si se dibuja, y si no la del menor. Junto a la costa, una línea con la de otro estado al lado cuenta como costa si en el año que se ve ese otro no está.
  - Colores: las colonias, el de su imperio; los demás, el que tienen en historical-basemaps si se llaman igual, y distintos de sus vecinos. El nombre se escribe en la parte donde está la capital.
- Nombres: los de OHM en inglés, español y alemán; si faltan, las traducciones de historical-basemaps o el inglés.
- Antes de {DESDE}, en Europa y desde {ANTES}, las fronteras son también las de OHM: `importar_ohm.py --antes` toma los estados que dice `herramientas/ohm_antes_de_1800.csv` y `coser_fronteras.py` los encaja con los de Cliopatria que tienen al lado (`FUENTES-COSIDAS.md`). Fuera de Europa, no: en esos años OHM tiene ahí fallos de bulto (Imerina en todo Madagascar en 1650, los «Territorios Árticos Británicos» dos siglos antes de tiempo, un virreinato del Perú de 14 millones de km²).
- Desde {DESDE}, donde OHM no tiene ningún estado, la app pone los de historical-basemaps (`FUENTES.md`).
""", encoding='utf-8')


if __name__ == '__main__':
    main()
