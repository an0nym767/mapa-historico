"""Importa los biomas de Beyer, Krapp y Manica (2020) a base/biomas/.

Uso:
    python3 herramientas/importar_biomas.py biomas-beyer2020.zip

El zip lo deja herramientas/extraer_biomas.py a partir del archivo original
(LateQuaternary_Environment.nc, de https://doi.org/10.6084/m9.figshare.12293345,
unos 1,34 GB): la variable de biomas, un byte por celda de 0,5°, en 72 pasos
de tiempo (cada 2000 años de 120 000 a 22 000 años antes del presente; cada
1000 desde 21 000 hasta la época preindustrial).

Los biomas son los del modelo de vegetación BIOME4 (27 tipos y el hielo),
simulados a partir de un modelo del clima: la vegetación natural que permitía
el clima de cada época, sin agricultura ni talas. Este script:

- pone el norte arriba (filas de 90° N a 60° S) y deja el mar y los lagos
  (sin bioma) como 255;
- agrupa los 28 tipos en 11 grupos para el mapa (selva tropical, taiga,
  estepa-tundra…), con sus colores y sus nombres en tres idiomas; el suelo
  sin vegetación va con el desierto (en BIOME4, el centro del Sahara y los
  desiertos polares son «barren»);
- pasa los años a la cuenta de la app (año astronómico: «antes del presente»
  es antes de 1950).

Escribe base/biomas/biomas.bin.gz (los 72 mapas seguidos, comprimidos),
base/biomas/indice.json y base/biomas/FUENTES.md.
"""

import argparse
import gzip
import json
import sys
import zipfile
from pathlib import Path

import numpy as np

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'biomas'
SIN_DATO = 255
PRESENTE = 1950  # «antes del presente» cuenta desde 1950

# Grupos del mapa: [id, color, español, inglés, alemán].
GRUPOS = [
    ['selva', '#5f8f4e', 'Selva tropical', 'Tropical forest', 'Tropischer Regenwald'],
    ['bosque-tropical-seco', '#93a85c', 'Bosque tropical seco', 'Tropical dry forest', 'Tropischer Trockenwald'],
    ['bosque-templado', '#7fa06a', 'Bosque templado', 'Temperate forest', 'Gemäßigter Wald'],
    ['taiga', '#6f8f7e', 'Taiga', 'Boreal forest', 'Taiga'],
    ['sabana', '#c2bd74', 'Sabana y bosque abierto', 'Savanna and open woodland', 'Savanne und lichter Wald'],
    ['matorral', '#cbb57f', 'Matorral seco', 'Dry shrubland', 'Trockenbusch'],
    ['estepa', '#d9cf8c', 'Pradera y estepa', 'Grassland and steppe', 'Grasland und Steppe'],
    ['desierto', '#e9d8ad', 'Desierto', 'Desert', 'Wüste'],
    ['estepa-tundra', '#c4c19b', 'Estepa-tundra', 'Steppe-tundra', 'Steppentundra'],
    ['tundra', '#b3bcaa', 'Tundra', 'Tundra', 'Tundra'],
    ['hielo', '#f3f5f4', 'Hielo', 'Ice', 'Eis'],
]
# Tipos de BIOME4 (el código es su posición; el 0, «masas de agua», no es tierra): [grupo, español, alemán].
CLASES = [
    [None, 'Masas de agua', 'Gewässer'],
    ['selva', 'Bosque tropical perennifolio', 'Tropischer immergrüner Wald'],
    ['selva', 'Bosque tropical semicaducifolio', 'Tropischer halbimmergrüner Wald'],
    ['bosque-tropical-seco', 'Bosque tropical caducifolio', 'Tropischer laubabwerfender Wald'],
    ['bosque-templado', 'Bosque templado caducifolio', 'Sommergrüner Laubwald'],
    ['bosque-templado', 'Bosque templado de coníferas', 'Gemäßigter Nadelwald'],
    ['bosque-templado', 'Bosque mixto cálido', 'Warmer Mischwald'],
    ['bosque-templado', 'Bosque mixto fresco', 'Kühler Mischwald'],
    ['bosque-templado', 'Bosque fresco de coníferas', 'Kühler Nadelwald'],
    ['taiga', 'Bosque mixto frío', 'Kalter Mischwald'],
    ['taiga', 'Taiga perennifolia', 'Immergrüne Taiga'],
    ['taiga', 'Taiga caducifolia', 'Sommergrüne Taiga'],
    ['sabana', 'Sabana tropical', 'Tropische Savanne'],
    ['matorral', 'Matorral xerófilo tropical', 'Tropisches Trockengebüsch'],
    ['matorral', 'Matorral xerófilo templado', 'Gemäßigtes Trockengebüsch'],
    ['sabana', 'Bosque esclerófilo templado', 'Hartlaubwald'],
    ['sabana', 'Sabana templada de frondosas', 'Gemäßigte Laubbaumsavanne'],
    ['sabana', 'Bosque abierto de coníferas', 'Lichter Nadelwald'],
    ['sabana', 'Parque boreal', 'Boreale Parklandschaft'],
    ['estepa', 'Pradera tropical', 'Tropisches Grasland'],
    ['estepa', 'Pradera templada', 'Gemäßigtes Grasland'],
    ['desierto', 'Desierto', 'Wüste'],
    ['estepa-tundra', 'Estepa-tundra', 'Steppentundra'],
    ['tundra', 'Tundra arbustiva', 'Strauchtundra'],
    ['tundra', 'Tundra de arbustos enanos', 'Zwergstrauchtundra'],
    ['tundra', 'Tundra de arbustos rastreros', 'Kriechstrauchtundra'],
    ['tundra', 'Tundra de líquenes y musgos', 'Flechten- und Moostundra'],
    ['desierto', 'Suelo desnudo', 'Kahler Boden'],  # «barren»: sin vegetación (desierto cálido o polar)
    ['hielo', 'Hielo', 'Eis'],
]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('zip', type=Path, help='biomas-beyer2020.zip (de extraer_biomas.py)')
    args = parser.parse_args()
    with zipfile.ZipFile(args.zip) as z:
        meta = json.loads(z.read('meta.json'))
        datos = np.frombuffer(z.read('biomas.u8'), dtype=np.uint8).reshape(meta['forma'])
    if meta['orden'] != ['tiempo', 'latitud', 'longitud']:
        sys.exit(f'Orden de ejes inesperado: {meta["orden"]}')
    lat = np.array(meta['latitud']['valores'])
    lon = np.array(meta['longitud']['valores'])
    tiempo = np.array(meta['tiempo']['valores'])
    paso = float(abs(lon[1] - lon[0]))
    # Comprobaciones: la rejilla, los nombres de las clases y los años que esperamos.
    atributos = meta['atributos_variable']
    for codigo in range(len(CLASES)):
        if f'biome_{codigo}' not in atributos:
            sys.exit(f'Falta el nombre de la clase {codigo} en los atributos de la variable')
    if not (np.allclose(np.diff(lat), paso) or np.allclose(np.diff(lat), -paso)) or not np.allclose(np.diff(lon), paso):
        sys.exit('La rejilla no es regular')
    if np.any(np.diff(tiempo) <= 0):
        sys.exit('Los pasos de tiempo no van en orden')

    # Norte arriba; el agua (código 0) y lo que no es un código conocido, sin dato.
    if lat[0] < lat[-1]:
        datos, lat = datos[:, ::-1, :], lat[::-1]
    datos = np.where((datos == 0) | (datos >= len(CLASES)), SIN_DATO, datos).astype(np.uint8)
    datos = np.ascontiguousarray(datos)

    SALIDA.mkdir(parents=True, exist_ok=True)
    with gzip.open(SALIDA / 'biomas.bin.gz', 'wb', compresslevel=9) as f:
        f.write(datos.tobytes())
    ids = [g[0] for g in GRUPOS]
    indice = {
        'fuente': {
            'nombre': 'Late Quaternary climate, bioclimate and vegetation (Beyer, Krapp y Manica, 2020)',
            'url': 'https://doi.org/10.6084/m9.figshare.12293345',
            'articulo': 'https://doi.org/10.1038/s41597-020-0552-1',
            'archivo': meta['fuente']['archivo'], 'sha256': meta['fuente']['sha256'],
        },
        # Rejilla: filas de norte a sur, columnas de oeste a este; norte, oeste, etc. son los bordes de las celdas.
        'rejilla': {'filas': int(datos.shape[1]), 'columnas': int(datos.shape[2]), 'paso': paso,
                    'norte': float(lat[0] + paso / 2), 'sur': float(lat[-1] - paso / 2),
                    'oeste': float(lon[0] - paso / 2), 'este': float(lon[-1] + paso / 2)},
        'sinDato': SIN_DATO,
        # Año (astronómico) de cada mapa, en el orden del archivo.
        'anios': [int(round(PRESENTE + t)) for t in tiempo],
        'grupos': [{'id': g[0], 'color': g[1], 'nombre': {'es': g[2], 'en': g[3], 'de': g[4]}} for g in GRUPOS],
        # Clase (código de BIOME4) → grupo (posición en «grupos»; null = no es tierra) y nombres.
        'clases': [{'grupo': ids.index(c[0]) if c[0] else None,
                    'nombre': {'es': c[1], 'en': atributos[f'biome_{k}'].replace('Evegreen', 'Evergreen'), 'de': c[2]}}
                   for k, c in enumerate(CLASES)],
    }
    (SALIDA / 'indice.json').write_text(json.dumps(indice, ensure_ascii=False, indent=1), encoding='utf-8')
    escribir_fuentes(meta, indice, datos)
    tam = (SALIDA / 'biomas.bin.gz').stat().st_size
    print(f'{datos.shape[0]} mapas de {datos.shape[1]} × {datos.shape[2]} celdas, del año {indice["anios"][0]} al {indice["anios"][-1]}; '
          f'biomas.bin.gz: {tam / 1e6:.2f} MB')


def escribir_fuentes(meta, indice, datos):
    anios = indice['anios']
    (SALIDA / 'FUENTES.md').write_text(f"""# Biomas

- Fuente: Beyer, R. M., Krapp, M. y Manica, A. (2020), «High-resolution terrestrial climate, bioclimate and vegetation for the last 120,000 years», *Scientific Data* 7, 236 ([artículo](https://doi.org/10.1038/s41597-020-0552-1)); datos en figshare: «Late Quaternary climate, bioclimate and vegetation» ([doi:10.6084/m9.figshare.12293345](https://doi.org/10.6084/m9.figshare.12293345)), archivo `{meta['fuente']['archivo']}` (sha256 `{meta['fuente']['sha256'][:16]}…`).
- Licencia: la del conjunto de datos en figshare; el artículo es CC BY 4.0. La app los cita en la atribución del mapa.
- Qué es: el bioma de cada celda de 0,5° (unos 55 km) de tierra, simulado con el modelo de vegetación BIOME4 a partir de un modelo del clima corregido con datos actuales. Es la vegetación natural que permitía el clima de cada época, sin agricultura ni talas: no un mapa de lo que había de verdad. El hielo de los glaciares viene de la reconstrucción ICE-6G.
- Cómo se sacó: `herramientas/extraer_biomas.py` lee del archivo original (1,34 GB, con el clima mensual) solo la variable de biomas; `herramientas/importar_biomas.py` pone el norte arriba, deja el mar y los lagos sin dato y agrupa los 28 tipos de BIOME4 en {len(indice['grupos'])} grupos para el mapa.
- Tiempo: {datos.shape[0]} mapas, de hace 120 000 años (el {-anios[0] + 1} a. C.) a la época preindustrial («antes del presente» cuenta desde 1950, así que la app pone el último en {anios[-1]}): cada 2000 años hasta hace 22 000 y cada 1000 desde entonces. La app funde cada mapa con el siguiente.
- Costa: la app recorta los biomas por la costa actual, también en las épocas en que el mar estaba más bajo.
""", encoding='utf-8')


if __name__ == '__main__':
    main()
