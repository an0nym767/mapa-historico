/** El hilo que pinta las siluetas (siluetas.js): las teselas de las franjas y las áreas de borde suave, fuera del principal. */

import { atenderMensajes } from './hilo.js';
import { atender } from './siluetas.js';

atenderMensajes(atender, ({ tesela }) => (tesela ? [tesela] : []));
