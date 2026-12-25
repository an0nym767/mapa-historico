/**
 * Texturas de los biomas al acercarse: encima de los colores de los biomas
 * (paisaje.js), unos signos pequeños que dicen qué vegetación es (árboles en
 * los bosques, matas de hierba en la estepa, dunas en el desierto…), como en
 * los atlas. De lejos no se ven; al acercarse van apareciendo.
 *
 * Aquí se dice qué signos lleva cada bioma. Dónde caen y cómo se dibujan, en
 * signos.js; cuál lleva cada sitio y en qué años, en signos-teselas.js; y
 * quien los pinta es signos-capa.js.
 */

import { dibujarSigno } from './signos.js';

/**
 * Las texturas: cuántos puntos llevan signo (de 0 a 1), cuántas variantes tiene
 * el signo y cuánto puede girar al azar (grados). Cada grupo de biomas del
 * modelo lleva la de su id (base/biomas/indice.json) y los de config/biomas.csv,
 * la que digan (`parcelas` no lleva signos: la dibuja areas-bioma.js).
 */
const TEXTURAS = {
  // En los bosques, todos los puntos llevan signo, y uno de cada tres es un grupo de dos o tres árboles.
  selva: { densidad: 1, variantes: 3, giro: 0 },
  'bosque-tropical-seco': { densidad: 0.85, variantes: 3, giro: 0 },
  'bosque-templado': { densidad: 1, variantes: 3, giro: 0 },
  taiga: { densidad: 1, variantes: 3, giro: 0 },
  // Con acacias (la variante 0) en los trópicos; fuera, en su lugar, árboles redondos (la 3): un bosque claro.
  sabana: { densidad: 0.5, variantes: 3, giro: 0, fuera: 3 },
  matorral: { densidad: 0.45, variantes: 2, giro: 0 },
  estepa: { densidad: 0.5, variantes: 2, giro: 12 },
  desierto: { densidad: 0.35, variantes: 3, giro: 15 },
  'estepa-tundra': { densidad: 0.4, variantes: 2, giro: 10 },
  tundra: { densidad: 0.45, variantes: 2, giro: 0 },
  juncos: { densidad: 0.8, variantes: 3, giro: 0 },
};

/** El signo de una textura en la leyenda (ImageData): el primero de los suyos; null si no lleva. */
export const signoDe = (textura, color) => (TEXTURAS[textura] ? dibujarSigno(textura, 0, color) : null);

export class Texturas {
  /**
   * @param signos  los del mapa (signos-capa.js)
   * @param paisaje  el de paisaje.js, ya con los datos cargados
   * @param {string} antesDe  capa debajo de la que va la de las texturas
   */
  constructor(signos, paisaje, antesDe) {
    this.signos = signos;
    this.paisaje = paisaje;
    this.activo = false;
    this.par = null;
    signos.capa('texturas', 'texturas', 'texturas', antesDe);
  }

  /** Enciende o apaga las texturas (con los biomas). */
  poner(activo) {
    if (activo === this.activo) return;
    this.activo = activo;
    if (activo) {
      this.ponerDatos();
      this.ponerMapas();
    } else {
      this.signos.quitarDibujos('texturas');
      this.signos.poner('texturas', () => null);
    }
  }

  /** El año ha cambiado: `par` son los dos mapas del modelo entre los que está. */
  actualizar(par) {
    if (this.par && this.par[0] === par[0] && this.par[1] === par[1]) return;
    this.par = par;
    if (this.activo) this.ponerMapas();
  }

  ponerMapas() {
    const { par } = this;
    if (par) this.signos.poner('mapas', () => par.map(paso => ({ paso, anio: this.paisaje.indice.anios[paso], codigos: this.paisaje.codigosDe(paso) })));
  }

  /** Los biomas (del modelo y de la configuración) con sus dibujos, y las áreas de los datos. Al cambiar los datos, otra vez. */
  ponerDatos() {
    if (!this.activo) return;
    const { indice, grupos, grupoDe, grupoHielo, areas } = this.paisaje;
    const imagenes = [];
    const conSignos = grupos.map(({ textura, color }) => {
      const tipo = TEXTURAS[textura];
      if (!tipo) return null;
      const dibujo = imagenes.length;
      for (let v = 0; v < tipo.variantes + (tipo.fuera ? 1 : 0); v++) imagenes.push(dibujarSigno(textura, v, color));
      return { ...tipo, dibujo };
    });
    const primero = this.signos.ponerDibujos('texturas', imagenes);
    this.signos.poner('texturas', () => ({
      rejilla: indice.rejilla, grupoDe, grupoHielo,
      grupos: conSignos.map(g => g && { ...g, dibujo: g.dibujo + primero }),
      areas: areas.areas.map(({ geometria, desde, pleno_desde, pleno_hasta, hasta, grupo, parcelas }) => ({ geometria, desde, pleno_desde, pleno_hasta, hasta, grupo, parcelas })),
    }), true);
  }
}
