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
  «clio», «clio-agrupacion» u «ohm»; las agrupaciones de Cliopatria, como el
  Sacro Imperio, solo tienen nombre), desde cuándo se ve en la app y desde cuándo ya no (años
  como en los datos: negativos antes de Cristo, sin año 0), sus nombres, su
  precisión y el punto donde la app escribe el nombre, para corregirla,
  ocultarla o renombrarla desde base/propio/fronteras.geojson.

Hay que volver a generarlas cada vez que cambie la capa base (después de
importar_natural_earth.py, importar_aguas.py, importar_ohm.py,
importar_cliopatria.py o importar_fronteras.py). Necesita node (para la curva
de los ríos) y shapely (pip install shapely).
"""

import csv
import json
import math
import subprocess
import sys
from pathlib import Path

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
                'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'precision': g['properties'].get('p', 1),
                'lon_nombre': lon, 'lat_nombre': lat,
            })
    # Rellenos de historical-basemaps (desde el 3400 a. C.): una fila por id (puede ser varias piezas en distintos años).
    rellenos = json.loads((carpeta / 'rellenos.topo.json').read_text(encoding='utf-8'))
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
    # Cliopatria, del 3400 a. C. a 1800: una fila por fila de Cliopatria.
    clio = json.loads((carpeta / 'clio.topo.json').read_text(encoding='utf-8'))
    indice_clio = json.loads((carpeta / 'clio-indice.json').read_text(encoding='utf-8'))
    for g, etiqueta in zip(clio['objects']['clio']['geometries'], indice_clio['etiquetas']):
        p = g['properties']
        en, es, de = indice_clio['nombres'][p['n']]
        filas.append({'id': g['id'], 'mapa': 'clio', 'desde': fecha_texto(p['d']), 'hasta': fecha_texto(p.get('h')),
                      'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'precision': p.get('p', 1),
                      'lon_nombre': etiqueta[0] if etiqueta else '', 'lat_nombre': etiqueta[1] if etiqueta else ''})
    # Los nombres de las agrupaciones de Cliopatria (el Sacro Imperio, las taifas…): no tienen forma propia (la cubren
    # sus miembros), pero con su id se pueden renombrar u ocultar.
    for desde, hasta, n, lon, lat, _z, _tam, id_grupo in (g for g in indice_clio.get('agrupaciones', []) if len(g) > 7):
        en, es, de = indice_clio['nombres'][n]
        filas.append({'id': id_grupo, 'mapa': 'clio-agrupacion', 'desde': fecha_texto(desde), 'hasta': fecha_texto(hasta),
                      'nombre_es': es, 'nombre_en': en, 'nombre_de': de, 'precision': '', 'lon_nombre': lon, 'lat_nombre': lat})
    # OpenHistoricalMap, desde 1800: una fila por versión (si una versión quedó partida en el tiempo, la primera y la última fecha).
    ohm = json.loads((carpeta / 'ohm.topo.json').read_text(encoding='utf-8'))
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


def rios(destino):
    """Los ríos como los dibuja la app: con la misma función (js/curvas.js), y con menos puntos."""
    from shapely.geometry import LineString
    coleccion = json.loads((RAIZ / 'base' / 'aguas' / 'rios.geojson').read_text(encoding='utf-8'))
    codigo = f"""import {{ enCurva }} from {json.dumps((RAIZ / 'js' / 'curvas.js').as_uri())};
let texto = ''; for await (const trozo of process.stdin) texto += trozo; process.stdout.write(JSON.stringify(enCurva(JSON.parse(texto))));"""
    curvas = json.loads(subprocess.run(['node', '--input-type=module', '-e', codigo], input=json.dumps(coleccion), capture_output=True,
                                       text=True, encoding='utf-8', check=True).stdout)
    def simple(linea):
        return [[round(x, 4), round(y, 4)] for x, y in LineString(linea).simplify(0.0015).coords] if len(linea) > 1 else linea
    curvas['features'] = [f for f in curvas['features'] if not f['properties'].get('prehistoria')]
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
