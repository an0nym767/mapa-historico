# Fronteras históricas

- Fuente: [historical-basemaps](https://github.com/aourednik/historical-basemaps), de André Ourednik y colaboradores, versión del 2026-12-01 (commit `2bc211ee968e`).
- Licencia: **GPL-3.0** (ver `LICENSE.txt`). `fronteras.topojson` y `rellenos.topojson` son obras derivadas de esos datos y se distribuyen con la misma licencia; el resto de la app no (las fronteras desde 1800 son de OpenHistoricalMap: ver `FUENTES-OHM.md`).
- Generado con `herramientas/importar_fronteras.py`: 40 mapas, del 123000 a. C. a 1800, con las formas de todos los mapas en una sola topología (cada frontera y cada costa se guarda una vez; antes se juntan los vértices casi iguales, porque una misma frontera viene a veces con distinto número de decimales a cada lado), simplificadas a unos 500 m y con las coordenadas a unos 40 m. Las franjas de tierra junto a la costa que quedan fuera de todo estado (las costas del original son más toscas que las del mapa) pasan al estado más cercano, hasta unos 30 km de él.
- Rellenos (`rellenos.topojson`): desde 1800, año a año, las partes de los estados de historical-basemaps que no cubre ningún estado de OpenHistoricalMap (1918 piezas).
- Nombres: 2952, en inglés en el original; 1030 traducidos al español y al alemán con `herramientas/fronteras_nombres.csv`. Los demás (casi siempre nombres propios de pueblos) se escriben igual en los tres idiomas.
- Descartado al importar:
  - lagos: 3 formas.
  - reservas y comunidades actuales en 1492: 50 formas.
- Precisión: el propio autor advierte de que son mapas aproximados, pensados para la escala de un continente, y que conviene contrastarlos. Las fronteras marcadas como aproximadas (`BORDERPRECISION` 1 y 2) se dibujan difuminadas; las fijadas por tratados (3), nítidas.
- Correcciones propias: en `base/propio/fronteras.geojson` del repositorio de datos (ver su esquema).
