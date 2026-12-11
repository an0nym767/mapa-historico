# Relieve

Generado por `herramientas/importar_relieve.py` el 2026-12-11. No se edita a mano.

- Fuente: **The GEBCO_2026 Grid - a continuous terrain model for oceans and land at 15 arc-second intervals**: un modelo continuo de la altura del terreno y del fondo del mar de todo el mundo, en celdas de 15″ (43200 × 86400), que combina el modelo SRTM15+ con las batimetrías del proyecto Seabed 2030. Versión con la superficie del hielo de Groenlandia y la Antártida. Archivo `GEBCO_2026.nc` (7.5 GB, SHA-256 `71ceeb56a4b917a3f2d9fe3c6da8e7c5c5e6d8185b373eca6bac9a4d61cb3223`).
- Cita: GEBCO Compilation Group (2026). The GEBCO_2026 Grid - a continuous terrain model for oceans and land at 15 arc-second intervals. doi:10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa. Según el propio archivo, la rejilla de GEBCO es de dominio público y de uso libre, y usarla supone aceptar sus condiciones de uso (https://www.gebco.net); no sirve para navegar.
- Proceso:
  - En el ordenador del usuario, `herramientas/extraer_relieve.py` (versión 2) redujo el archivo a celdas de 2′ (unos 3,7 km): la media de cada bloque de celdas, con el fondo del mar recortado a −400 m.
  - Aquí, la altura se lleva a la proyección de Mercator (interpolación lineal), el fondo del mar más hondo que -150 m se aplana (solo hace falta el de las plataformas que quedaron al aire cuando el mar estaba más bajo; el resto lo tapa el mar), se redondea a 5 m y se guarda en 341 teselas de 512 píxeles de los zooms 0 a 4 (cada nivel, la media de 2 × 2 píxeles del siguiente), codificadas como «terrarium» en WebP sin pérdida (15.7 MB en total; la app descarga solo las que se ven).
  - La app dibuja con ellas el relieve sombreado (capa `hillshade` de MapLibre), encima de los colores y debajo del mar.
