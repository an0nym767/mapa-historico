/**
 * La trama de lo que no era un estado (trama.js), en el mapa: una capa de
 * teselas que pinta el hilo de las fronteras cuando MapLibre las pide (con el
 * protocolo «trama»). En su dirección va la versión de la trama, que solo cambia
 * si cambia algo en ella: al mover el deslizador por años en que los pueblos son
 * los mismos no se pinta nada otra vez.
 *
 * Va encima de los colores de los estados y debajo de las líneas y del mar.
 */

import { LADO_TRAMA } from './trama.js';

const PROTOCOLO = 'trama';
const CAPA = 'fronteras-trama';
/** Desde cuántos píxeles de la pantalla por píxel del mapa se pintan al doble. */
const DENSA = 1.3;

export class CapaTrama {
  /**
   * @param maplibregl  la biblioteca (para su protocolo)
   * @param map  el mapa de MapLibre
   * @param {() => object} cliente  el de las fronteras (fronteras-cliente.js), cuando se carguen
   * @param {string} antesDe  capa debajo de la que va
   * @param {() => string} credito  el de las fronteras, en el idioma de ahora
   */
  constructor(maplibregl, map, cliente, antesDe, credito) {
    Object.assign(this, { map, antesDe, credito, version: 0, estilo: '', direccion: '' });
    maplibregl.addProtocol(PROTOCOLO, async ({ url }, { signal }) => {
      const [version, estilo, ...tesela] = url.split('/').slice(-5), [z, x, y] = tesela.map(Number);
      return { data: await cliente().tesela({ version: Number(version), estilo, z, x, y, escala: map.getPixelRatio() > DENSA ? 2 : 1 }, signal) };
    });
  }

  /** La trama de otro año: su versión (0, si no hay nada que pintar). */
  poner(version) {
    this.version = version;
    this.refrescar();
  }

  /** El crédito, otra vez, al cambiar de idioma. */
  ponerCredito() {
    const fuente = this.map.getSource(CAPA);
    if (fuente) fuente.attribution = this.credito();
  }

  /** 'lineas', 'colores' o '' (no se ve), como las fronteras (Mapa.setEstiloFronteras). */
  setEstilo(estilo) {
    this.estilo = estilo;
    this.refrescar();
  }

  refrescar() {
    const { map } = this, seVe = Boolean(this.version && this.estilo), direccion = `${PROTOCOLO}://${this.version}/${this.estilo}/{z}/{x}/{y}`;
    if (seVe && !map.getSource(CAPA)) {
      map.addSource(CAPA, { type: 'raster', tiles: [direccion], tileSize: LADO_TRAMA, maxzoom: 18, attribution: this.credito() });
      map.addLayer({ id: CAPA, type: 'raster', source: CAPA, paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, this.antesDe);
      this.reponer();
    } else if (seVe && direccion !== this.direccion) map.getSource(CAPA).setTiles([direccion]); // las de antes siguen a la vista hasta que llegan las nuevas
    if (seVe) this.direccion = direccion;
    if (map.getLayer(CAPA)) map.setLayoutProperty(CAPA, 'visibility', seVe ? 'visible' : 'none');
  }

  /**
   * Todas las teselas, del mismo zoom y nunca encogidas. MapLibre las pide del
   * zoom más cercano, por arriba o por abajo, y en el globo, de menos zoom hacia
   * los lados: encogidas, las rayas se funden en una mancha lisa, y en las de los
   * lados salen el doble de separadas. Y de las que ya no se ven, guarda solo las
   * de una pantalla, y no las de cinco: al doble ocupan 4 MB cada una, y volver a
   * pintarlas cuesta poco. También cuando MapLibre rehace el mapa (ver
   * Mapa.reponer): la fuente es otra.
   */
  reponer() {
    const fuente = this.map.getSource(CAPA), teselas = this.map.style.tileManagers?.[CAPA];
    if (fuente) Object.assign(fuente, { roundZoom: false, calculateTileZoom: zoom => zoom });
    if (teselas) teselas._maxTileCacheZoomLevels = 1;
  }
}
