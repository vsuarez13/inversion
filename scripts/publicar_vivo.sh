#!/usr/bin/env bash
# Publica los precios en la rama «vivo» como un único commit (se sobrescribe cada vez: no acumula historial en el repositorio).
# La web los lee de https://raw.githubusercontent.com/<repo>/vivo/... sin esperar a GitHub Pages.
set -e
repo="${GITHUB_REPOSITORY:?}"
tmp=$(mktemp -d)
mkdir -p "$tmp/data"
cp -r data/precios "$tmp/data/"
for f in verificacion.json cartera_calc.json cartera.json mapas.json; do [ -f "data/$f" ] && cp "data/$f" "$tmp/data/"; done
# lo que este workflow no genera (p. ej. mapas.json fuera del bucle de precios) se conserva de la versión publicada
if [ ! -f "$tmp/data/mapas.json" ]; then
  curl -sf -m 20 "https://raw.githubusercontent.com/${repo}/vivo/data/mapas.json" -o "$tmp/data/mapas.json" || rm -f "$tmp/data/mapas.json"
fi
cd "$tmp"
git init -q
git checkout -q -b vivo
git add -A
git -c user.name="datos-bot" -c user.email="datos-bot@users.noreply.github.com" commit -qm "Precios en vivo $(date -u +%FT%TZ)"
git push -q -f "https://x-access-token:${GH_TOKEN:?}@github.com/${repo}.git" vivo
cd - >/dev/null
rm -rf "$tmp"
echo "vivo publicado"
