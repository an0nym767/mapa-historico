#!/usr/bin/env python3
"""Importa la geografía física actual de Natural Earth para la capa base.

Descarga de una versión fija de Natural Earth (escala 1:50 millones) la tierra
emergida, la línea de costa, los ríos y los lagos, se queda solo con lo que usa
la app y escribe el resultado en base/fisica/. Natural Earth es de dominio
público.

Uso, desde la raíz del repositorio de la app:

    python3 herramientas/importar_natural_earth.py

Solo usa la biblioteca estándar de Python.
"""

import datetime
import json
import pathlib
import urllib.request

# Versión fija, para que dos importaciones den siempre el mismo resultado.
VERSION_NE = "v5.1.2"
URL_BASE = f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/{VERSION_NE}/geojson/"

# 3 decimales son unos 110 m: de sobra para la escala 1:50 millones y reduce
# mucho el tamaño de los archivos.
DECIMALES = 3

RAIZ = pathlib.Path(__file__).resolve().parent.parent
SALIDA = RAIZ / "base" / "fisica"


def descargar(nombre):
    """Descarga y decodifica un GeoJSON de Natural Earth."""
    with urllib.request.urlopen(URL_BASE + nombre + ".geojson", timeout=120) as respuesta:
        return json.load(respuesta)


def redondear_linea(puntos):
    """Redondea los puntos y quita los consecutivos que quedan repetidos."""
    salida = []
    for lon, lat, *_ in puntos:
        punto = [round(lon, DECIMALES), round(lat, DECIMALES)]
        if not salida or salida[-1] != punto:
            salida.append(punto)
    return salida


def simplificar_geometria(geometria):
    """Aplica el redondeo a cualquier geometría; devuelve None si queda vacía."""
    tipo, coords = geometria["type"], geometria["coordinates"]
    if tipo == "LineString":
        linea = redondear_linea(coords)
        return {"type": tipo, "coordinates": linea} if len(linea) >= 2 else None
    if tipo == "MultiLineString":
        lineas = [l for l in (redondear_linea(c) for c in coords) if len(l) >= 2]
        return {"type": tipo, "coordinates": lineas} if lineas else None
    if tipo == "Polygon":
        anillos = [a for a in (redondear_linea(c) for c in coords) if len(a) >= 4]
        return {"type": tipo, "coordinates": anillos} if anillos else None
    if tipo == "MultiPolygon":
        poligonos = []
        for poligono in coords:
            anillos = [a for a in (redondear_linea(c) for c in poligono) if len(a) >= 4]
            if anillos:
                poligonos.append(anillos)
        return {"type": tipo, "coordinates": poligonos} if poligonos else None
    raise ValueError(f"Geometría no prevista: {tipo}")


def entero(valor, defecto):
    try:
        return int(round(float(valor)))
    except (TypeError, ValueError):
        return defecto


# Qué capa sale de cada archivo, qué objetos se quedan y con qué propiedades.
# Los embalses se descartan: son obras modernas y no pintan nada en un mapa
# histórico. Los cambios con fechas (el mar de Aral, por ejemplo) van en la
# capa propia del repositorio de datos.
CAPAS = {
    "tierra": ("ne_50m_land", lambda p: True, lambda p: {}),
    "costa": ("ne_50m_coastline", lambda p: True, lambda p: {}),
    "rios": (
        "ne_50m_rivers_lake_centerlines",
        lambda p: p.get("featurecla") == "River",
        lambda p: {"rango": entero(p.get("scalerank"), 10), "zoom_min": entero(p.get("min_zoom"), 5), "nombre_en": p.get("name_en") or p.get("name") or ""},
    ),
    "lagos": (
        "ne_50m_lakes",
        lambda p: p.get("featurecla") in ("Lake", "Alkaline Lake"),
        lambda p: {
            "rango": entero(p.get("scalerank"), 10),
            "zoom_min": entero(p.get("min_zoom"), 5),
            "nombre_es": p.get("name_es") or p.get("name") or "",
            "nombre_en": p.get("name_en") or p.get("name") or "",
            "nombre_de": p.get("name_de") or p.get("name") or "",
        },
    ),
}


def main():
    SALIDA.mkdir(parents=True, exist_ok=True)
    for capa, (archivo, conservar, propiedades) in CAPAS.items():
        datos = descargar(archivo)
        objetos = []
        for objeto in datos["features"]:
            p = objeto.get("properties") or {}
            if not conservar(p):
                continue
            geometria = simplificar_geometria(objeto["geometry"])
            if geometria:
                objetos.append({"type": "Feature", "properties": propiedades(p), "geometry": geometria})
        destino = SALIDA / f"{capa}.geojson"
        destino.write_text(json.dumps({"type": "FeatureCollection", "features": objetos}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"{capa}: {len(objetos)} objetos, {destino.stat().st_size // 1024} KB")

    hoy = datetime.date.today().isoformat()
    (SALIDA / "FUENTES.md").write_text(
        f"""# Geografía física

Generado por `herramientas/importar_natural_earth.py` el {hoy}. No se edita a mano.

- Fuente: [Natural Earth](https://www.naturalearthdata.com/), versión {VERSION_NE}, escala 1:50 millones.
- Licencia: dominio público.
- Archivos: `tierra` (ne_50m_land), `costa` (ne_50m_coastline), `rios` (ne_50m_rivers_lake_centerlines, solo ríos) y `lagos` (ne_50m_lakes, sin embalses).
- Coordenadas redondeadas a {DECIMALES} decimales.
""",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
