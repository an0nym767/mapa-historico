/** El hilo que hace las teselas del relieve detallado (relieve-alturas.js), fuera del principal. */

import { atenderMensajes } from './hilo.js';
import { atender } from './relieve-alturas.js';

atenderMensajes(atender, ({ imagen, alturas }) => (imagen ? [imagen] : alturas ? [alturas.buffer] : []));
