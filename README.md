# Mapa histórico

Mapa interactivo del mundo con un deslizador de tiempo. Al moverlo aparecen y desaparecen los eventos, desarrollos y personas que vas añadiendo, sobre una capa base (costas, ríos, fronteras y nombres) que también cambia con las épocas.

Es una aplicación web instalable (PWA) que funciona en Windows, Linux y Android, también sin conexión. Este repositorio solo tiene el código; los datos están en el repositorio privado `mapa-historico-datos`.

## Estado

Versión 0.6. Mapa con globo y geografía física, fronteras históricas (hasta el 3400 a. C., unos pocos mapas de historical-basemaps; hasta 1800, las de Cliopatria, que cambian cada pocos años; desde entonces, las de OpenHistoricalMap, al día; colores suaves o solo líneas, corregibles desde los datos), biomas de los últimos 120 000 años como fondo opcional, ríos y lagos con nombre, deslizador de tiempo, símbolos que aparecen y se desvanecen (sucesos, desarrollos, personas y épocas), manchas difusas, rutas que avanzan con el tiempo, paneles con fases y páginas, imágenes, notas, esquemas, enlaces del texto a las formas del mapa y calendarios de la época, nombres de lugares que cambian con las épocas, tres idiomas, sincronización con el repositorio de datos, uso sin conexión y vista previa de los paquetes que prepara Claude. Mientras no haya datos conectados, muestra unos datos de ejemplo.

Próximamente: costas y hielo de la prehistoria (con el nivel del mar), relieve, y buscar y filtrar.

## Cómo funciona

- La app es un conjunto de archivos estáticos (HTML, CSS y JavaScript) publicados con GitHub Pages.
- Al arrancar, lee los datos del repositorio privado con un token de solo lectura, descarga solo lo que cambió y guarda una copia para usarla sin conexión.
- Todo lo que se ve (textos, categorías, iconos, idiomas y ajustes) sale de archivos de datos y configuración: el código no lleva contenido.
- La capa base (geografía física de Natural Earth; fronteras de historical-basemaps, Cliopatria y OpenHistoricalMap; biomas de Beyer, Krapp y Manica) va con la app, en `base/`, cada fuente con su licencia y un `FUENTES.md` que dice de dónde sale y cómo se trató ([base/LEEME.md](base/LEEME.md) los resume).

## Documentación

- [docs/uso.md](docs/uso.md): instalar la app, conectar tus datos y manejarla.
- [docs/arquitectura.md](docs/arquitectura.md): cómo está organizada la app.
- [docs/desarrollo.md](docs/desarrollo.md): cómo probarla en local y convenciones del código.
- [docs/actualizaciones.md](docs/actualizaciones.md): cómo traer los cambios que prepara Claude.
- [CHANGELOG.md](CHANGELOG.md): qué cambia en cada versión.
- El esquema de los datos está en el repositorio de datos, en `docs/esquema.md`.
