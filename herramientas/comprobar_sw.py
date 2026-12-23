"""
Comprueba la lista de archivos que el service worker guarda para funcionar sin
conexión (ESENCIALES, en sw.js): que están todos los módulos de js/ y que
existe todo lo que nombra; y que la versión de sw.js es la de js/app.js. Si
faltara un módulo, sin conexión la app no arrancaría; si sobrara un archivo,
la versión nueva no llegaría a instalarse.

    python3 herramientas/comprobar_sw.py        # necesita node, para leer la lista tal como la arma sw.js
"""

import json
import re
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sw = (RAIZ / 'sw.js').read_text(encoding='utf-8')
# La parte de sw.js que define las listas, ejecutada tal cual.
lista = json.loads(subprocess.run(['node', '-e', sw[:sw.index("self.addEventListener('install'")] + '; console.log(JSON.stringify(ESENCIALES))'],
                                  capture_output=True, text=True, check=True).stdout)
fallos = [f'no existe: {ruta}' for ruta in lista if ruta != './' and not (RAIZ / ruta).is_file()]
fallos += [f'falta en la lista: js/{m.name}' for m in sorted((RAIZ / 'js').iterdir()) if m.suffix in ('.js', '.mjs') and f'js/{m.name}' not in lista]
fallos += [f'repetido: {ruta}' for ruta in sorted({r for r in lista if lista.count(r) > 1})]
version = re.search(r"const VERSION = '([^']+)'", sw).group(1)
en_app = re.search(r"export const VERSION = '([^']+)'", (RAIZ / 'js/app.js').read_text(encoding='utf-8')).group(1)
if version != en_app:
    fallos.append(f'la versión de sw.js es la {version} y la de js/app.js, la {en_app}')
print('\n'.join(fallos) or f'{len(lista)} archivos, versión {version}: todo bien')
sys.exit(1 if fallos else 0)
