# Cómo se usa

## Abrir e instalar la app

La app está en `https://TU_USUARIO.github.io/mapa-historico/` (una vez activado GitHub Pages, ver [actualizaciones.md](actualizaciones.md)).

- **Windows y Linux (Chrome o Edge):** el icono de instalar en la barra de direcciones, o el menú ⋮ → *Instalar Mapa histórico*. Queda como una aplicación más, con su ventana y su icono.
- **Android (Chrome):** menú ⋮ → *Instalar aplicación* (o *Añadir a pantalla de inicio*).

Instalada o no, funciona sin conexión después de la primera visita.

## Conectar tus datos

Mientras no conectes tu repositorio de datos, la app muestra unos datos de ejemplo (lo indica la etiqueta *Ejemplo* junto al título). Para ver los tuyos, cada dispositivo necesita un token de GitHub de solo lectura:

1. En github.com: tu foto → *Settings* → *Developer settings* → *Personal access tokens* → *Fine-grained tokens* → *Generate new token*. (En los ajustes de la app, el enlace *Crear un token* lleva directamente ahí.)
2. Nombre: por ejemplo «Mapa histórico – portátil». Caducidad: la que prefieras; *No expiration* también vale (GitHub borra los tokens que no se usan en un año).
3. *Repository access* → *Only select repositories* → `mapa-historico-datos`.
4. *Permissions* → *Repository permissions* → *Contents* → *Read-only*. Nada más.
5. *Generate token* y copia el token (empieza por `github_pat_`).
6. En la app: ⚙ → *Repositorio de datos*: `TU_USUARIO/mapa-historico-datos`; *Token de acceso*: pégalo; *Conectar*.

La app descarga los datos y desde entonces, cada vez que se abre con conexión, comprueba si hay cambios y descarga solo lo que cambió. El token se guarda solo en ese navegador; si pierdes un dispositivo, borra su token en GitHub y los demás siguen funcionando.

## El deslizador

- **Arrastrar** mueve el tiempo despacio (modo fino, ×0,1), para afinar.
- **Mantener pulsado medio segundo** y luego arrastrar sigue al dedo 1:1, para saltar lejos. Una barrita bajo la cabecera muestra cuándo se activa.
- **Rueda del ratón o pellizco** sobre la regla, o los botones − y +: zoom, desde unos cien mil años hasta unos pocos días. ↔ muestra todo el rango.
- Con el teclado, sobre la regla: flechas para moverse (con Mayúsculas, más deprisa) y + o − para el zoom.
- Las barras de colores bajo la regla indican dónde hay contenido.

La fecha de arriba se ajusta al zoom: con poco zoom se redondea y lleva ≈, porque un año exacto sería una precisión falsa.

Al arrastrar, el mapa se pone al día tan deprisa como puede el equipo: las fronteras se preparan en segundo plano, y si el deslizador ya está en otro año cuando acaban, se preparan las de ese año, sin pasar por los de en medio. En un equipo lento el mapa salta algunos años mientras arrastras, pero al soltar se queda enseguida en el año del deslizador. Lo mismo con las costas y los biomas de la prehistoria.

## El mapa

- Los símbolos aparecen y se desvanecen con el tiempo. Su forma indica el tipo (círculo: evento; halo difuso: desarrollo; cuadrado redondeado: persona; hexágono: época, como un reino o una dinastía), su color e icono la categoría, y su tamaño el impacto.
- Si no caben todos, se ven los de más impacto; al acercar el mapa aparecen los demás.
- Con el ratón, al pasar por encima de un símbolo se ve un resumen, y al pasar por una ruta, una línea o un área, qué es y a qué elemento pertenece. Un clic abre el panel.
- En el móvil, tocar un símbolo abre su panel; tocar una ruta, una línea o un área muestra qué es, con un botón *Abrir* para ver el panel.
- Una ruta discontinua con un punto es algo que se mueve con el tiempo (un ejército, un viaje, los lugares donde vivió alguien): el punto marca dónde estaba en el año del deslizador.
- Los ríos y lagos llevan su nombre en el idioma elegido: los grandes desde lejos, los demás al acercarse. Algunos cambian de nombre con la época (el IJsselmeer es el Zuiderzee antes de 1932) y los embalses y lagos modernos no aparecen antes de existir.
- Las áreas de un elemento son de tierra: el mar las recorta por la costa. Las que también son de mar (una zona de batallas navales) se dibujan encima del mar.
- Al seleccionar un elemento, sus áreas se marcan con una línea discontinua; las muy difusas (un imperio sin fronteras claras, una zona de influencia), que no tienen un borde que seguir, se intensifican y se rodean de un halo desenfocado.
- La escala, abajo a la izquierda (sobre el deslizador), mide en el centro de la parte de abajo del mapa: con el globo entero a la vista, las distancias cambian mucho de un sitio a otro y es solo orientativa.

## Las fronteras

- Debajo de todo están los estados de cada época, con un color suave cada uno y su nombre.
  - Antes del 3400 a. C. vienen de [historical-basemaps](https://github.com/aourednik/historical-basemaps): mapas del mundo del 123000, 10000, 8000, 5000 y 4000 a. C., cada uno visible hasta el siguiente. Son aproximados, pensados para ver un continente. Donde el mapa daba algo claramente falso, está corregido (los neandertales del mapa del 123000 a. C. no llegan al 10000 a. C., sino hasta hace unos 40 000 años; la lista, en `base/fronteras/FUENTES.md`). Cuando el mar estaba más bajo, cada pueblo de esos mapas se extiende por la tierra que entonces estaba al aire a su lado (los neandertales, por el Doggerland y el canal de la Mancha).
  - Del 3400 a. C. a 1800 vienen de [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria) (proyecto Seshat): cada estado cambia cada pocos años (el Imperio neoasirio crece en varias etapas, cae y lo sustituyen el neobabilónico y el medo). Los estados que formaban parte de otro mayor (los feudos del Reino de Francia, los territorios del Sacro Imperio) llevan su color, y el nombre del conjunto se ve de lejos; al acercarse, los de cada parte.
  - Desde 1800 vienen de [OpenHistoricalMap](https://www.openhistoricalmap.org), mucho más precisos y con las fechas de cada cambio.
  - Donde la fuente de cada época no tiene ningún estado (pueblos y culturas sin estado, regiones sin datos), se ven los de historical-basemaps.
- Las fronteras fijadas son líneas nítidas; las aproximadas (en la Antigüedad y la Edad Media, casi todas), difuminadas. Donde un estado limita con tierra sin estado, su color se desvanece hacia ese borde (con solo líneas, el borde es discontinuo). El mismo estado conserva su color en todas las épocas, y las colonias llevan el de su imperio.
- Con solo líneas, cada estado queda rodeado por las suyas o por las de sus vecinos. Donde dos vecinos dibujaron cada uno su frontera, a pocos km la una de la otra, se ve una sola. Las fronteras por un lago no se dibujan: se ve el agua.
- ⚙ → *Fronteras*: *Automático* (colores suaves; con los biomas de fondo, solo líneas), *Colores suaves*, *Solo líneas* (más marcadas, sin colores) u *Ocultas*. Lo que elijas se guarda en ese dispositivo.
- Si una frontera o un nombre está mal, se corrige en el repositorio de datos (`base/propio/fronteras.geojson`): Claude puede preparar el paquete con la corrección. Si la app encuentra en ese archivo una id que parece de una frontera y no existe, lo dice en ⚙ → *Avisos de los datos*.
- La atribución de los mapas (Natural Earth, historical-basemaps, Cliopatria, OpenHistoricalMap, ICE-6G_C y, con los biomas, Beyer y otros) está en el botón ⓘ de abajo a la derecha.

## El paisaje (biomas)

- ⚙ → *Paisaje* → *Biomas* colorea la tierra con la vegetación natural de cada época: selva, bosque templado, taiga, sabana, estepa, desierto, estepa-tundra, tundra, hielo… Sale una leyenda abajo a la derecha (se puede plegar), y un clic en el mapa dice qué bioma hay ahí y para qué año es el mapa del modelo.
- Viene de un modelo del clima y de la vegetación ([Beyer, Krapp y Manica, 2020](https://doi.org/10.1038/s41597-020-0552-1)): es la vegetación que permitía el clima, sin agricultura ni talas, no un mapa de lo que había. Hay un mapa cada 2000 años hasta hace 22 000 años y cada 1000 después, hasta la época preindustrial; entre dos mapas, uno se funde con el siguiente. Las celdas miden unos 55 km; los bordes entre biomas se dibujan suavizados, con la misma anchura en km en todas las direcciones (cerca del polo las celdas son estrechas y, sin eso, los biomas salían en rayas).
- Donde el modelo no tenía tierra pero con las costas de la prehistoria la había (sobre todo en plataformas muy llanas, como la del norte de Siberia), los biomas se extienden con los de alrededor, en manchas. Un clic ahí dice el bioma, pero no el tipo exacto.
- El hielo no es parte de los biomas: es su propia capa (ver abajo). Con los biomas, un clic en el hielo dice de qué época es su mapa.
- Con los biomas, las fronteras automáticas pasan a solo líneas, para que se vea el paisaje.
- Los datos (algo más de 1 MB) se descargan la primera vez que se encienden y desde entonces funcionan sin conexión.

## El relieve

- ⚙ → *Relieve sombreado* (encendido por defecto) sombrea montañas y valles, encima de los colores de los estados y de los biomas. Viene de GEBCO_2026, el modelo del terreno y del fondo del mar de GEBCO y Seabed 2030, en celdas de unos 3,7 km: sirve para ver el terreno de una región, no para detalles de pocos km.
- Se descarga a trozos, solo lo que se ve, y desde entonces funciona sin conexión. Lo que elijas se guarda en ese dispositivo.

## El hielo y el mar de cada época

- Los casquetes de hielo de cada época se ven siempre: los de los últimos 26 000 años, de la reconstrucción ICE-6G_C (un mapa cada 500 o 1000 años); los de antes, hasta hace 120 000 años, de los biomas. Entre dos mapas, el hielo que llega o se va se funde poco a poco.
- Hasta hace unos 7000 años el mar estaba más bajo (en el último máximo glacial, hace unos 21 000 años, unos 120 m) y había tierra donde hoy hay mar: Gran Bretaña unida al continente (el Doggerland), el canal de la Mancha seco, Beringia entre Siberia y Alaska, la Sonda, Sahul, el golfo Pérsico. Al llevar el deslizador tan atrás, la costa cambia con la época: cada 500 o 1000 años hasta hace 26 000; antes, cada 2000. Junto a los casquetes, el peso del hielo hundía la tierra y el mar entraba donde hoy no llega (hace 10 000 años, en buena parte de Finlandia; hace 8000, alrededor de la bahía de Hudson). Los lagos y el Caspio se ven como hoy.
- Cada costa se descarga la primera vez que hace falta (unos 130 kB) y desde entonces funciona sin conexión. Son aproximadas: sirven para ver qué estaba al aire, no para trazar una costa exacta.
- La atribución (ICE-6G_C, Spratt y Lisiecki, GEBCO) está en el botón ⓘ.

## Los paneles

- Arriba, las fechas y, si aporta algo, la fecha en el calendario de la época.
- Los elementos con varias fases tienen flechas: al pasar de fase, el deslizador salta a ella; y al mover el deslizador con el panel abierto, la fase cambia sola. Algunos elementos tienen además páginas sin fechas (imágenes, un esquema), que se recorren con las mismas flechas.
- Los enlaces subrayados normales llevan a otros elementos del mapa.
- Los enlaces de color con subrayado discontinuo son una ruta, una línea o un área del mapa: al pasar por encima se resalta en el mapa, y al pulsarlo el mapa la enseña (si no se ve en el año del deslizador, el deslizador va a un año en que se ve; en una ruta, al final del recorrido).
- Las notas con fondo amarillo son tuyas, copiadas tal cual. En otro idioma aparecen traducidas, con un botón para ver tu original.
- Al final: relaciones con otros elementos, fuentes y quién redactó el texto.
- El botón de las cuatro esquinas, junto a la ✕, pone el panel en **pantalla completa**, para leer con calma (con el texto en una columna y algo más grande). Se sale con el mismo botón, con Esc o con el botón «atrás» del móvil.

## Ver un paquete antes de aplicarlo

Los paquetes que prepara Claude (archivos .zip) se pueden mirar en el mapa antes de subirlos al repositorio de datos: ⚙ → *Ver un paquete antes de aplicarlo* → *Elegir paquete…*, o arrastra el .zip sobre el mapa. La app lo aplica en memoria sobre los datos que estás viendo y abre lo primero que trae. Una barra arriba dice qué es, cuántas filas añade, cambia o borra y, si encuentra problemas (algo que se añade y ya existe, algo que se cambia y no existe), los lista: ese paquete se rechazaría al aplicarlo. Nada se guarda; *Salir de la vista previa* lo deja todo como estaba. Cómo se aplica un paquete está en el README del repositorio de datos.

## Sin conexión y varios dispositivos

Cada dispositivo, y cada navegador, guarda su propia copia: la app (unos 39 MB, con el mapa, las fronteras y las letras; unos 12 MB de descarga, porque viajan comprimidos; los biomas, algo más de 1 MB, solo si se encienden) en cuanto se abre con internet, y tus datos al conectarlos. Sin internet, la app abre con la última copia y lo avisa arriba. Con internet, cada vez que se abre pregunta a GitHub y descarga solo lo que cambió.

Los dispositivos no hablan entre sí: todos leen el mismo repositorio de datos, así que lo que añadas allí llega a cada uno la próxima vez que se abra con internet. Solo leen, nunca escriben, de modo que no puede haber conflictos.

La copia vive dentro del navegador (IndexedDB), no en una carpeta que se pueda abrir. Para verla en el ordenador: F12 → *Application* (en Firefox, *Almacenamiento*) → *IndexedDB* → `mapa-historico`. Si borras los datos del sitio, o desinstalas la app en Android, se borran la copia y el token; con internet se vuelve a conectar y se descarga todo de nuevo. Nada de esto se pierde de verdad: la copia es un espejo del repositorio de datos.

## Si el mapa va lento

- ⚙ → *Relieve sombreado*: el sombreado se calcula en cada fotograma; apagado, la tarjeta gráfica trabaja menos.
- ⚙ → *Menos resolución (más rápido)* (solo aparece en pantallas de mucha densidad, con dos o más píxeles por punto, como las de muchos portátiles y móviles): el mapa se dibuja con un píxel por punto. Se ve algo menos nítido y la tarjeta gráfica pinta de dos a nueve veces menos píxeles.
- Las dos cosas se guardan en ese dispositivo.
- Si va muy lento en un ordenador con Linux, mira en `chrome://gpu` (o `about:support` en Firefox) si WebGL usa la tarjeta gráfica: si pone que es por software, el mapa lo dibuja el procesador.

## Firefox

La app funciona igual en Firefox, también sin conexión. Cambia la instalación:

- **Android:** menú ⋮ → *Añadir a la pantalla de inicio* (o *Instalar*).
- **Windows:** desde Firefox 143, el botón de la barra de direcciones *Añadir pestaña a la barra de tareas* la abre en su propia ventana, con icono en la barra de tareas.
- **Linux:** funciona en una pestaña normal (con un marcador basta). La opción de app existe, pero viene desactivada; se activa en `about:config` poniendo `browser.taskbarTabs.enabled` en `true`.

Al conectar tus datos, Firefox pregunta si el sitio puede guardar datos de forma permanente: responde *Permitir*. Si tienes activado que Firefox borre las cookies y los datos de los sitios al cerrarse, añade una excepción para `https://TU_USUARIO.github.io` (Ajustes → Privacidad y seguridad → Cookies y datos del sitio); si no, la copia se borrará cada vez. Las ventanas privadas no guardan nada.

## Idioma

⚙ → *Idioma*: español, inglés o alemán. Si a un texto le falta la traducción, se muestra en otro idioma y se avisa.
