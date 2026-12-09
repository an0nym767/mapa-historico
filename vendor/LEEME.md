# Bibliotecas externas

Copias locales de las bibliotecas que usa la app, para que funcione sin conexión y sin depender de servidores de terceros. Cada carpeta lleva la licencia de su biblioteca.

| Carpeta | Biblioteca | Versión | Licencia | Para qué |
| --- | --- | --- | --- | --- |
| `maplibre-gl/` | [MapLibre GL JS](https://maplibre.org/) | 6.21.0 | BSD-3-Clause | El mapa |
| `marked/` | [marked](https://marked.js.org/) | 18.4.1 | MIT | Markdown a HTML |
| `dompurify/` | [DOMPurify](https://github.com/cure53/DOMPurify) | 3.5.1 | Apache-2.0 o MPL-2.0 | Limpiar el HTML de los textos |
| `mermaid/` | [Mermaid](https://mermaid.js.org/) | 12.4.1 | MIT | Esquemas en los paneles; se carga solo cuando un panel tiene uno |
| `fuentes/` | Noto Sans Regular e Italic, glifos para MapLibre de [maplibre/demotiles](https://github.com/maplibre/demotiles) | — | SIL Open Font License 1.1 | Etiquetas del mapa (latín, griego, cirílico y signos) |

Para actualizar una biblioteca, se sustituyen sus archivos por los de la versión nueva (del paquete de npm) y se anota aquí la versión.
