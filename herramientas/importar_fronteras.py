"""Importa las fronteras históricas de historical-basemaps a base/fronteras/.

Uso:
    python3 herramientas/importar_fronteras.py [--fuente CARPETA]

historical-basemaps (https://github.com/aourednik/historical-basemaps, de
André Ourednik, licencia GPL-3.0) trae 59 mapas del mundo, del 123000 a. C. a
2012. Este script:

- limpia los nombres (quita «?» y vacíos), descarta los lagos dibujados como
  estados y, en el mapa de 1492, las reservas y comunidades actuales;
- traduce los nombres con herramientas/fronteras_nombres.csv (los que no
  están ahí se quedan como vienen: casi siempre nombres propios de pueblos);
- da a cada forma una id («1500-castilla», «2000ac-egipto») para poder
  corregirla u ocultarla desde base/propio/fronteras.geojson;
- junta los 59 mapas en un solo TopoJSON: cada frontera y cada costa se
  guarda una vez aunque aparezca en muchos mapas (de 75 MB a unos 8). Antes
  junta los vértices casi iguales: en el original, una misma frontera viene a
  veces con más decimales en un lado que en el otro, y sin juntarlos serían
  dos líneas distintas (y la app no la dibujaría como frontera común);
- elige un color por estado (el mismo en todas las épocas y, en lo posible,
  distinto del de sus vecinos) y un punto para su nombre en cada mapa.

Escribe base/fronteras/fronteras.topojson, base/fronteras/indice.json y la
licencia. Necesita Node (usa mapshaper con npx) y, sin --fuente, git.
"""

import argparse
import collections
import csv
import heapq
import json
import math
import re
import shutil
import subprocess
import tempfile
import unicodedata
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'fronteras'
REPOSITORIO = 'https://github.com/aourednik/historical-basemaps.git'
COLORES = 8  # tamaño de la paleta de la app (js/fronteras.js)

SIN_NOMBRE = {'', '?'}
# Lagos dibujados como si fueran estados: los dibuja ya la capa de lagos.
ES_LAGO = re.compile(r'^Lake |Nuur$')
# En 1492, historical-basemaps incluye reservas y comunidades actuales (de Native Land):
# «Cherokee (Oklahoma)», «… Reservation», «… First Nation», los métis… Son posteriores.
MODERNO_EN_1492 = re.compile(r'\(Oklahoma\)|Reservation|Rancheria|First Nation|Settlement|M[ée]tis|'
                             r'Confederated Tribes|Indian Community|Treaty Group|Tribe of|Tribes of', re.IGNORECASE)


def leer_traducciones():
    with open(Path(__file__).with_name('fronteras_nombres.csv'), encoding='utf-8') as f:
        return {fila['en']: (fila['es'], fila['de']) for fila in csv.DictReader(f)}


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


# ── Geometría: área aproximada y punto para el nombre (polylabel) ───────────

def area_km2(anillo):
    """Área aproximada de un anillo [lon, lat] en km² (proyección local)."""
    if len(anillo) < 4:
        return 0.0
    lat_media = sum(p[1] for p in anillo) / len(anillo)
    k = math.cos(math.radians(lat_media))
    s = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(anillo, anillo[1:]))
    return abs(s) / 2 * k * 111.32 ** 2


def distancia_al_borde(x, y, anillos):
    """Distancia (con signo: positiva dentro) de un punto al borde de un polígono."""
    dentro = False
    minima = float('inf')
    for anillo in anillos:
        for a, b in zip(anillo, anillo[1:]):
            (ax, ay), (bx, by) = a[:2], b[:2]  # algunas coordenadas traen altura
            if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
                dentro = not dentro
            dx, dy = bx - ax, by - ay
            t = 0 if dx == dy == 0 else max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
            minima = min(minima, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2)
    return math.sqrt(minima) * (1 if dentro else -1)


def polylabel(anillos, precision=0.05):
    """El punto interior más alejado del borde (algoritmo polylabel de Mapbox, simplificado)."""
    xs = [p[0] for p in anillos[0]]
    ys = [p[1] for p in anillos[0]]
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    lado = min(x1 - x0, y1 - y0)
    if lado == 0:
        return x0, y0
    h = lado / 2
    celdas = []

    def meter(x, y, h):
        d = distancia_al_borde(x, y, anillos)
        heapq.heappush(celdas, (-(d + h * math.sqrt(2)), d, x, y, h))

    x = x0
    while x < x1:
        y = y0
        while y < y1:
            meter(x + h, y + h, h)
            y += lado
        x += lado
    # Primera aproximación: el centroide de la caja.
    mejor = (distancia_al_borde((x0 + x1) / 2, (y0 + y1) / 2, anillos), (x0 + x1) / 2, (y0 + y1) / 2)
    while celdas:
        _, d, x, y, h = heapq.heappop(celdas)
        if d > mejor[0]:
            mejor = (d, x, y)
        if d + h * math.sqrt(2) - mejor[0] <= precision:
            continue
        h /= 2
        for dx in (-h, h):
            for dy in (-h, h):
                meter(x + dx, y + dy, h)
    return mejor[1], mejor[2]


def partes(geometria):
    if geometria['type'] == 'Polygon':
        return [geometria['coordinates']]
    return geometria['coordinates']


# ── Colores: un color por estado, distinto del de sus vecinos si se puede ───

def colorear(vecinos):
    """Coloreado voraz de un grafo {clave: set(vecinas)} con COLORES colores."""
    colores = {}
    uso = collections.Counter()
    for clave in sorted(vecinos, key=lambda k: (-len(vecinos[k]), k)):
        ocupados = collections.Counter(colores[v] for v in vecinos[clave] if v in colores)
        libres = [c for c in range(COLORES) if c not in ocupados]
        # Si no queda ninguno libre, el que menos se repite entre sus vecinos.
        color = min(libres, key=lambda c: (uso[c], c)) if libres else min(range(COLORES), key=lambda c: (ocupados[c], uso[c]))
        colores[clave] = color
        uso[color] += 1
    return colores


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--fuente', help='carpeta con historical-basemaps ya descargado (si no, se clona)')
    args = p.parse_args()
    traducciones = leer_traducciones()

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        fuente = Path(args.fuente) if args.fuente else tmp / 'historical-basemaps'
        if not args.fuente:
            subprocess.run(['git', 'clone', '--depth', '1', '-q', REPOSITORIO, str(fuente)], check=True)
        commit = subprocess.run(['git', '-C', str(fuente), 'rev-parse', 'HEAD'], capture_output=True, text=True).stdout.strip()
        fecha = subprocess.run(['git', '-C', str(fuente), 'log', '-1', '--format=%cs'], capture_output=True, text=True).stdout.strip()

        archivos = sorted((a for a in (fuente / 'geojson').glob('world_*.geojson') if anio_de(a) is not None), key=anio_de)
        nombres, indice_nombre = [], {}
        instantaneas, etiquetas = [], {}
        claves = {}  # id de forma → clave de color (nombre en español de su estado o de quien depende)
        descartadas = collections.Counter()

        def numero_de(nombre):
            if nombre not in indice_nombre:
                es, de = traducciones.get(nombre, (nombre, nombre))
                indice_nombre[nombre] = len(nombres)
                nombres.append([legible(nombre), legible(es), legible(de)])
            return indice_nombre[nombre]

        (tmp / 'capas').mkdir()
        for orden, archivo in enumerate(archivos):
            anio = anio_de(archivo)
            objeto = f'{orden:02d}'
            datos = json.loads(archivo.read_text(encoding='utf-8'))
            features, usadas = [], collections.Counter()
            por_nombre = collections.defaultdict(list)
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
                if nombre:
                    dueno = limpiar(props.get('SUBJECTO')) or nombre
                    claves[id_] = traducciones.get(dueno, (dueno, dueno))[0]
                    por_nombre[n].append(g)
                features.append({'type': 'Feature', 'properties': {'id': id_, 'n': n, 'p': precision}, 'geometry': g})
            (tmp / 'capas' / f'{objeto}.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': features}), encoding='utf-8')

            # Un nombre por estado, en su parte más grande; z: zoom desde el que se escribe.
            puntos = []
            for n, geometrias in por_nombre.items():
                total = sum(area_km2(parte[0]) for g in geometrias for parte in partes(g))
                mayor = max((parte for g in geometrias for parte in partes(g)), key=lambda parte: area_km2(parte[0]))
                lado = math.sqrt(max(area_km2(mayor[0]), 1))
                lon, lat = polylabel(mayor, precision=max(0.05, lado / 111 / 40))  # más tosco en las formas grandes
                z = max(0.0, min(7.0, math.log2(4680 / lado)))  # unos 60 píxeles de ancho
                puntos.append([round(lon, 3), round(lat, 3), n, round(z, 1), round(math.sqrt(total))])
            puntos.sort(key=lambda q: -q[4])
            etiquetas[objeto] = puntos
            instantaneas.append({'objeto': objeto, 'anio': anio, 'inicio': astronomico(anio)})
            print(f'{anio:>7}: {len(features)} formas, {len(puntos)} nombres')

        # Topología común: cada frontera y cada costa se guarda una vez para todos los mapas.
        topo = tmp / 'todo.topojson'
        capas = sorted(str(c) for c in (tmp / 'capas').glob('*.geojson'))
        # snap: las fronteras comunes vienen a veces con unos decimales de más en uno de los dos
        # lados (5.62553956 y 5.625539563395728); sin juntarlas, cada lado sería un arco distinto.
        subprocess.run(['npx', '--yes', 'mapshaper-xl', '8gb', '-quiet', '-i', 'combine-files', *capas, 'snap',
                        '-simplify', 'weighted', 'interval=500', 'keep-shapes',
                        '-o', str(topo), 'format=topojson', 'quantization=1000000', 'id-field=id', 'target=*'], check=True)
        t = json.loads(topo.read_text(encoding='utf-8'))

        # Vecinos: dos formas que comparten un arco. Los colores se eligen con todos los mapas a la vez.
        vecinos = collections.defaultdict(set)
        for objeto in t['objects'].values():
            usos = collections.defaultdict(set)
            for g in objeto['geometries']:
                clave = claves.get(g.get('id'))
                if not clave or not g.get('arcs'):
                    continue
                vecinos[clave]
                pila = [g['arcs']]
                while pila:
                    x = pila.pop()
                    if isinstance(x, int):
                        usos[x if x >= 0 else ~x].add(clave)
                    else:
                        pila.extend(x)
            for juntas in usos.values():
                for a in juntas:
                    vecinos[a].update(juntas - {a})
        colores = colorear(vecinos)
        for objeto in t['objects'].values():
            for g in objeto['geometries']:
                props = g.get('properties') or {}
                compactas = {'p': props.get('p', 1)}
                if props.get('n', -1) >= 0:
                    compactas['n'] = props['n']
                    compactas['c'] = colores.get(claves.get(g.get('id')), 0)
                g['properties'] = compactas

        SALIDA.mkdir(parents=True, exist_ok=True)
        (SALIDA / 'fronteras.topojson').write_text(json.dumps(t, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        indice = {
            'fuente': {'nombre': 'historical-basemaps', 'url': 'https://github.com/aourednik/historical-basemaps',
                       'commit': commit, 'fecha': fecha, 'licencia': 'GPL-3.0'},
            'instantaneas': instantaneas,
            'nombres': nombres,
            'etiquetas': etiquetas,
        }
        (SALIDA / 'indice.json').write_text(json.dumps(indice, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        shutil.copy(fuente / 'LICENSE', SALIDA / 'LICENSE.txt')

    traducidos = sum(1 for n in nombres if n[1] != n[0] or n[2] != n[0])
    escribir_fuentes(commit, fecha, len(instantaneas), len(nombres), traducidos, descartadas)
    tamano = (SALIDA / 'fronteras.topojson').stat().st_size + (SALIDA / 'indice.json').stat().st_size
    print(f'{len(instantaneas)} mapas, {len(nombres)} nombres ({traducidos} traducidos), {tamano / 1e6:.1f} MB')
    for motivo, n in descartadas.items():
        print(f'  descartadas: {n} ({motivo})')


def escribir_fuentes(commit, fecha, n_mapas, n_nombres, traducidos, descartadas):
    lineas = '\n'.join(f'  - {motivo}: {n} formas.' for motivo, n in descartadas.items())
    (SALIDA / 'FUENTES.md').write_text(f"""# Fronteras históricas

- Fuente: [historical-basemaps](https://github.com/aourednik/historical-basemaps), de André Ourednik y colaboradores, versión del {fecha} (commit `{commit[:12]}`).
- Licencia: **GPL-3.0** (ver `LICENSE.txt`). Esta carpeta es una obra derivada de esos datos y se distribuye con la misma licencia; el resto de la app no.
- Generado con `herramientas/importar_fronteras.py`: {n_mapas} mapas, del 123000 a. C. a 2012, con las formas de todos los mapas en una sola topología (cada frontera y cada costa se guarda una vez; antes se juntan los vértices casi iguales, porque una misma frontera viene a veces con distinto número de decimales a cada lado), simplificadas a unos 500 m y con las coordenadas a unos 40 m.
- Nombres: {n_nombres}, en inglés en el original; {traducidos} traducidos al español y al alemán con `herramientas/fronteras_nombres.csv`. Los demás (casi siempre nombres propios de pueblos) se escriben igual en los tres idiomas.
- Descartado al importar:
{lineas}
- Precisión: el propio autor advierte de que son mapas aproximados, pensados para la escala de un continente, y que conviene contrastarlos. Las fronteras marcadas como aproximadas (`BORDERPRECISION` 1 y 2) se dibujan difuminadas; las fijadas por tratados (3), nítidas.
- Correcciones propias: en `base/propio/fronteras.geojson` del repositorio de datos (ver su esquema).
""", encoding='utf-8')


if __name__ == '__main__':
    main()
