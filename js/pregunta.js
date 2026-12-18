/**
 * Una pregunta con varias salidas, en un diálogo como los demás de la app (en
 * lugar de window.confirm, que solo tiene «Aceptar» y «Cancelar» y en el móvil
 * no se parece a nada de la app). Cada opción es un botón grande con una línea
 * de ayuda debajo.
 */

const escapar = texto => String(texto).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Abre la pregunta y espera la respuesta.
 * @param {object} p
 * @param {string} p.titulo
 * @param {string|string[]} [p.texto]  uno o varios párrafos antes de las opciones
 * @param {{id: string, texto: string, ayuda?: string, peligro?: boolean}[]} p.opciones
 * @param {string} p.cancelar  el texto del botón para no hacer nada
 * @returns {Promise<string|null>} la id de la opción elegida, o null (Cancelar, Esc o un clic fuera)
 */
export function elegir({ titulo, texto = '', opciones, cancelar }) {
  return new Promise(resolver => {
    const dialogo = document.createElement('dialog');
    dialogo.className = 'pregunta';
    dialogo.innerHTML = `
      <form method="dialog">
        <h2>${escapar(titulo)}</h2>
        ${[].concat(texto || []).map(parrafo => `<p class="pregunta-texto">${escapar(parrafo)}</p>`).join('')}
        <div class="pregunta-opciones">
          ${opciones.map(o => `<button type="submit" value="${escapar(o.id)}" class="pregunta-opcion${o.peligro ? ' peligro' : ''}">
            <span class="pregunta-nombre">${escapar(o.texto)}</span>
            ${o.ayuda ? `<span class="pregunta-ayuda">${escapar(o.ayuda)}</span>` : ''}
          </button>`).join('')}
        </div>
        <div class="pregunta-pie"><button type="submit" value="" class="pregunta-cancelar">${escapar(cancelar)}</button></div>
      </form>`;
    dialogo.addEventListener('click', e => { if (e.target === dialogo) dialogo.close(''); }); // clic fuera
    dialogo.addEventListener('close', () => {
      resolver(dialogo.returnValue || null);
      dialogo.remove();
    });
    document.body.append(dialogo);
    dialogo.showModal();
    dialogo.querySelector('.pregunta-cancelar').focus(); // que Intro no borre nada sin querer
  });
}
