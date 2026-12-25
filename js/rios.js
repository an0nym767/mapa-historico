/**
 * Lo que depende de qué ríos, qué lagos y qué mar se ven, además de la capa
 * base misma (que la pone zonas-geografia.js):
 * - los ríos y los uadis de los datos (la fuente 'geografia-rios' del mapa) y sus
 *   nombres ('geografia-nombres');
 * - los nombres de los ríos y los lagos de la capa base ('aguas');
 * - las desembocaduras de todos en el año del deslizador ('remates').
 *
 * Un río se abre un poco donde llega al mar, y eso depende del mar que se ve: el
 * de cada época, el de las costas locales y el de los datos. Las desembocaduras
 * se calculan cuando ese mar ya está en el mapa, para todos los ríos a la vez, y
 * valen hasta que, en lo que se ve, empieza o acaba alguno de ellos (o de esos
 * mares): mientras tanto, mover el deslizador no cuesta nada. Las cuentas las hace otro hilo
 * (aguas.js) y manda lo último (ultimo.js).
 */

import { hiloDeAguas } from './aguas.js';
import { cambiaAlgo } from './encuadre.js';
import { Ultimo } from './ultimo.js';

export class Rios {
  /**
   * @param map  el mapa de MapLibre
   * @param relojes  los del mapa (relojes.js)
   * @param encuadre  lo que se ve de él (encuadre.js)
   * @param {(ids: Set<string>) => void} alConocer  las ids de los ríos y los lagos de la capa base, cuando se saben
   */
  constructor(map, relojes, encuadre, alConocer) {
    Object.assign(this, { map, relojes, encuadre, alConocer });
    this.anio = 0;
    this.capas = null;        // las de la capa base que se ven: {rios, lagos} y, cuando está el mar, {oceano, locales} (de zonas-geografia.js)
    this.version = 0;         // de los ríos de los datos
    this.misNombres = null;   // los nombres que traen los datos para los de la capa base
    this.versionNombres = 0;
    this.hecho = { propios: 0, nombres: '', bocas: '', anio: 0, cambios: null }; // qué está en el mapa
    this.urls = typeof Blob !== 'undefined'; // pasar los datos a MapLibre como blobs (hasta que no pueda leerlos)
    this.puestos = new Map(); // fuente → {blob, url}
    this.trabajo = new Ultimo(() => this.hacer(), 'rios');
  }

  /**
   * Los ríos de los datos (los rasgos, de geojsonGeografia, en modelo.js).
   * @param {object[]} propios.rios  los ríos y los uadis
   * @param {object[]} propios.canales  solo para sus nombres
   * @param {object[]} propios.aguas  el mar y los lagos (donde acaban los ríos)
   * @param {object[]} propios.zonas  las geometrías de las zonas que cambian los ríos de la capa base (en su borde, un río sigue)
   * @param {[string, {desde, hasta, textos}[]][]} nombres  los de los ríos y lagos de la capa base (nombres.csv), por su id
   */
  setPropios(propios, nombres) {
    this.version++;
    this.versionNombres++;
    this.misNombres = nombres;
    hiloDeAguas().mandar({ propios }, 'propios');
    this.trabajo.pedir();
  }

  /** Lo que se ve ahora de la capa base (ya en el mapa). */
  setCapas(capas) {
    this.capas = capas;
    this.trabajo.pedir();
  }

  actualizar(t) {
    this.anio = t;
    this.mirar();
  }

  /** Pone al día las desembocaduras, si no lo están en lo que se ve (también al mover el mapa). */
  mirar() { if (!this.alDia()) this.trabajo.pedir(); }

  /** De qué ríos y qué mares tienen que ser las desembocaduras; null si el mar aún no está. */
  claveBocas() {
    const { oceano, locales, rios } = this.capas || {};
    return oceano ? [oceano, locales, rios].map(c => c.clave).concat(this.version).join('#') : null;
  }

  /** Si las desembocaduras que hay son las de ahora (o no se pueden calcular todavía). */
  alDia() {
    const clave = this.claveBocas(), { bocas, anio, cambios } = this.hecho;
    return !clave || (bocas === clave && !cambiaAlgo(cambios, anio, this.anio, this.encuadre));
  }

  /** Pone lo que falte, de uno en uno; si entre tanto cambia algo, la vuelta siguiente (ultimo.js) lo pone otra vez. */
  async hacer() {
    const { version } = this;
    if (this.hecho.propios !== version) {
      const { blob, nombres, cambios } = await hiloDeAguas().encolar({ hacer: 'propios' });
      if (this.version !== version) return;
      this.relojes.conCambios('geografia-nombres', cambios);
      await this.poner('geografia-rios', blob);
      await this.poner('geografia-nombres', nombres);
      this.hecho.propios = version;
    }
    if (!this.capas) return;
    await this.hacerNombres();
    if (!this.alDia()) await this.hacerBocas();
  }

  async hacerNombres() {
    const { rios, lagos } = this.capas, clave = `${rios.clave}#${lagos.clave}#${this.versionNombres}`;
    if (this.hecho.nombres === clave) return;
    const { blob, cambios, ids } = await hiloDeAguas().encolar({ hacer: 'nombres', rios, lagos, otros: this.misNombres || [] });
    for (const [reloj, suyos] of Object.entries(cambios)) this.relojes.conCambios(reloj, suyos);
    await this.poner('aguas', blob);
    this.hecho.nombres = clave;
    this.alConocer?.(new Set(ids));
  }

  async hacerBocas() {
    const { oceano, locales, rios } = this.capas, { anio } = this, clave = this.claveBocas();
    const { blob, cambios } = await hiloDeAguas().encolar({ hacer: 'bocas', anio, oceano, locales, rios });
    if (clave !== this.claveBocas()) return; // ya se ven otros: hay otro pedido
    await this.poner('remates', blob);
    Object.assign(this.hecho, { bocas: clave, anio, cambios });
    this.mirar(); // el año puede haber cambiado mientras
  }

  async poner(fuente, blob) {
    const antes = this.puestos.get(fuente), url = this.urls ? URL.createObjectURL(blob) : null;
    this.puestos.set(fuente, { blob, url, vieja: antes?.url });
    this.map.getSource(fuente)?.setData(url || JSON.parse(await blob.text()));
    if (antes?.vieja) URL.revokeObjectURL(antes.vieja); // cada una, con la segunda que viene detrás: MapLibre puede estar leyéndola
  }

  /** Todo otra vez en el mapa (ver Mapa.reponer). */
  reponer() {
    for (const [fuente, { blob }] of this.puestos) this.poner(fuente, blob).catch(error => console.warn('Ríos', error));
  }

  /** MapLibre no ha podido leer un blob: desde ahora, el GeoJSON tal cual. */
  sinUrls() {
    if (!this.urls) return;
    this.urls = false;
    this.reponer();
  }
}
