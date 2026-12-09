# Mapa histórico

Mapa interactivo del mundo con un deslizador de tiempo. Al moverlo aparecen y desaparecen los eventos, desarrollos y personas que vas añadiendo, sobre una capa base (costas, ríos, fronteras y nombres) que también cambia con las épocas.

Es una aplicación web instalable (PWA) que funciona en Windows, Linux y Android, también sin conexión. Este repositorio solo tiene el código; los datos están en el repositorio privado `mapa-historico-datos`.

## Estado

Versión 0.2: primera versión que funciona. Mapa con globo y geografía física, deslizador de tiempo, símbolos que aparecen y se desvanecen, manchas difusas, rutas que avanzan con el tiempo, paneles con fases, notas, esquemas y calendarios de la época, nombres de lugares que cambian con las épocas, tres idiomas, sincronización con el repositorio de datos y uso sin conexión. Mientras no haya datos conectados, muestra unos datos de ejemplo.

Próximamente: los skills de Claude y el script que aplica los paquetes de actualización, fronteras históricas y costas de la prehistoria.

## Cómo funciona

- La app es un conjunto de archivos estáticos (HTML, CSS y JavaScript) publicados con GitHub Pages.
- Al arrancar, lee los datos del repositorio privado con un token de solo lectura, descarga solo lo que cambió y guarda una copia para usarla sin conexión.
- Todo lo que se ve (textos, categorías, iconos, idiomas y ajustes) sale de archivos de datos y configuración: el código no lleva contenido.

## Documentación

- [docs/uso.md](docs/uso.md): instalar la app, conectar tus datos y manejarla.
- [docs/arquitectura.md](docs/arquitectura.md): cómo está organizada la app.
- [docs/desarrollo.md](docs/desarrollo.md): cómo probarla en local y convenciones del código.
- [docs/actualizaciones.md](docs/actualizaciones.md): cómo traer los cambios que prepara Claude.
- [CHANGELOG.md](CHANGELOG.md): qué cambia en cada versión.
- El esquema de los datos está en el repositorio de datos, en `docs/esquema.md`.
