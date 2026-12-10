# Geografía física

Generado por `herramientas/importar_natural_earth.py` el 2026-12-10. No se edita a mano.

- Fuente: [Natural Earth](https://www.naturalearthdata.com/), versión v5.1.2, escala 1:50 millones.
- Licencia: dominio público.
- Archivos: `tierra` (ne_50m_land), `oceano` (ne_50m_ocean: la app lo dibuja encima de las fronteras y las áreas de tierra para recortarlas por la costa), `costa` (ne_50m_coastline), `rios` (ne_50m_rivers_lake_centerlines, sin canales; con los tramos de río por los embalses, pero no por los lagos naturales, que ya se dibujan) y `lagos` (ne_50m_lakes, sin embalses).
- Nombres de los ríos en español y alemán: `herramientas/rios_nombres.csv`. Los de los lagos principales, y desde cuándo existen los que son obra moderna, de `herramientas/lagos_nombres.csv`; los demás, de Natural Earth.
- Coordenadas redondeadas a 3 decimales.
