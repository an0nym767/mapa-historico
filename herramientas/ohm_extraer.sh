#!/usr/bin/env bash
# Extrae de un planet de OpenHistoricalMap (OHM) ya descargado lo que necesita
# el mapa histórico, para pasárselo a Claude. No descarga nada.
#
# Uso:
#   bash ohm_extraer.sh                  busca el planet en esta carpeta y en la de descargas
#   bash ohm_extraer.sh RUTA/AL/PLANET   usa ese archivo
#
# Necesita osmium. En Debian o Ubuntu: sudo apt install osmium-tool
# (Fedora: sudo dnf install osmium-tool; Arch: sudo pacman -S osmium-tool).
#
# Escribe en la carpeta desde la que se ejecuta:
#   ohm-fronteras-1-2.osm.pbf   imperios y países (admin_level 1 y 2) con sus fechas,
#                               y las líneas y puntos que forman sus contornos
#   ohm-fronteras-3-4.osm.pbf   lo mismo para el nivel siguiente (reinos dentro de un
#                               imperio, estados, provincias)
#   ohm-cronologias.osm.pbf     qué formas son el mismo estado en distintas épocas
#   ohm-lugares.osm.pbf         ciudades y pueblos con sus nombres (para más adelante)
# Los que pasan de 25 MB se parten en trozos (.parte-00, .parte-01…) para poder
# adjuntarlos al chat.

set -euo pipefail

TROZO=25M

command -v osmium >/dev/null || { echo 'Falta osmium. En Debian o Ubuntu: sudo apt install osmium-tool'; exit 1; }

# El planet más reciente (por fecha del archivo) en esta carpeta o, si no hay, en la de descargas.
buscar_planet() {
  local carpetas=(.) carpeta encontrado
  if command -v xdg-user-dir >/dev/null; then carpetas+=("$(xdg-user-dir DOWNLOAD)"); fi
  carpetas+=("$HOME/Descargas" "$HOME/Downloads")
  for carpeta in "${carpetas[@]}"; do
    [ -d "$carpeta" ] || continue
    encontrado=$(find "$carpeta" -maxdepth 1 -type f \( -name 'planet*.pbf' -o -name '*.osh.pbf' \) -printf '%T@ %p\n' 2>/dev/null \
                 | sort -n | tail -n 1 | cut -d' ' -f2-)
    if [ -n "$encontrado" ]; then
      echo "$encontrado"
      return
    fi
  done
}

if [ $# -ge 1 ]; then
  PLANET=$1
  [ -f "$PLANET" ] || { echo "No existe el archivo: $PLANET"; exit 1; }
else
  PLANET=$(buscar_planet)
  if [ -z "$PLANET" ]; then
    echo 'No encuentro el planet (un archivo planet….osm.pbf) ni aquí ni en la carpeta de descargas.'
    echo 'Pásale la ruta al script:  bash ohm_extraer.sh RUTA/AL/planet-AAMMDD_HHMM.osm.pbf'
    exit 1
  fi
  echo "Uso el planet que encuentro (para usar otro, pasa su ruta al script)."
fi
echo "Planet: $PLANET ($(du -h "$PLANET" | cut -f1))"

# Sin metadatos (usuarios, versiones, conjuntos de cambios): no hacen falta y ocupan.
SALIDA=(-f pbf,add_metadata=false --overwrite)

# Si es el planet con todo el historial de cambios, primero se saca el estado actual
# (los filtros de abajo no funcionan con historiales).
ACTUAL=''
if [ "$(osmium fileinfo -g header.with_history "$PLANET")" = 'yes' ] || [[ $PLANET == *.osh.pbf ]] || [[ $(basename "$PLANET") == *history* ]]; then
  echo 'Es un planet con todo el historial de cambios: primero saco el estado actual (tarda un poco más)…'
  ACTUAL=ohm-planet-actual.osm.pbf
  osmium time-filter "$PLANET" -o "$ACTUAL" "${SALIDA[@]}"
  PLANET=$ACTUAL
fi

echo 'Fronteras de imperios y países (1/4)…'
osmium tags-filter "$PLANET" r/admin_level=1,2 -o ohm-fronteras-1-2.osm.pbf "${SALIDA[@]}"
echo 'Fronteras del nivel siguiente (2/4)…'
osmium tags-filter "$PLANET" r/admin_level=3,4 -o ohm-fronteras-3-4.osm.pbf "${SALIDA[@]}"
echo 'Cronologías (3/4)…'
# -R: solo las relaciones de cronología, sin las formas que enlazan (ya van en los otros archivos).
osmium tags-filter -R "$PLANET" r/type=chronology -o ohm-cronologias.osm.pbf "${SALIDA[@]}"
echo 'Ciudades y pueblos (4/4)…'
osmium tags-filter "$PLANET" n/place=city,town -o ohm-lugares.osm.pbf "${SALIDA[@]}"

# El estado actual sacado del historial ya no hace falta (el planet descargado no se toca).
if [ -n "$ACTUAL" ]; then rm -f "$ACTUAL"; fi

echo
echo 'Resultado:'
for f in ohm-fronteras-1-2.osm.pbf ohm-fronteras-3-4.osm.pbf ohm-cronologias.osm.pbf ohm-lugares.osm.pbf; do
  relaciones=$(osmium fileinfo -e -g data.count.relations "$f")
  nodos=$(osmium fileinfo -e -g data.count.nodes "$f")
  printf '  %-28s %6s   %s relaciones, %s nodos\n' "$f" "$(du -h "$f" | cut -f1)" "$relaciones" "$nodos"
  if [ "$(stat -c %s "$f")" -gt $((25 * 1024 * 1024)) ]; then
    rm -f "$f".parte-*
    split -b "$TROZO" -d -a 2 "$f" "$f.parte-"
    echo "      partido en: $(ls "$f".parte-* | xargs -n1 basename | tr '\n' ' ')"
  fi
done
echo
echo 'Adjunta en el chat los archivos (o sus partes). Si ohm-fronteras-3-4 sale muy grande,'
echo 'manda primero los otros y dime cuánto pesa.'
