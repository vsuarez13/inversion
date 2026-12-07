#!/usr/bin/env bash
# A veces GitHub no lanza el workflow al crear una petición (issue). Esto busca peticiones «Añadir a mi base» / «Actualizar: …»
# del dueño que sigan abiertas tras 5 minutos y, si no hay ya una ejecución de «Datos de la web» en marcha, la lanza a mano.
set -u
repo="${GITHUB_REPOSITORY:?}"; dueno="${repo%%/*}"
ocupado=$(gh api "repos/$repo/actions/workflows/datos.yml/runs?per_page=5" --jq '[.workflow_runs[] | select(.status != "completed")] | length' 2>/dev/null || echo 1)
[ "$ocupado" != "0" ] && exit 0
limite=$(date -u -d '5 minutes ago' +%FT%TZ)
gh api "repos/$repo/issues?state=open&creator=$dueno&per_page=30" --jq ".[] | select(.pull_request == null) | select(.created_at < \"$limite\") | [.number, .title] | @tsv" 2>/dev/null |
while IFS=$'\t' read -r num titulo; do
  case "$titulo" in
    "Añadir a mi base:"*|"Actualizar:"*) ;;
    *) continue ;;
  esac
  isin=$(printf '%s' "$titulo" | grep -oE '\(([A-Z]{2}[A-Z0-9]{9}[0-9])\)' | tail -1 | tr -d '()')
  [ -z "$isin" ] && continue
  modo=anadir; case "$titulo" in "Actualizar:"*) modo=actualizar ;; esac
  echo "petición perdida #$num ($isin, $modo): la lanzo"
  gh api -X POST "repos/$repo/actions/workflows/datos.yml/dispatches" -f ref=main -f "inputs[isin]=$isin" -f "inputs[issue]=$num" -f "inputs[modo]=$modo" || true
  break   # una cada vez: la siguiente, en la próxima vuelta
done
