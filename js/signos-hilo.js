/** El hilo que calcula los signos de cada tesela (signos-teselas.js), fuera del principal. */

import { atenderMensajes } from './hilo.js';
import { atender } from './signos-teselas.js';

atenderMensajes(atender, ({ signos }) => [signos.buffer]);
