"""Genera las listas de la capa base que usa el skill de Claude.

Uso:
    python3 herramientas/referencias_skill.py CARPETA

CARPETA suele ser skill/referencias/ del repositorio de datos. Escribe:

- rios_lagos.csv: id, clase, nombres en los tres idiomas, un punto (la media
  de los vértices) y desde cuándo existe (los embalses), para dar nombres por
  época a ríos y lagos;
- rios.geojson: las líneas de los ríos de la app (con su id), para dibujar
  áreas que sigan un río (el valle del Nilo) y comprobar que lo cubren;
- fronteras.csv: cada forma con nombre de las fronteras históricas, con su
  id, de dónde sale (el año del mapa de historical-basemaps, «relleno» u
  «ohm»), desde y hasta cuándo se ve en la app, sus nombres, su precisión y
  el punto donde la app escribe el nombre, para corregirla, ocultarla o
  renombrarla desde base/propio/fronteras.geojson.

Hay que volver a generarlas cada vez que cambie la capa base (después de
importar_natural_earth.py, importar_ohm.py o importar_fronteras.py).
"""

import csv
import json
import math
import shutil
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def anio_texto(anio):
    """Año del mapa (histórico, negativo antes de Cristo) tal como se escribe en los datos."""
    return str(anio)


def fecha_texto(t):
    """Año decimal (astronómico, desde 1800) → AAAA o AAAA-MM-DD, como en los datos."""
    if t is None:
        return ''
    anio = math.floor(t)
    resto = t - anio
    if resto < 1e-6:
        return str(anio)
    mes = min(12, int(resto * 12) + 1)
    dia = min(28, max(1, round((resto - (mes - 1) / 12) * 365) + 1))
    return f'{anio}-{mes:02d}-{dia:02d}'


def rios_lagos(destino):
    filas = {}
    for archivo, clase in [('rios', 'rio'), ('lagos', 'lago')]:
        datos = json.loads((RAIZ / 'base' / 'fisica' / f'{archivo}.geojson').read_text(encoding='utf-8'))
        for f in datos['features']:
            p = f['properties']
            if not p.get('id') or p['id'] in filas:
                continue  # sin id no se puede nombrar; un río en varios trozos: basta con el primero
            puntos = []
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
                'existe_desde': p.get('desde', '') or '',
            }
    escribir(destino / 'rios_lagos.csv', ['id', 'clase', 'nombre_es', 'nombre_en', 'nombre_de', 'lon', 'lat', 'existe_desde'],
             [filas[k] for k in sorted(filas)])
    return len(filas)


def fronteras(destino):
    carpeta = RAIZ / 'base' / 'fronteras'
    topo = json.loads((carpeta / 'fronteras.topojson').read_text(encoding='utf-8'))
    indice = json.loads((carpeta / 'indice.json').read_text(encoding='utf-8'))
    instantaneas = indice['instantaneas']
    filas = []
    # historical-basemaps, hasta 1800: una forma por mapa.
    for i, inst in enumerate(instantaneas):
        siguiente = instantaneas[i + 1]['anio'] if i + 1 < len(instantaneas) else indice.get('hasta')
        puntos = {n: (lon, lat) for lon, lat, n, *_ in indice['etiquetas'].get(inst['objeto'], [])}
        for g in topo['objects'][inst['objeto']]['geometries']:
            n = (g.get('properties') or {}).get('n')
            if n is None:
                continue  # tierras sin estado: no tienen nombre ni color
            en, es, de = indice['nombres'][n]
            lon, lat = puntos.get(n, ('', ''))
            filas.append({
                'id': g['id'], 'mapa': anio_texto(inst['anio']), 'desde': anio_texto(inst['anio']),
                'hasta': anio_texto(siguiente) if siguiente is not None else '',
                'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'precision': g['properties'].get('p', 1),
                'lon_nombre': lon, 'lat_nombre': lat,
            })
    # Rellenos de historical-basemaps desde 1800: una fila por id (puede ser varias piezas en distintos años).
    rellenos = json.loads((carpeta / 'rellenos.topojson').read_text(encoding='utf-8'))
    por_id = {}
    for g, etiqueta in zip(rellenos['objects']['rellenos']['geometries'], indice['rellenos']['etiquetas']):
        p = g['properties']
        fila = por_id.setdefault(g['id'], {'id': g['id'], 'mapa': 'relleno', 'desde': p['d'], 'hasta': p.get('h'), 'n': p['n'],
                                           'precision': p.get('p', 1), 'punto': etiqueta, 'tam': -1})
        fila['desde'] = min(fila['desde'], p['d'])
        fila['hasta'] = None if fila['hasta'] is None or p.get('h') is None else max(fila['hasta'], p['h'])
        if etiqueta and etiqueta[3] > fila['tam']:
            fila['punto'], fila['tam'] = etiqueta, etiqueta[3]
    for fila in por_id.values():
        en, es, de = indice['nombres'][fila['n']]
        filas.append({'id': fila['id'], 'mapa': 'relleno', 'desde': fecha_texto(fila['desde']), 'hasta': fecha_texto(fila['hasta']),
                      'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'precision': fila['precision'],
                      'lon_nombre': fila['punto'][0] if fila['punto'] else '', 'lat_nombre': fila['punto'][1] if fila['punto'] else ''})
    # OpenHistoricalMap, desde 1800: una fila por versión (si una versión quedó partida en el tiempo, la primera y la última fecha).
    ohm = json.loads((carpeta / 'ohm.topojson').read_text(encoding='utf-8'))
    indice_ohm = json.loads((carpeta / 'ohm-indice.json').read_text(encoding='utf-8'))
    por_id = {}
    for g, etiqueta in zip(ohm['objects']['ohm']['geometries'], indice_ohm['etiquetas']):
        p = g['properties']
        fila = por_id.get(g['id'])
        if fila is None:
            por_id[g['id']] = {'id': g['id'], 'desde': p['d'], 'hasta': p.get('h'), 'n': p['n'], 'precision': p.get('p', 3), 'punto': etiqueta}
        else:
            fila['desde'] = min(fila['desde'], p['d'])
            fila['hasta'] = None if fila['hasta'] is None or p.get('h') is None else max(fila['hasta'], p['h'])
    for fila in sorted(por_id.values(), key=lambda f: (f['desde'], f['id'])):
        en, es, de = indice_ohm['nombres'][fila['n']]
        filas.append({'id': fila['id'], 'mapa': 'ohm', 'desde': fecha_texto(fila['desde']), 'hasta': fecha_texto(fila['hasta']),
                      'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'precision': fila['precision'],
                      'lon_nombre': fila['punto'][0] if fila['punto'] else '', 'lat_nombre': fila['punto'][1] if fila['punto'] else ''})
    escribir(destino / 'fronteras.csv', ['id', 'mapa', 'desde', 'hasta', 'nombre_es', 'nombre_en', 'nombre_de', 'precision', 'lon_nombre', 'lat_nombre'], filas)
    return len(filas)


def escribir(ruta, columnas, filas):
    with open(ruta, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=columnas, lineterminator='\n')
        w.writeheader()
        w.writerows(filas)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    destino = Path(sys.argv[1])
    destino.mkdir(parents=True, exist_ok=True)
    print(f'rios_lagos.csv: {rios_lagos(destino)} ríos y lagos')
    shutil.copy(RAIZ / 'base' / 'fisica' / 'rios.geojson', destino / 'rios.geojson')
    print('rios.geojson: copiado')
    print(f'fronteras.csv: {fronteras(destino)} formas con nombre')


if __name__ == '__main__':
    main()
