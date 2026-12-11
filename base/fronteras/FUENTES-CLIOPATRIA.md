# Fronteras del 3400 a. C. a 1800: Cliopatria

- Fuente: [Cliopatria](https://github.com/Seshat-Global-History-Databank/cliopatria), del Seshat Global History Databank, versión v0.2.2 (2026-11-24). Descripción: Bennett, J. S. et al. (2025), «Cliopatria – A geospatial database of world-wide political entities from 3400BCE to 2024CE», *Scientific Data* 12, 247.
- Licencia: **CC BY 4.0** (ver `LICENSE-CLIOPATRIA.txt`): se puede usar y transformar citando la fuente. La app la cita en la atribución del mapa (el botón ⓘ).
- Qué es: entidades políticas en filas; cada fila, las fronteras de una entidad durante un intervalo de años. Sus autores advierten de que es una versión posible de esos territorios, no la única.
- Generado con `herramientas/importar_cliopatria.py`: 8709 filas de 1107 entidades hasta 1800 (desde ese año manda OpenHistoricalMap), con las formas de todas las filas en una sola topología (59387 líneas, simplificadas a unos 500 m). Las líneas que van por el mar o pegadas a la costa (las de una sola entidad, a menos de 20 km: las costas de Cliopatria son toscas) se marcan como costa, y la app rellena con el color de la entidad lo que queda hasta el mar. Cada línea se mira cada 10 km: si va por la costa, si cae dentro de otra entidad o si tiene a menos de 25 km una línea de otra que existe a la vez (dos vecinas no suelen compartir su línea: cada una dibujó la suya), y se parte donde eso cambia. Con eso la app decide tramo a tramo qué se dibuja: de dos líneas paralelas, solo la de la entidad mayor si se dibuja; si no, la de la menor, para que ningún contorno quede abierto.
- Agrupaciones (nombres entre paréntesis, como «(Holy Roman Empire)»): 1079 filas. Sus miembros las cubren enteras, así que no se pintan: ponen su nombre y, las que son un mismo estado o imperio (lista en el script), el color de sus miembros.
- Corregido al importar: el Imperio neoasirio de 650 a 616 a. C. viene como «Assyrian Egypt»; se le da su nombre.
- Descartado:
  - relaciones entre entidades: 377 filas.
- Nombres: 1117, en inglés en el original; 1017 traducidos al español y al alemán con `herramientas/cliopatria_nombres.csv` (traducción propia) o, si no están ahí, con los de historical-basemaps. Los demás se escriben igual en los tres idiomas.
- Precisión: las fronteras anteriores a 1500 se dibujan como aproximadas (difuminadas); las posteriores, nítidas.
- Donde Cliopatria no tiene ninguna entidad (pueblos sin estado, regiones sin datos), la app pone lo que tiene historical-basemaps (`FUENTES.md`).
