# Desarrollo

## Probar la app en local

La app tiene que servirse por HTTP: abierta con doble clic, el navegador no le deja leer otros archivos. Desde la carpeta del repositorio:

    python3 -m http.server 8000

y abre http://localhost:8000 en el navegador. (En Windows, `python` en lugar de `python3`.) Para trabajar sin GitHub, la app podrá leer una copia local del repositorio de datos; cómo hacerlo se explicará aquí cuando exista el código.

## Convenciones del código

- JavaScript moderno (módulos ES) sin paso de compilación.
- Nombres de variables y funciones en inglés; comentarios y documentación en español. Los campos de datos conservan los nombres del esquema (`inicio`, `gestacion`…).
- Cada archivo empieza con un comentario que dice para qué sirve. Dentro se comenta el porqué de lo que no es evidente, no lo que ya dice el propio código.
- Las bibliotecas externas se guardan en `vendor/` con su licencia, para que la app funcione sin conexión y sin depender de servidores de terceros.
- Ningún texto visible, color ni parámetro va en el código: todo sale de `config/` en el repositorio de datos.

## Documentación

- Cada versión anota sus cambios en [CHANGELOG.md](../CHANGELOG.md).
- [arquitectura.md](arquitectura.md) se actualiza cuando cambia la estructura de la app.
