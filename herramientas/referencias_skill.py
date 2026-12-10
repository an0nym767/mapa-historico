"""Genera las listas de la capa base que usa el skill de Claude.

Uso:
    python3 herramientas/referencias_skill.py CARPETA

CARPETA suele ser skill/referencias/ del repositorio de datos. Escribe:

- rios_lagos.csv: id, clase, nombres en los tres idiomas, un punto (la media
  de los vértices) y desde cuándo existe (los embalses), para dar nombres por
  época a ríos y lagos;
- fronteras.csv: cada forma con nombre de las fronteras históricas, con su
  id, el mapa de historical-basemaps del que sale, desde y hasta cuándo se ve
  en la app, sus nombres, su precisión y el punto donde la app escribe el
  nombre, para corregirla, ocultarla o renombrarla desde
  base/propio/fronteras.geojson.

Hay que volver a generarlas cada vez que cambie la capa base (después de
importar_natural_earth.py o importar_fronteras.py).
"""

import csv
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def anio_texto(anio):
    """Año del mapa (histórico, negativo antes de Cristo) tal como se escribe en los datos."""
    return str(anio)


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
    for i, inst in enumerate(instantaneas):
        siguiente = instantaneas[i + 1]['anio'] if i + 1 < len(instantaneas) else None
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
    print(f'fronteras.csv: {fronteras(destino)} formas con nombre')


if __name__ == '__main__':
    main()
