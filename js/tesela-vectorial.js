/**
 * Escribe teselas vectoriales (Mapbox Vector Tile 2.1, el formato que lee
 * MapLibre) con polígonos calculados en la propia app: las parcelas de los
 * cultivos (parcelas.js). Solo lo que hace falta para eso: una capa de
 * polígonos, cada rasgo con su id y con propiedades de texto.
 */

/** Lo que mide el lado de una tesela en sus propias coordenadas. */
export const EXTENSION = 4096;

/** Un mensaje de protobuf que se va escribiendo. */
class Mensaje {
  constructor() {
    this.bytes = new Uint8Array(256);
    this.n = 0;
  }

  sitio(cuantos) {
    if (this.n + cuantos <= this.bytes.length) return;
    const mayor = new Uint8Array(Math.max(this.bytes.length * 2, this.n + cuantos));
    mayor.set(this.bytes.subarray(0, this.n));
    this.bytes = mayor;
  }

  entero(v) {
    this.sitio(10);
    while (v > 127) { this.bytes[this.n++] = (v % 128) | 128; v = Math.floor(v / 128); }
    this.bytes[this.n++] = v;
  }

  /** Un campo con un entero. */
  numero(campo, v) { this.entero(campo * 8); this.entero(v); }

  /** Un campo con bytes: un texto, una lista de enteros u otro mensaje. */
  trozo(campo, bytes) {
    this.entero(campo * 8 + 2);
    this.entero(bytes.length);
    this.sitio(bytes.length);
    this.bytes.set(bytes, this.n);
    this.n += bytes.length;
  }

  get hecho() { return this.bytes.subarray(0, this.n); }
}

const texto = new TextEncoder();
const zigzag = v => (v < 0 ? -2 * v - 1 : 2 * v);

/** Los anillos de unos polígonos como órdenes de dibujo (mover, líneas, cerrar), en coordenadas relativas. */
function geometria(poligonos) {
  const g = new Mensaje();
  let [cx, cy] = [0, 0];
  for (const poligono of poligonos) {
    for (const anillo of poligono) {
      const puntos = [];
      for (const [x, y] of anillo) {
        const p = [Math.round(x), Math.round(y)];
        const antes = puntos[puntos.length - 1];
        if (!antes || antes[0] !== p[0] || antes[1] !== p[1]) puntos.push(p);
      }
      if (puntos.length > 1 && puntos[0][0] === puntos[puntos.length - 1][0] && puntos[0][1] === puntos[puntos.length - 1][1]) puntos.pop();
      if (puntos.length < 3) { if (anillo === poligono[0]) break; continue; } // tan pequeño que no queda nada
      puntos.forEach(([x, y], i) => {
        if (i === 0) g.entero(1 + 8);                            // mover, una vez
        else if (i === 1) g.entero(2 + 8 * (puntos.length - 1)); // línea a cada uno de los demás
        g.entero(zigzag(x - cx));
        g.entero(zigzag(y - cy));
        [cx, cy] = [x, y];
      });
      g.entero(7 + 8);                                           // cerrar
    }
  }
  return g.hecho;
}

/**
 * Una tesela con una capa de polígonos.
 * @param {string} nombre  el de la capa (source-layer)
 * @param {{id: number, propiedades: Object<string, string>, poligonos: number[][][][]}[]} rasgos  las coordenadas, en
 *   las de la tesela (de 0 a EXTENSION; pueden salirse un poco); los exteriores, en un sentido, y los agujeros, en el otro
 * @returns {Uint8Array}
 */
export function escribirTesela(nombre, rasgos) {
  const capa = new Mensaje();
  const claves = new Map(), valores = new Map();
  const indice = (mapa, v) => { if (!mapa.has(v)) mapa.set(v, mapa.size); return mapa.get(v); };
  capa.numero(15, 2);
  capa.trozo(1, texto.encode(nombre));
  for (const { id, propiedades, poligonos } of rasgos) {
    const forma = geometria(poligonos);
    if (!forma.length) continue;
    const rasgo = new Mensaje(), etiquetas = new Mensaje();
    for (const [k, v] of Object.entries(propiedades)) { etiquetas.entero(indice(claves, k)); etiquetas.entero(indice(valores, v)); }
    rasgo.numero(1, id);
    rasgo.trozo(2, etiquetas.hecho);
    rasgo.numero(3, 3); // polígono
    rasgo.trozo(4, forma);
    capa.trozo(2, rasgo.hecho);
  }
  if (!claves.size) return new Uint8Array(0);
  for (const k of claves.keys()) capa.trozo(3, texto.encode(k));
  for (const v of valores.keys()) { const m = new Mensaje(); m.trozo(1, texto.encode(v)); capa.trozo(4, m.hecho); }
  capa.numero(5, EXTENSION);
  const tesela = new Mensaje();
  tesela.trozo(3, capa.hecho);
  return tesela.hecho.slice();
}
