# Costas de la prehistoria

Generado por `herramientas/importar_costas.py` el 2026-12-15. No se edita a mano.

- **Las costas de hoy** (Natural Earth, ver `../fisica/FUENTES.md`) valen para los últimos 7000 años: la app las usa desde el año -5300.
- **Antes**, el mar estaba más bajo. La costa de cada época sale de dónde estaba cada lugar por encima o por debajo del mar de entonces: la topografía de hoy con el fondo del mar, más lo que ha cambiado desde entonces.
  - Topografía de hoy: **The GEBCO_2026 Grid - a continuous terrain model for oceans and land at 15 arc-second intervals** (ver `../relieve/FUENTES.md`), reducida a celdas de 2′ con `herramientas/extraer_relieve.py` (`GEBCO_2026.nc`, SHA-256 `71ceeb56a4b917a3f2d9fe3c6da8e7c5c5e6d8185b373eca6bac9a4d61cb3223`).
  - **De hace 7.5 mil a hace 26 mil años: ICE-6G_C (VM5a)** (Peltier, Argus y Drummond, 2015; Argus y otros, 2014; ver `../hielo/FUENTES.md`), versión de 10′ de PMIP4 (`ICE-6G-C.zip`, SHA-256 `49377c6352992d2645faff3d8e10e1abe36a738fc20e6bd70fcd418761f16165`): cuánto más alto o más bajo estaba cada lugar respecto al mar de su época (la bajada del mar y lo que se hundió o se levantó la corteza por el peso del hielo), en celdas de 30′, interpolado. 33 épocas: cada 500 años hasta hace 21 000 y cada 1000 hasta hace 26 000.
- **Antes, hasta hace 120 mil años: solo la bajada del mar**, sin los movimientos de la corteza, según la curva de Spratt y Lisiecki (2016), columna `SeaLev_shortPC1` (siete reconstrucciones, hasta hace 430 000 años; `spratt2016-noaa.txt`, SHA-256 `02f56f02f709b70ac70fe5e403326272e19b42bf34ee9b1bba3b8322e1375dc1`; NOAA, estudio 19982, doi:10.25921/rd66-5820), en los años de los mapas de los biomas (cada 2000 años). Cita: Spratt, R. M. y Lisiecki, L. E. (2016). A Late Pleistocene sea level stack. *Climate of the Past*, 12, 1079-1092, doi:10.5194/cp-12-1079-2016. Su incertidumbre es de unos 10 m (1σ). Las épocas con el mar a menos de 5 m comparten costa. Comparada con ICE-6G_C donde están las dos (m):

  | edad (miles de años) | ICE-6G_C | Spratt y Lisiecki |
  |---|---|---|
  | 8 | -5 | -9 |
  | 10 | -20 | -25 |
  | 12 | -47 | -51 |
  | 14 | -69 | -77 |
  | 15 | -96 | -87 |
  | 18 | -111 | -113 |
  | 21 | -118 | -120 |
  | 26 | -135 | -122 |

- Proceso, para cada época:
  - Los lugares que estaban por encima del mar de entonces forman la tierra de esa época: la costa es la curva de nivel del mar de entonces, interpolada entre los centros de las celdas de 2′ (unos 3,7 km) de la altura (difuminada 0,8 celdas antes, por el ruido de los fondos casi planos), simplificada (0,25 celdas) y con las esquinas redondeadas (Chaikin).
  - **Tierra que estaba al aire**: la de esa época que en el mapa de hoy es mar (sin el Caspio, cuyo nivel no sigue al del mar). **Mar de entonces**: el de hoy, menos esa tierra, más la tierra de hoy que entonces estaba por debajo del mar y conectada con el océano (no la que ocupaba el hielo). Los mares que quedaban aislados y los lagos conservan su forma de hoy. Se quitan las tiras de menos de 6 km de ancho (diferencias de detalle entre la costa de hoy y la rejilla) y las piezas de menos de 150 km².
  - La costa es el borde del mar de entonces; bajo el hielo también se dibuja, debajo de él.
  - Cada mar se guarda como tramos del mar de hoy y tramos nuevos: 50 archivos (`costa-<n>.json`, 21.1 MB en total, 7.7 MB comprimidos), que la app descarga cuando hacen falta. Pasa de una época a otra a medio camino entre las dos.
- **Costas locales de tierra de los tiempos históricos** (`../aguas/costas.geojson`, `tipo` = tierra: delta-del-nilo, del -5300 al 800; años astronómicos): en esos años, el mar es el de hoy sin esa tierra (`locales` en `indice.json`, con su `costa-<n>.json`). Así se ve como la tierra de alrededor, con los colores de las fronteras, las áreas y los biomas (antes se pintaba encima, del color de la tierra, y quedaba como un parche).
- Límites: ICE-6G_C es un modelo ajustado a dataciones de costas antiguas, y sus celdas son de 10′ a 30′; antes de hace 26 000 años no se tiene en cuenta el hundimiento de la corteza junto a los casquetes, y la curva del nivel del mar tiene un margen de unos 10 m. Las costas antiguas son aproximadas: sirven para ver qué estaba al aire, no para trazar una línea de costa exacta.
