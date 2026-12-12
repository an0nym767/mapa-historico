# Capa base importada

Todo lo que hay en esta carpeta lo generan los scripts de `herramientas/` a partir de fuentes públicas. No se edita a mano: una nueva importación lo sobrescribe. Las correcciones y añadidos propios van en `base/propio/` del repositorio de datos, y mandan sobre lo de aquí.

Está en el repositorio de la app y no en el de datos porque no es nada personal y pesa bastante: se publica con la app, se descarga sin token y se actualiza con cada versión.

| Carpeta o archivo | Fuente | Contenido | Estado |
| --- | --- | --- | --- |
| `fisica/` | Natural Earth 1:50m (dominio público) | Tierra, mar, costas, ríos y lagos actuales | Hecho ([fisica/FUENTES.md](fisica/FUENTES.md)) |
| `fronteras/` | historical-basemaps (GPL-3.0), Cliopatria (CC BY 4.0) y OpenHistoricalMap (CC0) | Antes del 3400 a. C., los mapas del mundo de historical-basemaps (desde el 123000 a. C.); del 3400 a. C. a 1800, las entidades de Cliopatria, fila a fila (cada una con sus años); desde 1800, los estados de OpenHistoricalMap, versión a versión; y, donde la fuente de cada época no tiene ningún estado, los de historical-basemaps («rellenos»). Con correcciones a mano donde historical-basemaps se equivoca claramente y, en la prehistoria, las entidades extendidas por la tierra que estaba al aire | Hecho ([FUENTES.md](fronteras/FUENTES.md), [FUENTES-CLIOPATRIA.md](fronteras/FUENTES-CLIOPATRIA.md), [FUENTES-OHM.md](fronteras/FUENTES-OHM.md)) |
| `biomas/` | Beyer, Krapp y Manica (2020), en figshare | Los biomas de los últimos 120 000 años (vegetación natural simulada con el modelo BIOME4), en 72 mapas de celdas de 0,5°; las celdas de hielo y la tierra que estaba al aire y el modelo tenía como mar, rellenadas con los biomas de alrededor | Hecho ([biomas/FUENTES.md](biomas/FUENTES.md)) |
| `nombres.csv` | Propio de la app | Nombres de ríos y lagos que cambiaron (Zuiderzee → IJsselmeer) | Hecho |
| `lugares.csv` | — | Lugares de la capa base | Vacío por ahora: los lugares van en `base/propio/` |
| `hielo/` | ICE-6G_C (Peltier, Argus y Drummond, 2015), versión de PMIP4, y los biomas | Los casquetes de hielo de cada época: de ICE-6G_C los últimos 26 000 años (cada 500 o 1000 años); antes, hasta hace 120 000, el hielo de los biomas | Hecho ([hielo/FUENTES.md](hielo/FUENTES.md)) |
| `relieve/` | GEBCO_2026 Grid (GEBCO y Seabed 2030; dominio público) | Alturas del terreno y del fondo del mar para el relieve sombreado, en teselas | Hecho ([relieve/FUENTES.md](relieve/FUENTES.md)) |
| `costas/` | ICE-6G_C, Spratt y Lisiecki (2016) y GEBCO | El mar y la costa de cada época antes de hace unos 7000 años, cuando el mar estaba más bajo | Hecho ([costas/FUENTES.md](costas/FUENTES.md)) |

El formato de `lugares.csv` y `nombres.csv` es el mismo que el de `base/propio/` (ver `docs/esquema.md` en el repositorio de datos).

**Licencias.** Natural Earth y OpenHistoricalMap son de dominio público. `fronteras/fronteras.topo.json` y `fronteras/rellenos.topo.json` son obras derivadas de historical-basemaps y se distribuyen con su licencia, GPL-3.0 (`fronteras/LICENSE.txt`); `fronteras/clio.topo.json` y `clio-indice.json` derivan de Cliopatria, CC BY 4.0 (`fronteras/LICENSE-CLIOPATRIA.txt`), que pide citarla; los biomas, del conjunto de Beyer et al. en figshare (el artículo es CC BY 4.0); el hielo y las costas de la prehistoria, de ICE-6G_C y de la curva de Spratt y Lisiecki, que hay que citar (ver `hielo/FUENTES.md` y `costas/FUENTES.md`); el relieve, de GEBCO, de dominio público según el propio archivo (usarlo supone aceptar sus condiciones de uso). El resto de la app tiene la suya. La app lo indica en la atribución del mapa (el botón ⓘ).

**Cómo se tratan.** Cada `FUENTES.md` dice de dónde viene cada archivo (versión y fecha), con qué script se generó y qué se le hizo: qué se descartó o se corrigió a mano (y por qué), cómo se cerraron las rendijas entre fronteras y los huecos junto a la costa, cómo se eligieron colores y nombres, qué se tradujo. Los escribe el propio script al importar, así que siempre corresponden a los datos que hay.
