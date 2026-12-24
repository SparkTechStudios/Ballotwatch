#!/usr/bin/env bash
# Builds public/cd<congress>.json, the lines the district map draws, from the
# Census Bureau's TIGER/Line files (public domain). Run it when a new Congress's
# districts are published:
#
#   scripts/build-district-map.sh 120 2026
#
# TIGER districts reach into the sea, so they are cut at the coast with the
# Bureau's cartographic states file. mapshaper runs through npx and is not a
# dependency of the site.
set -euo pipefail
congress=${1:?congress number, e.g. 120} year=${2:?TIGER year, e.g. 2026}
out="$(cd "$(dirname "$0")/.." && pwd)/public/cd$congress.json"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
base=https://www2.census.gov/geo/tiger

curl -sf "$base/TIGER$year/CD/" | grep -oE "tl_${year}_[0-9]+_cd$congress\.zip" | sort -u > list
[ "$(wc -l < list)" -ge 50 ] || { echo "The Census Bureau has no complete set for Congress $congress yet." >&2; exit 1; }
xargs -P 6 -I{} curl -sf --retry 3 -O "$base/TIGER$year/CD/{}" < list
curl -sf --retry 3 -O "$base/GENZ2025/shp/cb_2025_us_state_500k.zip"
for zip in *.zip; do unzip -q "$zip" -d "${zip%.zip}"; done

mapshaper() { npx -y mapshaper@0.8.27 "$@"; }
mapshaper -i cb_2025_us_state_500k/*.shp -dissolve -o land.json format=topojson
# District "ZZ" is water that belongs to no district.
mapshaper -i tl_*/*.shp combine-files -merge-layers force name="cd$congress" \
  -filter "CD${congress}FP !== 'ZZ'" -filter-fields "STATEFP,CD${congress}FP,GEOID,NAMELSAD" \
  -clip land.json remove-slivers -simplify 3% keep-shapes -clean \
  -o map.json format=topojson quantization=200000

# 435 seats, six delegate seats, each once. Anything else keeps the old file.
node -e '
  const [file, field] = process.argv.slice(1)
  const map = JSON.parse(require("fs").readFileSync(file, "utf8"))
  const seats = Object.values(map.objects)[0].geometries.filter((g) => g.type && g.arcs.length).map((g) => g.properties)
  const ids = new Set(seats.filter((p) => p[field] && /^\d{4}$/.test(p.GEOID)).map((p) => p.GEOID))
  const states = new Set(seats.map((p) => p.STATEFP))
  if (seats.length !== 441 || ids.size !== 441 || states.size !== 56) {
    console.error(`Expected 441 districts in 56 places, got ${ids.size} in ${states.size}. Nothing was replaced.`)
    process.exit(1)
  }' map.json "CD${congress}FP"
mv map.json "$out"
ls -l "$out"
