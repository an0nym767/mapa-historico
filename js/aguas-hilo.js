/** El hilo que calcula el mar, los lagos y los ríos que se ven (aguas.js), fuera del principal. */

import { atenderMensajes } from './hilo.js';
import { atender } from './aguas.js';

atenderMensajes(atender);
