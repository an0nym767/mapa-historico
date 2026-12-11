"""Importa el relieve (GEBCO o ETOPO 2022) para el relieve sombreado de la app.

Usa el zip que deja herramientas/extraer_relieve.py (relieve-gebco.zip o
relieve-etopo2022.zip; si viene en trozos, .parte-00, .parte-01…, se le da el
primero): la altura del terreno y del fondo del mar en celdas de 2′. Escribe
teselas de altura que MapLibre convierte en relieve sombreado (capa
`hillshade`):

  - en la proyección de Mercator de los mapas web, de 512 píxeles, de los
    niveles de zoom 0 a 4 (en el 4, un píxel mide unos 4,9 km en el ecuador,
    lo que da la rejilla de 2′; más cerca, la app interpola);
  - codificadas como «terrarium» (altura + 32768 = R·256 + G + B/256), en
    WebP sin pérdida, con la altura redondeada a PASO_M m;
  - el fondo del mar, recortado a FONDO_M m: solo hace falta donde el mar
    estuvo más bajo (las plataformas que quedaron al aire en las
    glaciaciones); el resto lo tapa el mar.

Uso:
    python3 herramientas/importar_relieve.py relieve-gebco.zip

Escribe base/relieve/{z}/{x}/{y}.webp, base/relieve/indice.json y
base/relieve/FUENTES.md. Necesita numpy, OpenCV y Pillow (con WebP).
"""

import argparse
import datetime
import io
import json
import math
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'base' / 'relieve'
ZOOM_MAX = 4
TESELA = 512
PASO_M = 5        # la altura se redondea a esto (con 1 m, las teselas pesan la mitad más y no se nota la diferencia)
FONDO_M = -150    # el fondo del mar más hondo que esto se aplana (el mar más bajo de los últimos 120 000 años, unos -135 m)


def zip_entero(ruta):
    """Un zip que extraer_relieve.py partió en trozos se junta en uno temporal; uno entero se devuelve tal cual."""
    if '.parte-' not in ruta.name:
        return ruta
    base = ruta.name.split('.parte-')[0]
    partes = sorted(ruta.parent.glob(base + '.parte-*'))
    junto = Path(tempfile.mkdtemp()) / base
    with open(junto, 'wb') as salida:
        for parte in partes:
            salida.write(parte.read_bytes())
    print(f'{base}: {len(partes)} partes juntadas')
    return junto


def leer_relieve(ruta):
    """La altura en celdas de 2′ (filas de norte a sur desde 90° N; columnas desde 180° O) y el meta.json."""
    with zipfile.ZipFile(zip_entero(ruta)) as z:
        meta = json.loads(z.read('meta.json'))
        r = meta['elevacion']
        datos = np.frombuffer(z.read('elevacion.d16'), '<i2').reshape(r['filas'], r['columnas'])
    return meta, np.cumsum(datos.astype(np.int32), axis=1).astype(np.float32)


def mosaico_mercator(altura, paso, n):
    """La altura en un cuadrado de n × n píxeles en Mercator (el mundo entero), con interpolación lineal."""
    filas = altura.shape[0]
    x = (np.arange(n) + 0.5) / n
    lon = x * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * x))))
    # Posición en la rejilla (centros de celda en 90 - (i + 0,5) paso y -180 + (j + 0,5) paso); dos columnas de más a
    # cada lado para interpolar a través del antimeridiano.
    fx = ((lon + 180) / paso - 0.5 + 2).astype(np.float32)
    fy = np.clip((90 - lat) / paso - 0.5, 0, filas - 1).astype(np.float32)
    ancho = np.concatenate([altura[:, -2:], altura, altura[:, :2]], axis=1)
    salida = np.empty((n, n), np.float32)
    for a in range(0, n, 1024):
        b = min(n, a + 1024)
        mx = np.ascontiguousarray(np.broadcast_to(fx[None, :], (b - a, n)))
        my = np.ascontiguousarray(np.broadcast_to(fy[a:b, None], (b - a, n)))
        salida[a:b] = cv2.remap(ancho, mx, my, cv2.INTER_LINEAR)
    return salida


def terrarium(altura):
    """La codificación «terrarium» de MapLibre: altura + 32768 = R·256 + G + B/256 (aquí, en metros enteros: B = 0)."""
    v = np.round(altura / PASO_M) * PASO_M + 32768
    r = np.floor(v / 256)
    return np.dstack([r, v - r * 256, np.zeros_like(v)]).astype(np.uint8)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('relieve', type=Path, help='relieve-gebco.zip o relieve-etopo2022.zip (de herramientas/extraer_relieve.py)')
    args = p.parse_args()
    meta, altura = leer_relieve(args.relieve)
    r = meta['elevacion']
    if abs(r['norte'] - 90) > 1e-6 or abs(r['oeste'] + 180) > 1e-6:
        sys.exit('La rejilla de la altura no empieza en 90° N y 180° O: ¿es la salida de extraer_relieve.py?')
    print(f'Altura: {r["filas"]} × {r["columnas"]} celdas de {r["paso_grados"] * 60:g}′, de {meta["fuente"]["archivo"]}')

    if SALIDA.exists():
        shutil.rmtree(SALIDA)
    SALIDA.mkdir(parents=True)
    nivel = mosaico_mercator(np.maximum(altura, FONDO_M), r['paso_grados'], 2 ** ZOOM_MAX * TESELA)
    total, cuantas = 0, 0
    for z in range(ZOOM_MAX, -1, -1):
        k = 2 ** z
        for ty in range(k):
            for tx in range(k):
                tesela = nivel[ty * TESELA:(ty + 1) * TESELA, tx * TESELA:(tx + 1) * TESELA]
                destino = SALIDA / str(z) / str(tx) / f'{ty}.webp'
                destino.parent.mkdir(parents=True, exist_ok=True)
                buf = io.BytesIO()
                Image.fromarray(terrarium(tesela)).save(buf, 'WEBP', lossless=True, quality=100, method=4)
                destino.write_bytes(buf.getvalue())
                total += buf.tell()
                cuantas += 1
        # El nivel de encima: la media de cada 2 × 2 píxeles.
        nivel = cv2.resize(nivel, (nivel.shape[1] // 2, nivel.shape[0] // 2), interpolation=cv2.INTER_AREA)
        print(f'\r  zoom {z}: {cuantas} teselas, {total / 1e6:.1f} MB', end='', flush=True)
    print()

    gebco = 'gebco' in meta['fuente']['archivo'].lower()
    globales = meta.get('atributos_globales', {})
    fuente = {
        'nombre': globales.get('title') or ('GEBCO' if gebco else 'ETOPO 2022'),
        'archivo': meta['fuente']['archivo'], 'sha256': meta['fuente']['sha256'],
        'doi': (globales.get('id') or '').replace('DOI: ', '') or (None if gebco else '10.25921/fd45-gt74'),
        'extraccion': meta['script'],
    }
    indice = {'fuente': fuente, 'teselas': '{z}/{x}/{y}.webp', 'tamTesela': TESELA, 'zoomMax': ZOOM_MAX,
              'codificacion': 'terrarium', 'pasoM': PASO_M, 'fondoM': FONDO_M}
    (SALIDA / 'indice.json').write_text(json.dumps(indice, ensure_ascii=False, indent=1), encoding='utf-8')
    escribir_fuentes(meta, fuente, gebco, cuantas, total)
    print(f'{cuantas} teselas, {total / 1e6:.1f} MB en {SALIDA.relative_to(RAIZ)}')


def escribir_fuentes(meta, fuente, gebco, cuantas, total):
    hoy = datetime.date.today().isoformat()
    original = meta['rejilla_original']
    if gebco:
        anio = re.search(r'GEBCO_(\d{4})', fuente['nombre'] + fuente['archivo'])
        cita = (f"GEBCO Compilation Group ({anio.group(1) if anio else '?'}). {fuente['nombre']}. doi:{fuente['doi']}. "
                f"Según el propio archivo, la rejilla de GEBCO es de dominio público y de uso libre, y usarla supone aceptar "
                f"sus condiciones de uso (https://www.gebco.net); no sirve para navegar.")
        que = (f"**{fuente['nombre']}**: un modelo continuo de la altura del terreno y del fondo del mar de todo el mundo, en "
               f"celdas de 15″ ({original['filas']} × {original['columnas']}), que combina el modelo SRTM15+ con las batimetrías del "
               f"proyecto Seabed 2030. Versión con la superficie del hielo de Groenlandia y la Antártida.")
    else:
        cita = ("NOAA National Centers for Environmental Information (2022). ETOPO 2022 15 Arc-Second Global Relief Model. "
                "doi:10.25921/fd45-gt74.")
        que = (f"**ETOPO 2022** (NOAA), versión «superficie del hielo», en celdas de {original['paso_grados'] * 3600:.0f}″ "
               f"({original['filas']} × {original['columnas']}).")
    (SALIDA / 'FUENTES.md').write_text(f"""# Relieve

Generado por `herramientas/importar_relieve.py` el {hoy}. No se edita a mano.

- Fuente: {que} Archivo `{fuente['archivo']}` ({meta['fuente']['bytes'] / 1e9:.1f} GB, SHA-256 `{fuente['sha256']}`).
- Cita: {cita}
- Proceso:
  - En el ordenador del usuario, `herramientas/extraer_relieve.py` (versión {meta['script']['version']}) redujo el archivo a celdas de 2′ (unos 3,7 km): la media de cada bloque de celdas, con el fondo del mar recortado a −400 m.
  - Aquí, la altura se lleva a la proyección de Mercator (interpolación lineal), el fondo del mar más hondo que {FONDO_M} m se aplana (solo hace falta el de las plataformas que quedaron al aire cuando el mar estaba más bajo; el resto lo tapa el mar), se redondea a {PASO_M} m y se guarda en {cuantas} teselas de {TESELA} píxeles de los zooms 0 a {ZOOM_MAX} (cada nivel, la media de 2 × 2 píxeles del siguiente), codificadas como «terrarium» en WebP sin pérdida ({total / 1e6:.1f} MB en total; la app descarga solo las que se ven).
  - La app dibuja con ellas el relieve sombreado (capa `hillshade` de MapLibre), encima de los colores y debajo del mar.
""", encoding='utf-8')


if __name__ == '__main__':
    main()
