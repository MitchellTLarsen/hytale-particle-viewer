#!/usr/bin/env bash
# Serve the viewer from the synthetic fixture when a real Assets.zip is not available.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

python3 tests/fixture.py
python3 build_site.py --assets tests/fixture-assets.zip
echo "Serving http://127.0.0.1:8000 from the synthetic fixture."
exec python3 -m http.server -d site 8000
