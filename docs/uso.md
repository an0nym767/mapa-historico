# Cómo se usa

## Abrir e instalar la app

La app está en `https://TU_USUARIO.github.io/mapa-historico/` (una vez activado GitHub Pages, ver [actualizaciones.md](actualizaciones.md)).

- **Windows y Linux (Chrome o Edge):** el icono de instalar en la barra de direcciones, o el menú ⋮ → *Instalar Mapa histórico*. Queda como una aplicación más, con su ventana y su icono.
- **Android (Chrome):** menú ⋮ → *Instalar aplicación* (o *Añadir a pantalla de inicio*).

Instalada o no, funciona sin conexión después de la primera visita, con lo que se haya visto. Para llevárselo todo, ⚙ → *Descargar todo el mapa* (ver *Sin conexión y varios dispositivos*).

## Conectar tus datos

Mientras no conectes tu repositorio de datos, la app muestra unos datos de ejemplo (lo indica la etiqueta *Ejemplo* junto al título). Para ver los tuyos, cada dispositivo necesita un token de GitHub de solo lectura:

1. En github.com: tu foto → *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → *Generate new token*. (En los ajustes de la app, el enlace *Crear un token* lleva directamente ahí.)
2. Nombre: por ejemplo «Mapa histórico – portátil». Caducidad: la que prefieras; *No expiration* también vale (GitHub borra los tokens que no se usan en un año).
3. *Repository access* → *Only select repositories* → `mapa-historico-datos`.
4. *Permissions* → *Repository permissions* → *Contents* → *Read-only*. Nada más.
5. *Generate token* y copia el token (empieza por `github_pat_`).
6. En la app: ⚙ → *Repositorio de datos*: `TU_USUARIO/mapa-historico-datos`; *Token de acceso*: pégalo; *Conectar*.

La app descarga los datos y desde entonces, cada vez que se abre con conexión, comprueba si hay cambios y descarga solo lo que cambió. El token se guarda solo en ese navegador; si pierdes un dispositivo, borra su token en GitHub y los demás siguen funcionando.

En ⚙, bajo la conexión, la app dice qué puede hacer el token de ese dispositivo: «solo puede leer» o «puede leer y escribir» (el que sube tus elementos y borra, ver abajo). Lo comprueba al conectar, sin escribir nada; *Comprobar* lo vuelve a mirar, por ejemplo después de cambiar los permisos del token en GitHub.

## El deslizador

- **Arrastrar** mueve el tiempo despacio (modo fino, ×0,1), para afinar.
- **Mantener pulsado medio segundo** y luego arrastrar sigue al dedo 1:1, para saltar lejos. Una barrita bajo la cabecera muestra cuándo se activa.
- **Rueda del ratón o pellizco** sobre la regla, o los botones − y +: zoom, desde unos cien mil años hasta unos pocos días. ↔ muestra todo el rango.
- Con el teclado: la coma y el punto llevan a la marca anterior o siguiente de la regla (con Mayúsculas, diez de golpe). Si llegas a la regla con el tabulador, las flechas afinan más y + o − cambian su zoom.
- Las barras de colores bajo la regla indican dónde hay contenido.
- **Recogerlo** para ver más mapa: desliza hacia abajo la cabecera (o la rayita de arriba del todo), toca la rayita o pulsa T. Queda abajo una pastilla con la fecha; deslízala hacia arriba, tócala o pulsa T otra vez para sacarlo. Se acuerda en ese dispositivo.

La fecha de arriba se ajusta al zoom: con poco zoom se redondea y lleva ≈, porque un año exacto sería una precisión falsa.

Al arrastrar, el mapa se pone al día tan deprisa como puede el equipo: las fronteras se preparan en segundo plano, y si el deslizador ya está en otro año cuando acaban, se preparan las de ese año, sin pasar por los de en medio. En un equipo lento el mapa salta algunos años mientras arrastras, pero al soltar se queda enseguida en el año del deslizador. Lo mismo con las costas y los biomas de la prehistoria.

Mientras algo se está preparando (las fronteras, los biomas, la costa de la prehistoria o el dibujo del mapa), junto al año gira un anillo pequeño (también en la pastilla, si el deslizador está recogido); al pasar por encima dice qué falta. Si todo está listo enseguida, ni aparece.

## Buscar

La lupa, junto a ⚙ (o la tecla **S**), encuentra todo lo que tiene nombre en el mapa: tus elementos, sus formas (una ruta, una mancha), los lugares con los nombres de cada época, la geografía de detalle, los estados, los pueblos y las culturas, y los ríos y los lagos.

- Vale el nombre en cualquiera de los tres idiomas, sin acentos ni mayúsculas, y el principio de cada palabra: «weichsel» encuentra el Vístula, e «imp rom», el Imperio romano. Si ha servido el nombre en otro idioma, sale al lado en pequeño.
- Cada resultado lleva un símbolo que dice qué es (al pasar el ratón, con su nombre; en el móvil, escrito debajo) y sus años. Primero sale lo que existe en el año que estás viendo; lo demás, más tenue, de lo más cercano en el tiempo a lo más lejano.
- Al elegir uno (con un clic, o con las flechas e Intro), el mapa va hasta ello. Un elemento abre su panel; lo demás se señala unos segundos en rojo. El año solo cambia si en el de ahora no existe: entonces va al más cercano en que se ve bien (de un imperio, no el último rincón que le quedó). Arriba, *Volver* te devuelve adonde estabas.
- Si escribes un año (`476`, `1200 a. C.`, `-3000`), ofrece ir a él.

## Atajos de teclado

Con un teclado, casi todo se puede hacer sin el ratón. **?** enseña la lista.

| Teclas | Qué hacen |
| --- | --- |
| S | Buscar |
| ← → ↑ ↓ | Mover el mapa |
| + − | Acercar y alejar |
| Mayús + +, Mayús + − | Inclinar el mapa más o menos |
| P, V, R | Mostrar u ocultar las fronteras, los biomas y el relieve |
| B | Plegar o desplegar la leyenda de los biomas |
| , y . | Una marca de la regla atrás o adelante; con Mayúsculas, diez |
| T | Mostrar u ocultar la línea del tiempo |
| Z, Mayús + Z | Volver al elemento desde el que se llegó a este y, otra vez, al siguiente (ver *Los paneles*) |
| Mayús + ← → | Página anterior y siguiente del panel |
| Mayús + ↑ ↓ | Subir y bajar por el texto del panel |
| F | Panel a pantalla completa |
| Esc | Cerrar el panel, un aviso o un diálogo |
| X | Abrir y cerrar los ajustes |
| ? | La lista de atajos |

Valen estés donde estés: no hace falta pulsar antes en el mapa. Con el panel a pantalla completa, ↑ y ↓ mueven su texto. Mayús con + y − va en los teclados en los que el + se escribe sin Mayúsculas, como el español y el alemán, y en el numérico; en uno inglés, inclina con el ratón.

Son teclas sueltas a propósito: las que llevan Ctrl o Alt son del navegador o del sistema. No hacen nada mientras escribes. Se apagan en ⚙ → *Atajos de teclado* (en ese dispositivo), por ejemplo si manejas el ordenador con la voz.

## El mapa

- Los símbolos aparecen y se desvanecen con el tiempo. Su forma indica el tipo (círculo: evento; halo difuso: desarrollo; cuadrado redondeado: persona; hexágono: época, como un reino o una dinastía), su color e icono la categoría, y su tamaño el impacto.
- Si no caben todos, se ven los de más impacto; al acercar el mapa aparecen los demás. Un símbolo que tapa a otros lleva un distintivo con cuántos hay a su alrededor (**+3**): al pulsarlo, el mapa encuadra el grupo y aparecen; si algunos siguen muy juntos, llevan su propio distintivo.
- Con el ratón, al pasar por encima de un símbolo se ve un resumen; un clic (o un toque) abre su panel.
- Las rutas, las líneas y las áreas de un elemento ocupan mucho más que su símbolo, así que se elige en cada dispositivo cuándo sale su información (qué son y de qué elemento): ⚙ → *Información de las rutas, las líneas y las áreas*.

  | | Con el ratón | Con el dedo |
  | --- | --- | --- |
  | Como siempre | al pasar por encima; un clic abre el panel | con un toque; su botón *Abrir* abre el panel |
  | Con un clic | con un clic, y se queda hasta el siguiente (o hasta pulsar Esc); un doble clic (o su botón) abre el panel | con un toque; dos toques seguidos abren el panel |
  | Con el ratón quieto | cuando el ratón lleva dos segundos quieto encima; un clic abre el panel | manteniendo pulsado, sobre el menú de siempre; un toque abre el panel |

  Con la segunda, un doble clic (o dos toques) encima de una de esas formas ya no acerca el mapa; en lo demás, sí. Los dos segundos se cambian con `mapa.aviso_espera` en `config/ajustes.csv`.
- Una ruta discontinua con un punto es algo que se mueve con el tiempo (un ejército, un viaje, los lugares donde vivió alguien): el punto marca dónde estaba en el año del deslizador.
- Los ríos y lagos llevan su nombre en el idioma elegido: los grandes desde lejos, los demás al acercarse. Algunos cambian de nombre con la época, y cada lago se ve solo en sus años (ver *Los ríos, los lagos y las costas de cada época*).
- Las áreas, las líneas y las rutas de un elemento son del color de su categoría, como el símbolo, salvo que traigan el suyo. Hace falta a veces, porque algunas categorías casi no se distinguen de ciertos biomas (el verde de Economía sobre la vega de un río). El skill lo mira y lo propone; para cambiar una que ya tienes, dale el índice y pídeselo. El símbolo no cambia.
- Las áreas de un elemento son de tierra: se ven encima del terreno (los biomas, y las marismas, los oasis y las depresiones de la geografía de detalle), y el agua las tapa: el mar las recorta por la costa, y los lagos y los ríos se dibujan encima. Las que también son de mar (una zona de batallas navales) se dibujan encima del mar.
- Lo que el mapa señala de un elemento, de menos a más:
  - **Al seleccionarlo,** sus áreas, líneas y rutas se ven algo más intensas, sin borde: una señal suave, para saber qué es suyo.
  - **Si la página que lees elige unas formas** (ver *Textos*, en *Cambiar elementos y añadir los tuyos*), se señalan solo esas, con una línea discontinua en el borde.
  - **Un enlace del texto a una forma,** al pasar por encima o al pulsarlo: esa, con un borde continuo y un halo, también si ya estaba señalada.

  Las manchas muy difusas (un imperio sin fronteras claras, una zona de influencia) no tienen un borde que seguir: en lugar de la línea llevan un halo desenfocado, más fuerte con el enlace.
- De cerca, una mancha difusa mucho más grande que la pantalla ya no tiñe todo el mapa: su interior se apaga poco a poco al acercarse y queda una franja suave por dentro de su borde, para ver dónde acaba. La franja mide siempre más o menos lo mismo en la pantalla, así que cuanto más te acercas, menos terreno cubre. Seleccionada, la mancha se ve entera.
- En el panel de un elemento con áreas, *Su área en el mapa, solo al seleccionarlo* hace que sus áreas y manchas solo se vean con su panel abierto (o resaltadas desde un enlace). Se guarda en ese dispositivo; los datos pueden traerlo marcado por defecto (`solo_seleccion`).
- De lejos, el mapa es un globo; al acercarte (entre los zooms 5 y 6, cuando ya solo se ve una parte de un continente) se va aplanando y sigue como un mapa plano. No se nota, y así va más rápido.
- **Inclinarlo:** con dos dedos, arrastrándolos a la vez hacia arriba o hacia abajo; con el ratón, arrastrando con el botón derecho (o con Ctrl y el izquierdo); con el teclado, Mayús con + o −. Hasta 80°: a partir de unos 72° se ve el horizonte, con el cielo encima. El norte siempre queda arriba.
- La escala, abajo a la izquierda, en cuatro tramos como la de los mapas de papel, mide en el centro del mapa: con el globo entero a la vista, las distancias cambian mucho de un sitio a otro y es solo orientativa. Su recuadro no cambia de tamaño ni de sitio al acercar o alejar el mapa.
- Lo de abajo (la escala, la leyenda de los biomas y el botón ⓘ) no pisa el deslizador: va a su lado, en el borde de la pantalla, si cabe, y si no, encima, con algo de aire. Al recoger el deslizador baja al borde. En el móvil, la leyenda va encima del ⓘ.
- Un clic (o un toque) en algo de la geografía de detalle dice qué es (ver abajo); en otro sitio, con los biomas encendidos, qué bioma hay y la altura media del terreno; y si ahí no había un estado en ese año, qué había (un pueblo, una cultura, un imperio de las estepas…), o que ninguna fuente tiene nada. En el mar o en un lago, nada.

## Las fronteras

- Debajo de todo están los estados de cada época, con un color suave cada uno y su nombre.
  - Antes del 3400 a. C. vienen de [historical-basemaps](https://github.com/aourednik/historical-basemaps): mapas del mundo del 123000, 10000, 8000, 5000 y 4000 a. C., cada uno visible hasta el siguiente. Son aproximados, pensados para ver un continente. Donde el mapa daba algo claramente falso, está corregido (los neandertales del mapa del 123000 a. C. no llegan al 10000 a. C., sino hasta hace unos 40 000 años; la lista, en `base/fronteras/FUENTES.md`). Ese mapa, que se ve hasta el 10 000 a. C., solo ponía a Homo sapiens en el norte y el este de África: aquí llega a cada región en su época, según los yacimientos más antiguos aceptados (Asia del sur, hace unos 60 000 años; Australia, 50 000; Europa y el norte de Asia, 45 000–40 000; América, 16 000). Cuando el mar estaba más bajo, cada pueblo de esos mapas se extiende por la tierra que entonces estaba al aire a su lado (los neandertales, por el Doggerland y el canal de la Mancha).
  - Del 3400 a. C. a 1800 vienen de [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) (proyecto Seshat): cada estado cambia cada pocos años (el Imperio neoasirio crece en varias etapas, cae y lo sustituyen el neobabilónico y el medo). Los estados que formaban parte de otro mayor (los feudos del Reino de Francia, los territorios del Sacro Imperio) llevan su color, y el nombre del conjunto se ve de lejos; al acercarse, los de cada parte. Donde un nombre, un año o un sitio eran claramente falsos, están corregidos, después de comparar cada estado con lo que dicen Wikipedia y Wikidata (el imperio de Alejandro no es el «Reino ptolemaico»; Ática y Beocia son del Ducado de Atenas de 1388 a 1456, y no de la Corona de Aragón). Y donde un territorio conocido se quedaba unos años sin nadie entre un estado y el siguiente, lleva la forma de uno de los dos (Italia con Odoacro, del 476 al 493). La lista, con los motivos, en `base/fronteras/FUENTES-CLIOPATRIA.md`. Son fronteras aproximadas, y algunas tienen formas poco probables: una región que te interese se puede redibujar con más detalle (abajo).
  - Desde 1800 (en Europa, desde 1649) vienen de [OpenHistoricalMap](https://www.openhistoricalmap.org), mucho más precisos y con las fechas de cada cambio. Fuera de Europa no se usa antes de 1800, porque ahí adelanta estados uno o dos siglos (el reino de Imerina en todo Madagascar en 1650). Los territorios del Sacro Imperio siguen siendo los de Cliopatria.
  - Donde la fuente de cada época no tiene nada, se ve lo de historical-basemaps, menos lo que ahí está en otra época o en otro sitio (los hititas en el 700 a. C., culturas de la Edad del Bronce en época romana; la lista, en `base/fronteras/FUENTES.md`). Si las fuentes se dejan un sitio sin nadie solo unos años (hasta 12) y después es de otro, sigue ahí quien lo tenía. Un pueblo que falta en alguno de sus mapas, entre dos en los que está, sigue ahí si en su sitio no hay nadie; y los de África, Arabia y Siberia, que esos mapas dejan de dibujar en 1530, siguen hasta 1800. Si lo que historical-basemaps pone ahí es el mismo estado que la fuente principal dibuja al lado, más ancho, manda la principal: el Egipto de historical-basemaps del 3000 a. C., que llegaba al mar Rojo y a Libia, no se ve alrededor del Egipto del Nilo de Cliopatria. Si a la principal le falta tierra de ese estado, se une a él, con su color y sin frontera (la estepa kazaja, al Imperio ruso de OpenHistoricalMap).
- **Solo los estados llevan línea y color.** Las fuentes mezclan estados con pueblos y con culturas de la arqueología, y dibujados todos igual parecía que los fineses o la cultura de La Tène tenían fronteras. Lo que no era un estado lleva una trama fina de rayas que se apaga poco a poco hacia su borde y deja ver el bioma de debajo; hacia el mar o hacia un estado no se apaga, porque ahí sí se sabe hasta dónde llegaba. Los nombres de los pueblos, las culturas y los grupos de ciudades o reinos pequeños sin un gobierno común van en cursiva, a lo largo de su territorio (en el globo, tumbados sobre él); los de los imperios de las estepas y las zonas de influencia, como los de los estados. Un clic (o un toque) dice qué era cada cosa y de qué fuente sale. Qué era cada nombre se ha revisado uno a uno, y algunos son discutibles (la lista, en `herramientas/clases.csv`): si no estás de acuerdo con alguno, se cambia en tus datos con `clase` (díselo a Claude).
- **Los pueblos de la Antigüedad** (galos, britanos, íberos, ilirios, germanos, sármatas, bereberes, árabes…), unos 350, están donde los sitúa el Barrington Atlas (por Pleiades) o, si ahí no están, donde se sabe que vivían. Hasta dónde llegaba cada uno es aproximado: se le da la tierra que le queda más cerca que a sus vecinos.
- **Antes de 1800, todas las fronteras cierran.** En las fuentes, los contornos de dos vecinos casi nunca casan. La app los trae ya encajados: los huecos estrechos se reparten entre los vecinos, cada estado llega justo hasta la costa de su época, las fronteras que siguen a un río grande (el Rin y el Danubio de los romanos) van por él, a trazos encima del agua en el mapa de solo líneas, y las líneas de Cliopatria ya no van a escalones. Para eso una línea se mueve unos pocos km, menos de lo que valen los datos de esas épocas; las de OpenHistoricalMap no se tocan. Los huecos grandes se quedan: ahí ninguna fuente tiene un estado, y un clic lo dice (con el nombre de las fuentes). Puede ser tierra sin estado o que a ellas les falte. Cómo está hecho, en `base/fronteras/FUENTES-COSIDAS.md`.
- **Un territorio en varios trozos lleva su nombre en cada uno**: el estado que está a los dos lados del mar (Cartago, en África y en Sicilia) o el pueblo que vive en varias islas. De lejos se lee una vez; al acercarte a un trozo, sale también en él, en cuanto cabe. **Y un territorio con forma de franja, en varios sitios:** el Imperio romano da la vuelta al Mediterráneo, y al acercarte a Italia, a la Galia o a Egipto se lee también ahí. En uno más o menos redondo, donde se ve a qué pertenece cada parte, sigue saliendo una sola vez.
- Las fronteras fijadas son líneas nítidas; las aproximadas (en la Antigüedad y la Edad Media, casi todas), difuminadas. Donde un estado limita con tierra sin estado, su color se desvanece hacia ese borde (con solo líneas, el borde es discontinuo); si el límite es un río, el color llega hasta él. El mismo estado conserva su color en todas las épocas, y las colonias llevan el de su imperio.
- **Un área difusa de un elemento puede ocupar el lugar del mapa político** mientras se ve: el Imperio Antiguo de Egipto de los datos de ejemplo es una mancha a lo largo del Nilo, y las formas de Egipto de Cliopatria de esos años, con sus bordes, no se dibujan (los vecinos se desvanecen hacia ella como hacia tierra sin estado). El panel del elemento lo dice: «Mientras se ve su mancha, el mapa político no dibuja: …». Solo mientras el área se ve entera: fuera de sus años, mientras aparece o se desvanece, y cuando no se ve porque su elemento no está seleccionado, el mapa político se ve como siempre. Claude solo lo pone si se lo pides, o te pregunta antes; en el editor lo pones tú (ver *Las formas del mapa*).
- Con solo líneas, cada estado queda rodeado por las suyas o por las de sus vecinos. Desde 1800, donde dos vecinos dibujaron cada uno su frontera, a pocos km la una de la otra, se ve una sola. Las fronteras por un lago no se dibujan: se ve el agua.
- ⚙ → *Fronteras*: *Automático* (colores suaves; con los biomas de fondo, solo líneas), *Colores suaves*, *Solo líneas* (más marcadas, sin colores) u *Ocultas*. Lo que elijas se guarda en ese dispositivo.
- Si una frontera o un nombre está mal, se corrige en el repositorio de datos (`base/propio/fronteras.geojson`): Claude puede preparar el paquete con la corrección. Si la app encuentra en ese archivo una id que parece de una frontera y no existe, lo dice en ⚙ → *Avisos de los datos*.
- **Redibujar una región con más detalle.** Pon el deslizador en el año que te interesa y la región en pantalla, pulsa con el botón derecho en el mapa (en el móvil, mantén pulsado) y elige *Exportar esta zona para Claude*. Descarga (o comparte) un `zona_<año>_<lat>N_<lon>E.zip` con lo que hay en pantalla y en una franja alrededor, de los años de la ventana del deslizador y unos más antes y después (como mucho 300 a cada lado, y un margen de la mitad, al menos 50): las fronteras de la capa base, la costa, los ríos y los lagos (estos, de todos los años) y tus correcciones de ahí, también las regiones que ya redibujaste. Dáselo a Claude con el skill del mapa histórico y dile qué quieres (de qué años a qué años, con qué detalle, con qué mapas o libros si los tienes). Claude te devuelve un paquete con una **zona**: en esos años, dentro de ella, la app no dibuja la capa base sino las fronteras de Claude, que empalman con las de alrededor (donde fuera sigue el mismo estado, no hay línea en el borde) y con las de antes y después. El archivo exportado no es un paquete: no se sube.
- La atribución de los mapas (Natural Earth, historical-basemaps, Cliopatria, OpenHistoricalMap, Pleiades, ICE-6G_C y, con los biomas, Beyer y otros) está en el botón ⓘ de abajo a la derecha, con cada fuente en una línea.

## El paisaje (biomas)

- ⚙ → *Paisaje* → *Biomas* colorea la tierra con la vegetación natural de cada época: selva, bosque templado, taiga, sabana, estepa, desierto, estepa-tundra, tundra, hielo… Sale una leyenda abajo a la derecha, con el color de cada bioma y el signo que lleva de cerca, y un clic en el mapa dice qué bioma hay ahí, para qué año es el mapa del modelo y la altura media del terreno (de los datos del relieve: la media de celdas de unos 4 km, así que en las montañas sale menos que las cumbres; bajo cero, en las depresiones como el mar Muerto o en las plataformas que estaban al aire en las glaciaciones). La leyenda se pliega pulsando su título o con la tecla B, y así se queda en ese dispositivo.
- Viene de un modelo del clima y de la vegetación ([Beyer, Krapp y Manica, 2020](https://doi.org/10.1038/s41597-020-0552-1)): es la vegetación que permitía el clima, sin agricultura ni talas, no un mapa de lo que había. Hay un mapa cada 2000 años hasta hace 22 000 años y cada 1000 después, hasta la época preindustrial; entre dos mapas, uno se funde con el siguiente. Las celdas miden unos 55 km; los bordes entre biomas se dibujan suavizados, con la misma anchura en km en todas las direcciones (cerca del polo las celdas son estrechas y, sin eso, los biomas salían en rayas).
- Donde el modelo no tenía tierra pero con las costas de la prehistoria la había (sobre todo en plataformas muy llanas, como la del norte de Siberia), los biomas se extienden con los de alrededor, en manchas. Un clic ahí dice el bioma, pero no el tipo exacto.
- De cerca (desde el zoom 4,5, más o menos), encima de los colores salen unos signos que dicen qué vegetación es: árboles, matas, arbustos, dunas… Son un adorno: su sitio exacto no significa nada. Se apagan en ⚙ → *Texturas de los biomas al acercarse*.
- **Vegas y cultivos.** El modelo no ve la vega de un río en el desierto, ni sabe de agricultura. Tus datos pueden decirlo con **áreas de bioma**: la *llanura inundable* (con papiros y juncos) y la *tierra de cultivo* (con parcelas que de cerca parecen las de una imagen de satélite; su sitio exacto tampoco significa nada), o cualquier otro bioma. De cerca, el borde de la vega se difumina en el paisaje de alrededor, y el de los cultivos va en escalones, de parcela en parcela. Los cultivos pueden extenderse poco a poco: al mover el deslizador aparecen parcela a parcela. Un clic dice qué hay, desde cuándo y de dónde sale la forma.
- Para hacer las de un valle, exporta la zona (botón derecho o mantener pulsado → *Exportar esta zona para Claude*) y dásela al skill. Mejor con un recorte de GEBCO de la región (ver «El relieve»): el valle sale más preciso, y el skill puede redibujar además el río por donde va de verdad, en los mismos años que la vega (en la capa base se desvía hasta varios kilómetros).
- El hielo no es parte de los biomas: es su propia capa (ver abajo). Con los biomas, un clic en el hielo dice de qué época es su mapa.
- Con los biomas, las fronteras automáticas pasan a solo líneas, para que se vea el paisaje.
- Los datos (algo más de 1 MB) se descargan la primera vez que se encienden, o con *Descargar todo el mapa*, y desde entonces funcionan sin conexión.

## El relieve

- ⚙ → *Relieve sombreado* (encendido por defecto) sombrea montañas y valles, encima de los colores de los estados y de los biomas. Viene de GEBCO_2026, el modelo del terreno y del fondo del mar de GEBCO y Seabed 2030, en celdas de unos 3,7 km: sirve para ver el terreno de una región, no para detalles de pocos km.
- Se descarga a trozos, solo lo que se ve (o entero, con *Descargar todo el mapa*), y desde entonces funciona sin conexión. Lo que elijas se guarda en ese dispositivo.

**Más detalle en una región.** El relieve de la app tiene unos 4 km de detalle. Si le das a Claude un recorte de GEBCO (en [download.gebco.net](https://download.gebco.net/): la caja de la región, en GeoTIFF), el skill te dice qué resoluciones puede hacer y cuántos MB pesa cada una, y prepara un paquete con la que elijas. Esos MB van a tu repositorio de datos y se descargan en cada dispositivo. Al acercarte a la región se ve su relieve, y el clic que dice la altura la toma de ahí.

## El hielo y el mar de cada época

- Los casquetes de hielo de cada época se ven siempre: los de los últimos 26 000 años, de la reconstrucción ICE-6G_C (un mapa cada 500 o 1000 años); los de antes, hasta hace 120 000 años, de los biomas. Entre dos mapas, el hielo que llega o se va se funde poco a poco.
- Hasta hace unos 7000 años el mar estaba más bajo (en el último máximo glacial, hace unos 21 000 años, unos 120 m) y había tierra donde hoy hay mar: Gran Bretaña unida al continente (el Doggerland), el canal de la Mancha seco, Beringia entre Siberia y Alaska, la Sonda, Sahul, el golfo Pérsico. Al llevar el deslizador tan atrás, la costa cambia con la época: cada 500 o 1000 años hasta hace 26 000; antes, cada 2000. Junto a los casquetes, el peso del hielo hundía la tierra y el mar entraba donde hoy no llega (hace 10 000 años, en buena parte de Finlandia; hace 8000, alrededor de la bahía de Hudson).
- Cada costa se descarga la primera vez que hace falta (unos 150 kB), o todas con *Descargar todo el mapa*, y desde entonces funciona sin conexión. Son aproximadas: sirven para ver qué estaba al aire, no para trazar una costa exacta.
- La atribución (ICE-6G_C, Spratt y Lisiecki, GEBCO) está en el botón ⓘ.

## Los ríos, los lagos y las costas de cada época

- **Ríos de la prehistoria.** Cuando el mar estaba más bajo, los ríos seguían por la tierra que estaba al aire: el Rin, el Támesis y el Sena se juntaban en el canal de la Mancha seco, el Tigris y el Éufrates corrían por el golfo Pérsico hasta Ormuz, y los de Sumatra y Borneo cruzaban la Sonda. Se dibujan como los demás ríos; el mar de cada época tapa la parte que entonces estaba bajo el agua. Son aproximados: salen de la topografía de hoy del fondo del mar.
- **Lagos con sus años.** Un lago no se ve mientras lo cubre el hielo de la época (los Grandes Lagos, el Ládoga) o el mar, ni antes de existir (los embalses, el IJsselmeer desde 1932). Hay además lagos que ya no existen: el Megachad, que en el Sáhara verde (hace 11 000–5500 años) cubría unos 350 000 km²; el lago Bonneville, en Utah, y el Lahontan, en Nevada; el Lisán, en el valle del Jordán; el mar de Aral de 1960 y cómo se fue secando; los lagos del valle de México en 1519; el Haarlemmermeer, el Fucino o el Copais antes de desecarse… Y el lago Victoria se secó del todo hace unos 16 000 años. Los que crecen o se secan lo hacen por pasos, unos pocos en cada cambio: los que tienen una fuente (una superficie medida, un nivel datado) la citan en `base/aguas/FUENTES.md`, y los demás están ahí como interpolados.
- **Costas locales.** Además de la subida general del mar, en algunos sitios la costa cambió mucho en tiempos históricos, y se ve en sus años: el golfo Pérsico llegaba hace unos 6000 años hasta Nasiriya y Amara, y el delta del Tigris y el Éufrates lo fue rellenando; Mileto, Priene, Éfeso y Troya estaban junto al mar; en las Termópilas, el paso era una franja estrecha entre el monte y el mar; el delta del Po ha avanzado decenas de km desde los etruscos; el Zuiderzee fue un brazo de mar del siglo XII a 1932; el promontorio canópico, en el delta del Nilo, se hundió bajo la bahía de Abukir después del siglo VIII (mientras existe, lleva el color del estado que lo tenga, como el resto de la tierra); y el Caspio de la prehistoria, hace unos 17 000–14 500 años, cubría el doble que hoy y desaguaba en el mar Negro. Son aproximadas, dibujadas a partir de las reconstrucciones publicadas; las fuentes, en `base/aguas/FUENTES.md`.
- **El delta del Nilo de la Antigüedad:** el brazo canópico (hasta hacia el 900) y el pelusíaco (hasta el siglo I), por los yacimientos que estaban en su orilla, y el lago Mareotis, mucho mayor que hoy, hasta hacia el año 1000. Los brazos de Rosetta y Damieta, menores entonces, se llaman bolbitino y fatnítico hasta el 900. Los brazos de en medio, de curso más incierto, no están.

- **En curva:** los ríos se dibujan como una curva suave que pasa por los puntos que hay en los datos (en la capa base, uno cada varios kilómetros), para que de cerca no se vean esquinas. No añade detalle: los meandros de verdad solo salen donde una zona los trae.
- **Anchura:** de cerca, un río se dibuja con su anchura (el Amazonas, de lado a lado, unos 3 km; el Nilo, unos 400 m) cuando es mayor que la raya de siempre. Es una estimación tosca y no cambia con los años.
- **La fuente y la desembocadura:** un río nace fino y se va ensanchando, y se abre un poco donde llega al mar que se ve en ese año (el de hoy, el de la época o el de una zona de geografía). Es solo el dibujo: no dice cómo es de verdad la boca de cada río.

## Zonas de geografía

De cerca, la costa, los ríos y los lagos de la capa base son toscos, y a veces no son los de la época. Una zona de geografía los cambia en una región y en unos años (o siempre) por los de tus datos. Para hacer una: pon el deslizador en el año, la región en pantalla, botón derecho (o mantener pulsado) → *Exportar esta zona para Claude*, y dale el .zip al skill diciendo qué quieres redibujar. Fuera de la zona, y fuera de sus años, todo sigue igual. Lo que Claude dibuja para ella (la costa, los ríos, los lagos, las marismas) aparece y desaparece con ella, salvo que le pidas que algo se vea más tiempo. El detalle depende de la fuente: sin un mapa o un dato tuyo, la costa que dibuja Claude es aproximada. Para la prehistoria sirve un recorte de GEBCO.

## La geografía de detalle

Lo que no hace falta en todo el mundo pero sí en la región que estudias: la cuenca del Fayum y su lago en cada época, los oasis, las cataratas del Nilo, un uadi, un canal, un pozo, un monte… Está en tus datos (`base/propio/geografia.geojson`) y la dibuja Claude con el skill del mapa histórico, en los mismos paquetes que los elementos (o sola). Cada cosa tiene su tipo (lago, pantano, oasis, depresión, mar, tierra, río, canal, uadi, catarata, pozo o monte), su nombre en los tres idiomas, sus años si no ha existido siempre y de dónde sale su forma, también en los tres.

- Se ve a partir de un zoom (los lagos y los ríos, antes; los pozos y los montes, de cerca) y solo en sus años. Los lagos y los ríos se dibujan como los demás; los oasis, en verde, con palmeras, y los pantanos y las marismas, en un verde más oscuro, con matas de juncos, los dos con el borde difuminado y hasta donde empieza el agua (sus colores se cambian en `config/ajustes.csv` de tus datos, `geografia.color_oasis` y `geografia.color_pantano`); las depresiones, con un borde discontinuo; las cataratas, como una raya que cruza el río.
- Un clic (o un toque) dice qué es, sus años, su nota y de dónde sale la forma, con un botón para abrir el elemento al que pertenece, si lo tiene.

## Los paneles

- Arriba, las fechas y, si aporta algo, la fecha en el calendario de la época.
- Los elementos con varias fases tienen flechas: al pasar de fase, el deslizador salta a ella; y al mover el deslizador con el panel abierto, la fase cambia sola. Algunos elementos tienen además páginas sin fechas (imágenes, un esquema), que se recorren con las mismas flechas.
- **Volver:** si has llegado a un elemento desde otro (por un enlace, por el mapa o por el buscador), arriba a la izquierda del panel hay una flecha para volver al de antes, y después otra para ir otra vez al siguiente (Z y Mayús + Z). Cada uno sale como lo dejaste: la página, por dónde ibas leyendo, el año y el mapa. Si al irte ya no lo tenías a la vista (porque fuiste moviendo el mapa o el deslizador hasta el siguiente), vuelves a como estaba al llegar a él. Después de pulsar un enlace a una ruta o un área, lo primero es volver al mapa de antes. Con el panel cerrado, Z abre el último que viste.
- Los enlaces subrayados normales llevan a otros elementos del mapa, y el mapa va a ellos con el zoom que les toca: sus áreas y rutas encuadradas o, si no tienen, un zoom según su importancia (un imperio, de lejos; una villa, de cerca). Uno a un elemento que no existe (porque se borró, o porque aún no lo has añadido) se ve como texto normal.
- Los enlaces de color con subrayado discontinuo son una ruta, una línea o un área del mapa: al pasar por encima se señala en el mapa con un borde, y al pulsarlo el mapa la enseña (si no se ve en el año del deslizador, el deslizador va a un año en que se ve; en una ruta, al final del recorrido).
- Las notas con fondo amarillo son tuyas, copiadas tal cual. En otro idioma aparecen traducidas, con un botón para ver tu original.
- **Imágenes y esquemas a pantalla completa:** al tocarlos se abren en grande. Se acercan con la rueda, pellizcando, con doble toque o con + y −; acercados, se mueven arrastrando. Deslizando de lado (o con las flechas) se pasa a la siguiente imagen o esquema del panel. Se cierra con la ✕, con Esc, con «atrás» o deslizando hacia abajo.
- Al final: relaciones con otros elementos, fuentes y quién redactó el texto; y los botones: **Cambiar** (ver *Cambiar elementos y añadir los tuyos*), **Exportar para Claude** (ver más abajo) y, con tus datos conectados, **Borrar** (ver *Borrar u ocultar un elemento*).
- Un elemento (o un texto) que no está en el idioma de la app se ve en el suyo, con un aviso encima del texto: «Este texto solo está en alemán». Si está, pero has cambiado el de otro idioma, el aviso lo dice y permite ver aquel: «Esta traducción no está al día: el texto ha cambiado en alemán. *Ver en alemán*».
- Debajo de las fechas, una marca dice si lo has cambiado en ese dispositivo y aún no está en tu repositorio. Al pulsarla se ve qué has cambiado, y desde ahí se sube o se deshace.
- El botón de las cuatro esquinas, junto a la ✕, pone el panel en **pantalla completa**, para leer con calma (con el texto en una columna y algo más grande). Se sale con el mismo botón, con Esc o con el botón «atrás» del móvil.

## Cambiar elementos y añadir los tuyos

*Cambiar*, en el panel de cualquier elemento (también los que hizo Claude), abre el editor con lo que tiene. Para uno nuevo: ⚙ → *Tus elementos* → *Añadir un elemento*, o botón derecho (en el móvil, mantén pulsado) en el mapa → *Añadir un elemento aquí*.

El editor tiene seis pestañas:

- **Datos:** el título y el resumen (la frase del aviso del mapa), el tipo (evento, desarrollo, persona o época), la categoría, las fechas, el lugar (*Elegir en el mapa*, o sus coordenadas) y la importancia (el tamaño del icono). Las fechas se pueden escribir como `1618-05-23`, `23/5/1618`, `1618` o `44 a. C.`: debajo pone cómo las ha entendido. En *Más opciones*: cuánto tarda el icono en aparecer y en irse, las etiquetas, la fecha en el calendario de la época y *Revisado*, que quita el «sin revisar» del panel.
- **Textos:** el de cada página. *+ Página* (con una sola, *Añadir otra página o fase*, abajo) añade otra; con fechas, es una fase: al abrir el elemento o mover el deslizador se ve la del año que toca. Abajo, moverla de sitio o quitarla. Se escribe en Markdown, y los botones lo hacen por ti: negrita, cursiva, apartados, listas, enlaces a una página web, **a otro elemento** o **a una forma del mapa** (se buscan por su nombre), **notas tuyas** (las del fondo amarillo) e imágenes. *Vista* enseña cómo queda en el panel. Debajo, en un elemento con varias páginas, *Formas que se marcan mientras se lee*: las que elijas se señalan en el mapa con un borde al llegar a esa página (sin elegir ninguna, todas las del elemento se ven algo más intensas, sin borde).
- **Formas:** las manchas, áreas, líneas y rutas del elemento (ver abajo).
- **Relaciones:** elige el tipo y busca el otro elemento. Se ven en los paneles de los dos.
- **Fuentes:** una tarjeta cada una, con su tipo, su referencia, su dirección web y para qué se usó. La referencia es la misma en todos los idiomas (el autor y el título no se traducen); para qué se usó se escribe en cada uno, como los demás textos.
- **Imágenes:** las del elemento, con su autor y su licencia (hacen falta los dos; valen para todos los idiomas, salvo que Claude los haya escrito en cada uno, y entonces se cambia el del idioma elegido). *Añadir una imagen* (también se puede pegar o arrastrar una al texto) la reduce a 1600 píxeles de ancho y le quita los datos que lleva dentro, como el sitio donde se hizo la foto.

Lo que escribes se guarda mientras escribes: si cierras el editor, *Seguir editando* lo retoma (en el panel del elemento, o en ⚙ → *Tus elementos*), también otro día. *Descartar* lo olvida. *Ver en el mapa* lo enseña sin guardarlo, con *Volver al editor*.

### Las formas del mapa

En *Formas* hay una tarjeta por cada una, con un dibujo pequeño. Ahí se le pone nombre (se escribe en el mapa, salvo el de una ruta) y, en *Años, color y borde*: cuándo se ve, si no es toda la vida del elemento; su color, si no es el de la categoría; cuántos kilómetros se difumina su borde (0, un borde nítido); si va también encima del mar, y si solo se ve con el elemento seleccionado. Un área nueva empieza difuminada y solo con su elemento seleccionado.

*Dibujar* (o el dibujo pequeño) lleva al mapa, que mientras tanto se ve plano. *+ Mancha o área*, *+ Línea* y *+ Ruta con fechas* empiezan una nueva. Arriba quedan las herramientas, y abajo sigue el deslizador, para mirar otros años. Con el ratón se dibuja con el botón izquierdo y el mapa se mueve con el derecho (o con la barra espaciadora); en el móvil se dibuja con un dedo, y con dos se mueve y se acerca. Lo dibujado se guarda en cada paso; *Listo* vuelve al editor y *Cancelar* deja la forma como estaba.

En un área:

- **Pincel** y **Goma:** pintan y borran. El grosor se cambia con la barra o con las teclas `,` y `.`. No hace falta seguir la costa: el mar recorta lo que se sale.
- **Contorno:** rodea una zona de una vez y se rellena, o toca punto a punto y acaba en el primero (o con Intro): así salen los lados rectos.
- **Copiar un estado:** toca uno del mapa político, en el año del deslizador, y su forma se añade a la tuya. Una casilla dice si el mapa político deja de dibujarlo mientras tu forma se ve. (Para quitar un estado sin copiar su forma: *Elegir en el mapa un estado que no se dibuje*, en la tarjeta.)
- **Puntos:** arrastra uno para moverlo; el pequeño de en medio de un lado añade otro; *Quitar el punto* (o Supr) quita el elegido. Donde no hay puntos, arrastrar mueve el mapa.

En una línea o una ruta:

- **Trazar:** arrastra para dibujar a mano alzada, o toca punto a punto. Sigue por el extremo marcado; para seguir por el otro, tócalo antes. Un trazo que sale de la línea y vuelve a ella cambia ese trozo.
- **Seguir un río:** toca dónde empieza en un río y hasta dónde lo sigue. Vale pasar de un afluente a otro, y se puede seguir después con *Trazar*. Si ningún río une los dos puntos, van en línea recta.
- **Puntos:** como en un área. En una ruta, el punto elegido puede llevar fecha. Solo hacen falta la primera y la última (al principio, las del elemento); por los demás puntos, la app calcula cuándo se pasa, a paso constante entre dos fechas. En la tarjeta están las fechas que has puesto.

Una letra elige cada herramienta (sale al pasar el ratón por encima) y Ctrl+Z deshace.

**Cambia con el tiempo…** cuenta cómo algo crece o se mueve: di desde qué fecha es distinta, y la app hace otra forma igual, que se ve desde entonces, para que dibujes el cambio encima. La primera acaba justo antes, y la app pasa de una a otra con un fundido.

Las líneas de las fronteras y la geografía (lagos, ríos, marismas) no se dibujan en la app: esas las hace Claude.

### Los idiomas

Se abre en el idioma en que estás leyendo, y arriba se cambia (ES, EN, DE). Un elemento nuevo se guarda solo en el idioma en que lo escribes; en los otros se ve en ese, con un aviso.

Al cambiar un texto que está en varios idiomas, los otros se quedan atrás. Al guardar, la app pregunta cuáles **quedan por traducir** (todos, si no dices nada; si solo has corregido una errata, desmárcalos). Los que queden siguen viéndose, con el aviso de que no están al día. Para ponerlos al día:

- Con Claude: ⚙ → *Para Claude* → *Exportar lo que falta por traducir* junta en un archivo todos los elementos con algo pendiente, también los que están en un solo idioma. Dáselo a Claude, y te devuelve un paquete con las traducciones. No hace falta que hayas subido antes tus cambios: van en el archivo, y el paquete los lleva.
- A mano: en el editor, elige el idioma y cambia el texto (debajo se puede ver el de otro idioma, para copiar los enlaces y las imágenes). Al guardarlo deja de estar pendiente.

### Dónde se guarda

*Guardar…* enseña qué cambia y pregunta dónde:

- **Subir al repositorio** (con un token que puede escribir): la app arma un paquete como los de Claude y lo sube a `paquetes/entrada/`; la GitHub Action lo aplica en uno o dos minutos, y la app, que va mirando, lo descarga y avisa. Mientras tanto ya lo ves. Si no se puede subir (sin conexión, o porque la Action lo rechaza), lo dice y el cambio se queda en el dispositivo: no se pierde nada.
- **Guardar solo en este dispositivo:** se ve ahí enseguida, por encima de tus datos, y sobrevive a las sincronizaciones. ⚙ → *Tus elementos* tiene la lista, con *Subirlos al repositorio* para subirlos todos juntos.

Un cambio deja de estar pendiente cuando tus datos ya lo tienen, llegue por donde llegue: subido desde ahí, desde otro dispositivo o a mano en github.com.

Si has cambiado un elemento que viene en un paquete que solo está en ese dispositivo (ver *Ver un paquete antes de subirlo*), el cambio espera: hay que subir antes el paquete, y la app lo dice y lo ofrece.

**Para subir hace falta un token que pueda escribir,** y conviene tenerlo en **un solo dispositivo**: un token *fine-grained* como el de solo lectura, pero con *Contents* → *Read and write*; pégalo en ⚙ en lugar del otro y pulsa *Conectar* (⚙ dirá entonces «puede leer y escribir»).

**Del móvil al portátil.** En un dispositivo con un token que solo lee, los cambios se quedan en él. Para llevarlos a tus datos: ⚙ → *Tus elementos* → *Descargar una copia* (queda en las descargas del móvil: mándatela como cualquier otro archivo) y, en el dispositivo que puede escribir, ⚙ → *Tus elementos* → *Abrir una copia…* (o arrastra el archivo sobre el mapa) → *Subir al repositorio*. La copia es también un paquete normal: se puede subir en github.com. Cuando el móvil sincroniza, sus cambios se quitan solos; si después de hacer la copia has seguido cambiando algo, eso se queda.

La copia sirve además de **copia de seguridad**: lo que no se ha subido solo está en ese navegador, y se pierde si borras los datos del sitio o desinstalas la app.

### Si algo ha cambiado en dos sitios

Si tus datos cambian por otro lado (otro dispositivo, o un paquete de Claude) mientras tienes cambios sin subir, la app junta los dos: cada dato, cada relación y cada párrafo queda como lo dejó el que lo tocó. Solo pregunta cuando los dos habéis cambiado lo mismo: enseña las dos versiones, con lo que cambió cada una (de una forma, los dos dibujos), y eliges. Hasta entonces se ve la tuya, y el elemento lleva la marca *Hay que elegir versión*.

## Borrar u ocultar un elemento

Con tus datos conectados, el panel de cada elemento tiene **Borrar** (en los datos de ejemplo, solo los que hayas añadido tú; en una vista previa, no). Abre una ventana con lo que tiene el elemento (paneles con sus textos, formas del mapa, relaciones con otros elementos) y lo que puedes hacer con él, según el token del dispositivo (⚙ lo dice):

- **Con el token que puede escribir** (ver *Dónde se guarda*): *Borrar del repositorio* u *Ocultar en este dispositivo*.
- **Con uno que solo lee:** *Ocultar en este dispositivo*; *Descargar el paquete que lo borra*, para subirlo a `paquetes/entrada/` en github.com, como los de Claude; o *Exportar el índice para Claude*, para que Claude prepare el paquete que lo borra, si quieres junto con otros cambios.
- **Uno nuevo que aún no has subido** solo está en ese dispositivo: se quita y ya está (el aviso permite recuperarlo).
- **Uno que viene en un paquete que solo está en ese dispositivo** se puede ocultar, o quitar con todo lo que trae el paquete, en ⚙ → *Paquetes*.
- Si la app aún no sabe qué puede hacer el token (por ejemplo, porque al conectar no había internet), ofrece borrar; si GitHub no la deja, lo dice, ofrece descargar el paquete y lo recuerda.

**Borrar del repositorio:** la app sube a `paquetes/entrada/` un paquete que lo borra con todo lo suyo (también sus imágenes), como cuando subes un cambio; la GitHub Action lo aplica en uno o dos minutos y la app se pone al día y avisa. Se borra en todos tus dispositivos.

- Los textos de otros elementos que lo enlazaban se quedan con las palabras como texto normal; el informe de la Action dice cuáles son.
- Desde la app no se puede deshacer. Con git, sí: el paquete se aplica como un commit, que se puede revertir.
- Para borrar varias cosas a la vez, o lo que trajo un paquete de Claude (también la geografía de detalle), dale a Claude el índice (abajo) y dile qué quieres quitar: prepara un paquete de bajas.

**Ocultar en este dispositivo:** el elemento deja de verse en ese dispositivo (en el mapa, en las marcas del deslizador y en las relaciones de otros elementos), pero sigue en tus datos y en tus otros dispositivos, y sigue oculto al sincronizar. Se guarda en ese navegador, como los ajustes. *Deshacer*, en el aviso, lo vuelve a poner; después, ⚙ → *Ocultos en este dispositivo* tiene la lista, con *Mostrar* en cada uno y *Mostrar todos*. El índice para Claude sigue teniendo los ocultos: son parte de tus datos.

Los avisos de arriba (también los de error) se cierran con su ✕.

## Exportar para Claude

En el panel de cualquier elemento, *Exportar para Claude* descarga un archivo `exportado_<id>.zip` (en un móvil cuyo navegador deje compartir archivos .zip, abre la hoja de compartir; en Android normalmente no, y queda en las descargas) con el elemento tal como está: sus filas, sus textos en cada idioma, sus líneas y áreas, sus relaciones y sus fuentes (las imágenes no, solo de qué son). Dáselo a Claude con el skill del mapa histórico y dile qué quieres: cambiar algo, añadir páginas o traducirlo. Claude te devuelve un paquete normal. Si el elemento tiene cambios tuyos sin subir, van también en el archivo, y Claude los mete en su paquete. El archivo exportado no es un paquete: no lo subas a `paquetes/entrada/` (se rechazaría sin tocar nada). Todo lo que se exporta dice también la dirección y la versión de la app (desde la 0.21.1): el skill la abre con el paquete puesto y mira cómo queda antes de dártelo.

**Lo que falta por traducir:** ⚙ → *Para Claude* → *Exportar lo que falta por traducir* (ver *Los idiomas*, más arriba).

**Una zona del mapa:** botón derecho (o mantener pulsado) en el mapa → *Exportar esta zona para Claude*, para redibujar una región con más detalle (ver «Las fronteras»).

**El índice:** ⚙ → *Para Claude* → *Exportar el índice* descarga (o comparte) un `indice_<fecha>.zip` con la lista de todo lo que hay en tus datos: las ids, títulos, fechas y lugares de los elementos, sus formas y relaciones, tus correcciones de las fronteras, los lugares, los nombres y la geografía de detalle; sin textos ni formas, así que pesa poco. Dáselo a Claude cuando quieras que lo nuevo enlace con lo que ya tienes («véase …» en los textos, relaciones), que no repita algo que ya está, o que borre o cambie varias cosas. Con él, Claude comprueba el paquete antes de dártelo. Lleva también lo que aún no has subido (tus cambios y los paquetes que solo están en ese dispositivo), y lo dice. Tampoco es un paquete: no se sube.

## Ver un paquete antes de subirlo

Los paquetes que prepara Claude (archivos .zip) se pueden mirar en el mapa antes de subirlos al repositorio de datos: ⚙ → *Paquetes* → *Elegir paquete…*, o arrastra el .zip sobre el mapa. La app lo aplica en memoria sobre los datos que estás viendo y abre lo primero que trae. Una barra arriba dice qué es (si es largo, un clic lo enseña entero), cuántas filas añade, cambia o borra y, si encuentra problemas (algo que se añade y ya existe, algo que se cambia y no existe), los lista: ese paquete se rechazaría al aplicarlo. Nada se guarda; *Salir de la vista previa* lo deja todo como estaba. Cómo se aplica un paquete está en el README del repositorio de datos.

El título del paquete sale en el idioma de la app si el paquete lo trae en ese idioma. Los que hacía el skill antes de la 0.19.3 lo traen solo en uno, casi siempre en español.

Desde la barra se puede:

- **Añadir solo en este dispositivo:** el paquete se queda ahí, por encima de tus datos, sin subirlo (ver abajo).
- **Subir al repositorio** (con un token que puede escribir): el .zip va tal cual a `paquetes/entrada/` (si ya se usó ese nombre, con -2, -3…), como si lo subieras en github.com. La vista previa sigue hasta que la GitHub Action lo aplica (uno o dos minutos); entonces la app sincroniza y sale de ella, y lo ves ya en tus datos. Si la vista previa ve problemas, pregunta antes de subirlo; si la Action lo rechaza, lo dice y la barra vuelve a ofrecer subirlo.

En el móvil, mientras hay un panel abierto, la barra se encoge (el título en un renglón y los botones con menos letras) para dejar mapa a la vista; al cerrarlo, se ve entera.

Así puedes pedirle cambios a Claude, mirar cada versión y subir solo la buena. Si el paquete cambia algo que tú también has cambiado en ese dispositivo sin subirlo, la vista previa lo dice y enseña lo tuyo.

### Paquetes que solo están en un dispositivo

Un paquete añadido así se ve como si ya estuviera en tus datos, también sin conexión y después de sincronizar, y sus elementos se pueden cambiar en la app. ⚙ → *Paquetes* tiene la lista, con *Subir* y *Quitar* en cada uno.

- **Una versión nueva** se mira y se añade igual. Si se llama como el que tienes, o añade algo de lo que añade él, lo sustituye: la barra lo dice antes. Lo que hayas cambiado en la app en sus elementos sigue ahí.
- **Al subirlo** se sigue viendo. Cuando la GitHub Action lo aplica, llega a tus datos como cualquier otro, la copia del dispositivo se quita sola y la app lo dice. Da igual desde dónde lo subas, también a mano en github.com.
- **Los cambios que hagas en sus elementos** se guardan en el dispositivo, como los demás, y se pueden subir en cuanto el paquete esté en el repositorio. Si quitas el paquete, se van con él los de los elementos que solo estaban en él; *Recuperar*, en el aviso, lo devuelve todo.
- Si a tus datos llega solo una parte de lo que añade (otra versión del mismo paquete, por ejemplo), deja de verse y la lista lo dice: quítalo.
- Uno que añade algo que tus datos ya tienen no se puede añadir al dispositivo: solo mirar.

## Sin conexión y varios dispositivos

Cada dispositivo, y cada navegador, guarda su propia copia: la app, en cuanto se abre con internet, y tus datos (con sus imágenes) al conectarlos. Sin internet, la app abre con la última copia y lo avisa arriba. Con internet, cada vez que se abre pregunta a GitHub y descarga solo lo que cambió.

**Descargar todo el mapa.** Con la app se guarda todo lo que se ve siempre. Las costas de la prehistoria, el relieve y los biomas pesan más y se guardan según los visitas. El botón de arriba de ⚙ los descarga todos de una vez y dice cuánto falta: unos 25 MB. Puedes cerrar los ajustes y seguir usando el mapa mientras tanto, pararlo y seguir otro día; si se corta la conexión, continúa solo al volver. Al acabar, ⚙ lo dice, y todo funciona sin conexión, en cualquier época y en cualquier sitio.

- Desde entonces, ese dispositivo se mantiene completo: si una versión nueva de la app cambia algo de eso, lo descarga sola al abrirla. Con los datos del móvil, si el navegador lo dice (Chrome en Android), antes pregunta.
- Si te quedas sin conexión sin haberlo descargado y vas a una época o a un sitio que no se ha guardado, la app lo dice, porque la costa que se ve entonces no es la de esa época.

**Al actualizar la app** solo se descarga lo que ha cambiado, casi siempre menos de medio MB. Lo demás, también las épocas y el relieve que hayas visitado, se queda.

Cuánto ocupa cada parte (versión 0.22.0; entre paréntesis, lo que se descarga):

| Parte | En el dispositivo | Cuándo |
| --- | --- | --- |
| Fronteras de todas las épocas | 26,8 MB (8,5) | siempre |
| Mermaid, la biblioteca de los esquemas | 5,8 MB (1,7) | siempre |
| Costas y tierra de hoy | 3,3 MB (1,0) | siempre |
| Ríos, lagos y costas locales | 2,1 MB (0,5) | siempre |
| MapLibre, la biblioteca del mapa | 1,7 MB (0,5) | siempre |
| Letras de los nombres del mapa | 1,5 MB (1,5) | siempre |
| El código de la app | 1,4 MB (0,5) | siempre |
| Hielo | 0,8 MB (0,2) | siempre |
| Lo demás (configuración, ejemplos, iconos, bibliotecas pequeñas) | 0,4 MB (0,1) | siempre |
| **Todo lo de siempre** | **43,7 MB (14,4)** | |
| Costas de la prehistoria | 21,1 MB (7,7) | cada época (unos 0,4 MB), al pasar por ella |
| Relieve | 15,7 MB (15,7) | cada trozo del mapa, al verlo |
| Biomas | 1,3 MB (1,3) | al encenderlos |

Con todo, unos 82 MB. Tus datos van aparte: depende sobre todo de las imágenes y del relieve detallado que añadas.

Los dispositivos no hablan entre sí: todos leen el mismo repositorio de datos, así que lo que añadas allí llega a cada uno la próxima vez que se abra con internet. Solo leen; el único que escribe, si le das un token que puede, es el dispositivo desde el que subes tus cambios, y lo hace como cualquier paquete (un archivo nuevo en `paquetes/entrada/`, que aplica la Action). Lo que cambias en la app y no subes se queda en ese dispositivo (ver *Dónde se guarda*).

La copia vive dentro del navegador (IndexedDB), no en una carpeta que se pueda abrir. Para verla en el ordenador: F12 → *Application* (en Firefox, *Almacenamiento*) → *IndexedDB* → `mapa-historico`. Si borras los datos del sitio, o desinstalas la app en Android, se borran la copia y el token; con internet se vuelve a conectar y se descarga todo de nuevo: la copia es un espejo del repositorio de datos. Lo que **sí** se perdería son tus cambios sin subir y lo que tengas a medias en el editor, que están en otra base (`mapa-historico-cambios`) y en ningún otro sitio: súbelos, o descarga una copia antes. También los paquetes que solo estén en ese dispositivo (`mapa-historico-paquetes`), aunque de esos tienes el .zip. Desconectar los datos en ⚙ no los borra: vuelven a verse al conectar el mismo repositorio.

## Si el mapa va lento

- ⚙ → *Relieve sombreado*: el sombreado se calcula en cada fotograma; apagado, la tarjeta gráfica trabaja menos.
- ⚙ → *Menos resolución (más rápido)* (solo aparece en pantallas de mucha densidad, con dos o más píxeles por punto, como las de muchos portátiles y móviles): el mapa se dibuja con un píxel por punto. Se ve algo menos nítido y la tarjeta gráfica pinta de dos a nueve veces menos píxeles.
- Las dos cosas se guardan en ese dispositivo.
- Si va muy lento en un ordenador con Linux, mira en `chrome://gpu` (o `about:support` en Firefox) si WebGL usa la tarjeta gráfica: si pone que es por software, el mapa lo dibuja el procesador. *Medir rendimiento* también lo dice.

**Medir rendimiento.** Lo que cuesta cada cosa depende mucho del dispositivo, y Claude no puede verlo desde donde programa la app. Ve al sitio y al año en los que el mapa va mal y pulsa ⚙ → *Rendimiento* → *Medir rendimiento*: durante unos 25 segundos el mapa y el deslizador se mueven solos (no toques nada ni cambies de ventana) y al final sale un texto. *Copiar*, y pégaselo a Claude. El texto dice el navegador, la tarjeta gráfica, el tamaño de la pantalla, el sitio y el año que estabas viendo, y los tiempos medidos; no lleva nada de tus textos ni de tu cuenta, y la app no lo envía a ninguna parte. El mapa queda como estaba, también si cancelas.

## Firefox

La app funciona igual en Firefox, también sin conexión. Cambia la instalación:

- **Android:** menú ⋮ → *Añadir a la pantalla de inicio* (o *Instalar*).
- **Windows:** desde Firefox 143, el botón de la barra de direcciones *Añadir pestaña a la barra de tareas* la abre en su propia ventana, con icono en la barra de tareas.
- **Linux:** funciona en una pestaña normal (con un marcador basta). La opción de app existe, pero viene desactivada; se activa en `about:config` poniendo `browser.taskbarTabs.enabled` en `true`.

Al conectar tus datos, Firefox pregunta si el sitio puede guardar datos de forma permanente: responde *Permitir*. Si tienes activado que Firefox borre las cookies y los datos de los sitios al cerrarse, añade una excepción para `https://TU_USUARIO.github.io` (Ajustes → Privacidad y seguridad → Cookies y datos del sitio); si no, la copia se borrará cada vez. Las ventanas privadas no guardan nada.

## Idioma

⚙ → *Idioma*: español, inglés o alemán. Si a un texto le falta la traducción, se muestra en otro idioma y se avisa. Los textos que has cambiado en un idioma y faltan por traducir a los otros, en *Los idiomas* de *Cambiar elementos y añadir los tuyos*.
