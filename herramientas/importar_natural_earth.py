#!/usr/bin/env python3
"""Importa la geografía física actual de Natural Earth para la capa base.

Descarga de una versión fija de Natural Earth (escala 1:50 millones) la tierra
emergida, la línea de costa, los ríos y los lagos, se queda solo con lo que usa
la app y escribe el resultado en base/fisica/. Natural Earth es de dominio
público.

Natural Earth da los ríos con su nombre local o en inglés. Los nombres en
español y alemán de los ríos conocidos salen de herramientas/rios_nombres.csv
(columna «ne»: el nombre de Natural Earth). Los lagos traen nombres en los tres
idiomas, pero a menudo sin «lago»/«Lake»; los de los lagos principales salen
de herramientas/lagos_nombres.csv, que dice también desde cuándo existen los
que son obra moderna (embalses como el lago Gatún), y al resto se les pone
«Lago …»/«Lake …». Cada río y cada lago recibe una id («rio-danubio»,
«lago-victoria») que sirve para darle otros nombres según la época en
base/propio/nombres.csv.

Uso, desde la raíz del repositorio de la app:

    python3 herramientas/importar_natural_earth.py

Solo usa la biblioteca estándar de Python.
"""

import csv
import datetime
import json
import pathlib
import re
import unicodedata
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


def slug(texto):
    """«Río Amarillo» → «rio-amarillo»: minúsculas sin acentos, cifras y guiones."""
    sin_acentos = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", sin_acentos.lower()).strip("-")


def id_con_prefijo(prefijo, nombre):
    """«rio-danubio», pero «rio-amarillo» y no «rio-rio-amarillo»."""
    s = slug(nombre)
    return s if s.startswith(f"{prefijo}-") else f"{prefijo}-{s}"


def limpio(texto):
    return re.sub(r"\s+", " ", texto or "").strip()


# Nombres de ríos en los tres idiomas, por el nombre que les da Natural Earth.
with open(pathlib.Path(__file__).with_name("rios_nombres.csv"), encoding="utf-8") as f:
    NOMBRES_RIOS = {fila["ne"]: fila for fila in csv.DictReader(f)}


def propiedades_rio(p):
    nombre_ne = limpio(p.get("name_en")) or limpio(p.get("name"))
    fila = NOMBRES_RIOS.get(limpio(p.get("name_en"))) or NOMBRES_RIOS.get(limpio(p.get("name")))
    nombres = {"nombre_es": fila["es"], "nombre_en": fila["en"], "nombre_de": fila["de"]} if fila else \
        {"nombre_es": nombre_ne, "nombre_en": nombre_ne, "nombre_de": nombre_ne}
    return {"id": id_con_prefijo("rio", nombres["nombre_es"]) if nombre_ne else "", "rango": entero(p.get("scalerank"), 10),
            "zoom_min": entero(p.get("min_zoom"), 5), **nombres}


# Nombres de los lagos principales y, si son obra moderna, el año desde el que existen.
with open(pathlib.Path(__file__).with_name("lagos_nombres.csv"), encoding="utf-8") as f:
    NOMBRES_LAGOS = {fila["id"]: fila for fila in csv.DictReader(f)}

GENERICO_ES = re.compile(r"^(lago|lagos|laguna|mar|presa|embalse|lough)\b|\b(lake|lakes|lac)\b", re.IGNORECASE)
GENERICO_EN = re.compile(r"\b(lake|lakes|lagoon|sea|reservoir|lough|lac|lago|ozero|nuur|nur|tso|co|hu|köli)\b|(järvi|jaure|meer)$", re.IGNORECASE)


def propiedades_lago(p):
    nombre_es = limpio(p.get("name_es") or p.get("name"))
    if not (p.get("name") or p.get("name_en")):
        return {"id": "", "rango": entero(p.get("scalerank"), 10), "zoom_min": entero(p.get("min_zoom"), 5)}
    id_ = id_con_prefijo("lago", limpio(p.get("name_es") or p.get("name_en") or p.get("name")))
    fila = NOMBRES_LAGOS.get(id_)
    if fila:
        nombres = {"nombre_es": fila["es"], "nombre_en": fila["en"], "nombre_de": fila["de"]}
    else:
        # Natural Earth suele dar «Victoria» en vez de «Lago Victoria»: se completa si hace falta.
        es = nombre_es[:1].upper() + nombre_es[1:] if nombre_es[:1].isalpha() else nombre_es
        en = limpio(p.get("name_en") or p.get("name"))
        nombres = {
            "nombre_es": es if GENERICO_ES.search(es) else f"Lago {es}",
            "nombre_en": en if GENERICO_EN.search(en) else f"Lake {en}",
            "nombre_de": limpio(p.get("name_de") or p.get("name")),
        }
    propiedades = {"id": id_, "rango": entero(p.get("scalerank"), 10), "zoom_min": entero(p.get("min_zoom"), 5), **nombres}
    if fila and fila.get("desde"):
        propiedades["desde"] = int(fila["desde"])  # año en que aparece (embalses y lagos modernos)
    return propiedades


def es_canal(p):
    """Los canales (Suez, Panamá…) son obras modernas: no van en un mapa histórico."""
    nombre = f"{p.get('name') or ''} {p.get('name_en') or ''}"
    return "Canal" in nombre or "Csatorna" in nombre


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
    # El mar como polígonos: se dibuja encima de las fronteras y de las áreas para recortarlas por la costa.
    "oceano": ("ne_50m_ocean", lambda p: True, lambda p: {}),
    "costa": ("ne_50m_coastline", lambda p: True, lambda p: {}),
    "rios": (
        "ne_50m_rivers_lake_centerlines",
        lambda p: p.get("featurecla") == "River" and not es_canal(p),
        propiedades_rio,
    ),
    "lagos": (
        "ne_50m_lakes",
        lambda p: p.get("featurecla") in ("Lake", "Alkaline Lake"),
        propiedades_lago,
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
- Archivos: `tierra` (ne_50m_land), `oceano` (ne_50m_ocean: la app lo dibuja encima de las fronteras y las áreas de tierra para recortarlas por la costa), `costa` (ne_50m_coastline), `rios` (ne_50m_rivers_lake_centerlines, solo ríos, sin canales) y `lagos` (ne_50m_lakes, sin embalses).
- Nombres de los ríos en español y alemán: `herramientas/rios_nombres.csv`. Los de los lagos principales, y desde cuándo existen los que son obra moderna, de `herramientas/lagos_nombres.csv`; los demás, de Natural Earth.
- Coordenadas redondeadas a {DECIMALES} decimales.
""",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
