# Capa base importada

Todo lo que hay en esta carpeta lo generan los scripts de `herramientas/` a partir de fuentes públicas. No se edita a mano: una nueva importación lo sobrescribe. Las correcciones y añadidos propios van en `base/propio/` del repositorio de datos, y mandan sobre lo de aquí.

Está en el repositorio de la app y no en el de datos porque no es nada personal y pesa bastante: se publica con la app, se descarga sin token y se actualiza con cada versión.

| Carpeta o archivo | Fuente | Contenido | Estado |
| --- | --- | --- | --- |
| `fisica/` | Natural Earth 1:50m (dominio público) | Tierra, mar, costas, ríos y lagos actuales | Hecho ([fisica/FUENTES.md](fisica/FUENTES.md)) |
| `fronteras/` | historical-basemaps (GPL-3.0) y OpenHistoricalMap (CC0) | Hasta 1800, 40 mapas del mundo de historical-basemaps (desde el 123000 a. C.) en una sola topología; desde 1800, los estados de OpenHistoricalMap, versión a versión, y donde no tiene ninguno, los de historical-basemaps («rellenos») | Hecho ([fronteras/FUENTES.md](fronteras/FUENTES.md), [fronteras/FUENTES-OHM.md](fronteras/FUENTES-OHM.md)) |
| `nombres.csv` | Propio de la app | Nombres de ríos y lagos que cambiaron (Zuiderzee → IJsselmeer) | Hecho |
| `lugares.csv` | — | Lugares de la capa base | Vacío por ahora: los lugares van en `base/propio/` |
| `costas/`, `nivel_mar.csv` | Relieve con fondo marino y curva del nivel del mar | Costas de la prehistoria | Próximamente |

El formato de `lugares.csv` y `nombres.csv` es el mismo que el de `base/propio/` (ver `docs/esquema.md` en el repositorio de datos).

**Licencias.** Natural Earth y OpenHistoricalMap son de dominio público. `fronteras/fronteras.topojson` y `fronteras/rellenos.topojson` son obras derivadas de historical-basemaps y se distribuyen con su licencia, GPL-3.0 (`fronteras/LICENSE.txt`); el resto de la app tiene la suya. La app lo indica en la atribución del mapa (el botón ⓘ).
