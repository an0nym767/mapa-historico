# Bibliotecas externas

Copias locales de las bibliotecas que usa la app, para que funcione sin conexión y sin depender de servidores de terceros. Cada carpeta lleva la licencia de su biblioteca.

| Carpeta | Biblioteca | Versión | Licencia | Para qué |
| --- | --- | --- | --- | --- |
| `maplibre-gl/` | [MapLibre GL JS](https://maplibre.org/) | 6.21.0 | BSD-3-Clause | El mapa |
| `marked/` | [marked](https://marked.js.org/) | 18.4.1 | MIT | Markdown a HTML |
| `dompurify/` | [DOMPurify](https://github.com/cure53/DOMPurify) | 3.5.1 | Apache-2.0 o MPL-2.0 | Limpiar el HTML de los textos |
| `mermaid/` | [Mermaid](https://mermaid.js.org/) | 12.4.1 | MIT | Esquemas en los paneles; se carga solo cuando un panel tiene uno |
| `polygon-clipping/` | [polygon-clipping](https://github.com/mfogel/polygon-clipping), con [splaytree](https://github.com/w8r/splay-tree) 3.2.4 y [robust-predicates](https://github.com/mourner/robust-predicates) 3.0.3 dentro | 0.15.7 | MIT (splaytree, MIT; robust-predicates, Unlicense) | Restar las zonas de geografía al mar, los lagos y las costas locales (`js/zonas.js`) |
| `fuentes/` | Noto Sans Regular e Italic, glifos para MapLibre de [maplibre/demotiles](https://github.com/maplibre/demotiles) | — | SIL Open Font License 1.1 | Etiquetas del mapa (latín, griego, cirílico y signos) |

Para actualizar una biblioteca, se sustituyen sus archivos por los de la versión nueva (del paquete de npm) y se anota aquí la versión. `polygon-clipping/polygon-clipping.esm.js` es su `dist/polygon-clipping.esm.js` con sus dos dependencias juntas en un solo archivo (`npx esbuild node_modules/polygon-clipping/dist/polygon-clipping.esm.js --bundle --format=esm --outfile=polygon-clipping.esm.js`, con esbuild 0.24.0), porque la app no tiene un paso de compilación que las encuentre.

Las copias no se tocan. Con MapLibre, la app cambia una cosa al vuelo: `js/precision.js` pasa a `highp` la posición en la imagen del shader raster, cuando MapLibre le da su texto a WebGL (sin eso, en los móviles los biomas se veían en bloques al acercarse). Después de actualizar MapLibre, hay que comprobar que se sigue aplicando: si el texto del shader ha cambiado, la consola lo avisa al encender los biomas («precision.js: el shader raster de MapLibre ha cambiado…»), y entonces hay que adaptar `precision.js` (o quitarlo, si MapLibre ya lo hace).
