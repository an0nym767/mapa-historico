# Hielo

Generado por `herramientas/importar_hielo.py` el 2026-12-11. No se edita a mano.

- **Últimos 26 000 años: ICE-6G_C (VM5a)**, reconstrucción de los casquetes de hielo de W. R. Peltier (Universidad de Toronto), en la versión de 10′ que distribuye PMIP4 (48 archivos `I6_C.VM5a_10min.<edad>.nc`, `ICE-6G-C.zip`, 1.79 GB, SHA-256 `49377c6352992d2645faff3d8e10e1abe36a738fc20e6bd70fcd418761f16165`). Hay que citar:
  - Argus, D. F., Peltier, W. R., Drummond, R. y Moore, A. W. (2014). The Antarctica component of postglacial rebound model ICE-6G_C (VM5a) based upon GPS positioning, exposure age dating of ice thicknesses, and relative sea level histories. *Geophysical Journal International*, 198, 537-563.
  - Peltier, W. R., Argus, D. F. y Drummond, R. (2015). Space geodesy constrains ice-age terminal deglaciation: The global ICE-6G_C (VM5a) model. *Journal of Geophysical Research: Solid Earth*, 120, 450-487, doi:10.1002/2014JB011176.
- **Antes (hasta hace 120 000 años): el hielo de los biomas** de Beyer, Krapp y Manica (2020) (ver `../biomas/FUENTES.md`), que solo llegan hasta los 60° S; para la Antártida se usa la de ICE-6G_C de hace 26 000 años.
- Proceso:
  - ICE-6G_C se redujo en el ordenador del usuario con `herramientas/extraer_hielo.py` (versión 1): de cada archivo, la máscara de hielo (`sftgif`, que incluye el hielo que flota), la de tierra, la altura de la superficie del hielo y la topografía respecto al mar de cada época.
  - Cada máscara se convierte en polígonos con bordes suaves (`herramientas/vectorizar.py`): se difumina, se amplía con interpolación lineal y se corta por la mitad. Las de ICE-6G_C tienen celdas de 10′ (unos 18 km), pero sus bordes vienen de una rejilla de 1° y salen en escalones de ese tamaño, así que se difuminan 2.5 celdas (unos 46 km); las de los biomas, de 0,5°, 1.5 celdas. No se dibujan casquetes ni huecos de menos de 400 km².
  - 95 mapas: 48 de ICE-6G_C (cada 500 años hasta hace 21 000 y cada 1000 hasta hace 26 000) y 47 de los biomas (cada 2000 años hasta hace 22 000; antes de hace 26 000 años). Al pasar de un mapa al siguiente, la app funde uno con otro.
  - Desde hace 7 000 años, cuando la costa ya era casi la de hoy, el hielo de ICE-6G_C se recorta a la tierra del mapa (más 10 km), salvo en la Antártida: en celdas de 10′ se salía por los fiordos y los estrechos (entre Groenlandia y la isla de Ellesmere, por ejemplo). Antes no se recorta, porque había casquetes sobre plataformas que hoy son mar.
  - El nivel del mar aproximado de cada mapa de ICE-6G_C (en `indice.json`) es el cambio mediano del fondo del mar entre los 40° S y los 40° N, lejos del hielo.
- Límites: ICE-6G_C es un modelo, ajustado a dataciones, a la forma de las costas antiguas y a medidas de GPS; los bordes de los casquetes tienen incertidumbres de decenas a cientos de kilómetros, sobre todo antes del máximo glacial. El hielo de los biomas sale de las simulaciones del clima de Beyer y otros y es más tosco.
