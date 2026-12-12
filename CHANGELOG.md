# Cambios

## 0.9.0 · 12 de diciembre de 2026

- **El deslizador va más suelto:**
  - Las fronteras se arman en un hilo aparte (`js/fronteras-hilo.js`) y llegan a MapLibre como blobs, que lee su propio hilo. Antes, cada cambio de frontera paraba el hilo principal de 30 a 250 ms mientras se armaba el GeoJSON (de 1,5 a 12 MB, según la época) y casi otro tanto al pasárselo a MapLibre; ahora, menos de un milisegundo.
  - Las capas pesadas mandan lo último (`js/ultimo.js`): mientras preparan un año, los demás solo se apuntan, y al acabar preparan el del año en que esté entonces el deslizador, sin pasar por los de en medio. En un equipo lento el mapa se salta años al arrastrar, pero al soltar se queda enseguida en el del deslizador y no sigue cambiando. Vale para las fronteras, las costas de la prehistoria (que tampoco se descargan ni se arman si solo se pasa por ellas) y los biomas (solo se pinta el último par de mapas pedido).
  - **Menos resolución** (⚙, solo en pantallas de mucha densidad): el mapa se dibuja con un píxel por punto; la tarjeta gráfica pinta de dos a nueve veces menos píxeles, a cambio de algo de nitidez.
- **Escala**, abajo a la izquierda, sobre el deslizador.
- **Panel en pantalla completa:** el botón de las cuatro esquinas, junto a la ✕, para leer con calma; se sale con el mismo botón, con Esc o con «atrás».
- **Corregido: tierra que salía de mar en algunos zooms** (Irlanda medio cubierta hace unos 13 000 años, con un borde recto). Al redondear las costas de la prehistoria a milésimas de grado, algunas se cruzaban consigo mismas, y no todos sus anillos iban en el mismo sentido; MapLibre, que distingue los huecos por el sentido y divide el mar en triángulos tesela a tesela, rellenaba mal alguna. Ahora todas son válidas y van en el sentido de GeoJSON: en una prueba que triangula las teselas como MapLibre (zoom 0 a 6), las que tienen un error visible pasan de unas 40 a 55 por costa a menos de 10, menos que el mar de hoy. Pesan algo menos: 22,6 MB (6,4 comprimidas; antes, 25,3 y 7,0).
- **Corregido: rayas de biomas cerca del polo** (en el norte de Siberia, durante decenas de miles de años). Eran tres cosas: las celdas del modelo (0,5°) a 72° N miden 17 km de ancho y 55 de alto, así que sus manchas de dos o tres celdas salían como rayas hacia el polo; la plataforma que entonces estaba al aire, y que el modelo tenía como mar, se rellenaba copiando tres celdas hacia el norte; y lo demás se quedaba sin bioma (la franja clara en escalera junto a la costa). Ahora:
  - el suavizado mide lo mismo en km de norte a sur y de este a oeste (desde los 45° de latitud; más al sur, igual que antes);
  - al importar, la tierra que el modelo no tenía y las celdas de hielo se rellenan con los biomas de alrededor, en manchas (`base/biomas/FUENTES.md`); un clic ahí dice el bioma, pero no el tipo exacto;
  - las celdas de mar junto a la costa toman el bioma que más se repite entre sus ocho vecinas, no el de la de arriba.
- **Fronteras de la prehistoria:**
  - **Errores claros de historical-basemaps, corregidos.** Cada mapa se veía hasta el siguiente, y el del 123 000 a. C. llegaba al 10 000 a. C.: con neandertales en Europa (desaparecen hace unos 40 000 años), Homo erectus en Asia (los últimos conocidos tienen unos 110 000 años) y África como «Homo heidelbergensis» (ahora, Homo sapiens). En los mapas del 10 000 al 4000 a. C., la cultura de Ojotsk (siglos V a XIII d. C.) y los ainu pasan a Jōmon; los «austronesios» de Indonesia y Filipinas, a cazadores-recolectores (los austronesios llegan en el III milenio a. C.); y dejan de salir los que aún no existían: los bantúes del 5000 y el 4000 a. C., los reinos hurritas, Elam, Kerma, los minoicos, la cultura cicládica y una «cultura de Kelteminar» en Nueva Zelanda. Otros empiezan más tarde dentro de su mapa (Norte Chico y Valdivia hacia el 3500 a. C., los vasos de embudo hacia el 4300, Ghassul hacia el 4400, la civilización del Indo hacia el 3700), el Egipto del 4000 a. C. es el predinástico, el «Ur» de ese mapa es el periodo de Uruk y «Nemay» es la cultura del Niemen. La lista, con el porqué de cada una, en `base/fronteras/FUENTES.md` (sale de `herramientas/fronteras_correcciones.csv`).
  - **Sin huecos donde hoy está el mar:** los mapas de antes del 5300 a. C. están dibujados con las costas de hoy, y sus fronteras se cortaban donde ahora hay mar (los neandertales en el canal de la Mancha). Ahora cada entidad se extiende por la tierra que entonces estaba al aire a su lado: cada lugar va a la tierra de hoy más cercana y, si es de una entidad, a ella (`herramientas/tierra_emergida.py`). El mar de cada época tapa lo que entonces estaba bajo el agua.
- El skill tiene al día su lista de fronteras (`referencias/fronteras.csv`, con las fechas corregidas).

## 0.8.0 · 11 de diciembre de 2026

- **Relieve sombreado** (⚙ → *Relieve sombreado*, encendido por defecto): montañas y valles de GEBCO_2026 (el modelo del terreno y del fondo del mar de GEBCO y Seabed 2030), encima de los colores, de los biomas y de las áreas, y debajo del mar. MapLibre lo dibuja a partir de teselas de alturas (unos 16 MB en total, de las que la app descarga solo las que se ven). Los datos salen del archivo de GEBCO (7 GB) con `herramientas/extraer_relieve.py` y se importan con `herramientas/importar_relieve.py`.
- **Costas de la prehistoria:** antes de hace unos 7000 años el mar estaba más bajo (unos 120 m en el último máximo glacial) y las plataformas continentales estaban al aire: el Doggerland entre Gran Bretaña y el continente, el canal de la Mancha seco, Beringia, la Sonda, Sahul, el golfo Pérsico… Hasta hace 26 000 años, cada 500 o 1000 años, según ICE-6G_C, que incluye lo que hundió la corteza el peso del hielo (hace 10 000 años, el mar cubría buena parte de Finlandia, y hace 8000, las tierras bajas alrededor de la bahía de Hudson); antes, hasta hace 120 000 años, según la curva del nivel del mar de Spratt y Lisiecki (2016). Las costas siguen el relieve de GEBCO en celdas de 2′ (unos 3,7 km). Los lagos y el Caspio conservan su forma de hoy. Cada costa (unos 130 kB) se descarga la primera vez que hace falta. Las genera `herramientas/importar_costas.py`.
- **Corregido:** desde la 0.7, en el mapa político salía una franja blanca a lo largo de muchas costas (por ejemplo, las del Imperio romano en el año 30). Las líneas de costa de Cliopatria que tienen cerca la costa de otra entidad (de otros años, casi siempre) dejaron de contar como costa y, sin ningún vecino a la vista, se dibujaban como un borde contra tierra sin estado, que se desvanece. Ahora son costa salvo si en ese año hay un estado al lado.
- `herramientas/extraer_relieve.py` lee también el NetCDF mundial de GEBCO (por franjas, con 1-2 GB de memoria).

## 0.7.0 · 11 de diciembre de 2026

- **Fronteras con solo líneas que rodean cada estado:** en Cliopatria y OpenHistoricalMap dos vecinos no suelen compartir su frontera (cada uno dibujó la suya, a veces a varios km) y la app dibujaba solo la del mayor; si esa no se dibujaba en un tramo, o solo pasaba cerca en parte, el contorno del menor quedaba abierto (en la India del año 1000, o en el antiguo Oriente con Elam, Babilonia y los estados de Levante). Ahora:
  - cada línea se mira cada 10 km (antes, en sus puntos, y Cliopatria tiene tramos rectos de cientos de km) y se parte donde cambia lo que hay al otro lado: la costa, otro estado que la contiene o líneas de otro estado a menos de 25 km;
  - de dos líneas paralelas se dibuja la del mayor si se dibuja de verdad en ese tramo; si no, la del menor;
  - los bordes de los rellenos de historical-basemaps que van por una línea de Cliopatria u OpenHistoricalMap se dibujan si esa línea no se dibuja (antes se daba por hecho, y algunos rellenos, como los Pratiharas en el año 1000, quedaban casi sin contorno).
  - Medido en ocho zonas y épocas de prueba, la parte del contorno de cada estado que se ve con solo líneas pasa del 97,8 % al 98,8 %, y los estados con algún tramo sin línea de más de 30 km, de 60 a 40 (en la India del año 1000, de 3 a 0; en Oriente en el 900 a. C., de 5 a 1). Los que quedan son sobre todo fronteras por lagos (los Grandes Lagos, el Victoria), que se ven como agua.
  - Las fronteras pesan algo más: unos 8,5 MB al descargarlas (antes, 7,1).
- **Hielo de cada época:** los casquetes de los últimos 26 000 años según ICE-6G_C (Peltier, Argus y Drummond, 2015), un mapa cada 500 años hasta hace 21 000 y cada 1000 hasta hace 26 000, y antes, hasta hace 120 000 años, el hielo de los biomas. Con bordes suaves (las máscaras de ICE-6G_C vienen de una rejilla de 1° y se veían en escalera), y de un mapa al siguiente lo que sigue igual no cambia y solo se funde lo que llega o se va. Se ve siempre, con o sin biomas; con los biomas, un clic en el hielo dice de qué época es su mapa. Unos 1,1 MB, que se guardan con la app. Los datos salen de los 48 archivos de ICE-6G_C (1,7 GB) con `herramientas/extraer_hielo.py`, que se ejecuta donde estén, y se importan con `herramientas/importar_hielo.py`.
- **Biomas sin escalones:** se pintan con los bordes suavizados (cada píxel, por votación ponderada de las celdas de alrededor) en un hilo aparte, sin bloquear el mapa. El hielo ya no sale en celdas de 55 km: lo pone la capa de hielo, y debajo de ella los biomas siguen sin huecos.
- **Para la próxima versión:** `herramientas/extraer_relieve.py` reduce ETOPO 2022 (el relieve con el fondo del mar; comprueba que el archivo esté entero). Con él llegarán el relieve sombreado y las costas de la prehistoria, cuando el mar estaba más bajo (ICE-6G_C ya trae cuánto, y `extraer_hielo.py` lo guarda).

## 0.6.0 · 11 de diciembre de 2026

- **Fronteras de [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) del 3400 a. C. a 1800** (proyecto Seshat; licencia CC BY 4.0): unas 1100 entidades políticas, cada una con sus fronteras cada pocos años (la mitad de los tramos, 8 años o menos), en vez de un mapa cada uno o varios siglos. En el antiguo Oriente se ven ahora el Imperio neoasirio en sus etapas, su caída, el neobabilónico, el reino medo, Urartu, Lidia, Frigia, Elam o Kush, y el avance aqueménida año a año; antes, del 700 al 500 a. C. seguía el mismo mapa, con los hititas y el reino de David y Salomón.
  - Los estados que formaban parte de otro mayor (los feudos del Reino de Francia, los territorios del Sacro Imperio, las colonias de un imperio) llevan su color, con sus fronteras internas, y el nombre del conjunto se ve de lejos. Las agrupaciones de reinos rivales (las taifas, los Estados Combatientes) no comparten color.
  - Nombres en español y alemán traducidos para la app (`herramientas/cliopatria_nombres.csv`).
  - Donde Cliopatria no tiene ningún estado (pueblos y culturas sin estado, regiones sin datos), se ven los de historical-basemaps, salvo los que Cliopatria ya ocupa en buena parte, que serían restos de otra época. Unos pocos rellenos con errores claros se quitan o se renombran a mano (arameos en el Zagros y en el Sinaí, y arameos y Urartu en el 1500 a. C.; la lista está en `base/fronteras/FUENTES.md`). historical-basemaps sigue sola antes del 3400 a. C.
- **Sin franjas blancas ni líneas sueltas entre vecinos:** muchas fronteras de historical-basemaps estaban dibujadas dos veces, una por cada lado, y no casaban (en las uniones de tres estados faltaba un vértice, había rendijas y solapes); con el desvanecido de los bordes, salían como franjas blancas y líneas discontinuas sueltas (por ejemplo, en 1470 a. C. entre los cimerios y el Bronce nórdico, o en 510 a. C. entre Urartu, los arameos y los hititas). Ahora los vecinos comparten una sola frontera: los solapes pasan al menor, las rendijas de menos de unos 30 km se reparten y se añaden los vértices que faltaban; lo más ancho sigue siendo tierra sin estado. En Cliopatria y OpenHistoricalMap, una rendija de pocos km entre dos vecinos se rellena con el color de uno de ellos.
- **Paisaje: biomas** (⚙ → *Paisaje*): la vegetación natural de cada época de los últimos 120 000 años según el modelo de [Beyer, Krapp y Manica (2020)](https://doi.org/10.1038/s41597-020-0552-1) (selva, bosque templado, taiga, sabana, estepa, desierto, estepa-tundra, tundra, hielo…), que se funde de un mapa al siguiente. Con los biomas, las fronteras automáticas pasan a líneas; hay una leyenda plegable y un clic en el mapa dice qué bioma hay. Algo más de 1 MB, que se descarga al encenderlo. Los datos se sacan del archivo original (1,34 GB) con `herramientas/extraer_biomas.py` y se importan con `herramientas/importar_biomas.py`.
- **Áreas muy difusas seleccionadas** (desde 15 km de difuminado): en vez de la línea discontinua, que iba por un borde que no se ve y encerraba menos que la mancha, la mancha se intensifica y su franja de transición se marca con un halo desenfocado. También al resaltarlas desde un enlace del texto.
- **De dónde salen los datos:** cada carpeta de `base/` tiene su `FUENTES.md`, que escribe el script de importación: la fuente y su versión, la licencia y qué se hizo con los datos (ampliado el de OpenHistoricalMap; nuevos los de Cliopatria y los biomas). `base/LEEME.md` los resume.
- **Correcciones de las fronteras** (`base/propio/fronteras.geojson` del repositorio de datos): entre el 3400 a. C. y 1800 se corrigen las filas de Cliopatria (`clio-…`, en `fronteras.csv` del skill). Una corrección con la id de un mapa de historical-basemaps de esos años (`1500-castilla`) solo vale si esa forma sigue saliendo como relleno; si no, la app lo avisa en los ajustes. Los nombres de las agrupaciones (el Sacro Imperio, el Reino de Francia con sus feudos) tienen su propia id (`clio-grupo-…`) y se pueden renombrar u ocultar.
- Los archivos de las fronteras se llaman ahora `*.topo.json` en vez de `*.topojson`: GitHub Pages no conoce el tipo `.topojson` y los mandaba sin comprimir; como JSON viajan comprimidos. Las fronteras pesan unos 26 MB (unos 7 MB al descargarlas) y toda la app, unos 39 MB (unos 12 MB de descarga).
- Los ajustes se abren al instante (antes esperaban a leer la fecha de la última sincronización).

## 0.5.0 · 10 de diciembre de 2026

- **Fronteras desde 1800 de [OpenHistoricalMap](https://www.openhistoricalmap.org)** (dominio público): cada estado con las fechas de cada cambio de frontera, al día, en vez de un mapa cada pocas décadas, y mucho más precisas. Hasta 1800 siguen las de historical-basemaps; desde 1800, donde OpenHistoricalMap no tiene ningún estado (Arabia, partes de Asia Central y de África en el siglo XIX), se ven las de historical-basemaps.
  - Si un estado cae dentro de otro (los Estados Confederados dentro de los Estados Unidos, una ocupación, una reclamación), se ve el menor encima, con su frontera, y el nombre del mayor en lo que queda de él.
  - Las colonias llevan el color de su imperio, y un estado se escribe donde está su capital (Francia, en Francia y no en Argelia).
  - Se extraen del planet de OpenHistoricalMap con `herramientas/ohm_extraer.sh` (osmium) y se importan con `herramientas/importar_ohm.py`.
- **Bordes contra tierra sin estado:** donde un estado no limita con otro ni con el mar, su color se desvanece hacia el borde en el mapa político; con solo líneas, el borde es discontinuo.
- **Costas sin huecos:** las franjas de tierra que quedaban en blanco junto a la costa (las costas de historical-basemaps son más toscas que las del mapa) pasan al estado más cercano, y las bolsas pequeñas que solo tocan un estado (fiordos y lagos que el original dibuja donde el mapa tiene tierra), a ese estado. Las islas que no tocan ningún estado se quedan sin color. Las fronteras de OpenHistoricalMap ya llegan a la costa.
- **Colores:** opacos (se ven igual, pero una forma encima de otra ya no se oscurece) y, entre vecinos, ni iguales ni parecidos en lo posible.
- **Manchas difusas de verdad:** las áreas difusas se pintan desenfocadas, cada vez más tenues hacia fuera, y cada una dice cuánto (`difusa` = `si`, unos 30 km, o los km que se quieran: `60` para una zona de influencia).
- **Ríos:** siguen por los embalses (el Nilo por el lago Nasser, el Volga, el Zambeze, el Paraná…), donde antes se cortaban.
- **Datos de ejemplo:** el Imperio Antiguo de Egipto sigue el Nilo de la app (ningún tramo queda fuera), con el difuminado medio, y tiene aparte su zona de influencia (el Sinaí, la Baja Nubia, el oasis de Dajla, el uadi Hammamat), más difusa.
- **Esquema de datos 4** (en el repositorio de datos): `difusa` admite los km de difuminado; las ids de OpenHistoricalMap (`ohm-…`) y de los rellenos se pueden corregir como las demás. El skill de Claude dibuja las áreas que siguen un río a partir del río de la app y comprueba que lo cubren, separa núcleo e influencia y pregunta cuánto difuminar.
- Las fronteras pesan ahora unos 21 MB (unos 7 MB al descargarlas), que se guardan para usarlas sin conexión.

## 0.4.0 · 10 de diciembre de 2026

- **Fronteras históricas:** los estados de cada época, de [historical-basemaps](https://github.com/aourednik/historical-basemaps) (59 mapas del mundo, del 123000 a. C. a 2012; licencia GPL-3.0). Cada mapa se ve desde su año hasta el del siguiente. Unos 8 MB (3 MB al descargarlos), que se guardan para usarlos sin conexión.
  - Nombres de los estados en los tres idiomas (unos mil traducidos; los nombres propios de pueblos, como vienen), con el tamaño según el estado y solo desde el zoom en que caben. Si chocan con otro nombre, ganan a los de ríos y lagos y pierden con los del contenido.
  - Las fronteras fijadas por tratados se dibujan nítidas; las aproximadas, difuminadas.
  - Un color suave por estado, el mismo en todas las épocas y, en lo posible, distinto del de sus vecinos. El mar tapa los colores por la costa.
  - **Ajuste nuevo** (en cada dispositivo): fronteras automáticas (colores suaves en el mapa político; en el futuro mapa físico, solo líneas), colores suaves, solo líneas (más marcadas) u ocultas. `mapa.fronteras` en `config/ajustes.csv` da el valor por defecto.
  - **Correcciones propias** en `base/propio/fronteras.geojson` del repositorio de datos: sustituir la forma de un estado, ocultarla, cambiarle solo el nombre o el color, o añadir un estado que falta. La app avisa en los ajustes de una id que parece de la capa base y no existe.
- **Áreas:** las de tierra las recorta el mar por la costa (ya no hace falta seguirla al dibujarlas); con `mar` = `si`, un área es también de mar y se dibuja encima. Las manchas difusas salen con el contorno redondeado. El nombre de un área se escribe una sola vez (al acercarse salía repetido).
- **Datos de ejemplo:** el área del Imperio Antiguo de Egipto sigue ahora el valle y el delta del Nilo.
- **Esquema de datos 3** (en el repositorio de datos): las áreas de mar y las correcciones de las fronteras. El skill de Claude sabe corregir fronteras y redondear las áreas de la Antigüedad.
- La atribución del mapa (Natural Earth, historical-basemaps) empieza plegada en el botón ⓘ, para no quedar debajo del deslizador.
- Corregido: al cambiar el idioma y cerrar los ajustes enseguida, el diálogo podía volver a abrirse.

## 0.3.0 · 9 de diciembre de 2026

- **Paquetes:** vista previa de un paquete antes de aplicarlo, desde los ajustes o arrastrando el .zip sobre el mapa; una barra dice qué trae y lista los problemas, y al salir todo queda como estaba. Los paquetes se preparan con el skill de Claude y se aplican solos al subirlos al repositorio de datos (GitHub Action, en ese repositorio).
- **Enlaces a formas:** en los textos, `[texto](forma:id)` enlaza una ruta, línea o área; el enlace sale del color de la forma, la resalta al pasar por encima y, al pulsarlo, el mapa la encuadra y el deslizador va a un año en que se ve.
- **Épocas:** tipo de elemento `periodo` (un reino, una dinastía, una era), con símbolo hexagonal. Los datos de ejemplo traen el Imperio Antiguo de Egipto.
- **Páginas:** los paneles sin fechas propias (imágenes, esquemas) ya no cambian solos al mover el deslizador, y al abrir un elemento se ve el primero.
- **Ríos y lagos con nombre**, en los tres idiomas y con nombres por época en `nombres.csv`; los lagos principales con su nombre completo («Lago de Constanza», «Lake Constance», «Bodensee»); los embalses y lagos modernos (Salton, Gatún, Tharthar…) no aparecen antes de existir; el IJsselmeer es el Zuiderzee antes de 1932.
- **Imágenes:** probadas en los paneles (JPEG y SVG), también sincronizadas desde GitHub y sin conexión. Los SVG ocupan todo el ancho y llegan con su tipo (sin él, el navegador no los dibujaba).
- **Mapa:** al abrir un elemento o seguir un enlace, el mapa lleva el punto o la forma al hueco que dejan libres el panel y el deslizador, no debajo de ellos.
- **Esquemas Mermaid:** un esquema ancho ya no se encoge hasta ser ilegible; conserva el tamaño de la letra y se desplaza de lado.

## 0.2.1 · 9 de diciembre de 2026

- Las rutas, líneas y áreas dicen qué son: con el ratón, al pasar por encima aparece un aviso con su nombre, el elemento al que pertenecen y, en las rutas, cuándo se recorrieron; un clic abre el panel. En pantallas táctiles, tocarlas muestra el mismo aviso con un botón *Abrir*. Las líneas finas se pueden pulsar aunque no se acierte de lleno.
- Los datos de ejemplo ponen nombre a sus rutas y áreas (campaña de Gustavo Adolfo, dónde vivió Newton, la imprenta hacia 1460, 1475 y 1500…).
- Los esquemas (Mermaid) se guardan al instalar la app, así que funcionan sin conexión desde el principio, no solo después de haber abierto uno con internet.
- El almacenamiento permanente ya no se pide en cada arranque: solo al conectar los datos y, como app instalada, al abrirla. Firefox, que lo pregunta al usuario, ya no insiste cada vez.
- Guía de uso: varios dispositivos, uso sin conexión, dónde se guardan los datos y Firefox.

## 0.2.0 · 9 de diciembre de 2026

Primera versión que funciona.

- **Mapa:** MapLibre GL JS con vista de globo; tierra, costas, ríos y lagos de Natural Earth; retícula; nombres de lugares que cambian con la época; símbolos por tipo y categoría, con tamaño y prioridad según el impacto; áreas, manchas difusas, líneas y rutas que avanzan con el tiempo; etiquetas de áreas y líneas.
- **Tiempo:** gestación, núcleo y repercusión con fundidos, calculados en la GPU; margen según el zoom para que los sucesos breves se vean al mirar siglos; fundido entre áreas fechadas de un mismo elemento.
- **Deslizador:** regla con línea central fija, modo fino ×0,1, modo directo tras medio segundo pulsado, zoom de cien mil años a pocos días con rueda, pellizco, botones o teclado; marcas de milenios a días; barras de contenido.
- **Paneles:** fases con flechas que mueven el deslizador (y siguen al deslizador), Markdown con imágenes, esquemas Mermaid, enlaces entre elementos, notas literales y traducidas con su original, relaciones, fuentes y origen del texto; fecha en el calendario de la época (juliano, islámico, hebreo, republicano francés, cuenta larga maya o texto libre).
- **Fechas:** precisión de día, mes, año, década, siglo o milenio; ≈; eras en cada idioma; años sin año 0.
- **Datos:** sincronización incremental con el repositorio privado mediante la API de GitHub y un token de solo lectura; copia en el dispositivo (IndexedDB); modo de carpeta local (`?datos=`) para desarrollo; datos de ejemplo cuando no hay nada conectado.
- **Configuración:** la app trae la suya en `config/` (textos en tres idiomas, categorías con iconos de Tabler, calendarios, ajustes); la del repositorio de datos manda sobre ella clave a clave.
- **PWA:** instalable, funciona sin conexión, avisa cuando hay una versión nueva.
- **Herramientas:** importación de Natural Earth y API de GitHub de mentira para probar la sincronización.
- **Documentación:** uso, arquitectura, desarrollo y actualizaciones.
- La capa base importada vive ahora en este repositorio (`base/`), no en el de datos.

## 0.1 · 9 de diciembre de 2026

- Estructura del repositorio y documentación inicial: arquitectura, convenciones de desarrollo y flujo de actualizaciones con bundles.
