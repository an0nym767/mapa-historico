/**
 * Textos de los paneles: Markdown a HTML seguro, con los añadidos del esquema.
 *
 * - `:::nota` … `:::` y `:::nota-traducida` … `:::`: notas propias, con su estilo.
 * - Bloques de código `mermaid`: esquemas, que se dibujan al mostrarse.
 * - Enlaces `elemento:id`: saltan a otro elemento del mapa.
 * - Enlaces `forma:id`: una línea o un área del mapa; se escriben de su color
 *   y, al pasar por encima o pulsarlos, la resaltan en el mapa.
 * - Imágenes con ruta desde contenido/: se cargan de la fuente de datos, así
 *   también funcionan con la copia local sin conexión.
 *
 * El HTML resultante pasa siempre por DOMPurify, para que un texto con
 * etiquetas raras no pueda ejecutar nada.
 */

import { marked } from '../vendor/marked/marked.esm.js';
import DOMPurify from '../vendor/dompurify/purify.es.mjs';

const escapar = texto => texto.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

marked.use({
  gfm: true,
  renderer: {
    code({ text, lang }) {
      if (lang === 'mermaid') return `<pre class="mermaid">${escapar(text)}</pre>`;
      return false; // el resto de bloques de código, como siempre
    },
    link({ href, title, tokens }) {
      const texto = this.parser.parseInline(tokens);
      if (href.startsWith('elemento:')) return `<a href="#" class="enlace-elemento" data-elemento="${escapar(href.slice(9))}">${texto}</a>`;
      if (href.startsWith('forma:')) return `<a href="#" class="enlace-forma" data-forma="${escapar(href.slice(6))}">${texto}</a>`;
      const titulo = title ? ` title="${escapar(title)}"` : '';
      return `<a href="${escapar(href)}"${titulo} target="_blank" rel="noopener">${texto}</a>`;
    },
    image({ href, text }) {
      const externa = /^(https?:)?\/\//.test(href);
      const origen = externa ? `src="${escapar(href)}"` : `data-ruta="${escapar(href)}"`;
      const clase = /\.svg$/i.test(href) ? ' class="vectorial"' : ''; // un esquema SVG ocupa todo el ancho
      return `<span class="figura"><img ${origen}${clase} alt="${escapar(text)}" loading="lazy"><span class="pie">${escapar(text)}</span></span>`;
    },
  },
});

const BLOQUE_NOTA = /^:::(nota|nota-traducida)[ \t]*\n([\s\S]*?)\n:::[ \t]*$/gm;

/**
 * Las notas literales de un texto, para mostrar el original de las traducidas:
 * [su puesto entre todas las notas del texto, su contenido]. La nota de un
 * puesto es la misma en todos los idiomas.
 */
export function extraerNotas(texto) {
  return [...(texto || '').matchAll(BLOQUE_NOTA)].map((m, n) => [n, m[2], m[1]]).filter(([, , tipo]) => tipo === 'nota').map(([n, nota]) => [n, nota]);
}

/**
 * Convierte el Markdown de un panel en HTML seguro.
 * @param {string} texto
 * @param {object} etiquetas textos de la interfaz para las notas: {propia, traducida, verOriginal}
 */
export function markdownAHtml(texto, etiquetas) {
  let numero = 0;
  // Las notas se convierten antes que el resto, cada una con su propio Markdown dentro.
  const conNotas = texto.replace(BLOQUE_NOTA, (todo, tipo, cuerpo) => {
    const traducida = tipo === 'nota-traducida';
    const n = numero++;
    const cabecera = traducida
      ? `<span class="nota-titulo">${escapar(etiquetas.traducida)}</span><button type="button" class="nota-original" data-n="${n}">${escapar(etiquetas.verOriginal)}</button>`
      : `<span class="nota-titulo">${escapar(etiquetas.propia)}</span>`;
    // Sin líneas en blanco dentro: así Markdown trata la nota entera como un solo bloque HTML.
    const cuerpoHtml = marked.parse(cuerpo).replace(/\n{2,}/g, '\n');
    return `\n<aside class="nota${traducida ? ' traducida' : ''}" data-n="${n}">${cabecera}<div class="nota-cuerpo">${cuerpoHtml}</div></aside>\n`;
  });
  const html = marked.parse(conNotas);
  return DOMPurify.sanitize(html, { ADD_ATTR: ['data-elemento', 'data-forma', 'data-ruta', 'data-n', 'target', 'loading'] });
}

/**
 * Carga las imágenes del texto desde la fuente de datos.
 * `creditoDe(ruta)`: lo que va al pie de cada una (su autor y su licencia).
 * Devuelve las direcciones temporales creadas, para liberarlas al cambiar de panel.
 */
export async function cargarImagenes(contenedor, fuente, creditoDe) {
  const urls = [];
  await Promise.all([...contenedor.querySelectorAll('img[data-ruta]')].map(async img => {
    const ruta = img.dataset.ruta;
    try {
      const blob = await fuente.blob(`contenido/${ruta}`);
      if (!blob) throw new Error('no existe');
      const url = URL.createObjectURL(blob);
      urls.push(url);
      img.src = url;
      const pie = img.parentElement.querySelector('.pie'), credito = creditoDe(ruta);
      if (pie && credito) pie.insertAdjacentHTML('beforeend', `<span class="credito">${escapar(credito)}</span>`);
    } catch {
      img.replaceWith(Object.assign(document.createElement('span'), { className: 'imagen-falta', textContent: ruta }));
    }
  }));
  return urls;
}

/** El autor y la licencia de una imagen (su fila de imagenes.csv), para su pie. */
export const creditoDe = (fila, cfg) => (fila ? [cfg.comun(fila, 'autor'), cfg.comun(fila, 'licencia')].filter(Boolean).join(' · ') : '');

let cargaMermaid = null;

/** Dibuja los esquemas Mermaid del contenedor. La biblioteca (pesada) se carga solo la primera vez que hace falta. */
export async function dibujarEsquemas(contenedor) {
  const nodos = contenedor.querySelectorAll('pre.mermaid');
  if (!nodos.length) return;
  if (!cargaMermaid) {
    cargaMermaid = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('../vendor/mermaid/mermaid.min.js', import.meta.url).href;
      script.onload = () => {
        const letra = getComputedStyle(document.body).fontFamily;
        window.mermaid.initialize({
          startOnLoad: false, securityLevel: 'strict', fontFamily: letra, theme: 'base',
          // Un esquema ancho no se encoge hasta ser ilegible: conserva su tamaño y el panel se desplaza de lado.
          flowchart: { useMaxWidth: false },
          themeVariables: { fontFamily: letra, fontSize: '14px', primaryColor: '#f3ead6', primaryBorderColor: '#8c7d63', primaryTextColor: '#2f251b', lineColor: '#6b5a47', secondaryColor: '#ece2cb', tertiaryColor: '#fbf6ea' },
        });
        resolve(window.mermaid);
      };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  try {
    const mermaid = await cargaMermaid;
    await mermaid.run({ nodes: nodos });
  } catch (error) {
    console.warn('No se pudo dibujar un esquema', error);
  }
}
