# Capa base importada

Todo lo que hay en esta carpeta lo generan los scripts de `herramientas/` a partir de fuentes públicas. No se edita a mano: una nueva importación lo sobrescribe. Las correcciones y añadidos propios van en `base/propio/` del repositorio de datos, y mandan sobre lo de aquí.

Está en el repositorio de la app y no en el de datos porque no es nada personal y pesa bastante: se publica con la app, se descarga sin token y se actualiza con cada versión.

| Carpeta o archivo | Fuente | Contenido | Estado |
| --- | --- | --- | --- |
| `fisica/` | Natural Earth 1:50m (dominio público) | Tierra, costas, ríos y lagos actuales | Hecho ([fisica/FUENTES.md](fisica/FUENTES.md)) |
| `lugares.csv`, `nombres.csv` | OpenHistoricalMap | Lugares y sus nombres con fechas | Vacíos por ahora |
| `fronteras/` | OpenHistoricalMap (CC0) y historical-basemaps | Fronteras con fechas, divididas por épocas | Próximamente |
| `costas/`, `nivel_mar.csv` | Relieve con fondo marino y curva del nivel del mar | Costas de la prehistoria | Próximamente |

El formato de `lugares.csv` y `nombres.csv` es el mismo que el de `base/propio/` (ver `docs/esquema.md` en el repositorio de datos).
