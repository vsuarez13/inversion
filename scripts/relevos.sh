#!/usr/bin/env bash
# Las tareas programadas (cron) de GitHub se saltan muchas ejecuciones (el 9–10/12, «Datos de la web» corrió 3 veces en 2 días en vez de 16).
# La cadena de «Precios en vivo» no se para nunca, así que desde ella se lanzan las que lleven demasiado tiempo sin ejecutarse.
set -u
repo="${GITHUB_REPOSITORY:?}"
ultima() {   # minutos desde la última ejecución (de cualquier tipo) de un workflow; 9999 si no hay
  t=$(gh api "repos/$repo/actions/workflows/$1/runs?per_page=1" --jq '.workflow_runs[0].created_at' 2>/dev/null)
  [ -z "$t" ] || [ "$t" = "null" ] && { echo 9999; return; }
  echo $(( ( $(date -u +%s) - $(date -u -d "$t" +%s) ) / 60 ))
}
m=$(ultima datos.yml);   [ "$m" -ge 190 ] && { echo "Datos de la web: $m min sin ejecutarse, la lanzo"; gh api -X POST "repos/$repo/actions/workflows/datos.yml/dispatches" -f ref=main || true; }
m=$(ultima mercado.yml); [ "$m" -ge 720 ] && { echo "Lo más importante del mercado: $m min sin ejecutarse, la lanzo"; gh api -X POST "repos/$repo/actions/workflows/mercado.yml/dispatches" -f ref=main || true; }
exit 0
