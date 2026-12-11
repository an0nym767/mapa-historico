"""Importa el hielo de cada época para la capa física de la app.

Fuentes:
  - los últimos 26 000 años: ICE-6G_C (VM5a) (Peltier, Argus y Drummond, 2015;
    Argus y otros, 2014), en la versión de 10′ de PMIP4, reducida con
    herramientas/extraer_hielo.py (hielo-ice6g.zip): un mapa cada 500 años
    hasta hace 21 000 y cada 1000 hasta hace 26 000;
  - antes (hasta hace 120 000 años): la clase «hielo» de los biomas de Beyer,
    Krapp y Manica (2020) (base/biomas/, ver importar_biomas.py), que solo
    llegan a 60° S; la Antártida, la de ICE-6G_C de hace 26 000 años.

De cada mapa sale un polígono de bordes suaves (herramientas/vectorizar.py).

Uso:
    python3 herramientas/importar_hielo.py hielo-ice6g.zip

Escribe base/hielo/hielo.topo.json (un MultiPolygon por mapa, con los arcos
compartidos entre mapas), base/hielo/indice.json (los mapas, con su año y su
fuente, y el nivel del mar aproximado de cada uno según ICE-6G_C) y
base/hielo/FUENTES.md.

Necesita numpy, shapely, OpenCV y mapshaper (npx).
"""

import argparse
import datetime
import gzip
import json
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import mapping

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fronteras_comun import buffer_km, fisica  # noqa: E402
from vectorizar import contornos, km2, limpiar  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'hielo'
BIOMAS = RAIZ / 'base' / 'biomas'
HIELO_BEYER = 28          # código de BIOME4 del hielo
ANIO_PRESENTE = 1950      # «antes del presente» = antes de 1950
MINIMO_KM2 = 400          # casquetes y huecos menores no se dibujan
SIGMA_ICE6G = 2.5         # difuminado de las máscaras de ICE-6G_C, en celdas de 10′ (redondea sus escalones de 1°)
SIGMA_BEYER = 1.5         # y de las de los biomas, en celdas de 0,5°
# Desde hace 7000 años la costa ya es casi la de hoy: el hielo se recorta a la tierra del mapa (más unos km), salvo en la
# Antártida, donde flota sobre el mar (las grandes plataformas de hielo). Más atrás, el hielo de ICE-6G_C sobre lo que hoy es
# mar es el de entonces (casquetes sobre plataformas que estaban al aire) y no se recorta.
RECORTAR_DESDE_KA = 7
MARGEN_COSTA_KM = 10


def anio_de(edad_ka):
    """Año astronómico de una edad en miles de años antes del presente (1950)."""
    return round(ANIO_PRESENTE - edad_ka * 1000)


def leer_ice6g(ruta):
    with zipfile.ZipFile(ruta) as z:
        meta = json.loads(z.read('meta.json'))
        ny, nx = meta['rejilla']['filas'], meta['rejilla']['columnas']
        lat, lon = meta['rejilla']['latitudes'], meta['rejilla']['longitudes']
        paso = 180.0 / ny
        mapas = {}
        for edad in meta['edades_ka']:
            hielo = np.frombuffer(z.read(f'edades/{edad:g}/hielo.u8'), np.uint8).reshape(ny, nx)
            mapas[edad] = (hielo >= 50) & (hielo != 255)
    # Bordes de la primera celda (las longitudes son centros; la primera, en -180).
    return meta, mapas, {'norte': float(lat[0]) + paso / 2, 'oeste': float(lon[0]) - paso / 2, 'paso': paso}


def centrar_en_180(mascara, oeste, paso):
    """
    Si la primera columna está centrada en -180 (empieza medio paso antes), se
    pasa media celda de cada lado a otra rejilla que empieza justo en -180: se
    duplica la resolución en longitud y se rota una columna.
    """
    desfase = (oeste + 180.0) / paso
    if abs(desfase + 0.5) > 1e-6:
        return mascara, oeste, paso, 1
    doble = np.repeat(mascara, 2, axis=1)
    return np.roll(doble, -1, axis=1), -180.0, paso / 2, 2


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('hielo', type=Path, help='hielo-ice6g.zip (de herramientas/extraer_hielo.py)')
    args = p.parse_args()

    meta, ice6g, rejilla = leer_ice6g(args.hielo)
    edades = sorted(ice6g)
    print(f'ICE-6G_C: {len(edades)} mapas, de {edades[-1]:g} a {edades[0]:g} mil años')

    pasos = []
    tierra = shapely.union_all([buffer_km(fisica('tierra'), MARGEN_COSTA_KM), shapely.box(-180, -90, 180, -60)])
    shapely.prepare(tierra)
    # 1. ICE-6G_C: los últimos 26 000 años.
    for edad in edades:
        mascara, oeste, paso_x, factor = centrar_en_180(ice6g[edad], rejilla['oeste'], rejilla['paso'])
        if factor == 2:  # celdas que eran cuadradas siguen siéndolo: el difuminado y la escala, por eje
            forma = contornos_anisotropos(mascara, oeste, rejilla['norte'], rejilla['paso'])
        else:
            forma = contornos(mascara, oeste, rejilla['norte'], rejilla['paso'], sigma=SIGMA_ICE6G, escala=4, minimo_km2=MINIMO_KM2)
        if edad <= RECORTAR_DESDE_KA:
            forma = limpiar(forma.intersection(tierra), MINIMO_KM2)
        pasos.append({'e': edad, 'anio': anio_de(edad), 'f': 'ice6g', 'forma': forma})
        print(f'\r  ICE-6G_C {edad:>5g} mil años: {km2(forma) / 1e6:5.1f} millones de km²', end='', flush=True)
    print()
    antartida = shapely.clip_by_rect(pasos[-1]['forma'], -180, -90, 180, -60)

    # 2. Antes: el hielo de los biomas (hasta 60° S) y la Antártida de hace 26 000 años.
    indice_biomas = json.loads((BIOMAS / 'indice.json').read_text(encoding='utf-8'))
    r = indice_biomas['rejilla']
    biomas = np.frombuffer(gzip.decompress((BIOMAS / 'biomas.bin.gz').read_bytes()), np.uint8)
    biomas = biomas.reshape(len(indice_biomas['anios']), r['filas'], r['columnas'])
    limite = anio_de(edades[-1])
    for i, anio in enumerate(indice_biomas['anios']):
        if anio >= limite:
            continue
        forma = contornos(biomas[i] == HIELO_BEYER, r['oeste'], r['norte'], r['paso'], sigma=SIGMA_BEYER, escala=8,
                          tolerancia=0.03, minimo_km2=MINIMO_KM2)
        forma = limpiar(shapely.union_all([shapely.clip_by_rect(forma, -180, -60, 180, 90), antartida]), MINIMO_KM2)
        edad = (ANIO_PRESENTE - anio) / 1000
        pasos.append({'e': edad, 'anio': anio, 'f': 'beyer', 'forma': forma})
        print(f'\r  biomas {edad:>6g} mil años: {km2(forma) / 1e6:5.1f} millones de km²', end='', flush=True)
    print()
    pasos.sort(key=lambda x: x['anio'])

    # 3. Para fundir un mapa con el siguiente sin que el hielo que está en los dos se aclare a medio camino, de cada
    #    par de mapas seguidos se guarda lo común, lo que se va y lo que llega (la app pinta lo común siempre igual
    #    y funde solo lo demás).
    piezas = [(f'paso-{i}', x['forma']) for i, x in enumerate(pasos)]
    for i, (a, b) in enumerate(zip(pasos, pasos[1:])):
        fa, fb = shapely.make_valid(a['forma']), shapely.make_valid(b['forma'])
        piezas += [(f'comun-{i}', limpiar(fa.intersection(fb), MINIMO_KM2 / 4)),
                   (f'viejo-{i}', limpiar(fa.difference(fb), MINIMO_KM2 / 4)),
                   (f'nuevo-{i}', limpiar(fb.difference(fa), MINIMO_KM2 / 4))]

    # 4. Una topología con todo (los bordes que no cambian de un mapa a otro se guardan una vez).
    SALIDA.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        entrada = Path(tmp) / 'hielo.geojson'
        entrada.write_text(json.dumps({'type': 'FeatureCollection', 'features': [
            {'type': 'Feature', 'properties': {'id': clave}, 'geometry': mapping(forma)} for clave, forma in piezas]}),
            encoding='utf-8')
        salida = Path(tmp) / 'hielo.topo.json'
        subprocess.run(['npx', '--yes', '-p', 'mapshaper', 'mapshaper', '-quiet', '-i', str(entrada), 'snap',
                        '-o', str(salida), 'format=topojson', 'quantization=200000', 'id-field=id'], check=True)
        topo = json.loads(salida.read_text(encoding='utf-8'))
    objeto = next(iter(topo['objects'].values()))
    assert [g.get('id') for g in objeto['geometries']] == [clave for clave, _ in piezas], 'mapshaper cambió el orden'
    topo['objects'] = {'hielo': objeto}
    (SALIDA / 'hielo.topo.json').write_text(json.dumps(topo, separators=(',', ':')), encoding='utf-8')

    nivel = {r['edad_ka']: r.get('nivel_mar_aprox_m') for r in meta['por_edad']}
    indice = {
        'fuentes': {
            'ice6g': {'nombre': 'ICE-6G_C (VM5a)', 'version': '10′ (PMIP4)', 'sha256_zip_original': meta['fuente'][0].get('sha256'),
                      'extraccion': meta['script']},
            'beyer': {'nombre': indice_biomas['fuente']['nombre'], 'sha256': indice_biomas['fuente'].get('sha256')},
        },
        # Cada mapa: su año (astronómico), su edad en miles de años antes de 1950 y de dónde sale. Sus formas, en
        # hielo.topo.json: «paso-i» (el mapa i) y, entre el i y el siguiente, «comun-i», «viejo-i» y «nuevo-i».
        'pasos': [{'anio': x['anio'], 'e': x['e'], 'f': x['f']} for x in pasos],
        # Nivel del mar aproximado (m respecto al actual), de ICE-6G_C: [año, metros].
        'nivelMar': [[anio_de(e), nivel[e]] for e in sorted(nivel, reverse=True) if nivel[e] is not None],
    }
    (SALIDA / 'indice.json').write_text(json.dumps(indice, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    escribir_fuentes(meta, indice_biomas, pasos)
    tam = (SALIDA / 'hielo.topo.json').stat().st_size
    print(f'{len(pasos)} mapas de hielo ({sum(x["f"] == "ice6g" for x in pasos)} de ICE-6G_C), {tam / 1e6:.1f} MB')


def contornos_anisotropos(mascara, oeste, norte, paso_lat):
    """Como contornos(), para una rejilla con las columnas a media celda (la de ICE-6G_C pasada a empezar en -180)."""
    import cv2
    m = mascara.astype(np.float32)
    # Las máscaras de 10′ de ICE-6G_C vienen de una rejilla de 1° y tienen escalones de ese tamaño: se difuminan
    # SIGMA_ICE6G celdas en latitud (el doble de columnas, que son medias celdas, en longitud), con vuelta al mundo.
    margen = int(6 * SIGMA_ICE6G) + 2
    m = np.concatenate([m[:, -margen:], m, m[:, :margen]], axis=1)
    m = cv2.GaussianBlur(m, (0, 0), sigmaX=2 * SIGMA_ICE6G, sigmaY=SIGMA_ICE6G, borderType=cv2.BORDER_REPLICATE)
    m = m[:, margen:-margen]
    # Vuelve a celdas cuadradas (media de cada par de columnas) y sigue como contornos() sin difuminar otra vez.
    cuadrada = (m[:, 0::2] + m[:, 1::2]) / 2
    return contornos(cuadrada, oeste, norte, paso_lat, sigma=0.0, escala=4, minimo_km2=MINIMO_KM2)


def escribir_fuentes(meta, indice_biomas, pasos):
    n6 = sum(x['f'] == 'ice6g' for x in pasos)
    hoy = datetime.date.today().isoformat()
    original = meta['fuente'][0]
    (SALIDA / 'FUENTES.md').write_text(f"""# Hielo

Generado por `herramientas/importar_hielo.py` el {hoy}. No se edita a mano.

- **Últimos 26 000 años: ICE-6G_C (VM5a)**, reconstrucción de los casquetes de hielo de W. R. Peltier (Universidad de Toronto), en la versión de 10′ que distribuye PMIP4 (48 archivos `I6_C.VM5a_10min.<edad>.nc`, `{original.get('archivo')}`, {original.get('bytes', 0) / 1e9:.2f} GB, SHA-256 `{original.get('sha256')}`). Hay que citar:
  - Argus, D. F., Peltier, W. R., Drummond, R. y Moore, A. W. (2014). The Antarctica component of postglacial rebound model ICE-6G_C (VM5a) based upon GPS positioning, exposure age dating of ice thicknesses, and relative sea level histories. *Geophysical Journal International*, 198, 537-563.
  - Peltier, W. R., Argus, D. F. y Drummond, R. (2015). Space geodesy constrains ice-age terminal deglaciation: The global ICE-6G_C (VM5a) model. *Journal of Geophysical Research: Solid Earth*, 120, 450-487, doi:10.1002/2014JB011176.
- **Antes (hasta hace 120 000 años): el hielo de los biomas** de Beyer, Krapp y Manica (2020) (ver `../biomas/FUENTES.md`), que solo llegan hasta los 60° S; para la Antártida se usa la de ICE-6G_C de hace 26 000 años.
- Proceso:
  - ICE-6G_C se redujo en el ordenador del usuario con `herramientas/extraer_hielo.py` (versión {meta['script']['version']}): de cada archivo, la máscara de hielo (`sftgif`, que incluye el hielo que flota), la de tierra, la altura de la superficie del hielo y la topografía respecto al mar de cada época.
  - Cada máscara se convierte en polígonos con bordes suaves (`herramientas/vectorizar.py`): se difumina, se amplía con interpolación lineal y se corta por la mitad. Las de ICE-6G_C tienen celdas de 10′ (unos 18 km), pero sus bordes vienen de una rejilla de 1° y salen en escalones de ese tamaño, así que se difuminan {SIGMA_ICE6G} celdas (unos {SIGMA_ICE6G * 18.5:.0f} km); las de los biomas, de 0,5°, {SIGMA_BEYER} celdas. No se dibujan casquetes ni huecos de menos de {MINIMO_KM2} km².
  - {len(pasos)} mapas: {n6} de ICE-6G_C (cada 500 años hasta hace 21 000 y cada 1000 hasta hace 26 000) y {len(pasos) - n6} de los biomas (cada 2000 años hasta hace 22 000; antes de hace 26 000 años). Al pasar de un mapa al siguiente, la app funde uno con otro.
  - Desde hace {RECORTAR_DESDE_KA} 000 años, cuando la costa ya era casi la de hoy, el hielo de ICE-6G_C se recorta a la tierra del mapa (más {MARGEN_COSTA_KM} km), salvo en la Antártida: en celdas de 10′ se salía por los fiordos y los estrechos (entre Groenlandia y la isla de Ellesmere, por ejemplo). Antes no se recorta, porque había casquetes sobre plataformas que hoy son mar.
  - El nivel del mar aproximado de cada mapa de ICE-6G_C (en `indice.json`) es el cambio mediano del fondo del mar entre los 40° S y los 40° N, lejos del hielo.
- Límites: ICE-6G_C es un modelo, ajustado a dataciones, a la forma de las costas antiguas y a medidas de GPS; los bordes de los casquetes tienen incertidumbres de decenas a cientos de kilómetros, sobre todo antes del máximo glacial. El hielo de los biomas sale de las simulaciones del clima de Beyer y otros y es más tosco.
""", encoding='utf-8')


if __name__ == '__main__':
    main()
