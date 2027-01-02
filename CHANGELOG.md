# Cambios

## 0.23.0 · 2 de enero de 2027

- **Inclinar el mapa mucho más, y con cielo.** El tope pasa de 60° a 80°, y desde unos 72° se ve el horizonte: encima hay cielo, y a lo lejos el suelo se aclara hasta fundirse con él. De lejos, el globo sigue rodeado de espacio. Con el teclado, Mayús y + o Mayús y −, también con un panel abierto.
- **A lo lejos, menos árboles y dunas.** Con el mapa inclinado, los signos de los biomas se amontonaban al fondo en una franja oscura. Ahora lo lejano lleva menos y más pequeños, y lo cercano, algunos más: en toda la pantalla hay más o menos los mismos.
- **Las flechas mueven siempre el mapa,** aunque lo último que se pulsara fuera el panel o el deslizador (antes solo si era el mapa). Para el texto del panel están Mayús y ↑ o ↓, y para el año, la coma y el punto. Mientras escribes, en el buscador y en los diálogos siguen haciendo lo suyo.
- **Volver con Z lleva al sitio, no solo al panel.** Si se iba a mano de un elemento a otro (moviendo el mapa y el deslizador, como hay que hacer con los que no tienen enlaces), Z abría el panel del anterior, pero el mapa y el año se quedaban en los del segundo. También cuentan los enlaces a una forma del mapa, y cuando no hay adónde volver, lo dice. La Y vale igual que la Z, porque en un teclado alemán con el sistema en español la tecla de la Z da una Y.
- **Otros atajos:** B pliega y despliega la leyenda de los biomas (y cada dispositivo se acuerda de cómo la dejaste); X, que abría los ajustes, también los cierra.
- **Las fuentes del mapa (ⓘ), en una caja,** con una por línea. Salían seguidas a todo lo ancho, y empujaban la leyenda fuera de la pantalla.
- **La pantalla de carga, en el idioma de la app.** Usaba el del navegador si en ese dispositivo nunca se había elegido otro en los ajustes.
- Con el mapa inclinado, un enlace a algo que había quedado detrás de la cámara podía no mover el mapa.
- Al exportar una zona con el horizonte a la vista, lo del fondo no entra.
- Arreglado: si la app se cerraba o se recargaba justo al guardar un elemento en el editor, o mientras se subía, lo ya guardado volvía a salir como algo a medias; y al cambiarlo otra vez preguntaba con qué versión quedarse, como si hubiera cambiado en dos sitios.

## 0.22.0 · 29 de diciembre de 2026

- **Buscar.** La lupa, junto a ⚙ (o la tecla S), encuentra todo lo que tiene nombre en el mapa: tus elementos y sus formas, los lugares, los estados, los pueblos y las culturas, los ríos, los lagos y la geografía de detalle; en cualquiera de los tres idiomas y sin acentos. Cada resultado lleva el símbolo de lo que es y sus años, y primero sale lo que existe en el año que se ve. Al elegir uno, el mapa va hasta ello; el año solo cambia si en el de ahora no existe, y *Volver* te devuelve adonde estabas. También se puede escribir un año.
- **Descargar todo el mapa.** El botón de arriba de ⚙ guarda en el dispositivo las costas de la prehistoria, el relieve y los biomas (unos 25 MB), para que todo funcione sin conexión en cualquier época y sitio. Dice cuánto falta, se puede parar y seguir otro día, y desde entonces el dispositivo se mantiene completo solo. Sin conexión y sin haberlo descargado, la app avisa si la costa de esa época no está guardada: antes se quedaba otra sin decir nada.
- **Las versiones nuevas solo descargan lo que cambia.** Cada una volvía a bajar la app entera (unos 14 MB) y borraba las costas y el relieve que habías visitado. Ahora, casi siempre, menos de medio MB, y lo visitado se queda. Si la descarga se corta, la siguiente sigue por donde iba. La primera visita también baja menos.
- **Atajos de teclado:** S, buscar; X, ajustes; P, V y R, fronteras, biomas y relieve; la coma y el punto, una marca de la regla atrás o adelante (con Mayúsculas, diez); T, la línea del tiempo; F, el panel a pantalla completa; Mayúsculas y las flechas, pasar de página y moverse por el texto del panel; + y −, el zoom, también sin pulsar antes en el mapa. «?» enseña la lista. Se pueden apagar en ⚙.
- **Volver al elemento de antes.** Z vuelve al elemento desde el que se llegó a este, y Mayúsculas + Z, otra vez al siguiente, cada uno como se dejó: la página, por dónde se iba leyendo, el año y el mapa. En el panel, unas flechas hacen lo mismo, también en el móvil.
- **El nombre de un territorio alargado, en varios sitios.** El Imperio romano solo lo llevaba en Hispania, y en Italia no se sabía qué era aquello. Ahora, al acercarse, sale también ahí, en la Galia, en los Balcanes, en Anatolia, en Egipto y en África. Uno más o menos redondo lo sigue llevando una vez.
- **La franja de las manchas, de cerca, suave en todos los navegadores.** Según cuál, salía muy clara, y con el borde en escalera.
- **Inclinar el mapa con el ratón:** arrastrando con el botón derecho, o con Ctrl. En el móvil sigue siendo con dos dedos, y con el teclado, Mayúsculas + ↑ y ↓.
- **Sin el arco blanco a lo lejos** al inclinar el mapa con los biomas, entre los zooms 5 y 6: era la otra cara del mundo, que se dibujaba delante de lo que sí se ve.
- **La escala ya no salta.** Crecía con el zoom y, cuando no cabía junto al deslizador, se ponía encima. Ahora su recuadro mide siempre lo mismo y no se mueve.
- **Todos los textos, en los tres idiomas.** Faltaban las fuentes del botón ⓘ, los botones del zoom, por qué no vale un paquete y los avisos de los datos. Un script comprueba que no se cuele otro.
- El aviso de que hay una versión nueva sale también si la app llevaba abierta desde la primera visita.

## 0.21.1 · 27 de diciembre de 2026

- **Cada trozo suelto de un territorio lleva su nombre.** Un estado o un pueblo lo escribía una sola vez, en su parte mayor: los trozos de Sicilia que eran de Cartago parecían otro estado, y las tramas de Córcega y Cerdeña no decían de quién eran. Ahora, al acercarse a un trozo, sale el nombre en él, desde que cabe y sin quedar pegado a otro igual; de lejos sigue habiendo uno solo. También en tus correcciones.
- **Tierras que desaparecían bajo el mar.** A algunos zooms, el mar tapaba trozos de tierra: en el 5, Cuba, Jamaica, La Española, Honduras y Nicaragua; en otros, la península del Labrador o parte de Célebes. Pasaba en unas 130 teselas del mapa, hasta el zoom 9.
- **Las etiquetas de lo muy pequeño** (las casas de un poblado, los hornos de un taller) no salen hasta que lo que nombran se distingue: con el zoom 5 había un «Fogones y hornos» flotando sobre media región.
- **Lo secundario ya no se cuela en el sitio de lo principal.** Si el icono de una ciudad no cabía por un píxel (chocaba con el nombre de un vecino), salía en su lugar el de su templo o su cementerio, que es más pequeño. Ahora, en el mismo sitio, o sale el más importante o ninguno, y el «+N» los cuenta.
- **Al llegar por un enlace a una tumba o a un edificio,** el mapa se acerca hasta que se ve bien (antes se quedaba a cientos de metros).
- **Lo que se exporta para Claude** dice la dirección de la app, para que el skill pueda abrirla con el paquete puesto y mirar cómo queda antes de dártelo.

## 0.21.0 · 27 de diciembre de 2026

- **Solo los estados llevan línea y color.** Las fuentes mezclan estados con pueblos, culturas de la arqueología, imperios de las estepas y zonas de influencia, y todos parecían tener fronteras. Se han revisado uno a uno los unos 3000 nombres, de todas las épocas. Lo que no era un estado lleva ahora una trama fina de rayas que se apaga hacia su borde y deja ver el bioma; hacia el mar o hacia un estado no se apaga, porque ahí se sabe hasta dónde llegaba. Los nombres de los pueblos, las culturas y las ciudades sin un gobierno común van en cursiva, a lo largo de su territorio, y en el globo se tuercen con él.
- **Al pulsar ahí, la app dice qué había** (el nombre, qué era y de qué fuente sale, o que está puesto a mano), y no que no hay ningún estado.
- **Los pueblos de la Antigüedad, en su sitio:** unos 350 (galos, britanos, íberos, ilirios, germanos, sármatas, bereberes, árabes…), más de la mitad donde los sitúa el Barrington Atlas. Sustituyen a las culturas de otra época o de otro sitio que tenía historical-basemaps (Hallstatt y La Tène, al revés). Hasta dónde llegaba cada uno es aproximado.
- **Los pueblos ya no van y vienen.** historical-basemaps se olvida de algunos en unos mapas sí y en otros no; si en su sitio no hay nadie, siguen. También los de África, Arabia y Siberia, que esos mapas dejan de dibujar en 1530, y los árabes, los malayos y los nómadas del Sáhara, que olvidan durante siglos. En América, de 1492 a 1530 se ven los pueblos uno por uno, y no solo hasta 1500, y los que llevaban el nombre de una región o de un gobierno de hoy (Nunavik, Akaitcho) llevan el suyo. Los inuit, los mapuches y los tuaregs están en su sitio también después.
- **Errores claros de las fuentes, corregidos.** Se han comparado los nombres, los sitios y las fechas de unos 1100 estados y 900 pueblos con lo que dicen Wikipedia y Wikidata, y se ha repasado quién mandaba en cada época en unas 300 ciudades. Cliopatria ponía a Atenas en la Liga del Peloponeso, su rival; llamaba «Condado de Ribagorza» a Pamplona (y, de 1034 a 1040, a León), «Electorado de Tréveris» al Palatinado y «Reino de Arlés» al ducado de Borgoña; daba Capadocia a los otomanos desde 1344, y tenía las dinastías de Egipto hasta medio siglo fuera de sitio. En historical-basemaps, toda Groenlandia era de Noruega en el 1000, y los sotho vivían en el delta del Níger (son los urhobos). `base/fronteras/FUENTES-CLIOPATRIA.md` y `FUENTES.md` dicen cada cambio y su motivo.
- **Menos años en blanco.** Muchos territorios conocidos se quedaban sin nadie: la Liga de Delos y la de Corinto, Italia entre 476 y 493 (Odoacro), Corea antes del 200 a. C., Inglaterra al irse los romanos, Transoxiana antes de Tamerlán, el sultanato de Guyarat, la Baja Nubia de los reyes de Kerma. Y ciudades que quedaban unos kilómetros fuera de su propio estado (Asuán en el Imperio Nuevo, Hattusa, Pekín con los Han) están ya dentro. Y donde las fuentes se dejan un sitio solo unos años (hasta 12, porque van por fechas sueltas), sigue ahí quien lo tenía hasta que llega el siguiente. De los huecos de menos de un siglo y más de 30 000 km² entre un estado y otro había unos 215 antes de 1789; quedan unos 40, casi todos donde no se sabe bien quién mandaba.
- **Nombres más claros** en español y en alemán, comparados con los de Wikidata: Zhao Posterior, los protobúlgaros, el Reino nazarí de Granada, los suiones.
- **El hielo, sin escalones** al acercarse. La superficie de cada época es la misma, con un 1 % de diferencia como mucho.
- **Los lagos cambian por etapas.** El Chad, el mar de Aral, el Bonneville, el Lahontan, el mar Muerto y el Lisán, el Texcoco, el Lop Nor, el Flevo, el Fucino, el Copais, el Victoria y otros pasaban de un tamaño a otro de golpe; ahora, por pasos, también el mar Caspio. `base/aguas/FUENTES.md` dice de dónde sale cada paso y cuáles son una interpolación. El mar Muerto de antes de 1979 estaba mal dibujado y está corregido.
- **Los territorios sueltos de los Habsburgo en Suabia** (de 1305 a 1799) eran trozos de tres celdas de la rejilla de Cliopatria. Se han comparado con sus ciudades: se han quitado los que no corresponden a nada, la Baja Hohenberg, Oberndorf y Villingen tienen su forma, y los demás son óvalos, sin fingir un contorno. También los trozos así de pequeños de los demás estados.
- **En tus datos** (esquema 15): `clase` dice qué era una forma tuya, o cambia la de una de la capa base si no estás de acuerdo con alguna.
- La app guarda menos veces lo mismo al mover el tiempo: aunque ahora hay cientos de pueblos más, un año se prepara casi tan deprisa como antes.

## 0.20.0 · 26 de diciembre de 2026

- **Las fronteras de antes de 1800 cierran.** En las fuentes, los contornos de dos vecinos casi nunca casan, y en el mapa quedaban líneas a medias y rendijas. Ahora van todas encajadas en un solo mosaico: los huecos de menos de unos 50 km se reparten entre los vecinos, cada estado llega justo hasta la costa de su época y cada línea separa dos estados. Los huecos grandes se quedan, porque ahí ninguna fuente tiene un estado.
- **Sin escalones.** Las líneas de Cliopatria venían de imágenes con píxeles de unos 8 km. Se han suavizado (ningún punto se mueve más de 6,5 km). Las de OpenHistoricalMap no: son exactas, y muchas fronteras modernas van de verdad en línea recta o a escalones.
- **Las fronteras que siguen a un río grande van por él** (el Rin y el Danubio de los romanos, el Oxus, el Tajo), y no unos km al lado. Si al otro lado no hay ningún estado, el color llega justo hasta el río; con solo líneas, se ven a trazos encima del agua.
- **En Europa, desde 1649, las fronteras son las de OpenHistoricalMap**, mucho más detalladas. El Sacro Imperio sigue como estaba. Fuera de Europa, Cliopatria hasta 1800, como antes: ahí OpenHistoricalMap adelanta algunos estados uno o dos siglos.
- **Al pulsar tierra sin estado, la app lo dice**, con el nombre de las fuentes que ha mirado para ese año.
- **Las etiquetas de las formas pequeñas (tumbas, casas) van en su sitio.** Salían hasta a 100 m de su forma, porque su punto se redondeaba. Ahora van dentro si caben y, si no, pegadas a ella: debajo o, si ahí tapan un icono, otro nombre o la forma de al lado, encima o a un lado. En una forma de muchas piezas cuenta el conjunto. Las de las formas grandes no cambian.
- **Coordenadas con más decimales.** Al elegir un sitio en el mapa muy de cerca, el editor guarda hasta 7 (antes 4: unos 10 m). El skill también los usa en los planos de edificios y tumbas.
- Arreglado: si la app no se enteraba de que habías levantado un dedo del deslizador, el siguiente toque contaba como un segundo dedo y cambiaba el zoom en vez de mover el tiempo (tampoco se podía activar el modo directo).
- Las ids de las formas de Europa de 1649 a 1800 cambian: de `clio-…` a `ohm-…`. Si tienes una corrección con una de las antiguas, la app avisa en los ajustes.
- `base/fronteras/FUENTES-COSIDAS.md` explica de dónde sale cada línea y qué se le ha hecho.

## 0.19.3 · 25 de diciembre de 2026

- **Un paquete se puede añadir solo a este dispositivo** desde la vista previa, sin subirlo: *Añadir solo en este dispositivo*. Se ve por encima de tus datos, también sin conexión, y sus elementos se pueden cambiar. ⚙ → *Paquetes* tiene la lista, con *Subir* y *Quitar*. Una versión nueva del mismo paquete sustituye a la que hay; cuando el paquete llega a tus datos, la copia se quita sola. Un cambio hecho en la app en uno de sus elementos se puede subir después del paquete, no antes: la app lo dice.
- **El título de la vista previa, en tu idioma.** Los paquetes lo traían en uno solo. Desde ahora el skill lo escribe en los tres, y corto; los paquetes que hace la app con tus cambios, también. Uno que ya tengas hecho lo sigue enseñando como lo trae. Si es largo, se ven tres renglones y, al pulsarlo, entero.
- **Lo que se señala en el mapa, en tres niveles.** Al seleccionar un elemento, sus formas se ven solo algo más intensas; las que nombra la página que lees llevan además un borde discontinuo; y la de un enlace del texto, al pasar por encima o pulsarlo, un borde continuo y un halo. Antes, seleccionar un elemento ya les ponía el borde a todas, y no se notaba cuál era la del enlace.
- **Las áreas de los elementos, encima de las marismas, los oasis y las depresiones** de la geografía de detalle, que las tapaban (la mancha de los rechit en el delta). El mar, los lagos y los ríos siguen yendo encima. El relieve, si está encendido, da ahora sombra también a los oasis y las marismas.
- **Al pulsar un enlace a una forma,** se queda señalada cuatro segundos aunque el ratón o el dedo se vayan (antes podía apagarse antes de que el mapa llegara), y después mientras el ratón siga encima.
- **En el móvil, en la vista previa de un paquete,** la barra se encoge mientras hay un panel abierto, y un enlace a una forma la encuadra en el trozo de mapa que queda a la vista (antes quedaba detrás del panel).

## 0.19.2 · 25 de diciembre de 2026

- **Cuándo sale la información de las rutas, las líneas y las áreas**, a elegir en ⚙ para cada dispositivo: al pasar el ratón por encima (como hasta ahora), solo con un clic (y un doble clic abre el elemento) o cuando el ratón lleva dos segundos quieto encima. Con el dedo: con un toque, y el botón *Abrir* (como hasta ahora) o dos toques abren el elemento; o manteniendo pulsado, y un toque lo abre. Los símbolos siguen igual.
- **Las formas con fecha, justo en sus años.** Una ruta de 1900 a 1800 a. C. se seguía viendo hasta 1600 con la regla del tiempo alejada (y hasta 1790 de cerca), porque se le daba el mismo margen que a los símbolos, que es para que un suceso breve no se escape al mirar siglos. Ahora se ve desde su primer año hasta el último, y ni uno más. Las manchas, las áreas y las líneas, también: antes aparecían y se iban poco a poco a los dos lados de su fecha (hasta 5 años); ahora se desvanecen en sus últimos años. Si una sigue a otra, se funden, como hasta ahora.
- **Las relaciones entre dos elementos nuevos se guardan.** Si añadías dos elementos y desde el primero ponías una relación con el segundo, no salía en la app ni se subía (al revés, sí). Si alguna que pusiste no aparece al actualizar, hay que ponerla otra vez.
- **Las fuentes y los créditos, en tu idioma** (esquema 14). Iban en un solo texto para todos los idiomas, casi siempre en español: la lista de fuentes del final de cada panel y para qué se usó cada una, el autor y la licencia de las imágenes, y de dónde sale una forma de la geografía de detalle. Ahora pueden ir en los tres. El skill los escribe así, y en el editor, para qué se usó una fuente se escribe en el idioma elegido, como lo demás. Lo que ya tienes se sigue viendo como estaba hasta que un paquete lo traduzca (el skill sabe hacerlo).
- **La leyenda de los biomas** enseña el color que se ve en el mapa (antes, uno algo más vivo) y el signo que lleva cada bioma al acercarse. La tundra es más parda, y se distingue mejor del hielo. En un móvil tumbado, la leyenda abierta ya no se sale de la pantalla.
- **Los oasis llevan palmeras**, huertos y alguna charca, y el borde difuminado, como los pantanos. Lo pone la app: los que ya tienes salen así sin tocar los datos.
- Al ver una imagen a pantalla completa, el autor y la licencia van en su renglón, debajo del pie, y no pegados a él.
- Esc cierra el menú del botón derecho y los avisos del mapa que se quedan abiertos.

## 0.19.1 · 25 de diciembre de 2026

- **El deslizador va suelto.** Según tus tres mediciones, mover y ampliar el mapa ya iba bien (de 47 a 60 fotogramas por segundo), así que no hace falta bajar la resolución. Lo lento era mover el tiempo (15 y 9 por segundo en el portátil, 24 en el móvil), porque se rehacía casi todo en cada año por el que pasaba el deslizador. Ahora:
  - solo se rehace lo que cambia en la parte del mundo que se ve y, de los elementos y sus formas, solo donde están;
  - lo que hay que rehacer va por tandas: hasta que lo de un año no está en el mapa, no se pide lo de otro, y al soltar el deslizador se va derecho a su año;
  - los biomas se pintan nueve veces más deprisa, y recortar el mar con una zona de geografía cuesta cinco veces menos;
  - mientras se mueve, los biomas van con la mitad de detalle y las costas de la prehistoria sin lo que mide menos de un píxel; al parar, enteros.

  En la máquina de pruebas, con tus mismas vistas, de 11 a 23 pasos por segundo a entre 39 y 49, y el mapa está en su sitio 1 segundo después de soltar, en lugar de 1,5 a 4. Al parar, el mapa es el mismo que antes.
- *Medir rendimiento* dice también cuántas veces por segundo se pone al día el mapa al mover el deslizador, y cuánto va por detrás.
- Arreglado: al saltar a otro año justo cuando llegaban las fronteras, a veces se quedaban los nombres de los estados del año anterior.
- Arreglado: si el móvil le quitaba el mapa a la app (al pasar un rato a otra) mientras se estaba preparando algo, al volver se quedaba en negro hasta recargarla.
- Arreglado: si una zona de geografía separaba un trozo de mar del resto, las islas de ese trozo quedaban debajo del agua.
- Arreglado: al encender, apagar y volver a encender los biomas mientras se descargaban por primera vez, no salían hasta recargar la app.

## 0.19.0 · 24 de diciembre de 2026

- **Dibujar en el mapa.** El editor de cualquier elemento tiene una pestaña nueva, *Formas*, con sus manchas, áreas, líneas y rutas. *Dibujar* lleva al mapa, con el ratón o con el dedo:
  - **Manchas y áreas:** se pintan y se borran con un pincel, se rodean con un contorno (de una vez o punto a punto) o se les mueven los puntos. Se ven como van a quedar, con su borde difuminado y recortadas por la costa.
  - **Copiar un estado** del mapa político: se toca y su forma pasa a la tuya, y el mapa político deja de dibujarlo mientras la tuya se ve (si quieres).
  - **Líneas y rutas:** a mano alzada, punto a punto o **siguiendo un río** entre dos puntos, con sus curvas y pasando de un afluente a otro.
  - **Rutas con fecha solo donde la sabes** (esquema 13): cuándo se pasa por los demás puntos lo calcula la app, y lo dice al tocarlos.
  - Se puede deshacer y rehacer; lo que llevas dibujado se guarda en cada paso, y se sube con lo demás del elemento.
- **Una forma que cambia con el tiempo:** *Cambia con el tiempo…* la sigue con otra desde el año que digas, que empieza igual y se dibuja encima.
- Cada forma lleva su nombre en los tres idiomas, sus años, su color, lo difuminado que está su borde, si va también encima del mar y si solo se ve con su elemento.
- **Cada página puede marcar sus formas.** Mientras se lee, en el mapa se señalan solo las que elijas en *Textos*, y no todas las del elemento. (La columna `resaltar` ya estaba en los datos, pero la app no la usaba.)
- *Ver qué has cambiado* y la pregunta de *Hay que elegir versión* enseñan los dibujos, el de antes y el de ahora.
- Las formas pueden cruzar el meridiano 180.
- Arreglado: si una mancha que solo se ve con su elemento seleccionado quitaba un estado del mapa político, el estado faltaba también cuando la mancha no se veía, y quedaba un hueco.
- Arreglado: no se podía guardar en la app un elemento con un texto que usa la imagen de otro.
- Un enlace a una forma muy pequeña (el plano de una tumba) acerca el mapa hasta que se ve.

## 0.18.1 · 24 de diciembre de 2026

- **Los ríos desembocan y nacen como deben.** Donde un río llega al mar se abre un poco; la línea de la costa ya no lo cruza, ni su orilla se pinta sobre el agua. Hacia su fuente se estrecha poco a poco hasta desaparecer, en lugar de acabar en redondo. Vale para los de la capa base y para los de tus datos, y con la costa que se ve en cada año: la de hoy, la de cada época, las locales (el golfo Pérsico de hace 5000 años) y las que dibuja una zona de geografía. Un río que se queda a menos de 4 km del mar llega solo hasta él.
- **Los pantanos van debajo de cualquier mar**, también del que dibuja una zona de geografía, y de los lagos y los ríos; los oasis y las depresiones, igual. El nombre se escribe en la parte que asoma. Una `tierra` de tus datos se le quita al mar en vez de pintarse encima: se ve como la de al lado (con sus biomas y sus fronteras) y puede tener pantanos.
- **Los ríos de la capa base y las zonas de geografía.** Los de dentro y los de fuera de los años de una zona se preparan ahora de la misma manera. Si una capa falla, las demás se ponen igual, y una zona corregida se vuelve a recortar sin recargar la app.
- Los nombres de los ríos siguen su curva, y no se escriben sobre el mar que había entonces.
- Si los datos se leen dos veces a la vez (se abre un paquete mientras se sincroniza, por ejemplo), se queda siempre lo último que se ha pedido; y cambiar de idioma mientras se leen ya no se pierde.
- **Menos trabajo para la tarjeta gráfica:** en cada fotograma, un tercio menos de órdenes de dibujo (en el delta del Nilo, de 397 a 252, aun con las capas nuevas), sin cambiar nada de lo que se ve. Al abrir la app con una zona de geografía, los ríos salen antes.

## 0.18.0 · 23 de diciembre de 2026

- **Cambiar cualquier elemento en la app**, también los que hizo Claude: *Cambiar*, en su panel, abre un editor nuevo con sus datos, sus páginas o fases (añadir, quitar y ordenar), sus textos, sus relaciones, sus fuentes y sus imágenes. Es el mismo con el que se añaden los tuyos. Las formas del mapa, en la 0.19.
  - El texto tiene botones para la negrita, los apartados, las listas, los enlaces a otros elementos y a formas del mapa (se buscan por su nombre), las notas tuyas y las imágenes, y una vista de cómo queda.
  - Una imagen se añade desde el dispositivo, se pega o se arrastra al texto; se reduce sola y pierde los datos que lleva dentro, como el sitio de la foto.
  - Se abre en el idioma, la página y el texto que estás leyendo.
- **Los cambios se guardan en el dispositivo** y se ven enseguida, por encima de tus datos. Con un token que puede escribir se suben, uno a uno o todos juntos; si algo falla al subirlos, no se pierde nada. El panel y ⚙ → *Tus elementos* dicen qué has cambiado, y dejan verlo, deshacerlo o subirlo.
- **Del móvil al portátil:** ⚙ → *Tus elementos* → *Descargar una copia* saca tus cambios en un archivo; se abre en otro dispositivo para seguir con ellos o subirlos. Sirve también de copia de seguridad.
- **Si algo ha cambiado en dos sitios** (aquí y en tus datos), la app junta los dos cambios, párrafo a párrafo, y solo pregunta cuando los dos tocan lo mismo, con las dos versiones a la vista.
- **Lo que queda por traducir** (esquema 12). Al cambiar un texto en un idioma, los otros quedan marcados (salvo que digas que era una errata); el panel avisa de que esa traducción no está al día y enseña la que sí. ⚙ → *Para Claude* → *Exportar lo que falta por traducir* lo junta todo para dárselo a Claude, con tus cambios sin subir.
- Las notas literales pueden estar escritas en cualquiera de los idiomas, no solo en el del elemento.
- Al llegar datos nuevos, el panel abierto se queda por donde ibas leyendo; y recargarlos cuesta mucho menos con manchas detalladas.
- Un elemento nuevo que dejaste a medias con el editor de antes sigue ahí.
- «Exportar para Claude» incluye también los elementos que enlazan sus textos.

## 0.17.4 · 23 de diciembre de 2026

- **El mapa va bastante más fluido.** En una máquina de pruebas sin tarjeta gráfica, alrededor del doble de fotogramas por segundo al mover el mapa y al acercarse, y de dos a tres veces y media más al mover el tiempo; las pausas que se notaban como tirones casi han desaparecido. Se ve igual que antes. Lo que ha cambiado por dentro:
  - los árboles, las matas y los juncos se calculan una sola vez por cada trozo del mapa, en otro hilo, y los pinta la tarjeta gráfica; antes se rehacían todos cuatro veces por segundo mientras se movía el mapa;
  - al mover el deslizador solo se rehace lo que empieza o acaba en ese año; antes, buena parte del mapa en cada paso;
  - las capas vacías (la mayoría, en cada sitio y cada año) ya no cuestan nada;
  - el relieve detallado, las costas de la prehistoria, las manchas y los bordes suaves se preparan en otros hilos, y las manchas ocupan mucha menos memoria en la tarjeta gráfica;
  - el globo pasa a mapa plano entre los zooms 5 y 6, donde no se nota (el zoom se puede cambiar en `config/ajustes.csv`, `mapa.zoom_plano`).
- **Medir rendimiento** (⚙ → *Rendimiento*). Durante unos 25 segundos mueve el mapa y el tiempo en el sitio en el que estás y mide lo que cuesta cada cosa en ese dispositivo. Sale un texto para copiar y pasárselo a Claude; no se envía nada. Si el navegador está dibujando sin la tarjeta gráfica, lo avisa.
- **Ríos sin esquinas.** Todos los ríos y los uadis se dibujan como una curva suave que pasa por los puntos que hay en los datos. No añade detalle, solo quita los picos; los archivos y lo que se exporta para Claude no cambian.
- **Manchas, áreas, líneas y rutas de otro color que el símbolo** (esquema 11). Por defecto siguen siendo del color de la categoría, pero una forma puede llevar el suyo (`color`), para cuando el de la categoría no se distingue del bioma que tiene debajo. El símbolo no cambia. El skill sabe medir si una mancha se distinguirá, y proponer otro color.
- Arreglado: en el móvil, al volver a la app después de usar otras, a veces faltaban los elementos, las parcelas y los juncos hasta mover el deslizador.

## 0.17.3 · 23 de diciembre de 2026

- **Las parcelas más pequeñas de los cultivos, otras cuatro veces más grandes:** en Egipto, de cuatro a seis hectáreas (unos 140 × 370 metros); hacia el norte, algo menos. Se parten al acercarse hasta el zoom 11.

## 0.17.2 · 23 de diciembre de 2026

- **Las parcelas más pequeñas de los cultivos son dieciséis veces más grandes:** en Egipto, de una a dos hectáreas (unos 65 × 170 metros, en lugar de 15 × 40); hacia el norte, algo menos. Se parten al acercarse hasta el zoom 12; desde ahí, solo se ven más grandes.

## 0.17.1 · 22 de diciembre de 2026

- **Áreas de bioma** (esquema 10). Tus datos pueden decir qué vegetación hay en un sitio y en unos años, por encima de la que da el modelo del clima, que en celdas de 55 km no ve la vega de un río en el desierto. Se ven con los biomas encendidos; al pulsarlas, el aviso dice qué son, sus fechas y de dónde sale su forma.
- **Dos biomas nuevos, que no salen del modelo:** la **llanura inundable** (la vega de un río o un delta), con papiros y juncos, y la **tierra de cultivo**, un mosaico de parcelas pequeñas como el de las imágenes de satélite. Están en `config/biomas.csv`, y en tus datos puedes añadir otros (un arrozal, por ejemplo). Salen en la leyenda solo si tienes áreas suyas.
- **Los cultivos se extienden poco a poco.** Un área puede ir creciendo entre dos años (y retirándose entre otros dos): de cerca, parcela a parcela, por manchas que crecen; de lejos, con el color cada vez más opaco. Cada parcela se pinta entera, así que el borde de los cultivos va en escalones.
- **Bordes suaves.** De cerca, la vega (y cualquier área que no sea de cultivos) se difumina en el paisaje de alrededor, más cuanto más ancha es; `difusa` dice cuánto, si se quiere otra cosa.
- **Pantanos y marismas, más verdes** y con el borde difuminado; las matas de juncos ya no salen cortadas en él. Van debajo de los ríos y del mar, así que llegan justo hasta la costa. El color se puede cambiar en `config/ajustes.csv` de tus datos (`geografia.color_pantano`).
- **La vega, del relieve.** Con el skill, un recorte de GEBCO basta para sacar la llanura de un río y por dónde va de verdad su cauce, que se cambia para toda la historia. «Exportar esta zona para Claude» lleva ahora también las alturas del terreno (las de tu relieve detallado, si lo tienes ahí, o las de la app), así que para un valle ancho no hace falta el recorte, y los ríos y los lagos de todos los años.
- **Las manchas, de cerca:** la franja de color que queda junto al borde mide siempre lo mismo en la pantalla. Antes medía siempre los mismos kilómetros y, en una mancha muy difusa, de cerca lo llenaba todo.
- Los nombres de los ríos redibujados en una zona de geografía se escriben también cuando el río tiene muchas curvas, y un río con otro nombre en tus datos ya no da un aviso si queda entero dentro de una.

## 0.17.0 · 22 de diciembre de 2026

- **Texturas de los biomas al acercarse.** Encima de los colores aparecen signos pequeños, como en los atlas: árboles redondos en los bosques templados, conos en la taiga, acacias en la sabana, matas en la estepa, arbustos en el matorral, dunas y piedras en el desierto. Empiezan a verse hacia el zoom 4,5; están fijos en el mapa, y cuando un bioma cambia con los años, cambian poco a poco. Se apagan en ⚙.
- **Ríos con anchura.** De cerca, los ríos grandes son una cinta de agua con sus orillas y no una raya. La anchura es una estimación tosca (de su caudal medio y del grosor que les da Natural Earth; ver `base/aguas/FUENTES.md`).
- **Zonas de geografía** (esquema 9). Una región puede cambiar, en unos años, la costa, los ríos y los lagos de la capa base por los de tus datos, más detallados o de otra época. Las prepara el skill a partir de «Exportar esta zona para Claude», que en la prehistoria lleva ahora también el mar de cada época. Con un recorte de GEBCO, la costa de la prehistoria puede tener unos 500 m de detalle en lugar de 4 km.
- **Relieve detallado de una región** (esquema 9). El skill lo hace con un recorte de GEBCO, después de preguntar la resolución y decir cuántos MB pesa cada opción. Solo cambia esa región; de lejos, y en el resto del mundo, el relieve es el de siempre.
- Los ríos de tus datos admiten `ancho` (en metros).
- Arreglado: si movías el año mientras aún se descargaban los biomas, se quedaban los del año anterior hasta mover otra vez el deslizador.
- Arreglado: un paquete subido desde la vista previa con un nombre sin fecha delante se aplicaba, pero la app no se enteraba y seguía en la vista previa.

## 0.16.0 · 22 de diciembre de 2026

- **Indicador de carga en el deslizador.** Junto al año (y en la pastilla, si está recogido), un anillo pequeño gira mientras la app sigue preparando algo: las fronteras, los biomas, la costa de la prehistoria o el dibujo del mapa. Sale solo si tarda más de tres décimas, y al pasar por encima dice qué falta.
- **«+3»: elementos escondidos cerca.** Cuando varios elementos están tan juntos que sus símbolos chocarían, el mapa solo dibuja el más importante. Ahora ese lleva un distintivo con cuántos más hay a su alrededor; al pulsarlo, el mapa encuadra el grupo y aparecen (los que sigan juntos llevan su propio distintivo).
- **Subir un paquete desde la vista previa.** Con un token que puede escribir, la barra de la vista previa tiene «Subir al repositorio»: el .zip va a `paquetes/entrada/` (con otro nombre si ese ya se usó) y, cuando la GitHub Action lo aplica, la app sincroniza y sale de la vista previa. Si la vista previa ve problemas, avisa antes; si la Action lo rechaza, lo dice y la barra vuelve a ofrecerlo.
- **Al seguir un vínculo, el zoom que le toca.** El mapa encuadra las áreas y rutas del elemento en ese año; si no tiene, va a un zoom según su importancia (de un continente a una comarca). También se aleja: de una villa a un imperio.
- **Manchas de cerca.** Una mancha mucho más grande que la pantalla ya no tiñe todo el mapa: al acercarse, su interior se apaga poco a poco y queda una franja suave por dentro de su borde. Seleccionada, se ve entera.
- **«Su área en el mapa, solo al seleccionarlo».** Casilla en el panel de los elementos con áreas o manchas: marcada, solo se ven con su panel abierto. Se guarda en este dispositivo. En los datos, `solo_seleccion` = `si` en un área hace lo mismo por defecto (esquema 8).
- **Al pulsar el mapa con los biomas:** además del bioma, la altura media del terreno (de los datos del relieve, en celdas de unos 4 km). En el mar o en un lago ya no sale un bioma.

## 0.15.0 · 19 de diciembre de 2026

- **Redibujar una región con más detalle.** En el menú del mapa (botón derecho; en el móvil, mantener pulsado), *Exportar esta zona para Claude* guarda (o comparte) lo que hay en pantalla y en una franja alrededor, de los años de la ventana del deslizador y un margen antes y después: las fronteras de la capa base, la costa, los ríos, los lagos y tus correcciones de ahí, también las regiones que ya redibujaste. Con ese archivo, Claude (con el skill del mapa histórico) redibuja la región en los periodos que le pidas y te da un paquete con una **zona** (esquema 7 de los datos): en esos años, dentro de ella, la app no dibuja nada de la capa base (ni colores, ni líneas, ni nombres), sino esas fronteras. Es la manera de arreglar de verdad, donde te interese, los huecos y las formas raras de Cliopatria. Para que no se note el empalme:
  - **en el espacio:** en el borde de la zona solo hay línea donde fuera se ve otro estado (o ninguno); donde sigue el mismo, no hay costura. El skill sabe dónde llegan al borde las fronteras de fuera, para continuarlas dentro;
  - **en el tiempo:** con el margen de años y las zonas que ya tienes (que cuentan en lugar de la capa base), el skill compara lo que dibuja con lo de justo antes y justo después. Si después redibujas una época más tardía de la misma región, empieza donde acaba la anterior y parte de sus líneas. Dos zonas no pueden tener la misma tierra en los mismos años: el skill lo comprueba.
  - Las líneas de tus formas de fronteras ya no se dibujan por el mar (el contorno de una forma de una zona pasa un poco al mar; de lejos, ancha y difuminada, la línea habría asomado por la costa), y su nombre se escribe en tierra.
- **Atenas en el siglo XV.** Cliopatria dejaba Ática y Beocia en la Corona de Aragón hasta 1458. Ahora son del Ducado de Atenas de 1388 a 1455 y otomanas desde 1456 (`herramientas/cliopatria_partes.csv`; las fuentes, en `base/fronteras/FUENTES-CLIOPATRIA.md`).
- **Menos fronteras falsas junto a la costa.** Al importar Cliopatria, una línea al otro lado de un estrecho, de un golfo o de un lago ya no cuenta como vecina: la costa tosca de un estado frente a la de otro se dibujaba a veces como frontera (en el mar de Mármara, por ejemplo). Los colores de los estados no cambian: la importación conserva los de la anterior.
- **Corregido: el promontorio canópico se veía de color tierra en medio de Egipto** (del 5300 a. C. al 800): la tierra que había donde hoy está la bahía de Abukir se dibujaba encima de los colores de los estados. Ahora es parte de la costa de esa época, debajo de ellos, y lleva el color del estado que la tiene.
- El skill: «Redibujar una región» en `SKILL.md` y `scripts/region.py`; `referencias/fronteras.csv`, al día.

## 0.14.0 · 19 de diciembre de 2026

- **Borrar u ocultar.** *Borrar*, en el panel de un elemento, abre una ventana de la app (antes era la del navegador, que solo tenía Aceptar y Cancelar) con lo que tiene el elemento y lo que se puede hacer, según el token del dispositivo:
  - con el token que puede escribir: *Borrar del repositorio* (como en la 0.12) u *Ocultar en este dispositivo*;
  - con uno que solo lee: *Ocultar en este dispositivo*, *Descargar el paquete que lo borra* (para subirlo en github.com) o *Exportar el índice para Claude* (para que prepare el paquete, si quieres con otros cambios).
  - Si la app aún no sabe qué puede hacer el token, ofrece borrar; si GitHub no la deja, lo dice, ofrece descargar el paquete y lo recuerda para la próxima vez.
- **Ocultar en este dispositivo:** el elemento deja de verse ahí (en el mapa, en las marcas del deslizador y en las relaciones de otros elementos), pero sigue en tus datos y en tus otros dispositivos, y sigue oculto al sincronizar. *Deshacer*, en el aviso; después, ⚙ → *Ocultos en este dispositivo*, con *Mostrar* (y *Mostrar todos*). El índice para Claude los sigue teniendo.
- **⚙ dice qué puede hacer el token** de ese dispositivo: «puede leer y escribir» o «solo puede leer», con *Comprobar*. La app lo prueba al conectar sin escribir nada: pide a GitHub subir un archivo sin contenido, que rechaza por incompleto si el token puede escribir y por falta de permiso si no.
- **Los avisos se cierran con su ✕.** En el móvil, el error de borrar con un token de solo lectura se quedaba en pantalla. Y allí usan todo el ancho, con el botón debajo del texto: antes el texto se apretaba en una columna estrecha.
- **Abajo, nada pisa el deslizador.** La escala, la leyenda de los biomas y el ⓘ de los créditos se ponen al lado del deslizador, en el borde de la pantalla, si caben; si no, encima, con aire. Al recogerlo, bajan al borde. A la derecha, la leyenda y el ⓘ van en fila o, en el móvil, uno encima del otro. En pantallas estrechas la escala es algo más corta.
- **Capa base: sin rellenos del mismo estado.** Donde Cliopatria u OpenHistoricalMap no tienen ningún estado, se ven los de historical-basemaps; pero a veces lo que rellenaba era el mismo estado, más ancho, junto al de la fuente principal, con un borde entre los dos. Así salía el borde que cruzaba Egipto en el 3000–2000 a. C.: el Egipto de historical-basemaps llegaba al mar Rojo y a Libia, alrededor del Egipto del Nilo de Cliopatria. Revisados uno a uno 124 casos (`herramientas/rellenos_mismo_estado.csv`):
  - en la mayoría (113) se quita el relleno junto al estado: su extensión la decide la fuente principal, más precisa (Egipto, Aksum, Cartago, Elam…);
  - en 3, lo que rellena es tierra del estado que la fuente principal no dibuja, y se une a él, con su color y su nombre y sin borde: la estepa kazaja del Imperio ruso, el Fezán y partes de Arabia del Imperio otomano y el desierto occidental del Jedivato de Egipto;
  - en 8 son estados distintos y se quedan (Sudán y Sudán del Sur, Egipto y el Sudán anglo-egipcio, Francia y su zona de ocupación en Alemania…).

  Los colores no cambian. La regla, en `base/fronteras/FUENTES.md`; cada caso, con su motivo, en la lista.
- **Corregido: el desvanecido de los bordes se veía sobre el mar.** Donde el borde de un estado contra tierra sin estado llega a la costa (o a un lago), su desvanecido dejaba una mancha color tierra sobre el agua, de unas decenas de km (desde la 0.12). Ahora el agua lo tapa.
- El skill y el ejemplo: `sustituye` ya no nombra el relleno de Egipto, que no existe.

## 0.13.0 · 18 de diciembre de 2026

- **Corregido: los biomas, en bloques al acercarse en el móvil.** El cambio del desenfoque de la 0.10 no bastaba: los bloques venían de la precisión de la GPU del móvil. MapLibre lee las imágenes del mapa con una posición de precisión media, que en los móviles es un número de 16 bits. En la imagen de los biomas, de 2880 píxeles de ancho para todo el mundo, esa posición solo puede caer cada 0,7 a 1,4 píxeles, así que el filtro lineal no suaviza y se ven escalones de un píxel de la imagen (unos 14 km). En el escritorio esa precisión es de 32 bits y no se notaba. Ahora la app hace que MapLibre lea las imágenes con precisión alta, como ya hace con el relieve (`js/precision.js`). Arregla también las manchas difusas, que de muy cerca se veían en cuadritos tenues. Probado emulando en el escritorio lo que hace la GPU de un móvil.

## 0.12.0 · 18 de diciembre de 2026

- **Bordes difusos sin cuñas.** En el mapa político, el color de un estado se desvanece hacia la tierra sin estado con un mapa de calor: un punto cada 5 km a lo largo del borde, cada uno una campana de Gauss de 19 km, que juntas dan una franja lisa. Antes era una línea muy ancha y desenfocada; de cerca medía más que sus propios tramos y, en las curvas, sus uniones se plegaban y dejaban cuñas y rayas del color del estado al otro lado del borde (en Panonia, en el 470, a zoom 8).
- **Escala más clara:** una barra en cuatro tramos, como la de los mapas de papel, con el 0, la mitad y el final; mide en el centro del mapa.
- **Imágenes y esquemas a pantalla completa:** al tocarlos en un panel. Zoom con la rueda, pellizcando, con doble toque o con + y −; arrastrar para moverse; deslizar de lado (o las flechas) para pasar a la siguiente imagen del panel; se cierra con la ✕, Esc, «atrás» o deslizando hacia abajo.
- **Recoger el deslizador:** deslizando su cabecera hacia abajo, tocando la rayita de arriba o con la T, se queda en una pastilla con la fecha; deslizándola hacia arriba, tocándola o con la T, vuelve. Se acuerda en cada dispositivo.
- **Borrar cualquier elemento desde la app:** *Borrar*, en su panel (con tus datos conectados). Tras un aviso con lo que se va (paneles, formas, imágenes, relaciones), sube a `paquetes/entrada/` un paquete que lo borra con todo lo suyo, y la app se pone al día cuando la Action lo aplica. Hace falta el token que puede escribir; con uno de solo lectura, lo dice y ofrece descargar el paquete. Los textos que lo enlazaban se quedan con las palabras como texto normal: un enlace a un elemento que no existe ya no impide aplicar un paquete (es un aviso).
- **Exportar el índice para Claude** (⚙ → *Para Claude*): la lista de todo lo que hay en tus datos (ids, títulos, fechas, lugares, formas, relaciones, correcciones, nombres, geografía), sin textos ni formas. Con él, Claude enlaza lo nuevo con lo que ya tienes, no repite lo que ya está y prepara paquetes que borran o cambian varias cosas (o lo que trajo un paquete), comprobados contra lo que existe.
- **Geografía de detalle:** lagos, pantanos, oasis, depresiones, ríos, canales, uadis, cataratas, pozos, montes… de la región que estudias, cada uno con sus años y su fuente, en `base/propio/geografia.geojson` de los datos. Los dibuja Claude con el skill, en los mismos paquetes que los elementos. Se ven a partir de un zoom y en sus años, y un clic dice qué son, con un botón al elemento al que pertenecen.
- **Un área puede ocupar el lugar del mapa político** (`sustituye`): mientras se ve entera, las formas importadas que nombra no se dibujan, y sus vecinos se desvanecen hacia ella. El panel lo dice. En el ejemplo, la mancha del Imperio Antiguo de Egipto sustituye a las formas de Egipto de Cliopatria de esos años, que con sus bordes nítidos sobraban.
- **Esquema 6 de los datos:** la geografía de detalle (antes `base/propio/agua.geojson`, que solo admitía ríos y lagos y estaba vacío), `sustituye` en las geometrías, y los enlaces a elementos que no existen como aviso. El repositorio de datos trae el validador, el script de los paquetes, el esquema y el skill al día.
- **El skill:**
  - pregunta, si no está claro, si cada área es una mancha difusa, un borde o las dos cosas, y nunca pone `sustituye` sin preguntar;
  - reparte el contenido entre elementos enlazados («véase el cementerio de Abidos»), con enlaces que se pueden pulsar, también a elementos que ya tienes (con el índice);
  - dibuja la geografía de detalle (`p.geografia`, y `catarata()` para la raya que cruza el río);
  - prepara paquetes que borran, comprobados contra el índice.
- **El delta del Nilo de la Antigüedad:** los brazos canópico (hasta hacia el 900) y pelusíaco (hasta el siglo I), por los yacimientos de su orilla; el lago Mareotis, mucho mayor, hasta hacia el 1000; y el promontorio canópico, que se hundió bajo la bahía de Abukir después del siglo VIII. Los brazos de Rosetta y Damieta se llaman bolbitino y fatnítico hasta el 900. Las fuentes, en `base/aguas/FUENTES.md`.
- **Corregido: el Imperio Antiguo de Egipto empezaba en el 2500 a. C.** Cliopatria pasa del período dinástico temprano al Imperio Antiguo en el 2500 a. C.; empieza hacia el 2686 a. C., con la III dinastía (Djoser, Snefru y Keops ya son del Imperio Antiguo). Corregido al importar, con `herramientas/cliopatria_correcciones.csv` (la lista, en `base/fronteras/FUENTES-CLIOPATRIA.md`).

## 0.11.0 · 15 de diciembre de 2026

- **Tus elementos, hechos a mano en la app** (sin Claude): ⚙ → *Tus elementos* → *Añadir un elemento*, o botón derecho (en el móvil, mantener pulsado) en el mapa → *Añadir un elemento aquí*. Un editor con el tipo, la categoría, el título, el resumen, las fechas (que se pueden escribir como `23/5/1618` o `44 a. C.`, y dice cómo las entiende), la importancia, el lugar (*Elegir en el mapa*), un texto y las fuentes. Se escribe en el idioma de la app; en los otros, el elemento se ve en ese idioma con un aviso.
  - *Ver en el mapa* lo enseña en la vista previa de los paquetes, con *Volver al editor*.
  - *Guardar y subir* arma un paquete como los de Claude y lo sube a `paquetes/entrada/` con la API de GitHub; la app mira el informe de la GitHub Action y, en cuanto se aplica, sincroniza y avisa (si se rechaza, dice el motivo y ofrece volver al editor). Hace falta, en ese dispositivo, un token con *Contents: Read and write*; sin él, o sin tus datos conectados, el paquete se descarga para subirlo a mano.
  - Desde su panel, *Cambiar* abre el editor con lo que tiene (también *Borrar el elemento*). Lo escrito se guarda mientras se escribe.
- **Exportar para Claude**, al final del panel de cada elemento: un `exportado_<id>.zip` con el elemento tal como está (filas, textos en cada idioma, líneas y áreas, relaciones y fuentes) para dárselo a Claude, que prepara el paquete que lo cambia, le añade paneles o lo traduce. En el móvil se abre la hoja de compartir.
- **Esquema 5 de los datos:** admite elementos en un solo idioma (los hechos a mano). El repositorio de datos trae su validador al día, y el skill sabe usar los elementos exportados (y comprobar un paquete contra ellos) y cambiar o traducir los de un solo idioma.
- **Costas de la prehistoria sin escalones:** la costa de cada época es ahora la curva de nivel del mar de entonces, interpolada entre las celdas de 2′ de la topografía, con las esquinas redondeadas; antes era el contorno de las celdas, que en los fondos casi planos (el canal de la Mancha) hacía largas rectas con dientes. Los archivos pesan algo menos. Con las costas nuevas se han rehecho los biomas, los ríos y lagos de cada época y las fronteras de la prehistoria.
- Los avisos de otro idioma nombran el idioma en el de la app («Dieser Text liegt nur auf Spanisch vor», no «auf Español»).

## 0.10.0 · 13 de diciembre de 2026

- **Ríos y lagos de cada época** (`base/aguas/`, de `herramientas/importar_aguas.py`; las fuentes, en `base/aguas/FUENTES.md`):
  - **Los lagos tienen sus años.** Uno de hoy no se ve mientras lo cubre el hielo de la época, el mar o un lago mayor, ni antes de existir: el Zuiderzee ya no sale hace 24 000 años, ni los nombres de los lagos encima del hielo. El IJsselmeer, desde 1932; el lago Victoria, seco hace unos 17 300–14 700 años.
  - **Lagos que ya no existen:** el Megachad (hace 11 000–5500 años, unos 350 000 km²), el lago Bonneville en sus cuatro niveles, el Lahontan, el Lisán del valle del Jordán y el lago Tulare, con la orilla en la curva de nivel de GEBCO de su nivel de entonces; el mar de Aral de 1960 y cómo se secó hasta partirse, el lago Chad antes de los años 70, los lagos del valle de México en 1519 y el Lop Nor, de los lagos históricos de Natural Earth; el Haarlemmermeer, el Fucino, el Copais (con el desecado micénico), el Flevo y el Almere, y el lago Bafa, dibujados a mano.
  - **Ríos de la prehistoria:** los ríos de hoy que llegan al mar siguen por la plataforma que estaba al aire hasta la costa de entonces (el Rin, el Támesis y el Sena por el canal de la Mancha; el Tigris y el Éufrates por el golfo Pérsico hasta Ormuz; los de la Sonda, Beringia, Sahul…): 163 cauces, sacados de la topografía de GEBCO con el método «Priority-Flood + ε» (`herramientas/cauces.c`). Se ven con el mismo estilo que los demás ríos.
  - **Los ríos y los lagos van debajo del mar:** el mar de cada época los tapa donde entonces había mar (un río de hoy no cruza el golfo que había donde ahora está su delta).
- **Costas locales con fechas**, además de la subida general del mar: el golfo Pérsico hasta Nasiriya y Amara hace unos 6000 años (la reconstrucción reciente) y el avance del delta hasta hoy; el golfo de Latmos (Mileto, Priene, Miunte, Heraclea), Éfeso y Troya junto al mar; el golfo Maliaco en las Termópilas; el delta del Po desde los etruscos; el Zuiderzee de 1170 a 1932; y el Caspio de la prehistoria (el jvalínico, que hace unos 17 000–14 500 años cubría el doble que hoy y desaguaba en el mar Negro, y la regresión de Mangyshlak). Unas salen de la topografía de GEBCO y otras están dibujadas a mano a partir de las reconstrucciones publicadas; todas, con sus fuentes en `base/aguas/FUENTES.md`. La app las dibuja encima del mar de cada época, con su costa, filtradas por el año en la GPU.
- **Fronteras de la prehistoria:**
  - **Homo sapiens llega a cada región en su época.** El mapa del 123000 a. C. de historical-basemaps se ve hasta el 10 000 a. C. y solo ponía a Homo sapiens en el norte y el este de África; desde que la 0.9 quitó a los neandertales hace 40 000 años, Europa y Asia se quedaban vacías. Ahora Homo sapiens está desde el principio en toda África y Arabia, y llega al sur y el sudeste de Asia hace unos 60 000 años, a Australia y Nueva Guinea hace 50 000, al norte de Eurasia hace 45 000, a Europa con el fin de los neandertales, a Japón hace 38 000 y a América hace 16 000, según los yacimientos más antiguos aceptados de cada región (`herramientas/fronteras_poblamiento.csv`, con el porqué de cada fecha en `base/fronteras/FUENTES.md`). Las islas lejanas (Madagascar, Nueva Zelanda, Islandia, el Caribe…) siguen sin nombre. El nombre de Homo sapiens se escribe en cada continente (y solo en los años en que está allí).
  - **Corregido: fronteras cortadas en la tierra que estaba al aire** (la captura del golfo de Suez seco, hace unos 16 700 años). Algunas líneas de los mapas extendidos eran también la costa de un mapa posterior, y la marca de costa, que es una por línea, las dejaba sin dibujar. Ahora esas líneas se duplican y cada copia se clasifica con lo suyo. Además, en lo extendido ya no quedan huecos sin entidad, con su borde (que con colores se veía como una mancha del color de la tierra): ni alrededor de los islotes de hoy (Baréin, Qeshm…, en el golfo Pérsico seco), ni donde se juntan tres entidades (al este de Ormuz), ni a lo largo del antimeridiano (Beringia). Las islas de hoy que el mapa no dibuja (Qeshm, Wrangel…) son de la entidad de al lado si entonces estaban unidas a ella, y lo que entonces era una isla al otro lado del mar (un banco, Nueva Caledonia…) ya no es de la entidad más cercana. La orilla de un lago sigue siendo costa.
- **Corregido: los biomas, en escalera al acercarse en el móvil.** El desenfoque que suaviza los bordes lo hacía el filtro del canvas (`ctx.filter`), que Firefox para Android no aplicaba. Ahora lo hace el código, en el hilo que pinta los biomas, igual en todos los navegadores; ese hilo hace también el PNG, si puede.
- El skill tiene al día sus listas: `rios_lagos.csv` dice en qué años se ve cada lago (columna `existe`) y `fronteras.csv` trae las formas nuevas de Homo sapiens.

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
