/** El hilo que calcula las parcelas de cada tesela (parcelas.js), fuera del principal: al moverse por un mapa lleno de cultivos se piden muchas. */

import { atenderMensajes } from './hilo.js';
import { atender } from './parcelas.js';

atenderMensajes(atender, ({ tesela }) => [tesela]);
