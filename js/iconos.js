/**
 * Símbolos de los elementos para el mapa.
 *
 * Cada combinación de categoría y tipo tiene su símbolo: el icono de la
 * categoría (un SVG de config/iconos/) en blanco sobre una forma del color de
 * la categoría. La forma depende del tipo:
 *   - evento:     un círculo de borde nítido;
 *   - desarrollo: un halo difuminado, porque no tiene límites claros;
 *   - persona:    un cuadrado redondeado, como un retrato;
 *   - periodo:    un hexágono, para épocas largas como un reino o una dinastía.
 *
 * Se dibujan una vez al cargar, en un lienzo, y se entregan al mapa como
 * imágenes. Se dibujan al doble de tamaño para que se vean nítidos en
 * pantallas de alta densidad.
 */

export const TIPOS = ['evento', 'desarrollo', 'persona', 'periodo'];
const TAMANO = 64; // píxeles del lienzo; en pantalla, 32
const RATIO = 2;

/** Carga un SVG (texto) como imagen, cambiando su color de trazo por blanco. */
function imagenDeSvg(svg) {
  const blanco = svg.replace(/currentColor/g, '#ffffff');
  const url = URL.createObjectURL(new Blob([blanco], { type: 'image/svg+xml' }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('icono SVG no válido')); };
    img.src = url;
  });
}

/** Hexágono con un lado arriba y otro abajo, de radio r. */
function hexagono(ctx, c, r) {
  for (let i = 0; i < 6; i++) {
    const angulo = (i * Math.PI) / 3;
    const x = c + r * Math.cos(angulo), y = c + r * Math.sin(angulo);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function dibujarForma(ctx, tipo, color) {
  const c = TAMANO / 2;
  if (tipo === 'desarrollo') {
    const halo = ctx.createRadialGradient(c, c, 6, c, c, c);
    halo.addColorStop(0, color);
    halo.addColorStop(0.55, color);
    halo.addColorStop(1, `${color}00`);
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(c, c, c, 0, Math.PI * 2); ctx.fill();
    return;
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (tipo === 'persona') ctx.roundRect(7, 7, TAMANO - 14, TAMANO - 14, 11);
  else if (tipo === 'periodo') hexagono(ctx, c, c - 4);
  else ctx.arc(c, c, c - 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Contorno oscuro fino para que el símbolo destaque sobre fondos claros.
  ctx.strokeStyle = 'rgba(40, 30, 20, 0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

async function dibujarSimbolo(svg, color, tipo) {
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = TAMANO;
  const ctx = lienzo.getContext('2d');
  dibujarForma(ctx, tipo, color);
  if (svg) {
    try {
      const img = await imagenDeSvg(svg);
      const lado = 30;
      ctx.drawImage(img, (TAMANO - lado) / 2, (TAMANO - lado) / 2, lado, lado);
    } catch { /* sin icono, queda solo la forma */ }
  }
  return ctx.getImageData(0, 0, TAMANO, TAMANO);
}

/**
 * Dibuja todos los símbolos.
 * @returns {Promise<Map<string, ImageData>>} clave "categoria|tipo"
 */
export async function crearSimbolos(cfg) {
  const simbolos = new Map();
  const categorias = [...cfg.categorias.values(), { id: 'desconocida', icono: '', color: '#7a6a58' }];
  await Promise.all(categorias.map(async categoria => {
    const svg = categoria.icono ? await cfg.icono(categoria.icono) : null;
    for (const tipo of TIPOS) simbolos.set(`${categoria.id}|${tipo}`, await dibujarSimbolo(svg, categoria.color || '#7a6a58', tipo));
  }));
  return simbolos;
}

/** El mismo símbolo como imagen para la interfaz (paneles y avisos). */
export async function simboloComoUrl(cfg, categoriaId, tipo) {
  const categoria = cfg.categorias.get(categoriaId) || { icono: '', color: '#7a6a58' };
  const svg = categoria.icono ? await cfg.icono(categoria.icono) : null;
  const datos = await dibujarSimbolo(svg, categoria.color || '#7a6a58', tipo);
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = TAMANO;
  lienzo.getContext('2d').putImageData(datos, 0, 0);
  return lienzo.toDataURL('image/png');
}

export const PIXEL_RATIO = RATIO;
