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

Para los elementos a mano, el servidor acepta también subidas (`PUT /contents/…`, cada una un commit) y lecturas de un archivo (`GET /contents/…`). Con `--aplicar ../mapa-historico-datos/herramientas/aplicar_paquete.py`, después de cada subida a `paquetes/entrada/` hace lo que haría la GitHub Action (aplicar los paquetes y hacer el commit), a los `--retraso` segundos (2 por defecto); con `--token-lectura OTRO`, ese token puede leer pero no escribir, como uno de solo lectura. El repositorio local tiene que estar en el esquema de la app (5 desde la 0.11).

### El service worker

Los archivos de la lista `ESENCIALES` de `sw.js` se sirven desde la caché, así que un cambio en ellos no se ve al recargar. Mientras desarrollas, en las herramientas del navegador (F12 → Application → Service workers) marca *Update on reload*. Al publicar una versión, sube `VERSION` en `sw.js` y en `js/app.js`, y añade a `ESENCIALES` cualquier archivo nuevo que la app necesite para arrancar.

## Convenciones del código

- JavaScript moderno (módulos ES) sin paso de compilación.
- Nombres de variables y funciones en inglés o en español, pero coherentes dentro de cada módulo; comentarios y documentación en español. Los campos de datos conservan los nombres del esquema (`inicio`, `gestacion`…).
- Cada archivo empieza con un comentario que dice para qué sirve. Dentro se comenta el porqué de lo que no es evidente, no lo que ya dice el propio código.
- Las bibliotecas externas se guardan en `vendor/` con su licencia, para que la app funcione sin conexión y sin depender de servidores de terceros.
- Ningún texto visible ni parámetro va en el código: los textos salen de `config/interfaz.csv` y los parámetros de `config/ajustes.csv` (los de la app, combinados con los del repositorio de datos). Un texto nuevo se añade en `config/interfaz.csv` en los tres idiomas.
- Todo texto que venga de los datos se escapa o pasa por DOMPurify antes de entrar en el HTML.
- Los archivos de datos que se descargan llevan una extensión que GitHub Pages conoce y comprime (`.json`, `.geojson`, `.csv`): por eso las topologías se llaman `*.topo.json` y no `*.topojson`, que se mandaría sin comprimir (unas tres veces más). Lo que ya va comprimido (`biomas.bin.gz`) se descomprime en la app.

## Herramientas

| Script | Para qué |
| --- | --- |
| `herramientas/importar_natural_earth.py` | Descarga Natural Earth y genera `base/fisica/` (costas, tierra, mar, ríos y lagos) |
| `herramientas/ohm_extraer.sh` | Recorta un planet de OpenHistoricalMap ya descargado (de https://planet.openhistoricalmap.org, ~1,2 GB) a lo que usa la app: las fronteras de los niveles 1 a 4, las cronologías y los lugares (unos 120 MB). Necesita [osmium-tool](https://osmcode.org/osmium-tool/) |
| `herramientas/importar_ohm.py` | Con esos recortes, genera las fronteras desde 1800 (`base/fronteras/ohm.topo.json` y `ohm-indice.json`): las versiones de los estados (nivel 2, y de los niveles 3 y 4 las que no caen dentro de uno de nivel 2), sus líneas simplificadas a ~500 m y compartidas, colores, nombres y qué líneas son costa. Deja en `tmp/ohm-formas.pkl` las formas para `importar_fronteras.py`. Necesita pyosmium y shapely (`pip install osmium shapely`); tarda unos minutos y usa ~2 GB de memoria |
| `herramientas/importar_cliopatria.py` | Clona [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) (o usa una copia con `--fuente`) y genera las fronteras del 3400 a. C. a 1800 (`base/fronteras/clio.topo.json` y `clio-indice.json`): las filas de cada entidad con sus años, en una topología simplificada a ~500 m con mapshaper, sus nombres en tres idiomas (`herramientas/cliopatria_nombres.csv`), colores (los miembros de una agrupación que es un mismo estado, con el suyo), los nombres de las agrupaciones (con una id `clio-grupo-…`) y qué líneas son costa, caen dentro de otra entidad o tienen otra al lado (mirado cada 10 km; las líneas se parten donde cambia). Deja en `tmp/clio-formas.pkl` las formas para `importar_fronteras.py`. Corrige los años claramente falsos de algunas filas con `herramientas/cliopatria_correcciones.csv`; para cambiar solo eso, `--solo-correcciones` reescribe los años de esas filas en los archivos ya importados, sin tocar nada más (una importación completa puede cambiar los colores de miles de filas, porque el reparto de colores depende del orden en que llegan). Tarda unos 6 minutos |
| `herramientas/cliopatria_correcciones.csv` | Años corregidos de filas de Cliopatria (`id`, `desde`, `hasta` en años históricos, negativos antes de Cristo; vacío: no cambia), con el motivo y la fuente, que van a `base/fronteras/FUENTES-CLIOPATRIA.md`. Los colores se siguen eligiendo con los años originales |
| `herramientas/cliopatria_nombres.csv` | Nombres de las entidades de Cliopatria en español y alemán (traducción propia; columnas `en`, `es`, `de`) |
| `herramientas/importar_fronteras.py` | Descarga historical-basemaps (o usa una copia con `--fuente`) y genera el resto de `base/fronteras/`: limpia y traduce los nombres, da una id a cada forma, rellena las franjas de costa sin estado, cierra las rendijas entre vecinos (solapes al menor, huecos de menos de ~30 km repartidos, vértices de las uniones en T), junta los mapas anteriores al 3400 a. C. en un TopoJSON, calcula los rellenos de lo que Cliopatria (hasta 1800) y OpenHistoricalMap (desde entonces) no cubren (sin lo que es el mismo estado que uno de la fuente principal a su lado, según `herramientas/rellenos_mismo_estado.csv`) y elige colores y puntos para los nombres. Los colores parten de los de la última importación (los de `base/fronteras/`), para que un estado no cambie de color al volver a importar; `--colores-nuevos` los elige de cero. Aplica las correcciones de `herramientas/fronteras_correcciones.csv` y el poblamiento de `herramientas/fronteras_poblamiento.csv` y, en los mapas de antes del 5300 a. C., extiende cada entidad por la tierra que entonces estaba al aire (`tierra_emergida.py`, con las costas de `base/costas/`). Se ejecuta después de `importar_ohm.py`, `importar_cliopatria.py` e `importar_costas.py` (y, si cambian los colores, los dos primeros otra vez, para que los estados conserven su color). Necesita shapely, numpy, scipy, scikit-image y OpenCV (`pip install shapely numpy scipy scikit-image opencv-python-headless`) y Node: usa [mapshaper](https://github.com/mbloch/mapshaper) con `npx`. Tarda unos 25 minutos; `--reusar` se salta el tratamiento de los mapas y mapshaper si ya se hicieron (para probar cambios en los rellenos) |
| `herramientas/rellenos_mismo_estado.csv` | Las parejas de un estado de historical-basemaps y uno de la fuente principal que son el mismo estado con otra extensión, revisadas a mano (`historical_basemaps`, `principal`, `fuente`: `cliopatria` u `ohm`, `accion`, `motivo`). `quitar`: lo que del relleno toca a ese estado (a menos de 0,05°) no se dibuja; `unir`: se queda, con el nombre y el color del estado principal; `no`: son estados distintos y no se toca. `importar_fronteras.py` cuenta lo que quita cada pareja y lo escribe en `base/fronteras/FUENTES.md`. Al actualizar las fuentes conviene buscar parejas nuevas (a mano: rellenos que tocan a un estado de la fuente principal con el mismo nombre, o uno parecido) |
| `herramientas/fronteras_comun.py` | Lo que comparten los importadores de fronteras: la rejilla para comparar coberturas, los colores, la costa, el punto para el nombre y, para las fuentes con versiones fechadas, qué versiones coinciden y qué hay al otro lado de cada línea, cada 10 km (`clasificar_lineas`: costa, dentro de otro estado, líneas de otro estado al lado), partiéndolas donde cambia (`partir_topologia`) |
| `herramientas/fronteras_nombres.csv` | Nombres de los estados de historical-basemaps en español y alemán (columnas `en`, `es`, `de`); los que no están se quedan en inglés, como vienen |
| `herramientas/fronteras_correcciones.csv` | Correcciones a mano de historical-basemaps, solo donde el error es claro (anacronismos, erratas): por id de forma, otro nombre en inglés (`-`: no se usa) y fechas más cortas que las de su mapa (`desde`, `hasta`, años astronómicos), con el motivo, que va a `base/fronteras/FUENTES.md` |
| `herramientas/fronteras_poblamiento.csv` | Dónde y cuándo llega Homo sapiens en el mapa del 123000 a. C. de historical-basemaps (que se ve hasta el 10 000 a. C.): por zona, cajas (`oeste sur este norte`, para las partes de las formas sin nombre, por su punto interior; vale la primera fila que la contiene), ids de formas con nombre (los neandertales, Homo erectus: una copia es Homo sapiens desde la llegada) y el año de llegada (vacío: ya estaba; `-`: no llega antes del mapa siguiente), con el motivo. Va en `base/fronteras/FUENTES.md` |
| `herramientas/tierra_emergida.py` | La tierra que con las costas de la prehistoria estaba al aire y hoy es mar, como máscara de una rejilla de Mercator; reparte esa tierra entre las entidades de un mapa (cada lugar, a la forma del mapa más cercana de las que están unidas a él por la tierra de entonces; una isla de hoy que el mapa no dibuja se reparte con lo de alrededor) y tapa los huecos pequeños que quedan entre las entidades extendidas (donde se juntan tres, o en un estrecho) y junto al antimeridiano. Lo usan `importar_fronteras.py` e `importar_biomas.py` |
| `herramientas/extraer_biomas.py` | Saca la variable de biomas del archivo de Beyer, Krapp y Manica (`LateQuaternary_Environment.nc`, 1,34 GB, de [figshare](https://doi.org/10.6084/m9.figshare.12293345)) a `biomas-beyer2020.zip` (unos 3 MB). Se ejecuta donde esté ese archivo; necesita numpy y netCDF4 (o h5py) |
| `herramientas/importar_biomas.py` | Con ese zip, genera `base/biomas/` (los 72 mapas comprimidos, el índice con clases, grupos, colores y nombres, y `FUENTES.md`). Rellena las celdas de hielo y, con las costas de `base/costas/`, las de mar que entonces estaban al aire: si cambian las costas, hay que volver a ejecutarlo |
| `herramientas/extraer_hielo.py` | Reduce ICE-6G_C (los 48 archivos de la versión de 10′ de PMIP4, `I6_C.VM5a_10min.<edad>.nc`, unos 1,7 GB, en un .zip, una carpeta o sueltos) a `hielo-ice6g.zip` (unos 20 MB): por edad, el hielo, la tierra, la altura del hielo y cuánto más alto o más bajo estaba cada lugar respecto al mar de entonces (en celdas de 30′), y la topografía de hoy. Se ejecuta donde estén los archivos; lee NetCDF con netCDF4, h5py o scipy |
| `herramientas/importar_hielo.py` | Con ese zip y los biomas ya importados, genera `base/hielo/`: un polígono de bordes suaves por mapa (ICE-6G_C hasta hace 26 000 años; antes, el hielo de los biomas), lo común, lo que se va y lo que llega entre cada dos, el índice y `FUENTES.md`. Usa mapshaper |
| `herramientas/vectorizar.py` | De celdas a polígonos con bordes suaves (difuminar, ampliar con interpolación lineal, cortar por la mitad) y superficie en km²; lo usan `importar_hielo.py` e `importar_costas.py` |
| `herramientas/extraer_relieve.py` | Reduce ETOPO 2022 (60″, NetCDF o GeoTIFF) o GEBCO (el NetCDF mundial de 15″), en la versión «superficie del hielo», a `relieve-etopo2022.zip` o `relieve-gebco.zip`: la elevación en celdas de 2′ y la profundidad en celdas de 10′. Lee por franjas (1-2 GB de memoria) y comprueba que el archivo esté entero. Lo usan `importar_relieve.py` e `importar_costas.py` |
| `herramientas/importar_relieve.py` | Con ese zip, genera `base/relieve/`: teselas de alturas (Mercator, 512 píxeles, zooms 0 a 4, «terrarium» en WebP sin pérdida) para el relieve sombreado, su índice y `FUENTES.md`. Necesita Pillow con WebP. Tarda un minuto |
| `herramientas/importar_costas.py` | Con `hielo-ice6g.zip`, el zip del relieve y la curva del nivel del mar de Spratt y Lisiecki (`--nivel-mar`, el archivo de datos de NOAA tal cual), genera `base/costas/`: para cada época antes de hace unos 7000 años, el mar (con la costa en la curva de nivel del mar de entonces, interpolada entre las celdas, sin escalones) en piezas (tramos del mar de hoy y tramos nuevos), el índice y `FUENTES.md`. `--solo 21 10` hace solo esas edades (para probar). Tarda unos 20 minutos y usa ~3 GB de memoria |
| `herramientas/importar_aguas.py` | Con el zip del relieve (GEBCO), y con `base/fisica/`, `base/hielo/` y `base/costas/` ya hechos, genera `base/aguas/`: los lagos con los años en que se ven (no bajo el hielo ni el mar de la época, ni antes de existir; los de `lagos_fechas.csv` y `lagos_historicos.csv`), los ríos con sus tramos de la prehistoria por las plataformas (`cauces.c`) y las costas locales (`costas_locales.geojson`). Descarga los lagos históricos de Natural Earth (o `--historicos`). Necesita gcc. Tarda menos de un minuto |
| `herramientas/cauces.c` | Hacia dónde corre el agua en la rejilla de alturas («Priority-Flood + ε»); lo compila y lo usa `importar_aguas.py` para los ríos de la prehistoria |
| `herramientas/lagos_fechas.csv` | Años en que se ve un lago de Natural Earth, a mano (`id`, `desde`, `hasta`, `motivo`; varias filas por lago si se ve en varios tramos) |
| `herramientas/lagos_historicos.csv` | Lagos de otras épocas: de los lagos históricos de Natural Earth (`ne:NOMBRE`), por la curva de nivel de GEBCO de su nivel (`curva`, con `nivel`, la `region` donde buscar y una `semilla` dentro del lago) o dibujados a mano (`mano`, en `lagos_a_mano.geojson`), con sus nombres, sus años y el motivo |
| `herramientas/rios_a_mano.geojson` | Brazos de ríos de otras épocas, dibujados a mano por los yacimientos de su orilla (`id`, `rango`, nombres en tres idiomas, `desde`, `hasta`, motivo con las fuentes): los brazos canópico y pelusíaco del Nilo. `importar_aguas.py` los añade a `rios.geojson` con `a_mano` = 1 y, si cruzan una costa local de tierra en sus años, `sobre_costa_local` |
| `herramientas/costas_locales.geojson` | Las costas locales con fechas: por rasgo, `tipo` (`mar` o `tierra`), `desde`, `hasta`, el motivo (con las fuentes) y la forma: a mano, o el alcance dentro del que vale una curva de nivel de GEBCO unida a una `semilla` (`curva`), lo que está por debajo de una altura (`bajo`) o por encima (`sobre`); `con_lago` le junta un lago de Natural Earth |
| `herramientas/referencias_skill.py` | Genera las listas de la capa base que usa el skill de Claude (`rios_lagos.csv`, `rios.geojson` y `fronteras.csv`): `python3 herramientas/referencias_skill.py ../mapa-historico-datos/skill/referencias`. Hay que repetirlo después de cada importación |
| `herramientas/rios_nombres.csv` | Nombres de los ríos en los tres idiomas, por el nombre que les da Natural Earth |
| `herramientas/lagos_nombres.csv` | Nombres completos de los lagos principales en los tres idiomas y, en los embalses y lagos modernos, desde cuándo existen |
| `herramientas/servidor_prueba_github.py` | API de GitHub de mentira para probar la sincronización y las subidas de los elementos a mano y de las bajas (con una GitHub Action de mentira); `--token-lectura` da un token que solo puede leer |

El validador de datos y el script que aplica los paquetes no están aquí sino en el repositorio de datos (`herramientas/validar.py` y `herramientas/aplicar_paquete.py`), junto a los datos que comprueban. `js/paquete.js` sigue sus mismas reglas para la vista previa: si cambian allí, hay que cambiarlo aquí.

Los iconos de la app (`iconos/*.png`) salen de `iconos/icono.svg`, por ejemplo con `rsvg-convert -w 512 -h 512 iconos/icono.svg -o iconos/icono-512.png`; el de `maskable` es el mismo dibujo con el fondo hasta los bordes.

## Documentación

- Cada versión anota sus cambios en [CHANGELOG.md](../CHANGELOG.md).
- [arquitectura.md](arquitectura.md) se actualiza cuando cambia la estructura de la app.
- **De dónde salen los datos y cómo se tratan:** cada carpeta de `base/` tiene su `FUENTES.md` (fuente, versión, licencia y qué se le hizo al importarla), que escribe el propio script de importación, y [base/LEEME.md](../base/LEEME.md) los resume en una tabla. Una fuente nueva lleva el suyo desde el principio, y la atribución del mapa (el botón ⓘ) la cita.
- El formato de los datos está en `docs/esquema.md` del repositorio de datos; un cambio en él se refleja también en `ejemplo/`, en `config/`, en el validador y en el skill de Claude (que lleva una copia del esquema y de las herramientas), y sube `esquema.version`.
