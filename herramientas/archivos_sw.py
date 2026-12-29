"""
Hace sw-archivos.js, la lista de los archivos de la app con la huella de cada
uno (el principio de su SHA-256), lo que ocupa y lo que viaja al descargarlo.
Con ella el service worker (sw.js) guarda la app para usarla sin conexión y, en
cada versión nueva, descarga solo lo que ha cambiado.

    python3 herramientas/archivos_sw.py              # la rehace: antes de publicar cada versión
    python3 herramientas/archivos_sw.py --comprobar  # solo dice si está al día

Qué archivo es de qué clase está abajo: los esenciales se guardan al instalarse
la app, y los de aparte, cuando se piden o con «Descargar todo». Un archivo de
las carpetas de la app que no esté en ninguna de las listas se dice. También se
comprueba que la versión de sw.js es la de js/app.js.
"""

import gzip
import hashlib
import json
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
LISTA = RAIZ / 'sw-archivos.js'

ESENCIALES = [
    'index.html', 'manifest.webmanifest', 'css/*.css', 'js/*.js', 'js/*.mjs',
    'vendor/maplibre-gl/*.mjs', 'vendor/maplibre-gl/*.css', 'vendor/marked/*.js', 'vendor/dompurify/*.mjs', 'vendor/polygon-clipping/*.js',
    'vendor/mermaid/*.js',  # solo se carga al abrir un esquema, pero se guarda ya para que los esquemas funcionen sin conexión
    'vendor/fuentes/*/*.pbf',
    'config/*.csv', 'config/iconos/*.svg', 'iconos/icono.svg', 'iconos/icono-192.png',
    'base/*.csv', 'base/fisica/tierra.geojson', 'base/fisica/oceano.geojson', 'base/fisica/costa.geojson',
    'base/aguas/*.geojson', 'base/fronteras/*.json', 'base/hielo/*.json', 'base/costas/indice.json',
    'ejemplo/base/propio/*', 'ejemplo/contenido/**/*',
]
APARTE = ['base/costas/costa-*.json', 'base/relieve/*/*/*.webp', 'base/biomas/indice.json', 'base/biomas/biomas.bin.gz']
# Lo que hay en las carpetas y la app no pide: documentación, licencias, iconos del instalador y lo que solo usan las herramientas.
DE_MAS = ['*.md', '*.txt', 'LICENSE*', 'iconos/*.png', 'base/relieve/indice.json', 'base/fisica/rios.geojson', 'base/fisica/lagos.geojson']
CARPETAS = ['css', 'js', 'vendor', 'config', 'iconos', 'base', 'ejemplo']
SIN_COMPRIMIR = {'.webp', '.png', '.jpg', '.gz', '.pbf'}  # lo demás lo comprime GitHub Pages al enviarlo


def archivos(patrones):
    return sorted({f.relative_to(RAIZ).as_posix() for patron in patrones for f in RAIZ.glob(patron) if f.is_file()})


def ficha(ruta):
    datos = (RAIZ / ruta).read_bytes()
    viaja = len(datos) if Path(ruta).suffix in SIN_COMPRIMIR else len(gzip.compress(datos, 6, mtime=0))
    return [hashlib.sha256(datos).hexdigest()[:12], len(datos), viaja]


def version(archivo):
    return re.search(r"const VERSION = '([^']+)'", (RAIZ / archivo).read_text(encoding='utf-8')).group(1)


def main():
    esenciales, aparte = archivos(ESENCIALES), archivos(APARTE)
    fallos = [f'en las dos listas: {r}' for r in sorted(set(esenciales) & set(aparte))]
    conocidos = set(esenciales) | set(aparte)
    for carpeta in CARPETAS:
        for f in sorted((RAIZ / carpeta).rglob('*')):
            ruta = f.relative_to(RAIZ)
            if f.is_file() and ruta.as_posix() not in conocidos and not any(ruta.match(p) for p in DE_MAS):
                fallos.append(f'no está en ninguna lista (ESENCIALES, APARTE o DE_MAS): {ruta.as_posix()}')
    if version('sw.js') != version('js/app.js'):
        fallos.append(f"la versión de sw.js es la {version('sw.js')} y la de js/app.js, la {version('js/app.js')}")

    fichas = {clase: {r: ficha(r) for r in rutas} for clase, rutas in (('esenciales', esenciales), ('aparte', aparte))}
    texto = '// La hace herramientas/archivos_sw.py: no se cambia a mano. De cada archivo, su huella, lo que ocupa y lo que viaja al descargarlo (bytes).\nself.ARCHIVOS = {\n'
    for clase, suyas in fichas.items():
        texto += f'  {clase}: {{\n' + ''.join(f'    {json.dumps(r, ensure_ascii=False)}: {json.dumps(f)},\n' for r, f in suyas.items()) + '  },\n'
    texto += '};\n'

    if '--comprobar' in sys.argv:
        # Sin mirar lo que viaja, que depende de la versión de gzip.
        sin_viaje = lambda t: re.sub(r', \d+\],$', '],', t, flags=re.M)
        if not LISTA.exists() or sin_viaje(LISTA.read_text(encoding='utf-8')) != sin_viaje(texto):
            fallos.append('sw-archivos.js no está al día: python3 herramientas/archivos_sw.py')
    else:
        LISTA.write_text(texto, encoding='utf-8', newline='\n')
    megas = lambda clase, i: f"{sum(f[i] for f in fichas[clase].values()) / 1e6:.1f}"
    print('\n'.join(fallos) or f"Versión {version('sw.js')}: {len(esenciales)} archivos esenciales ({megas('esenciales', 1)} MB; al descargar, {megas('esenciales', 2)}) "
          f"y {len(aparte)} aparte ({megas('aparte', 1)} MB; al descargar, {megas('aparte', 2)})")
    sys.exit(1 if fallos else 0)


if __name__ == '__main__':
    main()
