# Mapa histórico

Mapa interactivo del mundo con un deslizador de tiempo. Al moverlo aparecen y desaparecen los eventos, desarrollos y personas que vas añadiendo, sobre una capa base (costas, ríos, fronteras y nombres) que también cambia con las épocas.

Es una aplicación web instalable (PWA) que funciona en Windows, Linux y Android, también sin conexión. Este repositorio solo tiene el código; los datos están en el repositorio privado `mapa-historico-datos`.

## Estado

Versión 0.1: estructura y documentación. El código de la app llega en las próximas versiones.

## Cómo funciona

- La app es un conjunto de archivos estáticos (HTML, CSS y JavaScript) publicados con GitHub Pages.
- Al arrancar, lee los datos del repositorio privado con un token de solo lectura, descarga solo lo que cambió y guarda una copia para usarla sin conexión.
- Todo lo que se ve (textos, categorías, iconos, idiomas y ajustes) sale de los datos: el código no lleva contenido.

## Documentación

- [docs/arquitectura.md](docs/arquitectura.md): cómo está organizada la app.
- [docs/desarrollo.md](docs/desarrollo.md): cómo probarla en local y convenciones del código.
- [docs/actualizaciones.md](docs/actualizaciones.md): cómo traer los cambios que prepara Claude.
- [CHANGELOG.md](CHANGELOG.md): qué cambia en cada versión.
- El esquema de los datos está en el repositorio de datos, en `docs/esquema.md`.
