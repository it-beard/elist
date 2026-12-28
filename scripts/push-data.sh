#!/usr/bin/env bash
# Толькі правераныя JSON і выдаленне паспяхова прачытаных XLSX. Ніякага разбору пад токенам запісу.
set -euo pipefail
git config user.name 'github-actions[bot]'
git config user.email 'github-actions[bot]@users.noreply.github.com'
case "$1" in
  data)
    git add -- data/{materials,formations,persons,terror,wanted,meta,formations-meta,persons-meta,terror-meta,wanted-meta}.json
    if [[ "$GITHUB_EVENT_NAME" == push ]]; then git rm -q -- inbox/terror/*.xlsx; fi
    ;;
  notified) git add -- data/notified.json ;;
  *) exit 2 ;;
esac
authenticated_git() {
  git -c credential.helper= -c 'credential.helper=!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f' "$@"
}
if ! git diff --cached --quiet; then
  git commit -q -m "data: $1 $(date -u +%F)"
  for attempt in 1 2 3; do
    authenticated_git fetch -q origin main
    # Канфлікт даных патрабуе новай праверкі ў read-only джобе, не перазапісваем чужыя змены.
    git rebase -q origin/main
    if authenticated_git push -q origin HEAD:main; then break; fi
    if [[ "$attempt" == 3 ]]; then exit 1; fi
    sleep 10
  done
fi
echo "sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"
