# Mapa histórico

Mapa interactivo del mundo con un deslizador de tiempo. Al moverlo aparecen y desaparecen los eventos, desarrollos y personas que vas añadiendo, sobre una capa base (costas, ríos, fronteras y nombres) que también cambia con las épocas.

Es una aplicación web instalable (PWA) que funciona en Windows, Linux y Android, también sin conexión. Este repositorio solo tiene el código; los datos están en el repositorio privado `mapa-historico-datos`.

## Estado

Versión 0.4. Mapa con globo y geografía física, fronteras históricas del 123000 a. C. a 2012 (colores suaves o solo líneas, corregibles desde los datos), ríos y lagos con nombre, deslizador de tiempo, símbolos que aparecen y se desvanecen (sucesos, desarrollos, personas y épocas), manchas difusas, rutas que avanzan con el tiempo, paneles con fases y páginas, imágenes, notas, esquemas, enlaces del texto a las formas del mapa y calendarios de la época, nombres de lugares que cambian con las épocas, tres idiomas, sincronización con el repositorio de datos, uso sin conexión y vista previa de los paquetes que prepara Claude. Mientras no haya datos conectados, muestra unos datos de ejemplo.

Próximamente: modo físico (tipo de terreno y relieve, nivel del mar y hielo en la prehistoria), y buscar y filtrar.

## Cómo funciona

- La app es un conjunto de archivos estáticos (HTML, CSS y JavaScript) publicados con GitHub Pages.
- Al arrancar, lee los datos del repositorio privado con un token de solo lectura, descarga solo lo que cambió y guarda una copia para usarla sin conexión.
- Todo lo que se ve (textos, categorías, iconos, idiomas y ajustes) sale de archivos de datos y configuración: el código no lleva contenido.
- La capa base (geografía física de Natural Earth y fronteras de historical-basemaps) va con la app, en `base/`; las fronteras, con su propia licencia (GPL-3.0).

## Documentación

- [docs/uso.md](docs/uso.md): instalar la app, conectar tus datos y manejarla.
- [docs/arquitectura.md](docs/arquitectura.md): cómo está organizada la app.
- [docs/desarrollo.md](docs/desarrollo.md): cómo probarla en local y convenciones del código.
- [docs/actualizaciones.md](docs/actualizaciones.md): cómo traer los cambios que prepara Claude.
- [CHANGELOG.md](CHANGELOG.md): qué cambia en cada versión.
- El esquema de los datos está en el repositorio de datos, en `docs/esquema.md`.
