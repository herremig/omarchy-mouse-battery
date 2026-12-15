#!/usr/bin/env bash
# Regression checks for Mouse Battery. Run: tests/run.sh
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"

node --test "$here/tests/model.test.mjs"
python3 -I -c 'import json, sys; [json.load(open(p)) for p in sys.argv[1:]]' "$here"/i18n/*.json "$here/manifest.json"
echo "all tests passed"
