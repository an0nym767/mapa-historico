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
  es antes de 1950);
- rellena las celdas de hielo del modelo y, si están las costas de la
  prehistoria (base/costas/, de importar_costas.py), las de mar que con esas
  costas estaban al aire: el modelo tiene su propia costa, en celdas grandes,
  y en plataformas llanas (como la del norte de Siberia) le faltaba tierra.
  Cada una toma el grupo que más pesa en la tierra del modelo de alrededor
  (a menos de RADIO_KM, con un peso que baja con la distancia), por vueltas
  desde la tierra hacia dentro: salen manchas, no rayas. Se guardan como
  RELLENO + grupo (sin clase exacta). Si cambian las costas, hay que volver
  a ejecutar este script.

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
from scipy.spatial import cKDTree

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'biomas'
SIN_DATO = 255
PRESENTE = 1950  # «antes del presente» cuenta desde 1950
RELLENO = 100    # código de una celda rellenada al importar: RELLENO + grupo (sin clase exacta)
RADIO_KM = 250   # al rellenar, cuenta la tierra del modelo a menos de esto…
SIGMA_KM = 90    # …con un peso que baja con la distancia (una campana de esta anchura)
RADIO_TIERRA = 6371.0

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
    ['tundra', '#a0a18c', 'Tundra', 'Tundra', 'Tundra'],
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

    ids = [g[0] for g in GRUPOS]
    anios = [int(round(PRESENTE + t)) for t in tiempo]
    grupo_de = np.full(256, SIN_DATO, np.uint8)
    for codigo, c in enumerate(CLASES):
        if c[0]:
            grupo_de[codigo] = ids.index(c[0])
    datos, rellenadas = rellenar(datos, lat, lon, paso, anios, grupo_de, ids.index('hielo'))

    SALIDA.mkdir(parents=True, exist_ok=True)
    with gzip.open(SALIDA / 'biomas.bin.gz', 'wb', compresslevel=9) as f:
        f.write(datos.tobytes())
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
        # Celdas rellenadas al importar (hielo del modelo y tierra que estaba al aire): RELLENO + grupo, sin clase.
        'relleno': RELLENO,
        # Año (astronómico) de cada mapa, en el orden del archivo.
        'anios': anios,
        'grupos': [{'id': g[0], 'color': g[1], 'nombre': {'es': g[2], 'en': g[3], 'de': g[4]}} for g in GRUPOS],
        # Clase (código de BIOME4) → grupo (posición en «grupos»; null = no es tierra) y nombres.
        'clases': [{'grupo': ids.index(c[0]) if c[0] else None,
                    'nombre': {'es': c[1], 'en': atributos[f'biome_{k}'].replace('Evegreen', 'Evergreen'), 'de': c[2]}}
                   for k, c in enumerate(CLASES)],
    }
    (SALIDA / 'indice.json').write_text(json.dumps(indice, ensure_ascii=False, indent=1), encoding='utf-8')
    escribir_fuentes(meta, indice, datos, rellenadas)
    tam = (SALIDA / 'biomas.bin.gz').stat().st_size
    print(f'{datos.shape[0]} mapas de {datos.shape[1]} × {datos.shape[2]} celdas, del año {indice["anios"][0]} al {indice["anios"][-1]}; '
          f'biomas.bin.gz: {tam / 1e6:.2f} MB')


def rellenar(datos, lat, lon, paso, anios, grupo_de, hielo):
    """
    Rellena en cada mapa las celdas de hielo y las de mar que con las costas de
    la prehistoria estaban al aire (las de cada mapa y las de los de al lado,
    con los que se funde): RELLENO + el grupo que más pesa en la tierra de
    alrededor. Devuelve los datos y cuántas celdas se han rellenado por mapa.
    """
    try:
        import tierra_emergida
        costas = tierra_emergida.Costas() if (tierra_emergida.COSTAS / 'indice.json').exists() else None
    except ImportError:
        costas = None
    if costas is None:
        print('Sin base/costas: solo se rellena el hielo (ejecuta importar_costas.py y luego otra vez este script)')
    filas, columnas = datos.shape[1:]
    lats, lons = np.meshgrid(lat, lon, indexing='ij')
    fi, la = np.radians(lats).ravel(), np.radians(lons).ravel()
    xyz = np.column_stack([np.cos(fi) * np.cos(la), np.cos(fi) * np.sin(la), np.sin(fi)])
    cuerda = lambda km: 2 * np.sin(km / RADIO_TIERRA / 2)  # noqa: E731  (distancia en línea recta entre puntos de la esfera)
    rellenadas = []
    salida = datos.copy()
    for k, anio in enumerate(anios):
        grupos = grupo_de[datos[k].ravel()]
        objetivo = grupos == hielo
        if costas is not None:
            antes, despues = anios[max(k - 1, 0)], anios[min(k + 1, len(anios) - 1)]
            if antes < costas.hasta:
                al_aire = costas.emergida_entre(antes, despues)
                x, y = tierra_emergida.a_pixeles(lons.ravel(), lats.ravel())
                dentro = (np.abs(lats.ravel()) < tierra_emergida.LAT_MAX)
                xi = np.clip(x.astype(np.int64), 0, tierra_emergida.LADO - 1)
                yi = np.clip(y.astype(np.int64), 0, tierra_emergida.LADO - 1)
                aire = (al_aire[yi, xi] & dentro).reshape(filas, columnas)
                # Una celda más alrededor (la costa del mapa pasa por dentro de las celdas del borde).
                aire[:, :] |= np.roll(aire, 1, 0) | np.roll(aire, -1, 0) | np.roll(aire, 1, 1) | np.roll(aire, -1, 1)
                objetivo |= (grupos == SIN_DATO) & aire.ravel()
        fuente = (grupos != SIN_DATO) & (grupos != hielo)
        puntos, grupos_f = xyz[fuente], grupos[fuente]
        pendientes = np.nonzero(objetivo)[0]
        rellenadas.append(len(pendientes))
        nuevos = {}
        while len(pendientes) and len(puntos):
            arbol = cKDTree(puntos)
            vecinos = arbol.query_ball_point(xyz[pendientes], r=cuerda(RADIO_KM))
            asignadas, quedan = [], []
            for i, lista in zip(pendientes, vecinos):
                if not lista:
                    quedan.append(i)
                    continue
                d = np.linalg.norm(puntos[lista] - xyz[i], axis=1) * RADIO_TIERRA
                pesos = np.bincount(grupos_f[lista], weights=np.exp(-(d / SIGMA_KM) ** 2 / 2), minlength=len(GRUPOS))
                asignadas.append((i, int(np.argmax(pesos))))
            if not asignadas:  # lejos de todo (no debería pasar): la más cercana
                _, cerca = arbol.query(xyz[quedan])
                asignadas = [(i, int(grupos_f[c])) for i, c in zip(quedan, cerca)]
                quedan = []
            for i, g in asignadas:
                nuevos[i] = g
            # Las rellenadas cuentan para la vuelta siguiente (de la costa hacia dentro).
            puntos = np.vstack([puntos, xyz[[i for i, _ in asignadas]]])
            grupos_f = np.concatenate([grupos_f, np.array([g for _, g in asignadas], np.uint8)])
            pendientes = np.array(quedan, np.int64)
        capa = salida[k].reshape(-1)
        for i, g in nuevos.items():
            capa[i] = RELLENO + g
    return salida, rellenadas


def escribir_fuentes(meta, indice, datos, rellenadas):
    anios = indice['anios']
    (SALIDA / 'FUENTES.md').write_text(f"""# Biomas

- Fuente: Beyer, R. M., Krapp, M. y Manica, A. (2020), «High-resolution terrestrial climate, bioclimate and vegetation for the last 120,000 years», *Scientific Data* 7, 236 ([artículo](https://doi.org/10.1038/s41597-020-0552-1)); datos en figshare: «Late Quaternary climate, bioclimate and vegetation» ([doi:10.6084/m9.figshare.12293345](https://doi.org/10.6084/m9.figshare.12293345)), archivo `{meta['fuente']['archivo']}` (sha256 `{meta['fuente']['sha256'][:16]}…`).
- Licencia: la del conjunto de datos en figshare; el artículo es CC BY 4.0. La app los cita en la atribución del mapa.
- Qué es: el bioma de cada celda de 0,5° (unos 55 km) de tierra, simulado con el modelo de vegetación BIOME4 a partir de un modelo del clima corregido con datos actuales. Es la vegetación natural que permitía el clima de cada época, sin agricultura ni talas: no un mapa de lo que había de verdad. El hielo de los glaciares viene de la reconstrucción ICE-6G.
- Cómo se sacó: `herramientas/extraer_biomas.py` lee del archivo original (1,34 GB, con el clima mensual) solo la variable de biomas; `herramientas/importar_biomas.py` pone el norte arriba, deja el mar y los lagos sin dato y agrupa los 28 tipos de BIOME4 en {len(indice['grupos'])} grupos para el mapa.
- Tiempo: {datos.shape[0]} mapas, de hace 120 000 años (el {-anios[0] + 1} a. C.) a la época preindustrial («antes del presente» cuenta desde 1950, así que la app pone el último en {anios[-1]}): cada 2000 años hasta hace 22 000 y cada 1000 desde entonces. La app funde cada mapa con el siguiente.
- Rellenos: las celdas de hielo del modelo (debajo, la app dibuja el hielo de ICE-6G de `../hielo/`) y las de mar que con las costas de la prehistoria (`../costas/`) estaban al aire se rellenan al importar, porque el modelo tiene su propia costa, en celdas de 0,5°, y en plataformas llanas le faltaba tierra (el norte de Siberia, el de Australia…). Cada una toma el grupo que más pesa en la tierra del modelo a menos de {RADIO_KM} km, con un peso que baja con la distancia (una campana de {SIGMA_KM} km), por vueltas desde la tierra hacia dentro: así salen manchas y no rayas. Van como `{RELLENO}` + grupo, sin clase exacta ({sum(rellenadas)} celdas en los {len(rellenadas)} mapas).
- Costa: la app dibuja encima el mar de cada época (el de hoy en los últimos 7000 años; antes, el de `../costas/`), que recorta los biomas por la costa.
""", encoding='utf-8')


if __name__ == '__main__':
    main()
