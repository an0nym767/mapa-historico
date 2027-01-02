"""
Comprueba los textos de la app: que todos salen de config/interfaz.csv, en los
tres idiomas, y que ninguno se ha quedado escrito en el código.

    python3 herramientas/comprobar_textos.py

Falla (y dice dónde) si:

- una fila de interfaz.csv está repetida, le falta un idioma o no lleva los
  mismos {huecos} en los tres;
- el código pide un texto que no existe, o hay uno que ya no pide nadie;
- hay una frase escrita en js/ o en index.html, fuera de los comentarios y de lo
  que va a la consola (console.warn…), que es para quien programa.

Lo que la app escribe para Claude, y no enseña, va siempre en español
(PARA_CLAUDE). Un error que solo llega a la consola se apunta en INTERNOS.
"""

import csv
import re
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
IDIOMAS = ['es', 'en', 'de']
PARA_CLAUDE = {'exportar.js', 'medir.js'}  # los LEEME de lo exportado y la medición del rendimiento
INTERNOS = {
    ('descargas.js', 'aún no hay service worker'), ('descargas.js', 'el service worker no contesta'), ('descargas.js', 'ha llegado otro service worker'),
    ('cortar-mar.js', 'el contorno del mar se cruza en el corte'), ('fronteras-cliente.js', 'error en el hilo de las fronteras'),
    ('hilo.js', '…: el hilo ya está con otro trabajo'), ('iconos.js', 'icono SVG no válido'), ('markdown.js', 'no existe'),
    ('paisaje.js', 'biomas.bin.gz no tiene el tamaño esperado'), ('relieve-propio.js', 'sin detalle'), ('areas-bioma.js', 'ya no hace falta'),
    ('precision.js', 'en el móvil, los biomas pueden verse en bloques al acercarse'),
    ('precision.js', 'con el mapa inclinado puede verse un arco sin biomas a lo lejos'),
    # Los nombres de los hilos (hilo.js), que solo salen en la consola.
    ('aguas.js', 'Ríos y costas'), ('areas-bioma.js', 'Parcelas'), ('costas.js', 'Costas'), ('signos-capa.js', 'Signos'),
    # Lo que entiende el buscador, no lo que dice.
    ('busqueda.js', 'antes de cristo'), ('busqueda.js', 'despues de cristo'),
}
# Palabras sueltas del código que parecen texto: tipos de GeoJSON, teclas, nombres propios…
PALABRAS = set('''Point MultiPoint LineString MultiLineString Polygon MultiPolygon Feature FeatureCollection Enter Escape Home End Tab Delete Backspace Space Shift
    Esc Comma Period Equal Bracket Numpad Files Authorization Accept Multi Cliopatria'''.split()) | {'Natural Earth', 'Noto Sans Regular', 'Noto Sans Italic', 'Barrington Atlas / Pleiades'}
DE_ESPANOL = re.compile(r'[áéíóúñü¿¡«»]|(?<![\w-])(el|la|los|las|lo|le|un|una|no|de|del|al|con|sin|para|que|se|ha|han|hay|ya|es|en|por|como|falta|su|sus|tu|tus|este|esta)(?![\w-])', re.I)


def literales(codigo):
    """Los textos entre comillas de un código, con su línea: [(línea, texto, si va a la consola)]. De una plantilla, lo de ${…} es «…»."""
    salida, i, n, linea = [], 0, len(codigo), 1
    parentesis = []  # de cada uno abierto, si es el de un console.algo(…)

    def avanza(hasta):
        nonlocal i, linea
        linea += codigo.count('\n', i, hasta)
        i = hasta

    def trozo(final):
        """Recorre código hasta el `final` que lo cierra (el } de un ${…}) o el del archivo."""
        nonlocal i
        llaves = 0
        while i < n:
            c = codigo[i]
            if final and c == '}' and llaves == 0:
                return
            if codigo.startswith('//', i):
                fin = codigo.find('\n', i)
                avanza(n if fin < 0 else fin)
            elif codigo.startswith('/*', i):
                avanza(codigo.index('*/', i) + 2)
            elif c == '/' and re.search(r'(^|[(,=:\[!&|?{};+\-*%~^<>\n]|=>|\breturn|\btypeof|\bcase)\s*$', codigo[max(0, i - 12):i]):
                k, clase = i + 1, False
                while codigo[k] != '/' or clase:
                    if codigo[k] == '\\':
                        k += 1
                    elif codigo[k] == '[':
                        clase = True
                    elif codigo[k] == ']':
                        clase = False
                    k += 1
                avanza(k + 1)
            elif c in '\'"':
                k = i + 1
                while codigo[k] != c:
                    k += 2 if codigo[k] == '\\' else 1
                salida.append((linea, re.sub(r'\\(.)', r'\1', codigo[i + 1:k]), any(parentesis)))
                avanza(k + 1)
            elif c == '`':
                plantilla()
            else:
                if c == '(':
                    parentesis.append(bool(re.search(r'\bconsole\.\w+$', codigo[max(0, i - 20):i])))
                elif c == ')' and parentesis:
                    parentesis.pop()
                elif c == '{':
                    llaves += 1
                elif c == '}':
                    llaves -= 1
                avanza(i + 1)

    def plantilla():
        nonlocal i
        desde, texto, consola = linea, '', any(parentesis)
        avanza(i + 1)
        while codigo[i] != '`':
            if codigo.startswith('${', i):
                avanza(i + 2)
                trozo(True)
                texto += '…'
                avanza(i + 1)
            elif codigo[i] == '\\':
                texto += codigo[i + 1]
                avanza(i + 2)
            else:
                texto += codigo[i]
                avanza(i + 1)
        avanza(i + 1)
        salida.append((desde, texto, consola))

    trozo(False)
    return salida


def es_frase(texto):
    """Si un literal es algo que se lee, sin contar el HTML: empieza por mayúscula, como una frase, o lleva palabras en español."""
    if '<' in texto:
        texto = re.sub(r'<[^<>]*(>|$)|^[^<>]*>', ' ', texto)
    if re.search(r'#version|gl_|\bvec[234]\b', texto):  # un shader, con sus comentarios
        return False
    texto = texto.strip()
    if re.match(r'[A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,}( [^\W\d_]{2,}|$)', texto):
        return texto not in PALABRAS
    return bool(re.search(r'[^\W\d_]{2,}\s+[^\W\d_]{1,}|[áéíóúñ¿¡«»]', texto) and DE_ESPANOL.search(texto) and re.search(r'[^\W\d_]{2}', texto))


def main():
    fallos = []
    with (RAIZ / 'config/interfaz.csv').open(encoding='utf-8', newline='') as f:
        filas = list(csv.DictReader(f))
    textos = {}
    for fila in filas:
        clave = fila['clave']
        if clave in textos:
            fallos.append(f'interfaz.csv: «{clave}» está dos veces')
        textos[clave] = fila
        faltan = [i for i in IDIOMAS if not (fila.get(i) or '').strip()]
        if faltan:
            fallos.append(f'interfaz.csv: a «{clave}» le falta {", ".join(faltan)}')
        huecos = {i: sorted(set(re.findall(r'\{\w+\}', fila.get(i) or ''))) for i in IDIOMAS}
        if len({tuple(h) for h in huecos.values()}) > 1:
            fallos.append(f'interfaz.csv: «{clave}» no lleva los mismos huecos en todos los idiomas: {huecos}')

    pedidas, principios, todos = set(), set(), []
    for archivo in sorted((RAIZ / 'js').glob('*js')):
        codigo = archivo.read_text(encoding='utf-8')
        suyos = literales(codigo)
        todos += [t for _, t, _ in suyos]
        for clave in re.findall(r"""(?:\bt|\bcfg\.t|new Fallo|new Aviso|\bmal|\bavisar)\(\s*'([a-z_]+\.[\w.]+)'""", codigo):
            pedidas.add(clave)
        for linea, texto, consola in suyos:
            if consola or archivo.name in PARA_CLAUDE or (archivo.name, texto) in INTERNOS or texto in textos:
                continue
            if es_frase(texto):
                fallos.append(f'js/{archivo.name}:{linea}: un texto fuera de interfaz.csv: «{re.sub(chr(10), " ", texto).strip()[:90]}»')
    for texto in todos:
        if texto in textos:
            pedidas.add(texto)
        elif re.fullmatch(r'[a-z_]+\.[\w.]*…[\w.…]*', texto):  # una clave que se compone: `ajustes.fronteras_${modo}`
            principios.add(re.escape(texto).replace('…', r'[\w.-]+'))
    fallos += [f'js/: se pide «{clave}», que no está en interfaz.csv' for clave in sorted(pedidas - set(textos))]
    compuestas = [re.compile(p) for p in principios]
    fallos += [f'interfaz.csv: nadie pide «{clave}»' for clave in textos if clave not in pedidas and not any(p.fullmatch(clave) for p in compuestas)]

    pagina = re.sub(r'<!--.*?-->|<title>.*?</title>', '', (RAIZ / 'index.html').read_text(encoding='utf-8'), flags=re.S)  # el título, hasta que se sabe el idioma
    for texto in re.findall(r'>([^<>]+)<', pagina) + re.findall(r'(?:title|aria-label|placeholder|alt)="([^"]+)"', pagina):
        if re.search(r'[^\W\d_]{2}', texto):
            fallos.append(f'index.html: un texto fuera de interfaz.csv: «{texto.strip()[:90]}»')

    print('\n'.join(fallos) or f'{len(textos)} textos en {len(IDIOMAS)} idiomas: todo bien')
    sys.exit(1 if fallos else 0)


if __name__ == '__main__':
    main()
