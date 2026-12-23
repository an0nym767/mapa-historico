/** El hilo que arma las costas de la prehistoria (costas-armar.js), fuera del principal. */

import { atenderMensajes } from './hilo.js';
import { atender } from './costas-armar.js';

atenderMensajes(atender);
