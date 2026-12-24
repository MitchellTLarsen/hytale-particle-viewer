#!/usr/bin/env bash
# Checks that can run without a Hytale install. GitHub Actions uses this script.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

python3 -m py_compile build_site.py scripts/pack_viewer.py tests/*.py
for file in site/*.js; do
  node --check "$file"
done

python3 -m unittest discover -s tests -v

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  leaked="$(git ls-files -- 'site/data' 'site/assets' || true)"
  if [[ -n "$leaked" ]]; then
    echo "Generated Hytale assets must stay gitignored:" >&2
    echo "$leaked" >&2
    exit 1
  fi
fi

smoke_dir="$(mktemp -d)"
trap 'rm -rf "$smoke_dir"' EXIT
python3 tests/fixture.py >/dev/null
python3 build_site.py --assets tests/fixture-assets.zip --out "$smoke_dir/site"
cp site/*.html site/*.css site/*.js "$smoke_dir/site/"

port=8765
python3 -m http.server -d "$smoke_dir/site" "$port" >/dev/null 2>&1 &
server_pid=$!
trap 'kill "$server_pid" >/dev/null 2>&1 || true; rm -rf "$smoke_dir" tests/fixture-assets.zip' EXIT

for _ in $(seq 1 50); do
  if curl -fsS "http://127.0.0.1:${port}/" >/dev/null 2>&1; then
    break
  fi
  sleep 0.1
done

curl -fsS "http://127.0.0.1:${port}/" | grep -q "Hytale"
curl -fsS "http://127.0.0.1:${port}/app.js" >/dev/null
curl -fsS "http://127.0.0.1:${port}/data/particles.json" | grep -q "Spark"
curl -fsS "http://127.0.0.1:${port}/data/models.json" | grep -q "Cube"
curl -fsS "http://127.0.0.1:${port}/data/prefabs.json" | grep -q "Fixture/Pad"

echo "CI checks passed."
