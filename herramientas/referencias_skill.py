"""Genera las listas de la capa base que usa el skill de Claude.

Uso:
    python3 herramientas/referencias_skill.py CARPETA

CARPETA suele ser skill/referencias/ del repositorio de datos. Escribe:

- rios_lagos.csv: id, clase, nombres en los tres idiomas, un punto (la media
  de los vértices) y los años en que se ve en la app (los embalses desde que
  existen, los lagos bajo el hielo de la prehistoria no, el mar de Aral de
  1960…), para dar nombres por época a ríos y lagos;
- rios.geojson: las líneas de los ríos de la app (con su id; sin los tramos
  de la prehistoria por las plataformas, que no tienen nombre), en curva,
  como los dibuja (js/curvas.js; simplificadas a unos 150 m), para dibujar
  áreas que sigan un río (el valle del Nilo) y comprobar que lo cubren;
- fronteras.csv: cada forma con nombre de las fronteras históricas, con su
  id, de dónde sale (el año del mapa de historical-basemaps, «relleno»,
  «clio», «clio-agrupacion», «pueblo» u «ohm»; las agrupaciones de Cliopatria,
  como el Sacro Imperio, solo tienen nombre), desde cuándo se ve en la app y
  desde cuándo ya no (años como en los datos: negativos antes de Cristo, sin
  año 0), sus nombres, qué era (su clase: un estado, un pueblo…), su precisión y
  el punto donde la app escribe el nombre, para corregirla, ocultarla o
  renombrarla desde base/propio/fronteras.geojson.

Hay que volver a generarlas cada vez que cambie la capa base (después de
importar_natural_earth.py, importar_aguas.py, importar_ohm.py o
coser_fronteras.py). Necesita node (para la curva
de los ríos) y shapely (pip install shapely).
"""

import csv
import json
import math
import sys
from pathlib import Path

from shapely.geometry import LineString

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fronteras_comun import CLASES, es_relleno, piezas_cosidas, rios_en_curva  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent


def anio_texto(anio):
    """Año del mapa (histórico, negativo antes de Cristo) tal como se escribe en los datos."""
    return str(anio)


def fecha_texto(t):
    """Año astronómico (con decimales desde 1800) → AAAA o AAAA-MM-DD, como en los datos (el 1 a. C. es -1)."""
    if t is None:
        return ''
    anio = math.floor(t)
    if anio <= 0:
        return str(anio - 1)
    resto = t - anio
    if resto < 1e-6:
        return str(anio)
    mes = min(12, int(resto * 12) + 1)
    dia = min(28, max(1, round((resto - (mes - 1) / 12) * 365) + 1))
    return f'{anio}-{mes:02d}-{dia:02d}'


def tramo_texto(p):
    """Los años en que se ve un río o un lago de base/aguas/ («desde..hasta», con los años como en los datos; vacío: siempre)."""
    if p.get('desde') is None and p.get('hasta') is None:
        return ''
    return f"{fecha_texto(p.get('desde'))}..{fecha_texto(p.get('hasta'))}"


def rios_lagos(destino):
    filas = {}
    todos = {}  # id → sus vértices
    for archivo, clase in [('rios', 'rio'), ('lagos', 'lago')]:
        datos = json.loads((RAIZ / 'base' / 'aguas' / f'{archivo}.geojson').read_text(encoding='utf-8'))
        for f in datos['features']:
            p = f['properties']
            if not p.get('id') or not p.get('nombre_en'):
                continue  # sin id no se puede nombrar (los tramos de la prehistoria no la llevan)
            if p['id'] in filas and clase == 'lago':
                # Un lago en varios tramos de años: el punto del primero, y todos los años.
                tramo = tramo_texto(p)
                if tramo and tramo not in filas[p['id']]['existe'].split('; '):
                    filas[p['id']]['existe'] += f'; {tramo}'
                continue
            # Un río viene partido en tramos (uno por anchura, anchura_rios.py): el punto, la media de todos.
            puntos = todos.setdefault(p['id'], [])
            pila = [f['geometry']['coordinates']]
            while pila:
                c = pila.pop()
                if isinstance(c[0], (int, float)):
                    puntos.append(c)
                else:
                    pila.extend(c)
            filas[p['id']] = {
                'id': p['id'], 'clase': clase, 'nombre_es': p['nombre_es'], 'nombre_en': p['nombre_en'], 'nombre_de': p['nombre_de'],
                'lon': round(sum(q[0] for q in puntos) / len(puntos), 2), 'lat': round(sum(q[1] for q in puntos) / len(puntos), 2),
                'existe': tramo_texto(p),
            }
    escribir(destino / 'rios_lagos.csv', ['id', 'clase', 'nombre_es', 'nombre_en', 'nombre_de', 'lon', 'lat', 'existe'],
             [filas[k] for k in sorted(filas)])
    return len(filas)


def fronteras(destino):
    carpeta = RAIZ / 'base' / 'fronteras'
    topo = json.loads((carpeta / 'fronteras.topo.json').read_text(encoding='utf-8'))
    indice = json.loads((carpeta / 'indice.json').read_text(encoding='utf-8'))
    instantaneas = indice['instantaneas']
    filas = []
    # historical-basemaps, hasta 1800: una forma por mapa.
    for i, inst in enumerate(instantaneas):
        # El último mapa se ve hasta el primer año de Cliopatria (`hasta` del índice, astronómico).
        siguiente = anio_texto(instantaneas[i + 1]['anio']) if i + 1 < len(instantaneas) else fecha_texto(indice.get('hasta'))
        puntos = {n: (lon, lat) for lon, lat, n, *_ in indice['etiquetas'].get(inst['objeto'], [])}
        for g in topo['objects'][inst['objeto']]['geometries']:
            n = (g.get('properties') or {}).get('n')
            if n is None:
                continue  # tierras sin estado: no tienen nombre ni color
            en, es, de = indice['nombres'][n]
            lon, lat = puntos.get(n, ('', ''))
            # Una corrección puede acortar las fechas de una forma (d y h, años astronómicos; fronteras_correcciones.csv).
            p = g['properties']
            filas.append({
                'id': g['id'], 'mapa': anio_texto(inst['anio']),
                'desde': fecha_texto(p['d']) if p.get('d') is not None else anio_texto(inst['anio']),
                'hasta': fecha_texto(p['h']) if p.get('h') is not None else siguiente,
                'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'clase': CLASES[int(indice['clases'][n])], 'precision': g['properties'].get('p', 1),
                'lon_nombre': lon, 'lat_nombre': lat,
            })
    # Desde el 3400 a. C., una fila por id: puede ser de varias piezas, en distintos años (las de antes de 1800, en
    # cosidas.json; y las de historical-basemaps y OpenHistoricalMap desde entonces, cada una en su archivo).
    piezas = piezas_cosidas()
    for archivo, objeto, ind, etiquetas in (('rellenos.topo.json', 'rellenos', indice, indice['rellenos']['etiquetas']), ('ohm.topo.json', 'ohm', *[json.loads(
            (carpeta / 'ohm-indice.json').read_text(encoding='utf-8'))] * 2)):
        geometrias = json.loads((carpeta / archivo).read_text(encoding='utf-8'))['objects'][objeto]['geometries']
        for g, etiqueta in zip(geometrias, etiquetas if isinstance(etiquetas, list) else etiquetas['etiquetas']):
            p = g['properties']
            piezas.append({'id': g['id'], 'desde': p['d'], 'hasta': p.get('h'), 'nombre': ind['nombres'][p['n']], 'precision': p.get('p', 1), 'etiqueta': etiqueta,
                           'clase': int(ind['clases'][p['n']]) if objeto == 'rellenos' else 0})
    # Los pueblos de la Antigüedad no traen etiqueta (la pone la app en lo que se ve de ellos): el centro de su eje.
    with open(Path(__file__).with_name('pueblos.csv'), encoding='utf-8') as f:
        ejes = {p['id']: [[float(x) for x in punto.split()] for punto in p['eje'].split(';')] for p in csv.DictReader(f)}
    for p in piezas:
        if p['etiqueta'] is None and p['id'] in ejes:
            eje = ejes[p['id']]
            p['etiqueta'] = [round(sum(q[k] for q in eje) / len(eje), 2) for k in (0, 1)] + [0, 0]
    por_id = {}
    for p in piezas:
        fila = por_id.setdefault(p['id'], {**p, 'tam': -1})
        fila['desde'] = min(fila['desde'], p['desde'])
        fila['hasta'] = None if fila['hasta'] is None or p['hasta'] is None else max(fila['hasta'], p['hasta'])
        if p['etiqueta'] and p['etiqueta'][3] > fila['tam']:
            fila['etiqueta'], fila['tam'] = p['etiqueta'], p['etiqueta'][3]
    for fila in por_id.values():
        en, es, de = fila['nombre']
        punto = fila['etiqueta'] or ('', '')
        filas.append({'id': fila['id'], 'mapa': 'relleno' if es_relleno(fila['id']) else fila['id'].split('-')[0], 'desde': fecha_texto(fila['desde']),
                      'hasta': fecha_texto(fila['hasta']), 'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'clase': CLASES[fila['clase']],
                      'precision': fila['precision'], 'lon_nombre': punto[0], 'lat_nombre': punto[1]})
    # Los nombres de las agrupaciones de Cliopatria (el Sacro Imperio, las taifas…): no tienen forma propia (la cubren
    # sus miembros), pero con su id se pueden renombrar u ocultar.
    cosidas = json.loads((carpeta / 'cosidas.json').read_text(encoding='utf-8'))
    for desde, hasta, n, lon, lat, _z, _tam, id_grupo in cosidas['agrupaciones']:
        en, es, de = cosidas['nombres'][n]
        filas.append({'id': id_grupo, 'mapa': 'clio-agrupacion', 'desde': fecha_texto(desde), 'hasta': fecha_texto(hasta),
                      'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'clase': '', 'precision': '', 'lon_nombre': lon, 'lat_nombre': lat})
    escribir(destino / 'fronteras.csv', ['id', 'mapa', 'desde', 'hasta', 'nombre_es', 'nombre_en', 'nombre_de', 'clase', 'precision', 'lon_nombre', 'lat_nombre'], filas)
    return len(filas)


def escribir(ruta, columnas, filas):
    with open(ruta, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=columnas, lineterminator='\n')
        w.writeheader()
        w.writerows(filas)


def rios(destino):
    """Los ríos como los dibuja la app, con menos puntos."""
    curvas = rios_en_curva()

    def simple(linea):
        return [[round(x, 4), round(y, 4)] for x, y in LineString(linea).simplify(0.0015).coords] if len(linea) > 1 else linea
    for f in curvas['features']:
        g = f['geometry']
        g['coordinates'] = simple(g['coordinates']) if g['type'] == 'LineString' else [simple(linea) for linea in g['coordinates']]
    (destino / 'rios.geojson').write_text(json.dumps(curvas, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return len(curvas['features'])


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    destino = Path(sys.argv[1])
    destino.mkdir(parents=True, exist_ok=True)
    print(f'rios_lagos.csv: {rios_lagos(destino)} ríos y lagos')
    print(f"rios.geojson: {rios(destino)} tramos")
    print(f'fronteras.csv: {fronteras(destino)} formas con nombre')


if __name__ == '__main__':
    main()
