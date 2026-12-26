# Fronteras desde 1800: OpenHistoricalMap

- Fuente: [OpenHistoricalMap](https://www.openhistoricalmap.org) (OHM), planet del 2026-12-09, recortado con `herramientas/ohm_extraer.sh` (osmium): las fronteras administrativas de los niveles 1 a 4 con sus líneas, las cronologías y los lugares que son capital.
- Licencia: **CC0 1.0** (dominio público). La app lo cita igualmente en la atribución del mapa.
- Qué es: cada estado en versiones (relaciones), cada una con su fecha de inicio y de fin; las fronteras son líneas que comparten los vecinos.
- Generado con `herramientas/importar_ohm.py`:
  - Versiones: 2491 que existen desde 1800: 2432 de nivel 2 y, de los niveles 3 y 4, las que no caen dentro de un estado de nivel 2 (22 y 37: vasallos y territorios que OHM no dibuja como estados).
  - Contornos: se arman con las líneas de cada relación; cada línea se guarda una vez, partida donde se juntan varias y simplificada a unos 500 m (32421 líneas, 8103 de costa o por el mar). Si a un contorno le falta un tramo corto, se cierra con un tramo recto; 34 relaciones sin contorno cerrado se descartan.
  - Versiones del mismo estado que se pisan en el tiempo (fechas que no casan): la anterior acaba cuando empieza la siguiente.
  - Un estado dentro de otro a la vez (una ocupación, una reclamación): la app pinta encima el menor y escribe el nombre del mayor en lo que queda de él. Dos vecinos que no comparten línea, a pocos km: se tratan como frontera. Cada línea se mira cada 10 km (costa, dentro de otro estado, línea de otro estado a menos de 25 km) y se parte donde eso cambia; de dos líneas paralelas, la app dibuja solo la del estado mayor si se dibuja, y si no la del menor. Junto a la costa, una línea con la de otro estado al lado cuenta como costa si en el año que se ve ese otro no está.
  - Colores: las colonias, el de su imperio; los demás, el que tienen en historical-basemaps si se llaman igual, y distintos de sus vecinos. El nombre se escribe en la parte donde está la capital.
- Nombres: los de OHM en inglés, español y alemán; si faltan, las traducciones de historical-basemaps o el inglés.
- Antes de 1800, en Europa y desde 1649, las fronteras son también las de OHM: `importar_ohm.py --antes` toma los estados que dice `herramientas/ohm_antes_de_1800.csv` y `coser_fronteras.py` los encaja con los de Cliopatria que tienen al lado (`FUENTES-COSIDAS.md`). Fuera de Europa, no: en esos años OHM tiene ahí fallos de bulto (Imerina en todo Madagascar en 1650, los «Territorios Árticos Británicos» dos siglos antes de tiempo, un virreinato del Perú de 14 millones de km²).
- Desde 1800, donde OHM no tiene ningún estado, la app pone los de historical-basemaps (`FUENTES.md`).
