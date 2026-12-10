# Capa base importada

Todo lo que hay en esta carpeta lo generan los scripts de `herramientas/` a partir de fuentes públicas. No se edita a mano: una nueva importación lo sobrescribe. Las correcciones y añadidos propios van en `base/propio/` del repositorio de datos, y mandan sobre lo de aquí.

Está en el repositorio de la app y no en el de datos porque no es nada personal y pesa bastante: se publica con la app, se descarga sin token y se actualiza con cada versión.

| Carpeta o archivo | Fuente | Contenido | Estado |
| --- | --- | --- | --- |
| `fisica/` | Natural Earth 1:50m (dominio público) | Tierra, mar, costas, ríos y lagos actuales | Hecho ([fisica/FUENTES.md](fisica/FUENTES.md)) |
| `fronteras/` | historical-basemaps (GPL-3.0) | 59 mapas del mundo, del 123000 a. C. a 2012, en una sola topología | Hecho ([fronteras/FUENTES.md](fronteras/FUENTES.md)) |
| `nombres.csv` | Propio de la app | Nombres de ríos y lagos que cambiaron (Zuiderzee → IJsselmeer) | Hecho |
| `lugares.csv` | — | Lugares de la capa base | Vacío por ahora: los lugares van en `base/propio/` |
| `costas/`, `nivel_mar.csv` | Relieve con fondo marino y curva del nivel del mar | Costas de la prehistoria | Próximamente |

El formato de `lugares.csv` y `nombres.csv` es el mismo que el de `base/propio/` (ver `docs/esquema.md` en el repositorio de datos).

**Licencias.** Natural Earth es de dominio público. Las fronteras son una obra derivada de historical-basemaps y se distribuyen con su licencia, GPL-3.0 (`fronteras/LICENSE.txt`); el resto de la app tiene la suya. La app lo indica en la atribución del mapa (el botón ⓘ).
