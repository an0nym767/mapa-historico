# Mapa histórico

Mapa interactivo del mundo con un deslizador de tiempo. Al moverlo aparecen y desaparecen los eventos, desarrollos y personas que vas añadiendo, sobre una capa base (costas, ríos, fronteras y nombres) que también cambia con las épocas.

Es una aplicación web instalable (PWA) que funciona en Windows, Linux y Android, también sin conexión. Este repositorio solo tiene el código; los datos están en el repositorio privado `mapa-historico-datos`.

## Estado

Versión 0.22.0. Mapa con globo y geografía física; fronteras históricas (hasta el 3400 a. C., unos pocos mapas de historical-basemaps; hasta 1800, las de Cliopatria, que cambian cada pocos años, y en Europa, desde 1649, las de OpenHistoricalMap, todas encajadas entre sí para que no quede ninguna línea abierta; desde 1800, las de OpenHistoricalMap; solo los estados llevan línea y color: los pueblos, las culturas y los imperios de las estepas, una trama que se apaga hacia su borde; colores suaves o solo líneas, corregibles desde los datos y con regiones redibujadas con más detalle); como fondo opcional, biomas de los últimos 120 000 años (con texturas de cerca, y las vegas y los cultivos que añadas) y relieve sombreado, más detallado en las regiones que quieras; hielo y costas de la prehistoria según el nivel del mar; ríos, lagos y costas locales de cada época, con su nombre y su anchura, geografía de detalle desde los datos y regiones con la costa, los ríos y los lagos redibujados; deslizador de tiempo; símbolos que aparecen y se desvanecen (sucesos, desarrollos, personas y épocas), con un «+N» cuando tapan a otros; manchas difusas y rutas que avanzan con el tiempo (del color de su categoría o del suyo); paneles con fases y páginas, imágenes, notas, esquemas, enlaces a otros elementos y a las formas del mapa, y calendarios de la época; nombres de lugares que cambian con las épocas; tres idiomas; un buscador de todo lo que tiene nombre en el mapa y atajos de teclado; sincronización con el repositorio de datos y uso sin conexión, con el mapa entero si se descarga; un editor para añadir elementos y cambiar cualquiera (datos, páginas, textos, relaciones, fuentes, imágenes y las formas del mapa, que se dibujan en él), con los cambios guardados en el dispositivo hasta que se suben; borrar u ocultar; exportar para Claude (un elemento, lo que falta por traducir, el índice o una zona), y vista previa de los paquetes que prepara Claude, que desde ahí se suben al repositorio o se quedan solo en el dispositivo. Mientras no haya datos conectados, muestra unos datos de ejemplo.

## Cómo funciona

- La app es un conjunto de archivos estáticos (HTML, CSS y JavaScript) publicados con GitHub Pages.
- Al arrancar, lee los datos del repositorio privado con un token (de solo lectura; de lectura y escritura solo en el dispositivo desde el que subes cosas), descarga solo lo que cambió y guarda una copia para usarla sin conexión.
- Todo lo que se ve (textos, categorías, iconos, idiomas y ajustes) sale de archivos de datos y configuración: el código no lleva contenido.
- La capa base (geografía física de Natural Earth; fronteras de historical-basemaps, Cliopatria, OpenHistoricalMap y Pleiades; biomas de Beyer, Krapp y Manica; hielo de ICE-6G_C; relieve de GEBCO; costas de la prehistoria a partir del relieve y del nivel del mar de cada época) va con la app, en `base/`, cada fuente con su licencia y un `FUENTES.md` que dice de dónde sale y cómo se trató ([base/LEEME.md](base/LEEME.md) los resume).

## Documentación

- [docs/uso.md](docs/uso.md): instalar la app, conectar tus datos y manejarla.
- [docs/arquitectura.md](docs/arquitectura.md): cómo está organizada la app.
- [docs/desarrollo.md](docs/desarrollo.md): cómo probarla en local y convenciones del código.
- [docs/actualizaciones.md](docs/actualizaciones.md): cómo traer los cambios que prepara Claude.
- [CHANGELOG.md](CHANGELOG.md): qué cambia en cada versión.
- El esquema de los datos está en el repositorio de datos, en `docs/esquema.md`.
