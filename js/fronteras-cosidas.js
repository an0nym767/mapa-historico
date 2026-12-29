/**
 * Las fronteras de antes de 1800, cosidas (base/fronteras/cosidas.json, que
 * escribe herramientas/coser_fronteras.py).
 *
 * Aquí la tierra es un mosaico: cada línea se guarda una sola vez, con los años
 * en que se ve y qué hay a cada lado. Por eso ningún contorno queda abierto y
 * entre dos vecinos hay siempre una sola frontera. Las formas no se guardan: se
 * arman en cada época con las líneas que las rodean.
 *
 * - Un «corte» es un año en que cambia algo; de un corte al siguiente, el mapa es
 *   el mismo.
 * - Una «pista» son las filas de un estado, una detrás de otra en el tiempo. Lo
 *   que hay a cada lado de una línea se da por pistas: la línea sigue siendo la
 *   misma cuando el estado cambia en otra parte y empieza otra de sus filas.
 */

import { cajaDe, puntoEnPoligonos } from './recorte.js';

/** Lo que puede haber a un lado de una línea, además de una pieza. */
export const MAR = -2, SIN_ESTADO = -1;

/** El área con signo de un anillo (en grados): positiva si va contra las agujas del reloj, con lo de dentro a la izquierda. */
function areaConSigno(anillo) {
  let doble = 0;
  const [x0, y0] = anillo[0];
  for (let i = 1; i < anillo.length; i++) {
    const [ax, ay] = anillo[i - 1], [bx, by] = anillo[i];
    doble += (ax - x0) * (by - y0) - (bx - x0) * (ay - y0);
  }
  return doble / 2;
}

export class Cosidas {
  /**
   * @param {object} datos  cosidas.json
   * @param {{coords: Float32Array, inicio: Uint32Array}} lineas  sus arcos, ya decodificados (ver decodificar() en fronteras.js)
   */
  constructor(datos, lineas) {
    this.lineas = lineas;
    this.cortes = Float64Array.from(datos.cortes);
    this.desde = datos.desde;
    this.hasta = datos.hasta;
    // Las piezas, en el orden de sus pistas: la pista i son las piezas de pistas[i] a pistas[i + 1].
    const { id, d, h, n, p, c, clases, etiquetas, porTiempo } = datos.piezas;
    const [sinNombre, aMano] = [datos.piezas.sinNombre, datos.piezas.aMano].map(lista => new Set(lista));
    this.pistas = Int32Array.from(datos.pistas);
    this.piezas = id.map((suya, i) => ({
      id: suya, desde: d[i], hasta: h[i], n: n[i], p: Number(p[i]), c: Number(c[i]), clase: Number(clases[i]), i,
      etiqueta: etiquetas[i], porTiempo: porTiempo[i], sinNombre: sinNombre.has(i), aMano: aMano.has(i),
    }));
    // Los tramos: [arco, pista a la izquierda, a la derecha (MAR o SIN_ESTADO si no hay ninguna), primer corte, último (sin él)].
    const total = datos.usos.reduce((suma, u) => suma + u.length / 4, 0);
    this.tramos = new Int32Array(total * 5);
    let k = 0;
    datos.usos.forEach((usos, arco) => {
      for (let j = 0; j < usos.length; j += 4, k += 5) {
        this.tramos.set([arco, usos[j] - 2, usos[j + 1] - 2, usos[j + 2], usos[j + 2] + usos[j + 3]], k);
      }
    });
    const marcas = texto => {
      const bytes = Uint8Array.from(atob(texto || ''), x => x.charCodeAt(0));
      return arco => Boolean(((bytes[arco >> 3] ?? 0) >> (arco & 7)) & 1);
    };
    /** Si una línea va por el mar: cierra las formas, pero no se dibuja. */
    this.oculta = marcas(datos.ocultos);
    /** Si va por un río. */
    this.deRio = marcas(datos.rios);
    this.numerarPuntas();
    this.armadas = new Map(); // corte → sus formas (las últimas)
    this.deAntes = new Map(); // pieza → sus líneas (cuántas y una huella) y su forma, en el último corte que se armó
    this.lista = { corte: null, lineas: null }; // las líneas del último corte que se ha pedido
  }

  /** Un número por sitio en que empieza o acaba alguna línea, para enlazarlas deprisa. */
  numerarPuntas() {
    const { coords, inicio } = this.lineas, n = inicio.length - 1;
    const numero = new Map();
    const de = j => {
      const clave = `${coords[2 * j]},${coords[2 * j + 1]}`;
      if (!numero.has(clave)) numero.set(clave, numero.size);
      return numero.get(clave);
    };
    this.puntas = new Int32Array(2 * n);
    for (let a = 0; a < n; a++) { this.puntas[2 * a] = de(inicio[a]); this.puntas[2 * a + 1] = de(inicio[a + 1] - 1); }
  }

  /** Si el año t es de estas fronteras. */
  tiene(t) { return this.desde <= t && t < this.hasta; }

  /** El corte del año t: el último que no es posterior. */
  corte(t) {
    let a = 0, b = this.cortes.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.cortes[m] <= t) a = m + 1; else b = m;
    }
    return a - 1;
  }

  /** Qué pieza (su número en this.piezas) es cada pista en el año t; -1 si ese año no hay ninguna. */
  piezasEn(t) {
    const salida = new Int32Array(this.pistas.length - 1).fill(-1);
    for (let q = 0; q < salida.length; q++) {
      for (let i = this.pistas[q]; i < this.pistas[q + 1]; i++) {
        if (this.piezas[i].desde <= t && t < this.piezas[i].hasta) { salida[q] = i; break; }
      }
    }
    return salida;
  }

  /** Las líneas del año t: llama a `ver(arco, izquierda, derecha)` con la pieza que hay a cada lado, o SIN_ESTADO o MAR. */
  enElAnio(t, ver) {
    const { tramos, lista } = this, j = this.corte(t);
    if (lista.corte !== j) { // para armar un año se recorren varias veces: se buscan una
      const pieza = this.piezasEn(t), lineas = [];
      const de = pista => (pista < 0 ? pista : pieza[pista]);
      for (let k = 0; k < tramos.length; k += 5) {
        if (tramos[k + 3] <= j && j < tramos[k + 4]) lineas.push(tramos[k], de(tramos[k + 1]), de(tramos[k + 2]));
      }
      Object.assign(lista, { corte: j, lineas });
    }
    const { lineas } = lista;
    for (let k = 0; k < lineas.length; k += 3) ver(lineas[k], lineas[k + 1], lineas[k + 2]);
  }

  /** Los puntos de una línea; `alReves`, del final al principio. */
  puntos(arco, alReves = false) {
    const { coords, inicio } = this.lineas, salida = [];
    for (let j = inicio[arco]; j < inicio[arco + 1]; j++) salida.push([coords[2 * j], coords[2 * j + 1]]);
    return alReves ? salida.reverse() : salida;
  }

  /**
   * Las formas del año t: pieza → sus polígonos ([[borde, agujero, …], …]). De un
   * corte al siguiente, casi todas siguen igual: esas son las mismas listas, sin
   * armarlas otra vez.
   */
  formas(t) {
    const j = this.corte(t);
    if (this.armadas.has(j)) return this.armadas.get(j);
    // Las líneas de cada pieza, en el sentido que la deja a la izquierda (~arco: al revés).
    const suyas = new Map();
    const poner = (pieza, linea) => {
      if (pieza < 0) return;
      let suya = suyas.get(pieza);
      if (!suya) suyas.set(pieza, suya = { lineas: [], huella: 0 });
      suya.lineas.push(linea);
      suya.huella = Math.imul(suya.huella ^ linea, 16777619) + 1;
    };
    this.enElAnio(t, (arco, izquierda, derecha) => { poner(izquierda, arco); poner(derecha, ~arco); });
    const formas = new Map(), ahora = new Map();
    for (const [pieza, { lineas, huella }] of suyas) {
      const antes = this.deAntes.get(pieza), igual = antes?.huella === huella && antes.cuantas === lineas.length;
      const poligonos = igual ? antes.poligonos : this.enPoligonos(this.enAnillos(lineas));
      formas.set(pieza, poligonos);
      ahora.set(pieza, { huella, cuantas: lineas.length, poligonos });
    }
    this.deAntes = ahora;
    this.armadas.set(j, formas);
    if (this.armadas.size > 4) this.armadas.delete(this.armadas.keys().next().value);
    return formas;
  }

  /**
   * Enlaza las líneas de una pieza en anillos. En cada punta sigue por una línea
   * que salga de ella; si no hay (una línea muy corta con el sentido cambiado),
   * por otra que llegue, al revés.
   */
  enAnillos(lineas) {
    const { puntas } = this;
    const sale = l => (l >= 0 ? puntas[2 * l] : puntas[2 * ~l + 1]), llega = l => sale(~l);
    const desde = new Map(), hasta = new Map(); // punta → las líneas que salen de ella, y las que llegan
    const apuntar = (mapa, punta, i) => { if (mapa.has(punta)) mapa.get(punta).push(i); else mapa.set(punta, [i]); };
    lineas.forEach((l, i) => { apuntar(desde, sale(l), i); apuntar(hasta, llega(l), i); });
    const usada = new Uint8Array(lineas.length);
    const libre = (mapa, punta) => {
      const lista = mapa.get(punta);
      while (lista?.length) {
        const i = lista.pop();
        if (!usada[i]) return i;
      }
      return -1;
    };
    const anillos = [];
    lineas.forEach((primera, i) => {
      if (usada[i]) return;
      usada[i] = 1;
      const principio = sale(primera), anillo = this.puntos(primera >= 0 ? primera : ~primera, primera < 0);
      for (let punta = llega(primera); punta !== principio;) {
        let otra = libre(desde, punta), linea;
        if (otra >= 0) linea = lineas[otra];
        else if ((otra = libre(hasta, punta)) >= 0) linea = ~lineas[otra];
        else break; // no cierra (no debería pasar): se cierra en recto
        usada[otra] = 1;
        const tramo = this.puntos(linea >= 0 ? linea : ~linea, linea < 0);
        for (let k = 1; k < tramo.length; k++) anillo.push(tramo[k]);
        punta = llega(linea);
      }
      const [a, b] = [anillo[0], anillo[anillo.length - 1]];
      if (a[0] !== b[0] || a[1] !== b[1]) anillo.push([...a]);
      if (anillo.length > 3) anillos.push(anillo);
    });
    return anillos;
  }

  /** Reparte los anillos en polígonos: los que dejan la pieza dentro son bordes; los demás, agujeros del menor borde que los contiene. */
  enPoligonos(anillos) {
    const bordes = [], agujeros = [];
    for (const anillo of anillos) {
      const area = areaConSigno(anillo);
      if (area > 0) bordes.push({ area, caja: cajaDe([anillo]), poligono: [anillo] });
      else if (area < 0) agujeros.push(anillo);
    }
    bordes.sort((a, b) => a.area - b.area);
    for (const agujero of agujeros) {
      const [x0, y0, x1, y1] = cajaDe([agujero]);
      const de = bordes.filter(({ caja }) => caja[0] <= x0 && caja[1] <= y0 && x1 <= caja[2] && y1 <= caja[3]);
      // Con un punto cualquiera no basta: el agujero puede tocar el borde en alguno.
      const suyo = de.length < 2 ? de[0] : de.find(({ poligono: [borde] }) => {
        const muestras = agujero.filter((_, i) => i % Math.ceil(agujero.length / 7) === 0);
        return muestras.filter(([x, y]) => puntoEnPoligonos(x, y, [[borde]])).length * 2 > muestras.length;
      });
      suyo?.poligono.push(agujero);
    }
    return bordes.map(b => b.poligono);
  }

  /**
   * La caja [oeste, sur, este, norte] de cada pieza, en todos sus años. Deja en `vistas` desde cuándo y hasta cuándo se ve
   * algo de ella: a veces, menos de lo que dicen sus fechas, porque la tapan otras.
   */
  cajas() {
    const { coords, inicio } = this.lineas, n = inicio.length - 1;
    const deArco = new Float32Array(n * 4);
    for (let a = 0; a < n; a++) {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let j = inicio[a]; j < inicio[a + 1]; j++) {
        const x = coords[2 * j], y = coords[2 * j + 1];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      deArco.set([x0, y0, x1, y1], a * 4);
    }
    const salida = this.piezas.map(() => [Infinity, Infinity, -Infinity, -Infinity]);
    this.vistas = this.piezas.map(() => [Infinity, -Infinity]);
    for (let k = 0; k < this.tramos.length; k += 5) {
      const arco = this.tramos[k], desde = this.cortes[this.tramos[k + 3]], hasta = this.cortes[this.tramos[k + 4]] ?? this.hasta;
      for (const pista of [this.tramos[k + 1], this.tramos[k + 2]]) {
        if (pista < 0) continue;
        for (let i = this.pistas[pista]; i < this.pistas[pista + 1]; i++) {
          if (this.piezas[i].hasta <= desde || hasta <= this.piezas[i].desde) continue;
          const caja = salida[i], vista = this.vistas[i];
          vista[0] = Math.min(vista[0], Math.max(desde, this.piezas[i].desde));
          vista[1] = Math.max(vista[1], Math.min(hasta, this.piezas[i].hasta));
          for (let q = 0; q < 2; q++) {
            if (deArco[arco * 4 + q] < caja[q]) caja[q] = deArco[arco * 4 + q];
            if (deArco[arco * 4 + q + 2] > caja[q + 2]) caja[q + 2] = deArco[arco * 4 + q + 2];
          }
        }
      }
    }
    return salida;
  }

  /**
   * Las épocas de una pieza que tocan [desde, hasta), cada una con su forma (que
   * cambia si lo hace un vecino): [[desde, hasta, polígonos], …].
   */
  epocasDe(pieza, desde, hasta) {
    const { desde: primero, hasta: ultimo } = this.piezas[pieza], pista = this.pistaDe(pieza);
    const suyos = []; // sus tramos: [línea en el sentido que la deja a la izquierda, primer corte, último]
    for (let k = 0; k < this.tramos.length; k += 5) {
      if (this.tramos[k + 1] === pista) suyos.push([this.tramos[k], this.tramos[k + 3], this.tramos[k + 4]]);
      else if (this.tramos[k + 2] === pista) suyos.push([~this.tramos[k], this.tramos[k + 3], this.tramos[k + 4]]);
    }
    // Los cortes en que empieza o acaba alguna de sus líneas; si solo cambia lo que hay al otro lado, la forma es la misma.
    const cuenta = new Map();
    for (const [linea, a, b] of suyos) {
      for (const [j, signo] of [[a, 1], [b, -1]]) {
        const clave = `${j},${linea}`;
        cuenta.set(clave, (cuenta.get(clave) || 0) + signo);
      }
    }
    const cortes = new Set([...cuenta].filter(([, x]) => x).map(([clave]) => this.cortes[parseInt(clave, 10)] ?? this.hasta));
    const años = [primero, ...[...cortes].filter(t => primero < t && t < ultimo).sort((x, y) => x - y), ultimo];
    return años.slice(1).map((fin, i) => [años[i], fin]).filter(([a, b]) => a < hasta && desde < b).map(([a, b]) => {
      const j = this.corte(a);
      return [a, b, this.enPoligonos(this.enAnillos(suyos.filter(([, x, y]) => x <= j && j < y).map(([linea]) => linea)))];
    });
  }

  /** La pista de una pieza. */
  pistaDe(pieza) {
    let a = 0, b = this.pistas.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (this.pistas[m] <= pieza) a = m; else b = m - 1;
    }
    return a;
  }
}
