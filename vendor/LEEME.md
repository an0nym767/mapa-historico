# Bibliotecas externas

Copias locales de las bibliotecas que usa la app, para que funcione sin conexión y sin depender de servidores de terceros. Cada carpeta lleva la licencia de su biblioteca.

| Carpeta | Biblioteca | Versión | Licencia | Para qué |
| --- | --- | --- | --- | --- |
| `maplibre-gl/` | [MapLibre GL JS](https://maplibre.org/) | 6.21.0 | BSD-3-Clause | El mapa |
| `marked/` | [marked](https://marked.js.org/) | 18.4.1 | MIT | Markdown a HTML |
| `dompurify/` | [DOMPurify](https://github.com/cure53/DOMPurify) | 3.5.1 | Apache-2.0 o MPL-2.0 | Limpiar el HTML de los textos |
| `mermaid/` | [Mermaid](https://mermaid.js.org/) | 12.4.1 | MIT | Esquemas en los paneles; se carga solo cuando un panel tiene uno |
| `polygon-clipping/` | [polygon-clipping](https://github.com/mfogel/polygon-clipping), con [splaytree](https://github.com/w8r/splay-tree) 3.2.4 y [robust-predicates](https://github.com/mourner/robust-predicates) 3.0.3 dentro | 0.15.7 | MIT (splaytree, MIT; robust-predicates, Unlicense) | Restar las zonas de geografía al mar, los lagos y las costas locales (`js/zonas.js`), y pintar y borrar al dibujar una forma (`js/trazos.js`) |
| `fuentes/` | Noto Sans Regular e Italic, glifos para MapLibre de [maplibre/demotiles](https://github.com/maplibre/demotiles) | — | SIL Open Font License 1.1 | Etiquetas del mapa (latín, griego, cirílico y signos) |

Para actualizar una biblioteca, se sustituyen sus archivos por los de la versión nueva (del paquete de npm) y se anota aquí la versión. `polygon-clipping/polygon-clipping.esm.js` es su `dist/polygon-clipping.esm.js` con sus dos dependencias juntas en un solo archivo (`npx esbuild node_modules/polygon-clipping/dist/polygon-clipping.esm.js --bundle --format=esm --outfile=polygon-clipping.esm.js`, con esbuild 0.24.0), porque la app no tiene un paso de compilación que las encuentre.

Las copias no se tocan. A MapLibre, la app le cambia dos cosas al vuelo, así que después de actualizarlo hay que comprobar que se siguen aplicando; si no, la app funciona igual pero la consola lo avisa:

- `js/precision.js` pasa a `highp` la posición en la imagen del shader raster, cuando MapLibre le da su texto a WebGL (sin eso, en los móviles los biomas se veían en bloques al acercarse). Avisa al encender los biomas («precision.js: el shader raster de MapLibre ha cambiado…»); entonces hay que adaptarlo, o quitarlo si MapLibre ya lo hace.
- `js/mascaras.js` dibuja las máscaras de recorte solo cuando una tesela las va a usar (menos órdenes de dibujo en cada fotograma). Avisa al dibujar el primer fotograma, y el informe de «Medir rendimiento» dice «máscaras aplazadas: no».

Conviene mirar además tres cosas que usan partes de MapLibre menos estables: los signos (`js/signos-capa.js`, una capa propia con `projectTile`), volver a la app en el móvil después de usar otras (`Mapa.prepararVuelta`, en `js/mapa.js`) y la exageración de las pendientes del relieve (`realce`, en `js/relieve-alturas.js`).
