# Desarrollo

## Probar la app en local

La app tiene que servirse por HTTP: abierta con doble clic, el navegador no le deja leer otros archivos. Desde la carpeta del repositorio:

    python3 -m http.server 8000

y abre http://localhost:8000 en el navegador. (En Windows, `python` en lugar de `python3`.) Sin repositorio conectado, la app muestra los datos de `ejemplo/`.

### Con tus datos, sin GitHub

Sirve la carpeta que contiene los dos repositorios y abre la app con `?datos=` apuntando al de datos:

    cd ..                      # la carpeta con mapa-historico y mapa-historico-datos
    python3 -m http.server 8000

http://localhost:8000/mapa-historico/?datos=../mapa-historico-datos/

En este modo la app lee los archivos tal cual están en la carpeta, sin token ni copia local: sirve para ver un cambio antes de hacer commit.

### La sincronización, sin GitHub

`herramientas/servidor_prueba_github.py` imita la parte de la API de GitHub que usa la app, sirviendo un repositorio git local:

    python3 herramientas/servidor_prueba_github.py ../mapa-historico-datos --puerto 8766 --token prueba

Abre la app con `?api=http://localhost:8766` y conecta en los ajustes el repositorio `prueba/datos` con el token `prueba`. Cada commit en el repositorio local es una actualización.

### El service worker

Los archivos de la lista `ESENCIALES` de `sw.js` se sirven desde la caché, así que un cambio en ellos no se ve al recargar. Mientras desarrollas, en las herramientas del navegador (F12 → Application → Service workers) marca *Update on reload*. Al publicar una versión, sube `VERSION` en `sw.js` y en `js/app.js`, y añade a `ESENCIALES` cualquier archivo nuevo que la app necesite para arrancar.

## Convenciones del código

- JavaScript moderno (módulos ES) sin paso de compilación.
- Nombres de variables y funciones en inglés o en español, pero coherentes dentro de cada módulo; comentarios y documentación en español. Los campos de datos conservan los nombres del esquema (`inicio`, `gestacion`…).
- Cada archivo empieza con un comentario que dice para qué sirve. Dentro se comenta el porqué de lo que no es evidente, no lo que ya dice el propio código.
- Las bibliotecas externas se guardan en `vendor/` con su licencia, para que la app funcione sin conexión y sin depender de servidores de terceros.
- Ningún texto visible ni parámetro va en el código: los textos salen de `config/interfaz.csv` y los parámetros de `config/ajustes.csv` (los de la app, combinados con los del repositorio de datos). Un texto nuevo se añade en `config/interfaz.csv` en los tres idiomas.
- Todo texto que venga de los datos se escapa o pasa por DOMPurify antes de entrar en el HTML.

## Herramientas

| Script | Para qué |
| --- | --- |
| `herramientas/importar_natural_earth.py` | Descarga Natural Earth y genera `base/fisica/` (costas, tierra, mar, ríos y lagos) |
| `herramientas/ohm_extraer.sh` | Recorta un planet de OpenHistoricalMap ya descargado (de https://planet.openhistoricalmap.org, ~1,2 GB) a lo que usa la app: las fronteras de los niveles 1 a 4, las cronologías y los lugares (unos 120 MB). Necesita [osmium-tool](https://osmcode.org/osmium-tool/) |
| `herramientas/importar_ohm.py` | Con esos recortes, genera las fronteras desde 1800 (`base/fronteras/ohm.topojson` y `ohm-indice.json`): las versiones de los estados (nivel 2, y de los niveles 3 y 4 las que no caen dentro de uno de nivel 2), sus líneas simplificadas a ~500 m y compartidas, colores, nombres y qué líneas son costa. Deja en `tmp/ohm-formas.pkl` las formas para el siguiente script. Necesita pyosmium y shapely (`pip install osmium shapely`); tarda unos minutos y usa ~2 GB de memoria |
| `herramientas/importar_fronteras.py` | Descarga historical-basemaps (o usa una copia con `--fuente`) y genera el resto de `base/fronteras/`: limpia y traduce los nombres, da una id a cada forma, rellena las franjas de costa sin estado, junta los mapas anteriores a 1800 en un TopoJSON, calcula los rellenos de lo que OpenHistoricalMap no cubre desde 1800 y elige colores y puntos para los nombres. Se ejecuta después de `importar_ohm.py` (y, si cambian los colores, `importar_ohm.py` otra vez, para que los estados conserven su color en 1800). Necesita shapely y Node: usa [mapshaper](https://github.com/mbloch/mapshaper) con `npx` (o instalado con `npm install mapshaper`, ejecutando el script desde esa carpeta). Tarda unos 25 minutos; `--reusar` se salta el relleno de costas y mapshaper si ya se hicieron (para probar cambios en los rellenos) |
| `herramientas/fronteras_comun.py` | Lo que comparten los dos importadores de fronteras: la rejilla para comparar coberturas, los colores, la costa y el punto para el nombre |
| `herramientas/fronteras_nombres.csv` | Nombres de los estados de historical-basemaps en español y alemán (columnas `en`, `es`, `de`); los que no están se quedan en inglés, como vienen |
| `herramientas/referencias_skill.py` | Genera las listas de la capa base que usa el skill de Claude (`rios_lagos.csv`, `rios.geojson` y `fronteras.csv`): `python3 herramientas/referencias_skill.py ../mapa-historico-datos/skill/referencias`. Hay que repetirlo después de cada importación |
| `herramientas/rios_nombres.csv` | Nombres de los ríos en los tres idiomas, por el nombre que les da Natural Earth |
| `herramientas/lagos_nombres.csv` | Nombres completos de los lagos principales en los tres idiomas y, en los embalses y lagos modernos, desde cuándo existen |
| `herramientas/servidor_prueba_github.py` | API de GitHub de mentira para probar la sincronización |

El validador de datos y el script que aplica los paquetes no están aquí sino en el repositorio de datos (`herramientas/validar.py` y `herramientas/aplicar_paquete.py`), junto a los datos que comprueban. `js/paquete.js` sigue sus mismas reglas para la vista previa: si cambian allí, hay que cambiarlo aquí.

Los iconos de la app (`iconos/*.png`) salen de `iconos/icono.svg`, por ejemplo con `rsvg-convert -w 512 -h 512 iconos/icono.svg -o iconos/icono-512.png`; el de `maskable` es el mismo dibujo con el fondo hasta los bordes.

## Documentación

- Cada versión anota sus cambios en [CHANGELOG.md](../CHANGELOG.md).
- [arquitectura.md](arquitectura.md) se actualiza cuando cambia la estructura de la app.
- El formato de los datos está en `docs/esquema.md` del repositorio de datos; un cambio en él se refleja también en `ejemplo/`, en `config/`, en el validador y en el skill de Claude (que lleva una copia del esquema y de las herramientas), y sube `esquema.version`.
