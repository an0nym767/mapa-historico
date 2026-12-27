"""Importa el hielo de cada época para la capa física de la app.

Fuentes:
  - los últimos 26 000 años: ICE-6G_C (VM5a) (Peltier, Argus y Drummond, 2015;
    Argus y otros, 2014), en la versión de 10′ de PMIP4, reducida con
    herramientas/extraer_hielo.py (hielo-ice6g.zip): un mapa cada 500 años
    hasta hace 21 000 y cada 1000 hasta hace 26 000;
  - antes (hasta hace 120 000 años): la clase «hielo» de los biomas de Beyer,
    Krapp y Manica (2020), reducidos con herramientas/extraer_biomas.py
    (biomas-beyer2020.zip, el mismo que usa importar_biomas.py; en
    base/biomas/ esas celdas ya van rellenas), que solo llegan a 60° S; la
    Antártida, la de ICE-6G_C de hace 26 000 años.

Las dos vienen en celdas de 1°. De cada mapa sale un polígono de bordes suaves
(contorno_suave, en herramientas/vectorizar.py).

Uso:
    python3 herramientas/importar_hielo.py hielo-ice6g.zip biomas-beyer2020.zip

Escribe base/hielo/hielo.topo.json (un MultiPolygon por mapa, con los arcos
compartidos entre mapas), base/hielo/indice.json (los mapas, con su año y su
fuente, y el nivel del mar aproximado de cada uno según ICE-6G_C) y
base/hielo/FUENTES.md.

Necesita numpy, shapely, OpenCV, contourpy y mapshaper (npx). Tarda un par de
minutos.
"""

import argparse
import datetime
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
from vectorizar import contorno_suave, km2, limpiar  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'hielo'
HIELO_BEYER = 28          # código de BIOME4 del hielo
ANIO_PRESENTE = 1950      # «antes del presente» = antes de 1950
MINIMO_KM2 = 400          # trozos y huecos menores no se dibujan
CASQUETE_KM2 = 8000       # ni los casquetes de menos de esto: en las fuentes son una celda o dos
SIGMA_KM = 85             # la campana con que se suavizan los bordes: quita los escalones de las celdas de 1° (111 km)
FINO_KM = 0.4             # cuánto se simplifican después
# Desde hace 7000 años la costa ya es casi la de hoy: el hielo se recorta a la tierra del mapa (más unos km), salvo en la
# Antártida, donde flota sobre el mar (las grandes plataformas de hielo). Más atrás, el hielo de ICE-6G_C sobre lo que hoy es
# mar es el de entonces (casquetes sobre plataformas que estaban al aire) y no se recorta.
RECORTAR_DESDE_KA = 7
MARGEN_COSTA_KM = 10
FIORDO_KM = 25  # los fiordos y las bahías con menos del doble de esto de ancho no cortan el hielo


def anio_de(edad_ka):
    """Año astronómico de una edad en miles de años antes del presente (1950)."""
    return round(ANIO_PRESENTE - edad_ka * 1000)


def leer_ice6g(ruta):
    """De hielo-ice6g.zip: su ficha, la máscara de hielo de cada edad (de norte a sur) y los centros de sus celdas de 10′."""
    with zipfile.ZipFile(ruta) as z:
        meta = json.loads(z.read('meta.json'))
        ny, nx = meta['rejilla']['filas'], meta['rejilla']['columnas']
        mapas = {}
        for edad in meta['edades_ka']:
            hielo = np.frombuffer(z.read(f'edades/{edad:g}/hielo.u8'), np.uint8).reshape(ny, nx)
            mapas[edad] = (hielo >= 50) & (hielo != 255)
    return meta, mapas, np.array(meta['rejilla']['latitudes'], float), np.array(meta['rejilla']['longitudes'], float)


def leer_biomas(ruta):
    """De biomas-beyer2020.zip: su ficha, sus años (astronómicos) y dónde hay hielo en cada uno, de norte a sur."""
    with zipfile.ZipFile(ruta) as z:
        meta = json.loads(z.read('meta.json'))
        datos = np.frombuffer(z.read('biomas.u8'), np.uint8).reshape(meta['forma'])
    lat, lon = np.array(meta['latitud']['valores']), np.array(meta['longitud']['valores'])
    if lat[0] < lat[-1]:
        datos, lat = datos[:, ::-1], lat[::-1]
    assert abs(lat[0] - 89.75) < 1e-6 and abs(lon[0] + 179.75) < 1e-6 and datos.shape[1:] == (300, 720), 'biomas-beyer2020.zip: no es la rejilla de 0,5° esperada'
    return meta, [int(round(ANIO_PRESENTE + t)) for t in meta['tiempo']['valores']], datos == HIELO_BEYER


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('hielo', type=Path, help='hielo-ice6g.zip (de herramientas/extraer_hielo.py)')
    p.add_argument('biomas', type=Path, help='biomas-beyer2020.zip (de herramientas/extraer_biomas.py)')
    args = p.parse_args()

    meta, ice6g, lat, lon = leer_ice6g(args.hielo)
    edades = sorted(ice6g)
    print(f'ICE-6G_C: {len(edades)} mapas, de {edades[-1]:g} a {edades[0]:g} mil años')

    pasos = []
    # La tierra ensanchada FIORDO_KM y vuelta a estrechar (ensanchando el mar que queda), menos el margen.
    mundo = shapely.box(-180, -90, 180, 90)
    costa = mundo.difference(buffer_km(mundo.difference(buffer_km(fisica('tierra'), FIORDO_KM)), FIORDO_KM - MARGEN_COSTA_KM))
    tierra = shapely.union_all([costa, shapely.box(-180, -90, 180, -60)])
    shapely.prepare(tierra)
    # 1. ICE-6G_C: los últimos 26 000 años.
    for edad in edades:
        forma = contorno_suave(ice6g[edad], lat, lon, SIGMA_KM, CASQUETE_KM2)
        if edad <= RECORTAR_DESDE_KA:
            forma = limpiar(forma.intersection(tierra), MINIMO_KM2)
        pasos.append({'e': edad, 'anio': anio_de(edad), 'f': 'ice6g', 'forma': forma})
        print(f'\r  ICE-6G_C {edad:>5g} mil años: {km2(forma) / 1e6:5.1f} millones de km²', end='', flush=True)
    print()

    # 2. Antes: el hielo de los biomas (hasta 60° S) y la Antártida de hace 26 000 años, en celdas de 10′.
    meta_biomas, anios, hielo = leer_biomas(args.biomas)
    limite = anio_de(edades[-1])
    centros = -180 + (np.arange(2160) + 0.5) / 6
    antartida = np.roll(np.repeat(ice6g[edades[-1]][900:], 2, axis=1), -1, axis=1)[:, ::2]  # sus columnas van corridas media celda
    for anio, mascara in zip(anios, hielo):
        if anio >= limite:
            continue
        forma = contorno_suave(np.concatenate([np.repeat(np.repeat(mascara, 3, axis=0), 3, axis=1), antartida]), 90 - (np.arange(1080) + 0.5) / 6, centros, SIGMA_KM, CASQUETE_KM2)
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
        # Se simplifican aquí, cuando los bordes que comparten varias piezas son ya la misma línea: siguen casando.
        subprocess.run(['npx', '--yes', '-p', 'mapshaper', 'mapshaper', '-quiet', '-i', str(entrada), 'snap',
                        '-simplify', 'dp', f'interval={FINO_KM * 1000:.0f}', 'keep-shapes',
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
            'beyer': {'nombre': 'Late Quaternary climate, bioclimate and vegetation (Beyer, Krapp y Manica, 2020)', 'sha256': meta_biomas['fuente'].get('sha256')},
        },
        # Cada mapa: su año (astronómico), su edad en miles de años antes de 1950 y de dónde sale. Sus formas, en
        # hielo.topo.json: «paso-i» (el mapa i) y, entre el i y el siguiente, «comun-i», «viejo-i» y «nuevo-i».
        'pasos': [{'anio': x['anio'], 'e': x['e'], 'f': x['f']} for x in pasos],
        # Nivel del mar aproximado (m respecto al actual), de ICE-6G_C: [año, metros].
        'nivelMar': [[anio_de(e), nivel[e]] for e in sorted(nivel, reverse=True) if nivel[e] is not None],
    }
    (SALIDA / 'indice.json').write_text(json.dumps(indice, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    escribir_fuentes(meta, pasos)
    tam = (SALIDA / 'hielo.topo.json').stat().st_size
    print(f'{len(pasos)} mapas de hielo ({sum(x["f"] == "ice6g" for x in pasos)} de ICE-6G_C), {tam / 1e6:.1f} MB')


def escribir_fuentes(meta, pasos):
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
  - **Bordes suaves** (`contorno_suave`, en `herramientas/vectorizar.py`). Las máscaras vienen en celdas de 10′ (ICE-6G_C) y de 0,5° (los biomas), pero el hielo de las dos sale de una rejilla de 1°: su borde va en escalones de 111 km. Cada máscara se difumina con una campana de {SIGMA_KM} km, igual de ancha en todas las direcciones, y el borde es la línea donde vale la mitad; se queda a menos de una de esas celdas del original. Los casquetes pequeños o estrechos llevan una campana menor, según su anchura, y su borde es la línea que les conserva la superficie: con la otra desaparecerían. No se dibujan los de menos de {CASQUETE_KM2 // 1000} 000 km², que en las fuentes son una celda o dos. Después las líneas se simplifican a {round(FINO_KM * 1000)} m, a la vez en todos los mapas, para que lo que no cambia de uno al siguiente siga siendo la misma línea.
  - {len(pasos)} mapas: {n6} de ICE-6G_C (cada 500 años hasta hace 21 000 y cada 1000 hasta hace 26 000) y {len(pasos) - n6} de los biomas (cada 2000 años hasta hace 22 000; antes de hace 26 000 años). Al pasar de un mapa al siguiente, la app funde uno con otro.
  - Desde hace {RECORTAR_DESDE_KA} 000 años, cuando la costa ya era casi la de hoy, el hielo de ICE-6G_C se recorta a la tierra del mapa (más {MARGEN_COSTA_KM} km, y sin contar los fiordos y las bahías de menos de {2 * FIORDO_KM} km de ancho), salvo en la Antártida: en sus celdas se salía por los estrechos (entre Groenlandia y la isla de Ellesmere, por ejemplo). Antes no se recorta, porque había casquetes sobre plataformas que hoy son mar.
  - El nivel del mar aproximado de cada mapa de ICE-6G_C (en `indice.json`) es el cambio mediano del fondo del mar entre los 40° S y los 40° N, lejos del hielo.
- Límites: ICE-6G_C es un modelo, ajustado a dataciones, a la forma de las costas antiguas y a medidas de GPS; los bordes de los casquetes tienen incertidumbres de decenas a cientos de kilómetros, sobre todo antes del máximo glacial. El hielo de los biomas sale de las simulaciones del clima de Beyer y otros y es más tosco.
""", encoding='utf-8')


if __name__ == '__main__':
    main()
