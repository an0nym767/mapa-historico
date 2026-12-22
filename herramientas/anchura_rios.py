#!/usr/bin/env python3
"""Anchura aproximada de los ríos de base/aguas/rios.geojson (desde la app 0.17).

De lejos, la app dibuja los ríos con un grosor fijo según su importancia; de
cerca, con una anchura en metros, estimada a grandes rasgos:

1. Natural Earth (la misma versión que el resto de la capa base) da, en
   ne_50m_rivers_lake_centerlines_scale_rank, cada río partido en tramos con un
   grosor para dibujarlo («strokeweig», de 0,15 a 1,2) que crece río abajo. Los
   ríos de rios.geojson son los mismos de Natural Earth, con los mismos
   vértices: cada arista toma el grosor de la suya.
2. Los ríos de herramientas/rios_caudal.csv (los grandes) tienen la anchura de
   su caudal medio, con la relación de la geometría hidráulica: la anchura
   crece con la raíz cuadrada del caudal (Leopold y Maddock, 1953), aquí
   W = 7·Q^0,5 (W en m, Q en m³/s), en su tramo más grueso; río arriba, en
   proporción al grosor de Natural Earth.
3. Los demás, de su grosor de Natural Earth, con una relación ajustada a los
   de la tabla (ver AJUSTE).
4. Los tramos de la prehistoria (por las plataformas que estaban al aire)
   siguen a un río de hoy: llevan la anchura de lo que desemboca en ellos.

Escribe en cada tramo `ancho` (en metros) y `k` (1/cos de su latitud media,
para pasar de metros a píxeles en la proyección de Mercator), parte las
líneas donde cambia la anchura y rehace la sección «Anchura de los ríos» de
base/aguas/FUENTES.md. Se puede repetir sobre un rios.geojson que ya la tiene;
importar_aguas.py la llama al acabar.

Uso, desde la raíz del repositorio de la app:

    python3 herramientas/anchura_rios.py [--ne ne_50m_rivers_lake_centerlines_scale_rank.geojson]

Sin --ne, descarga ese archivo de Natural Earth (de GitHub). Solo usa la
biblioteca estándar de Python.
"""

import argparse
import collections
import csv
import hashlib
import json
import math
import re
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
AGUAS = RAIZ / 'base' / 'aguas'
TABLA = RAIZ / 'herramientas' / 'rios_caudal.csv'
VERSION_NE = 'v5.1.2'
URL_NE = f'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/{VERSION_NE}/geojson/ne_50m_rivers_lake_centerlines_scale_rank.geojson'

COEFICIENTE = 7.0   # W = COEFICIENTE · Q^EXPONENTE
EXPONENTE = 0.5
MINIMO = 20         # ningún río más estrecho que esto (m)
REDONDEO = 10       # las anchuras, a decenas de metros
CERCA = 0.02        # dos extremos a menos de esto (grados) se tocan
HUECO = 1.5         # dos trozos de un río con la misma id a menos de esto (grados) son el mismo río
# Anchura por rango para lo que no tiene otra (tramos de la prehistoria sueltos).
POR_RANGO = {1: 900, 2: 600, 3: 400, 4: 250, 5: 150, 6: 100}
INICIO_SECCION = '## Anchura de los ríos'


def leer_tabla():
    filas = []
    with TABLA.open(encoding='utf-8') as f:
        for fila in csv.DictReader(f):
            punto = (float(fila['lon']), float(fila['lat'])) if fila.get('lon') else None
            filas.append({'id': fila['id'], 'caudal': float(fila['caudal']), 'punto': punto, 'nota': fila.get('nota', '')})
    return filas


def leer_ne(ruta):
    if ruta:
        datos = Path(ruta).read_bytes()
    else:
        with urllib.request.urlopen(URL_NE, timeout=120) as r:
            datos = r.read()
    return json.loads(datos), URL_NE, hashlib.sha256(datos).hexdigest()


def clave(a, b):
    """Una arista, sin dirección, con los vértices redondeados como en base/fisica (3 decimales)."""
    a, b = (round(a[0], 3), round(a[1], 3)), (round(b[0], 3), round(b[1], 3))
    return (a, b) if a <= b else (b, a)


def grosores_ne(ne):
    """Arista → grosor de Natural Earth (strokeweig)."""
    salida = {}
    for f in ne['features']:
        g = f['geometry']
        if not g:
            continue
        lineas = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']
        for linea in lineas:
            for a, b in zip(linea, linea[1:]):
                salida[clave(a, b)] = f['properties']['strokeweig']
    return salida


def lineas_de(geometria):
    return [geometria['coordinates']] if geometria['type'] == 'LineString' else geometria['coordinates']


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--ne', help='ne_50m_rivers_lake_centerlines_scale_rank.geojson ya descargado')
    args = p.parse_args()

    rios = json.loads((AGUAS / 'rios.geojson').read_text(encoding='utf-8'))['features']
    ne, origen_ne, sha_ne = leer_ne(args.ne)
    grosor_arista = grosores_ne(ne)
    tabla = leer_tabla()

    # Cada línea de cada río es una «parte»: los MultiLineString de Natural Earth juntan a veces ríos que se
    # llaman igual (el Negro de la Amazonía y el de la Patagonia).
    partes = []
    for f in rios:
        props = {k: v for k, v in f['properties'].items() if k not in ('ancho', 'k')}
        for linea in lineas_de(f['geometry']):
            if len(linea) >= 2:
                partes.append({'props': props, 'linea': linea})

    # El grosor de cada arista (las pocas que no están en Natural Earth, el de la de al lado).
    sin_grosor = aristas = 0
    for parte in partes:
        g = [grosor_arista.get(clave(a, b)) for a, b in zip(parte['linea'], parte['linea'][1:])]
        if not parte['props'].get('prehistoria') and not parte['props'].get('a_mano'):
            aristas += len(g)
            sin_grosor += sum(1 for x in g if x is None)
        for _ in range(len(g)):
            if None not in g:
                break
            g = [x if x is not None else (g[i - 1] if i and g[i - 1] is not None else (g[i + 1] if i + 1 < len(g) else None))
                 for i, x in enumerate(g)]
        parte['grosor'] = g

    # Los grupos de partes de un mismo río (misma id y unidas por sus extremos).
    def extremos(parte):
        return parte['linea'][0], parte['linea'][-1]

    def se_tocan(a, b):
        return any(math.dist(x, y) < CERCA for x in extremos(a) for y in extremos(b))

    por_id = collections.defaultdict(list)
    for parte in partes:
        if parte['props'].get('id'):
            por_id[parte['props']['id']].append(parte)

    def grupos(lista):
        restantes, salida = list(lista), []
        while restantes:
            grupo = [restantes.pop()]
            cambio = True
            while cambio:
                cambio = False
                for otra in list(restantes):
                    if any(se_tocan(otra, g) for g in grupo):
                        grupo.append(otra)
                        restantes.remove(otra)
                        cambio = True
            salida.append(grupo)
        return salida

    # La anchura del tramo más grueso de cada río de la tabla.
    errores, avisos = [], []
    for fila in tabla:
        lista = por_id.get(fila['id'])
        if not lista:
            errores.append(f"{fila['id']}: no está en rios.geojson")
            continue
        candidatos = grupos(lista)
        if fila['punto']:
            cerca = lambda grupo: min(math.dist(fila['punto'], v) for parte in grupo for v in parte['linea'])  # noqa: E731
            elegido = min(candidatos, key=cerca)
            if cerca(elegido) > 3:
                errores.append(f"{fila['id']}: ninguna parte cerca de {fila['punto']}")
        elif len(candidatos) > 1:
            # Varios trozos con la misma id: un mismo río cortado por un lago, un embalse o un delta (trozos a menos
            # de HUECO) o ríos distintos que se llaman igual, y entonces hay que decir cuál con lon y lat.
            juntos = [candidatos[0]]
            restantes = candidatos[1:]
            while restantes:
                cerca = [g for g in restantes if any(min(math.dist(x, y) for x in extremos(a) for y in extremos(b)) < HUECO
                                                     for a in g for b in juntos[-1])]
                if not cerca:
                    break
                for g in cerca:
                    restantes.remove(g)
                juntos.append([parte for g in cerca for parte in g])
            if restantes:
                # Trozos lejos unos de otros: se toman como el mismo río (el Irtish por el lago Zaisán, el Angara por sus
                # embalses), pero se avisa: si son ríos distintos, la fila necesita lon y lat.
                centros = []
                for grupo in candidatos:
                    vs = [v for parte in grupo for v in parte['linea']]
                    centros.append((round(sum(v[0] for v in vs) / len(vs), 1), round(sum(v[1] for v in vs) / len(vs), 1)))
                avisos.append(f"{fila['id']}: trozos lejos unos de otros ({centros}), tomados como un solo río")
            elegido = [parte for grupo in candidatos for parte in grupo]
        else:
            elegido = candidatos[0]
        # Sin grosor (los dibujados a mano, que no son de Natural Earth): la misma anchura en todo el río.
        maximo = max((x for parte in elegido for x in parte['grosor'] if x is not None), default=None)
        for parte in elegido:
            parte['tabla'] = (COEFICIENTE * fila['caudal'] ** EXPONENTE, maximo, fila)
    for aviso in avisos:
        print('Aviso:', aviso)
    if errores:
        raise SystemExit('rios_caudal.csv:\n  ' + '\n  '.join(errores))

    # El ajuste para los ríos sin caudal: la anchura de la tabla frente al grosor, en escala logarítmica.
    puntos = [(math.log(t[1]), math.log(t[0])) for t in {id(p['tabla'][2]): p['tabla'] for p in partes if 'tabla' in p}.values() if t[1]]
    mx = sum(x for x, _ in puntos) / len(puntos)
    my = sum(y for _, y in puntos) / len(puntos)
    pendiente = sum((x - mx) * (y - my) for x, y in puntos) / sum((x - mx) ** 2 for x, _ in puntos)
    constante = math.exp(my - pendiente * mx)
    ajuste = lambda grosor: constante * grosor ** pendiente  # noqa: E731

    def redondear(ancho):
        return max(MINIMO, int(round(ancho / REDONDEO)) * REDONDEO)

    # La anchura de cada arista.
    for parte in partes:
        if parte['props'].get('prehistoria'):
            continue
        if 'tabla' in parte:
            ancho, maximo, _ = parte['tabla']
            parte['anchos'] = [redondear(ancho * (g or maximo) / maximo if maximo else ancho) for g in parte['grosor']]
        elif parte['grosor'] and parte['grosor'][0] is not None:
            parte['anchos'] = [redondear(ajuste(g)) for g in parte['grosor']]
        else:
            parte['anchos'] = [redondear(POR_RANGO.get(parte['props'].get('rango'), 100) * 0.5)] * (len(parte['linea']) - 1)

    # Los tramos de la prehistoria: la anchura de lo que desemboca en ellos (lo más ancho que los toca), repetido
    # hasta que no cambie nada (unos siguen a otros por la plataforma).
    def ancho_en(parte, punto):
        if 'anchos' not in parte:
            return None
        if math.dist(parte['linea'][0], punto) < CERCA:
            return parte['anchos'][0]
        if math.dist(parte['linea'][-1], punto) < CERCA:
            return parte['anchos'][-1]
        return None

    prehistoria = [p for p in partes if p['props'].get('prehistoria')]
    for _ in range(len(prehistoria) + 1):
        cambio = False
        for parte in prehistoria:
            vecinos = [a for otra in partes if otra is not parte for punto in extremos(parte) if (a := ancho_en(otra, punto))]
            ancho = max(vecinos) if vecinos else None
            if ancho and parte.get('anchos', [None])[0] != ancho:
                parte['anchos'] = [ancho] * (len(parte['linea']) - 1)
                cambio = True
        if not cambio:
            break
    sueltos = 0
    for parte in prehistoria:
        if 'anchos' not in parte:
            sueltos += 1
            parte['anchos'] = [POR_RANGO.get(parte['props'].get('rango'), 100)] * (len(parte['linea']) - 1)

    # Partir cada línea donde cambia la anchura.
    salida = []
    for parte in partes:
        linea, anchos = parte['linea'], parte['anchos']
        inicio = 0
        for i in range(1, len(anchos) + 1):
            if i == len(anchos) or anchos[i] != anchos[inicio]:
                trozo = linea[inicio:i + 1]
                lat = sum(v[1] for v in trozo) / len(trozo)
                props = {**parte['props'], 'ancho': anchos[inicio], 'k': round(1 / math.cos(math.radians(lat)), 3)}
                salida.append({'type': 'Feature', 'properties': props, 'geometry': {'type': 'LineString', 'coordinates': trozo}})
                inicio = i
    (AGUAS / 'rios.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': salida}, ensure_ascii=False, separators=(',', ':')),
                                        encoding='utf-8')

    # FUENTES.md: la sección de las anchuras, al final.
    def coma(x):
        return f'{x:g}'.replace('.', ',')

    def km(m):
        return f'{m / 1000:.1f} km'.replace('.', ',') if m >= 1000 else f'{m} m'
    anchos_rio = collections.defaultdict(int)
    for rasgo in salida:
        if rasgo['properties'].get('id'):
            anchos_rio[rasgo['properties']['id']] = max(anchos_rio[rasgo['properties']['id']], rasgo['properties']['ancho'])
    ejemplos = ', '.join(f"{n} {km(anchos_rio[i])}" for i, n in [('rio-amazonas', 'el Amazonas'), ('rio-danubio', 'el Danubio'), ('rio-nilo', 'el Nilo'),
                                                                 ('rio-rin', 'el Rin'), ('rio-tamesis', 'el Támesis')] if i in anchos_rio)
    con_nota = '; '.join(f"`{f['id']}` ({f['nota']})" for f in tabla if f['nota'])
    seccion = f"""{INICIO_SECCION}

Escrita por `herramientas/anchura_rios.py`. Cada tramo de `rios.geojson` lleva `ancho` (en metros, redondeado a {REDONDEO} m; al menos {MINIMO} m) y `k` (1/cos de su latitud media). De lejos, la app dibuja los ríos con un grosor fijo; de cerca, con esta anchura cuando es mayor. Es una estimación tosca, para que de cerca un río grande se vea como una cinta de agua y no como una raya; no sirve como dato:

- **El grosor de cada tramo**, de Natural Earth ({VERSION_NE}, `ne_50m_rivers_lake_centerlines_scale_rank`, el grosor con el que se dibuja cada tramo, `strokeweig`, que crece río abajo; dominio público; `{origen_ne}`, SHA-256 `{sha_ne[:16]}…`). Los ríos de `rios.geojson` son los mismos y comparten los vértices: cada arista toma el de la suya (las {sin_grosor} de {aristas} que no están, el de la de al lado).
- **Los ríos grandes** (`herramientas/rios_caudal.csv`, {len(tabla)} ríos): su caudal medio, redondeado (natural, cuando hoy los regadíos o las presas se llevan buena parte). Son las cifras que se citan habitualmente; las escribió Claude de memoria, sin comprobarlas una a una, y solo sirven para esta estimación. La anchura del tramo más grueso es W = {COEFICIENTE:g}·Q^{coma(EXPONENTE)} (W en m, Q en m³/s): la relación de la geometría hidráulica, según la cual la anchura crece con la raíz cuadrada del caudal (Leopold y Maddock, 1953), con un coeficiente de los habituales; río arriba, la anchura baja en proporción al grosor de Natural Earth. Algunos, con nota: {con_nota}.
- **Los demás**, de su grosor de Natural Earth, con la relación que mejor casa con los de la tabla: W = {constante:.0f}·grosor^{coma(round(pendiente, 2))}.
- **Los tramos de la prehistoria** (por las plataformas que estaban al aire) llevan la anchura del río de hoy que desemboca en ellos ({sueltos} sin río al lado, la de su rango).

Por ejemplo, en su tramo más ancho: {ejemplos}.
"""
    fuentes = (AGUAS / 'FUENTES.md').read_text(encoding='utf-8')
    if INICIO_SECCION in fuentes:
        fuentes = fuentes[:fuentes.index(INICIO_SECCION)].rstrip() + '\n'
    (AGUAS / 'FUENTES.md').write_text(fuentes.rstrip() + '\n\n' + seccion, encoding='utf-8')
    print(f'{len(partes)} líneas → {len(salida)} tramos; ajuste W = {constante:.0f}·grosor^{pendiente:.2f}; {ejemplos}')


if __name__ == '__main__':
    main()
