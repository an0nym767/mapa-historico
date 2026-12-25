/**
 * Un arreglo de MapLibre (visto en la 6.21): que las teselas de una fuente
 * GeoJSON lleguen en el orden en que se piden.
 *
 * Cada vez que cambian los datos de una fuente, o el año de su reloj, MapLibre
 * vuelve a pedir sus teselas al hilo que las prepara, sin esperar a las que ya
 * había pedido, y pone lo que va llegando. Si algo cambia dos veces seguidas, la
 * segunda respuesta puede adelantarse a la primera (una tesela sin nombres no
 * tiene que esperar a que se carguen las letras de los de antes), y entonces se
 * quedaba en el mapa lo de la primera: al saltar de 1500 a la prehistoria, el
 * «Reino de Francia».
 *
 * Aquí, mientras una tesela se está preparando, la petición siguiente espera a
 * que acabe; y si entre tanto llegan más, son la misma: cuando sale, se prepara
 * con lo último que haya. (Anular la primera no vale: con ella llegan los datos
 * que luego necesita MapLibre para saber qué hay bajo el ratón.)
 */

const enMarcha = new WeakMap(); // tesela → {pedida: la promesa de la que se prepara, siguiente: la de la que espera}

export function recargasEnOrden({ GeoJSONSource }) {
  const pedir = GeoJSONSource?.prototype.loadTile;
  if (typeof pedir !== 'function') { console.warn('MapLibre ha cambiado: las teselas pueden llegar desordenadas (js/recargas.js)'); return false; }
  const lanzar = (fuente, tesela) => {
    const pedida = pedir.call(fuente, tesela), estado = { pedida: pedida.catch(() => {}), siguiente: null };
    enMarcha.set(tesela, estado);
    estado.pedida.then(() => { if (enMarcha.get(tesela) === estado && !estado.siguiente) enMarcha.delete(tesela); });
    return pedida;
  };
  GeoJSONSource.prototype.loadTile = function (tesela) {
    const estado = enMarcha.get(tesela);
    if (!estado) return lanzar(this, tesela);
    return (estado.siguiente ??= estado.pedida.then(() => {
      enMarcha.delete(tesela);
      if (tesela.aborted) return undefined; // ya no está en la pantalla
      if (tesela.state === 'loaded') tesela.state = 'reloading'; // lo ha puesto la de antes, pero falta esta
      return lanzar(this, tesela);
    }));
  };
  return true;
}
