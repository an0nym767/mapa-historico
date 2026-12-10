# Cambios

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
