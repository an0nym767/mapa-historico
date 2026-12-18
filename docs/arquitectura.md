# Arquitectura

La app es una web estática sin servidor propio: todo el trabajo lo hace el navegador. Se instala como PWA, guarda los datos en el dispositivo y funciona sin conexión. No hay paso de compilación: los archivos del repositorio son exactamente los que ejecuta el navegador.

## Carpetas

| Carpeta o archivo | Contenido |
| --- | --- |
| `index.html` | La única página: mapa, barra superior, panel, deslizador, ajustes y pantalla de carga |
| `css/app.css` | Estilos |
| `js/` | Código, en módulos ES (tabla de abajo) |
| `sw.js` | Service worker: funcionamiento sin conexión y actualizaciones |
| `manifest.webmanifest`, `iconos/` | Lo que hace falta para instalarla como app |
| `config/` | Configuración por defecto (textos, categorías, iconos, calendarios, ajustes); la del repositorio de datos manda sobre ella |
| `base/` | Capa base importada: geografía física de Natural Earth, fronteras históricas de historical-basemaps, Cliopatria y OpenHistoricalMap, biomas de Beyer et al. (2020), el hielo de cada época según ICE-6G_C, el relieve de GEBCO, las costas de la prehistoria y los ríos, lagos y costas locales de cada época ([base/LEEME.md](../base/LEEME.md)) |
| `ejemplo/` | Datos de ejemplo con la estructura del repositorio de datos, para cuando no hay ninguno conectado |
| `vendor/` | Bibliotecas externas con su licencia ([vendor/LEEME.md](../vendor/LEEME.md)) |
| `herramientas/` | Scripts para preparar datos y para pruebas; la app no los usa |
| `.nojekyll` | Le dice a GitHub Pages que publique los archivos tal cual, sin procesarlos con Jekyll (que convertiría los `.md` de `ejemplo/` en páginas) |

## Módulos

| Archivo | Qué hace |
| --- | --- |
| `app.js` | Arranque y coordinación: elige la fuente de datos, carga todo, crea las piezas y las conecta; conexión con GitHub, sincronización, avisos y borrar un elemento |
| `datos.js` | Fuentes de datos (ejemplos por HTTP, carpeta local o copia de GitHub en el dispositivo); todas leen igual: `text(ruta)` y `blob(ruta)` |
| `github.js` | Cliente mínimo de la API de GitHub: sincronización incremental, y subir un archivo o leer uno (para los paquetes de los elementos a mano y sus informes) |
| `almacen.js` | Copia local en IndexedDB: archivos (ruta, huella, contenido) y metadatos (repositorio, último commit) |
| `csv.js` | Lector de CSV (RFC 4180) |
| `config.js` | Combina la configuración de la app y la de los datos; textos en el idioma elegido con sus respaldos |
| `fechas.js` | Fechas con precisión y ≈; años decimales; escritura en cada idioma; calendarios de la época |
| `tiempo.js` | Motor de tiempo: para un año, qué se ve y con qué opacidad (en la GPU, con expresiones de MapLibre) |
| `modelo.js` | Lee y comprueba las tablas de contenido y de capa base (también la geografía de detalle y qué formas del mapa político sustituye cada área), y prepara el GeoJSON del mapa |
| `fronteras.js` | Fronteras históricas: lee los TopoJSON de `base/fronteras/`, arma las fronteras del año (colores, líneas, puntos del desvanecido y nombres), aplica las correcciones propias y deja sin dibujar lo que sustituye un área mientras se ve |
| `fronteras-hilo.js`, `fronteras-cliente.js` | El hilo aparte (Web Worker) en el que `fronteras.js` arma las fronteras, y lo que habla con él desde el hilo principal |
| `ultimo.js` | «Manda lo último»: un trabajo de uno en uno, siempre con lo último que se ha pedido (fronteras, costas y biomas al mover el deslizador) |
| `manchas.js` | Manchas difusas: pinta cada área difusa desenfocada en una imagen y la pone en el mapa; la seleccionada, con un halo desenfocado |
| `paisaje.js` | Paisaje de fondo: los biomas de cada época como imágenes en el mapa, la leyenda y el bioma de un punto |
| `paisaje-celdas.js`, `paisaje-pintor.js` | Las cuentas para pintar un mapa de biomas (preparar las celdas, votar el color de cada píxel, desenfocar) y el hilo aparte (Web Worker) que lo pinta y hace el PNG |
| `precision.js` | Hace que el shader raster de MapLibre lea las imágenes (biomas, manchas) con precisión alta: en los móviles, con la media, se veían en bloques al acercarse |
| `hielo.js` | El hielo de cada época: lee `base/hielo/` y pone en el mapa el del año, fundiendo un mapa con el siguiente |
| `costas.js` | El mar y la costa de cada época antes de hace unos 7000 años: arma cada costa de `base/costas/` con el mar de hoy y la pone en el mapa |
| `iconos.js` | Dibuja los símbolos (forma según el tipo, color e icono según la categoría) |
| `mapa.js` | MapLibre GL JS: estilo construido en el código, capas (también las de la geografía de detalle), clics y avisos al pasar el ratón, el aviso de la geografía, el menú del botón derecho («Añadir un elemento aquí») y elegir un lugar para el editor |
| `escala.js` | La escala del mapa: una barra en cuatro tramos, medida en el centro del mapa |
| `deslizador.js` | La regla de tiempo: zoom, modo fino, modo directo, marcas y barras de contenido; recogerlo en una pastilla con la fecha (deslizando, tocando o con la T) |
| `paneles.js` | El panel de un elemento: fases y páginas, texto (con el aviso si está en otro idioma), notas, enlaces a elementos (los que no existen, como texto normal) y a formas, relaciones y fuentes, qué formas del mapa político sustituye, y al final «Exportar para Claude», «Borrar» (con tus datos conectados) y, en los elementos hechos a mano, «Cambiar» |
| `visor.js` | Imágenes y esquemas del panel a pantalla completa: zoom con la rueda, pellizcando o con doble toque, arrastrar, pasar de una a otra y cerrar con «atrás» |
| `markdown.js` | Markdown a HTML seguro, con notas, esquemas Mermaid, enlaces a elementos y a formas, e imágenes |
| `ajustes.js` | Diálogo de ajustes: idioma, estilo de las fronteras, paisaje de fondo, relieve, resolución, conexión con el repositorio de datos, elementos a mano, el índice para Claude y vista previa de paquetes |
| `a-mano.js` | Los elementos hechos a mano: el editor (un diálogo), las fechas como las escribe la gente, y los paquetes de alta, cambio y baja de un elemento de un solo idioma; el borrador, en `localStorage` |
| `exportar.js` | «Exportar para Claude»: un elemento con sus filas, textos, geometrías y relaciones en un .zip con un LEEME para Claude; «Exportar el índice»: la lista de todo lo de los datos, sin textos ni formas; compartir (en el móvil) o descargar |
| `zip.js` | Lector y escritor mínimos de .zip (sin bibliotecas: usa `DecompressionStream` y `CompressionStream` del navegador) |
| `paquete.js` | Vista previa de un paquete: lo aplica en memoria con las mismas reglas que `aplicar_paquete.py` del repositorio de datos y lo pone delante de la fuente de datos (`FuenteSuperpuesta`) |

## Arranque

1. Se registra el service worker y se pide al navegador que no borre los datos guardados.
2. Se elige la fuente de datos: `?datos=RUTA` en la dirección (carpeta local, para desarrollo), la copia de GitHub si hay conexión guardada, o los ejemplos. Con GitHub y sin copia todavía, se descarga antes de seguir; con copia, se abre con ella y se sincroniza después, en segundo plano.
3. Se carga la configuración, el modelo y los símbolos, y se crean el mapa, el panel, el deslizador y los ajustes.
4. Si la sincronización trae cambios, `recargarDatos()` los aplica sin reiniciar la app: mapa, deslizador y panel abierto.

**Vista previa de un paquete.** `abrirPaquete()` lee el .zip, aplica sus filas (alta, cambio, baja, con las bajas en cascada) sobre las tablas de la fuente actual y devuelve una `FuenteSuperpuesta`: para cada ruta, el archivo del paquete si lo trae, nada si el paquete lo borra, y si no, el de la fuente de siempre. La app la usa como fuente de datos y recarga; al salir, vuelve a la fuente real. Durante la vista previa, una sincronización actualiza la fuente real pero no recarga.

**Elementos a mano.** El editor (`a-mano.js`) escribe el elemento en el idioma de la app y arma un paquete de alta, cambio o baja con las mismas tablas que los de Claude (el esquema 5 admite elementos de un solo idioma). Ver en el mapa usa la vista previa de siempre, recordando el borrador para volver al editor (antes de volver, se sale de la vista previa: si no, el elemento ya «existiría»). Al guardar, `zip.js` hace el .zip y `github.js` lo sube a `paquetes/entrada/AAAA-MM-DD_<id>_<hora>.zip` con la API de contenidos (`PUT /contents/…`, un commit, como «Upload files» en github.com). La lista de subidos se guarda en `localStorage`; cada 20 segundos, mientras haya alguno (y como mucho 20 minutos), la app pide su informe en `paquetes/aplicados/` o `paquetes/rechazados/` (`GET /contents/…`): si se aplicó, sincroniza; si se rechazó, avisa con el motivo y el borrador. Con un token que no puede escribir, GitHub contesta 403 (o 404) y el editor ofrece descargar el paquete.

**Borrar.** «Borrar», en el panel de cualquier elemento (con tus datos de GitHub y fuera de la vista previa), arma con `paqueteBaja()` de `a-mano.js` un paquete con la baja del elemento, que en `aplicar_paquete.py` se lleva todo lo suyo (paneles, textos, geometrías, imágenes, relaciones y notas), y lo sube como los de los elementos a mano, con su aviso al aplicarse. Antes pregunta con `confirm()` (cuántos paneles, formas y relaciones se van); si ya hay una baja de ese elemento esperando a la Action, no sube otra (se rechazaría: el elemento ya no existiría). Los enlaces `elemento:` que quedan en otros textos no impiden aplicarla: el validador los da como aviso y `markdown.js` los escribe como texto normal (clase `enlace-roto`).

**El índice para Claude.** `exportarIndice()` escribe en un .zip las tablas del modelo con las columnas que sirven para referirse a algo (ids, títulos, fechas, lugares, de qué elemento es cada forma, `sustituye`…), sin textos ni coordenadas (de la geografía, un punto y la caja), con `indice.csv` (que lo identifica y dice el esquema) y un LEEME para Claude. El skill lo lee para enlazar, no duplicar y comprobar las bajas y los cambios contra lo que existe (`scripts/paquete.py comprobar … --datos indice.zip`).

## Sincronización

1. La app pide a la API de GitHub el último commit de la rama `main` del repositorio de datos. Si es el mismo que la última vez, termina: una sola petición.
2. Si cambió, pide el árbol completo de archivos, donde cada archivo trae su huella (sha), que cambia si y solo si cambia su contenido.
3. Descarga solo los archivos de `config/`, `contenido/` y `base/` con una huella nueva (seis a la vez) y borra de la copia los que ya no están.
4. Anota el commit al final: si la descarga se corta, la próxima vez se retoma.

El token (de grano fino, solo lectura, solo el repositorio de datos; en un dispositivo, si se quiere subir desde él, de lectura y escritura) se guarda en el `localStorage` de cada navegador y solo se envía a `api.github.com`. Una petición sin cambios cuesta una consulta de las 5000 por hora que da GitHub.

## Tiempo

Las fechas se convierten en años decimales astronómicos (el año 1 a. C. es el 0, el 2 a. C. el −1…), donde `1618.5` es mediados de 1618. Cada elemento tiene cuatro momentos:

    vDesde ──gestación──▶ nInicio ═══núcleo═══ nFin ──repercusión──▶ vHasta

El año del deslizador y un margen (8 píxeles de la regla, para que los sucesos breves se vean al mirar siglos) se guardan en el estado global del mapa. Los filtros y opacidades de las capas leen ese estado, así que mover el deslizador no reconstruye los datos: solo cambia dos números y la GPU vuelve a dibujar. Las rutas con tiempos son la excepción: su tramo recorrido se recalcula en cada movimiento, solo para los elementos visibles.

Las áreas de un mismo elemento con fechas propias se suceden con un fundido de una quinta parte de su duración (10 años como mucho). Los nombres de lugares cambian sin fundido.

## Mapa

El estilo de MapLibre se construye en `mapa.js`, sin servidores de mapas. Las capas, de abajo arriba:

1. el fondo (del color del mar; con las costas de la prehistoria, del de la tierra) y la tierra;
2. los biomas, si están encendidos (imágenes);
3. las fronteras: colores de los estados, el desvanecido de sus bordes contra tierra sin estado (un mapa de calor) y las líneas (difuminadas las aproximadas);
4. las áreas de tierra de los elementos (las difusas, como imágenes desenfocadas);
5. el relieve sombreado (capa `hillshade`), si está encendido;
6. los lagos y los ríos de cada época (`base/aguas/`), cada uno en sus años;
7. el mar otra vez (`base/fisica/oceano.geojson` o el de la época), que tapa por la costa los colores de las fronteras, los biomas, el relieve, las áreas de tierra, los ríos y los lagos: así no hace falta recortarlos de verdad, que multiplicaría el tamaño de las fronteras (y un río de hoy no cruza el golfo que había donde ahora está su delta);
8. la costa (la de hoy o la de la época) y, encima, las costas locales de cada año (`base/aguas/costas.geojson`): su mar, que tapa también lo de debajo y la costa de hoy que queda dentro, su tierra (con los ríos de otras épocas que la cruzan, como el brazo canópico) y su costa; encima, la geografía de detalle de los datos; después, la retícula;
9. el hielo y su borde;
10. las áreas que son también de mar (`mar` = `si`), las líneas y las rutas;
11. los nombres: ríos y lagos, geografía de detalle, estados, áreas y líneas, lugares; y los símbolos de los elementos.

Cuando dos nombres chocan, MapLibre coloca primero los de las capas de arriba: los del contenido ganan a los de los estados, y estos a los de ríos y lagos. Los símbolos se dibujan en un canvas (`iconos.js`) a partir del color y el icono SVG de cada categoría.

**Fronteras** (`fronteras.js`). Vienen de tres fuentes, cada una en un TopoJSON en el que cada línea se guarda una vez aunque la usen muchas formas:

- `fronteras.topo.json`: los mapas de historical-basemaps anteriores al 3400 a. C.; cada uno se ve hasta el siguiente (el último, hasta el primer año de Cliopatria), salvo las formas con fechas propias (`d`, `h`: las corregidas y, en el mapa del 123000 a. C., Homo sapiens llegando a cada región, con las mismas líneas que la forma sin nombre o de los neandertales que había antes). `indice.json` trae sus años, los nombres en tres idiomas, un punto por estado y mapa para su nombre y qué líneas son costa.
- `clio.topo.json`: las entidades de Cliopatria del 3400 a. C. a 1800, cada fila con su intervalo de años (`d` y `h`). `clio-indice.json` trae lo mismo que el de OpenHistoricalMap y, además, los nombres de las agrupaciones (el Sacro Imperio, las taifas…), que no tienen forma propia porque las cubren sus miembros, con su id (`clio-grupo-…`, para las correcciones), y qué filas no escriben su nombre porque es el de su agrupación.
- `ohm.topo.json`: los estados de OpenHistoricalMap desde 1800, cada versión con su fecha de inicio y de fin (`d` y `h`, años decimales). `ohm-indice.json` trae los nombres, un punto por versión (y otro mientras tiene otro estado dentro), qué líneas son costa, qué líneas caen dentro de otro estado (`dentro`: línea → piezas) y qué líneas de otros estados van a su lado, a menos de 25 km (`paralelos`: línea → líneas).
- `rellenos.topo.json`: desde el 3400 a. C., año a año, las partes de los estados de historical-basemaps que la fuente principal (Cliopatria hasta 1800, OpenHistoricalMap después) no cubre; en `indice.json`, qué líneas suyas van por una de la fuente principal y por cuáles (costuras: `costuraClio`, `costuraOhm`) y, para cada línea de Cliopatria y de OpenHistoricalMap, junto a qué rellenos va (`juntoClio`, `juntoOhm`).

En las fuentes principales, `costaPosible` (un bitset, como `costa`) marca las líneas que van junto a la costa pero tienen al lado líneas de otros estados (casi siempre, la costa de otra entidad de otros años): son costa salvo si en el año que se ve está ese estado.

Las listas de líneas (`paralelos`, `costura…`) abrevian las tiradas de números seguidos (`[5, -3]` es `[5, 6, 7, 8]`; ver `expandir()`). Los importadores parten cada línea donde cambia lo que hay al otro lado, mirándolo cada 10 km (`clasificar_lineas` en `herramientas/fronteras_comun.py`), y los bordes de los rellenos donde empiezan y acaban de ir por una línea principal: así la app decide tramo a tramo.

Cliopatria y OpenHistoricalMap son las fuentes «principales» y `fronteras.js` las trata igual (`PRINCIPALES`).

Los preparan `herramientas/importar_ohm.py` y `herramientas/importar_fronteras.py` (ver [desarrollo](desarrollo.md)). Al arrancar, las coordenadas pasan a un `Float32Array`, que ocupa mucha menos memoria que los arrays del JSON, y todas las formas («piezas») de las cuatro fuentes quedan en una lista con su intervalo `[desde, hasta)`. Los años en los que empieza o acaba alguna parten el tiempo en épocas (`epoca(t)`); para el año del deslizador, `mapa(t)` arma su época y guarda las seis últimas:

- las formas con nombre, con su color, de mayor a menor: en las fuentes principales un estado puede caer dentro de otro (los Estados Confederados dentro de los Estados Unidos, una ocupación, una reclamación), y así el menor queda encima. Los colores son opacos (la paleta mezclada con el color de la tierra): se ven igual que semitransparentes, pero una forma encima de otra la tapa en vez de oscurecerla;
- las fronteras: los arcos que separan estados distintos, juntados en líneas largas para que las difuminadas no se vean punteadas. En las fuentes principales, un arco que cae dentro de otro estado es la frontera entre los dos si el suyo es el menor, o no se ve (lo tapa el menor). Un arco con líneas de otros estados al lado (cada vecino dibujó la suya) es frontera, y basta una de las dos: los arcos así se deciden al final, de mayor a menor estado, y uno se dibuja salvo si las líneas de los estados mayores que van a su lado se han dibujado todas (si una no, porque es costa o la tapa otro estado, el contorno quedaría abierto). Un arco de una fuente principal pegado a un relleno es frontera con él. Las costuras de los rellenos se deciden después de todo lo demás: sobran si todas las líneas principales por las que van se ven y se dibujan; si no, las dibuja el relleno;
- los bordes contra tierra sin estado: arcos con un solo estado que no son costa ni frontera con nada. En el mapa político, el color se desvanece hacia ellos en unos 50 km: encima de los colores va un mapa de calor (capa `heatmap`) del color de la tierra, con un punto cada 5 km a lo largo de esos bordes y 20 km más allá de sus extremos (`puntosDeFrente`, un `MultiPoint` en la misma fuente que las líneas). Cada punto es una campana de Gauss de 19 km, y juntas dan una franja lisa, opaca en el borde. Antes era una línea muy ancha y desenfocada: de cerca medía cientos de píxeles, más que sus propios tramos, y en las curvas sus uniones se plegaban y dejaban cuñas del color del estado al otro lado. Desde el zoom 10, el radio de las campanas deja de crecer (cada punto pintaría millones de píxeles) y la franja se estrecha. En el mapa de líneas, esos bordes son una línea discontinua;
- los nombres: en historical-basemaps, uno por estado y mapa (y otro en cada parte muy grande y separada: Homo sapiens en cada continente; si el mapa tiene formas con fechas propias, cada nombre lleva los años en que vale, `[lon, lat, n, z, tam, desde, hasta]`); en las fuentes principales, uno por versión (en OpenHistoricalMap, en la parte donde está su capital) y uno por agrupación de Cliopatria; en los rellenos, uno por pieza, salvo si la fuente principal tiene a la vez un estado que se llama igual.

Debajo de los colores, el contorno de cada estado se dibuja otra vez, ancho (unos 8 km a cada lado) y de su color (capa `fronteras-rendija`): donde dos vecinos no comparten su frontera y queda una rendija de pocos km, se rellena con el color de un estado en vez de verse blanca. En historical-basemaps las rendijas se cierran ya al importar (ver [desarrollo](desarrollo.md)). Las costas de Cliopatria son toscas y a menudo se quedan unos km tierra adentro: sus bordes de una sola entidad cerca de la costa se marcan como costa al importar, y la app los dibuja como una línea ancha (unos 20 km a cada lado) del color de la entidad (capa `fronteras-costa`), que el mar recorta por fuera; así el color llega hasta la costa del mapa.

**Áreas que sustituyen al mapa político.** Un área de un elemento con `sustituye` (ids de formas, o prefijos con `*`) deja sin dibujar esas formas mientras el área se ve entera: del inicio al fin del núcleo de su elemento, dentro de los años de la propia área (`sustitucionesDe` en `modelo.js`). `fronteras.js` añade esos años a los cortes de las épocas, así que cada época tiene sus formas sustituidas o no; las sustituidas no se pintan ni tapan nada, y sus vecinos se desvanecen hacia ese hueco como hacia tierra sin estado. Las correcciones propias se parten igual (`restarIntervalos`). Un patrón que no es ninguna forma se avisa en ⚙ → *Avisos de los datos*.

Los colores los eligen los importadores: los mismos para un estado en todas sus épocas, los de su imperio para las colonias, y distintos (y no parecidos) de los de sus vecinos en lo posible. Las correcciones de `base/propio/fronteras.geojson` ocultan formas de la capa base (sustituidas u ocultas; una id de OpenHistoricalMap o de un relleno puede ser varias piezas), renombran u ocultan el nombre de una agrupación de Cliopatria y añaden sus formas en una fuente aparte, que filtra por fechas con el estado global `anio`; su nombre va en un punto calculado como el de las formas importadas. El ajuste *Fronteras* cambia la visibilidad y el estilo de estas capas (`setEstiloFronteras`).

**Paisaje** (`paisaje.js`). Con el ajuste *Paisaje* en «Biomas», debajo de las fronteras van los biomas de Beyer, Krapp y Manica (2020): `base/biomas/biomas.bin.gz` (unos 1 MB, que solo se descarga al encenderlo) tiene 72 mapas de celdas de 0,5° con el código de BIOME4 de cada una, e `indice.json` sus años, sus clases y los 11 grupos del mapa con su color y sus nombres. Cada mapa se pinta en Mercator, 2880 píxeles de ancho, en un hilo aparte (`paisaje-pintor.js`; si el navegador no puede, en el principal), que también lo desenfoca un píxel (`desenfocar`, en el código, igual en todos los navegadores: el filtro del canvas, `ctx.filter`, no lo aplican todos) y, si hay `OffscreenCanvas`, hace allí el PNG. Al importar, las celdas de hielo del modelo y las de mar que con las costas de la prehistoria estaban al aire se rellenan con el grupo que más pesa alrededor (código `relleno` + grupo, sin clase exacta; ver `base/biomas/FUENTES.md`). En la app (`prepararCeldas` en `paisaje-celdas.js`), las celdas de mar junto a la tierra toman, tres veces, el grupo que más se repite entre sus ocho vecinas, para que el bioma llegue hasta la costa del mapa, que lo recorta. Cada píxel toma el grupo que más pesa entre las celdas de alrededor, con un peso gaussiano según la distancia: los bordes entre biomas salen suaves en vez de en escalones de 55 km. La campana mide 0,6 celdas de norte a sur y, de este a oeste, lo mismo en km desde los 60° de latitud (con una transición desde los 45°): allí las celdas son estrechas (a 72° N, 17 km de ancho y 55 de alto) y, con una campana medida en celdas, las manchas de dos o tres celdas del modelo salían como rayas hacia el polo. La imagen va al mapa como una fuente de imagen. MapLibre la lee con el shader raster, que recibe la posición dentro de la imagen con precisión media (`mediump`): en las GPU de los móviles es un float de 16 bits, que en una imagen de 2880 píxeles solo puede caer cada 0,7 a 1,4 píxeles, y al acercarse se veían bloques de un píxel (unos 14 km) aunque el filtro fuera lineal. `precision.js` cambia esa declaración a `highp` en el texto del shader cuando MapLibre se lo pasa a WebGL (como ya hace MapLibre con el del relieve), sin tocar la copia de `vendor/`; si una versión nueva de MapLibre cambia ese texto, avisa en la consola. Lo mismo vale para las manchas difusas, que también son imágenes (de 1024 píxeles, menos afectadas). Hay dos imágenes de biomas, la del mapa anterior al año y la del siguiente, y la de encima se hace opaca poco a poco entre los dos; las imágenes pintadas se guardan (las ocho últimas). Con los biomas, las fronteras automáticas pasan a líneas, sale una leyenda plegable y un clic en el mapa dice qué bioma hay ahí.

**Hielo** (`hielo.js`). `base/hielo/hielo.topo.json` trae un polígono por mapa (`paso-i`: los 48 de ICE-6G_C hasta hace 26 000 años y los de los biomas antes) y, entre cada mapa y el siguiente, lo que tienen en común, lo que se va y lo que llega (`comun-i`, `viejo-i`, `nuevo-i`); `indice.json`, sus años. Entre dos mapas, lo común se pinta con la opacidad de siempre y lo demás se funde, así el hielo que sigue no se aclara a medio camino. Los polígonos salen de las máscaras de celdas difuminadas, ampliadas con interpolación lineal y cortadas por la mitad (`herramientas/vectorizar.py`), que es lo que les da los bordes suaves.

**Relieve.** `base/relieve/{z}/{x}/{y}.webp` son teselas de alturas de 512 píxeles hasta el zoom 4, codificadas como «terrarium» (altura + 32768 = R·256 + G + B/256), que la fuente `raster-dem` de MapLibre lee y la capa `hillshade` sombrea (método «igor», con sombras y luces semitransparentes). Más cerca del zoom 4, MapLibre las interpola. El fondo del mar está aplanado por debajo de −150 m: solo hace falta el de las plataformas que quedaron al aire, y el resto lo tapa el mar.

**Costas de la prehistoria** (`costas.js`). `base/costas/indice.json` trae las épocas (año, fuente, nivel del mar si sale de la curva y el número de su costa) y el año desde el que valen las costas de hoy (`hasta`, hace unos 7250 años). Cada `costa-<n>.json` es el mar de esa época en piezas: tramos de los anillos del mar de hoy (`[anillo, primer vértice, ±cuántos]`, en el orden en que están en `base/fisica/oceano.geojson`) y tramos nuevos (`[-1, x, y, dx, dy, …]`, en milésimas de grado). Así cada costa pesa poco, porque lo que no cambia ya está en la app. Antes de `hasta`, `costas.js` arma los polígonos de la época más cercana (guarda los cuatro últimos), pone su mar en la fuente `oceano` y su borde (sin los tramos del antimeridiano y los polos) en `costa`, y cambia el color del fondo al de la tierra: lo que estaba al aire queda de ese color, y debajo de los biomas y las fronteras no hace falta otra capa. Después, vuelve a los datos de `base/fisica/` y al fondo del color del mar.

Las costas se guardan con todos sus anillos en el sentido de GeoJSON (el exterior antihorario y los huecos horario) y sin cruces: MapLibre distingue los huecos de una forma por el sentido de sus anillos y la triangula por teselas, y un anillo que se cruzaba consigo mismo (al redondear a milésimas de grado) o un hueco del revés hacían que en alguna tesela un trozo de tierra saliera de mar, con un borde recto (Irlanda medio cubierta hace 13 000 años). Los huecos van de mayor a menor: en las teselas de poco zoom, un islote simplificado puede quedar del revés y MapLibre le da los huecos que vienen detrás; si detrás solo hay islotes menores, no se nota.

**Al mover el deslizador.** El deslizador pide un año por fotograma. Lo ligero cambia en el acto, con el estado global de MapLibre (`anio`, `margen`): los símbolos, las áreas, las rutas. Lo pesado manda lo último (`ultimo.js`): mientras se prepara, los años nuevos solo se apuntan, y al acabar se prepara el del año en que esté el deslizador entonces, sin pasar por los de en medio. Así, un equipo rápido lo pone al día en cada fotograma y uno lento se salta años, pero al soltar se queda enseguida en el año del deslizador. Es lo pesado:
- las **fronteras**: para cada época, `fronteras.js` recorre todas las formas del mundo y arma de 1,5 a 12 MB de GeoJSON (de 30 a 250 ms en un equipo normal), y pasárselo a MapLibre desde el hilo principal costaba casi lo mismo otra vez (MapLibre lo copia para su hilo). Se arman en otro hilo (`fronteras-hilo.js`), que las deja en blobs; el hilo principal solo pasa a MapLibre su dirección (`setData(url)`) y MapLibre las lee en su propio hilo. `fronteras-cliente.js` sabe la época de cada año sin preguntar al hilo (con los años en que cambia algo) y, si MapLibre no puede leer esos blobs o no hay hilos, recibe el GeoJSON tal cual o arma las fronteras en el hilo principal, como antes. Con `?fronteras=principal` en la dirección (o `window.fronterasEnPrincipal`, que ponen las pruebas), siempre en el principal;
- las **costas de la prehistoria**: cada costa armada se guarda también como blob (las cuatro últimas), y no se descargan ni se arman las de las épocas por las que solo se pasa;
- los **biomas**: solo se pinta el último par de mapas pedido.

La opción *Menos resolución* (`setAhorro`) dibuja el mapa con un píxel por punto (`map.setPixelRatio(1)`) en pantallas de mucha densidad; apagada, MapLibre usa la de la pantalla.

**Áreas.** Las manchas difusas se redondean (Chaikin) y se dibujan como imágenes desenfocadas (`manchas.js`): la forma se pinta en un canvas, en la proyección de Mercator, se desenfoca tanto como diga su `difusa` (en km) y va al mapa como una fuente de imagen georreferenciada, debajo del mar si es de tierra. Su polígono sigue en la capa de áreas, sin pintar, para pulsarla y resaltarla. Como las capas de imagen no leen el estado global, la opacidad de cada mancha según el año se calcula en `manchas.js` con las mismas fórmulas que `tiempo.js`. Las que cruzan el antimeridiano se dibujan como antes: relleno suave y borde difuminado. Una mancha muy difusa (desde 15 km) seleccionada o resaltada desde un enlace no lleva la línea discontinua de las demás áreas (iría por un borde que no se ve): se intensifica y su franja de transición se marca con un halo desenfocado (otra imagen, con el contorno pintado en vez del relleno). El nombre de un área va en un punto propio (el más alejado del borde, `puntoParaNombre`): si se nombrara el polígono, MapLibre lo escribiría una vez por tesela.

**Ríos, lagos y costas locales** (`base/aguas/`, de `herramientas/importar_aguas.py`). Los lagos traen los años en que se ven (`desde`, `hasta`; uno que se ve en varios tramos sale varias veces): los de Natural Earth no se ven mientras los cubre el hielo, el mar de la época, una costa local o un lago mayor de la prehistoria, ni antes de existir; y hay lagos de otras épocas (el Megachad, el Bonneville, el mar de Aral de 1960…). Los ríos son los de Natural Earth más los tramos de la prehistoria por las plataformas que estaban al aire (con `hasta` = el año desde el que valen las costas de hoy): el mar de cada época, encima, tapa lo que entonces estaba bajo el agua. Las costas locales son polígonos de mar o de tierra con sus años y su costa (`tipo` = `mar`, `tierra` o `costa`), que las capas `mar-local`, `tierra-local` y `costa-local` filtran por el año con el estado global, sin código: el golfo Pérsico hasta Nasiriya, Mileto junto al mar, el Zuiderzee, el Caspio de la prehistoria…

Los ríos de otras épocas dibujados a mano (los brazos canópico y pelusíaco del Nilo) llevan `sobre_costa_local` si cruzan una costa local de tierra en sus años: la capa `rios-sobre-costa-local` los dibuja otra vez encima de esa tierra, que si no los taparía.

**Geografía de detalle** (`base/propio/geografia.geojson` de los datos). Lagos, pantanos, oasis, depresiones, mares y tierra (áreas), ríos, canales, uadis y cataratas (líneas) y pozos y montes (puntos) de una región, con sus años y su zoom mínimo (`zoom_min`, o el de su tipo en `TIPOS_GEOGRAFIA`). `geojsonGeografia` (en `modelo.js`) añade a cada forma su nombre en el idioma y un punto para el nombre de las áreas y de las cataratas; las capas `geografia-*` filtran por el tipo, el zoom y el año con el estado global, sin código. El pantano lleva una trama y el monte un triángulo, dibujados en un canvas al arrancar (`imagenesGeografia`). Un clic que no da con nada del contenido busca en estas capas y muestra el aviso (`mostrarGeografia`), con un botón al elemento si la forma tiene `elemento`.

Los nombres de ríos y lagos van en una fuente propia (`aguas`), hecha con las geometrías de `base/aguas/`, cada una en sus años, y los nombres por época de `base/nombres.csv` y `base/propio/nombres.csv` (por la id del río o lago). Esa fuente se simplifica mucho (`tolerance`), porque solo sirve para colocar los nombres: sobre las curvas menudas de un río, MapLibre no encuentra sitio para ninguno.

Un enlace `forma:` de un panel resalta su forma con el estado global `forma` (las capas de halo filtran por él) y, al pulsarlo, `mostrarForma()` la encuadra en el hueco que dejan libre el panel, el deslizador y la barra de la vista previa, si no se ve entera o se ve muy pequeña.

Cuando dos símbolos chocan, MapLibre coloca primero el de más impacto (`symbol-sort-key`) y oculta el otro; al acercar el mapa, caben los dos. El elemento seleccionado va siempre delante.

Los clics, los toques y los avisos al pasar el ratón no van por capas sueltas: `mapa.js` busca en un cuadrado alrededor del punto (más grande con el dedo) en todas las capas que se pueden pulsar y se queda con la más prioritaria (símbolos, después rutas, líneas y áreas). Así se pueden pulsar las líneas finas, y lo que está delante gana a lo que está detrás.

## Sin conexión y actualizaciones

- `sw.js` guarda al instalarse todo lo necesario para arrancar (la lista `ESENCIALES`) y lo sirve desde la caché. El resto de archivos de la app se piden a la red y, sin conexión, se sirven de la caché.
- Los datos de GitHub no pasan por el service worker: viven en IndexedDB. Para que el navegador no los borre cuando le falte espacio, la app pide almacenamiento permanente al conectar los datos y, como app instalada, al abrirla; no en cada arranque, porque Firefox se lo pregunta al usuario.
- Cada versión de la app cambia `VERSION` en `sw.js`. El navegador instala la versión nueva en segundo plano, borra la caché anterior y la app avisa con un botón para recargar.

## Seguridad

- Todo el Markdown pasa por DOMPurify antes de mostrarse; Mermaid se usa con `securityLevel: 'strict'`.
- Las fuentes solo se enlazan si son direcciones `http(s)`.
- El token nunca se muestra después de guardarlo ni se manda a otro sitio que la API de GitHub.
- La app solo escribe archivos nuevos en `paquetes/entrada/`, y solo si el token puede: lo que suba pasa por la misma GitHub Action que valida y aplica cualquier paquete.

## Decisiones

- **PWA en vez de app nativa:** un solo código para Windows, Linux y Android, y lo mejor para mapas y texto enriquecido.
- **MapLibre GL JS:** libre, sin claves de API, dibuja con la GPU y tiene vista de globo.
- **Sin mapas de fondo de terceros:** traerían nombres y fronteras actuales.
- **Fronteras de historical-basemaps antes del 3400 a. C., de Cliopatria hasta 1800 y de OpenHistoricalMap desde 1800:** historical-basemaps cubre del 123000 a. C. en adelante con nombres y precisión de cada frontera, pero a escala de continente y con un mapa cada uno o varios siglos (en el antiguo Oriente, del 700 al 500 a. C. no hay nada entre medias); Cliopatria tiene las entidades políticas en tramos de pocos años (la mitad, de 8 o menos) y OpenHistoricalMap, desde 1800, versión a versión y con mucha precisión. Donde la fuente principal no tiene nada, se rellena con historical-basemaps, salvo con estados que la principal ya ocupa en buena parte (serían restos de otra época). Todo se puede corregir desde los datos. La licencia de historical-basemaps (GPL-3.0) se aplica a sus archivos derivados de `base/fronteras/`, no al resto de la app; Cliopatria es CC BY 4.0 (hay que citarla) y OpenHistoricalMap, de dominio público.
- **Biomas simulados como paisaje:** no hay mapas observados de la vegetación de hace miles de años; el modelo de Beyer et al. da una para cada época de los últimos 120 000 años, coherente con el clima, a costa de no reflejar la acción humana. Se ofrece como fondo opcional, con la advertencia en la leyenda.
- **Código y datos en repositorios separados:** el código puede ser público (GitHub Pages gratis) sin exponer los datos.
- **Capa base importada en el repositorio de la app:** no es personal, pesa y se descarga sin token desde GitHub Pages.
- **La geografía de detalle, en los datos:** la capa base tiene lo que vale para todo el mundo y a cualquier zoom; los oasis, las cataratas o un lago del Fayum en el Reino Medio importan en la región que se está estudiando, y los dibuja Claude con el skill, con sus fuentes, en los mismos paquetes que los elementos (que pueden enlazarla y ser su `elemento`). Así crece con el uso y se corrige o se borra como lo demás.
- **Un área solo sustituye al mapa político si se pide:** quitar del mapa formas importadas cambia lo que se ve de una época entera, así que el skill no pone `sustituye` sin preguntar, y el panel dice siempre qué formas no se están dibujando.
- **Configuración por defecto en la app:** la app funciona sin datos (ejemplos), y un texto nuevo de una versión reciente aparece aunque los datos no lo tengan.
- **Sin paso de compilación ni dependencias en tiempo de ejecución:** las bibliotecas están copiadas en `vendor/`.
