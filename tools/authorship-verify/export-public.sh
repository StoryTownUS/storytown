#!/usr/bin/env bash
# Builds the PUBLIC open checker kit (FAQ: "We commit to publishing the proof format and the verification tool
# openly"). Copies ONLY the record format + checker — never app code, keys, or anything else of Story Town.
# Usage: tools/authorship-verify/export-public.sh <out-dir>   (then: cd <out-dir> && npm install && npm run check -- <file>)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:?usage: export-public.sh <out-dir>}"
rm -rf "$OUT"; mkdir -p "$OUT/tools/authorship-verify" "$OUT/src/lib/authorship" "$OUT/docs"

cp "$ROOT"/tools/authorship-verify/{cli.ts,files.ts} "$OUT/tools/authorship-verify/"
# The format library, minus the app-only parts (app/ = the browser keeper; words.ts = website wording).
(cd "$ROOT/src/lib/authorship" && find . -type f \( -name '*.ts' -o -path './vectors/*' \) \
    ! -path './app/*' ! -name 'words.ts' ! -name '*.test.ts' -print0 | cpio -0pdm --quiet "$OUT/src/lib/authorship")
cp "$ROOT/docs/design/authorship-ledger-v1.md" "$OUT/docs/"

# Refuse to ship anything that reaches into the app.
if grep -rnE "from '(@/|\.\./app/|\./app/)" "$OUT/src" "$OUT/tools"; then echo "app import leaked into the kit" >&2; exit 1; fi

ver() { node -p "require('$ROOT/node_modules/$1/package.json').version"; }
cat > "$OUT/package.json" <<JSON
{
  "name": "storytown-authorship-verify",
  "version": "1.0.0",
  "license": "MIT",
  "repository": "github:StoryTownUS/authorship-verify",
  "description": "Open checker for Story Town proof-of-authorship records (format authorship/v1). Runs on your computer; needs nothing from Story Town.",
  "type": "module",
  "bin": { "storytown-verify": "tools/authorship-verify/cli.ts" },
  "scripts": { "check": "node tools/authorship-verify/cli.ts" },
  "engines": { "node": ">=23.6" },
  "dependencies": {
    "@noble/curves": "$(ver @noble/curves)",
    "@noble/hashes": "$(ver @noble/hashes)",
    "canonicalize": "$(ver canonicalize)",
    "jszip": "$(ver jszip)"
  }
}
JSON

cat > "$OUT/README.md" <<'MD'
# Story Town — open proof-of-authorship checker

Checks a Story Town proof of authorship (a proof package `.zip`, a `.storytown` project file, or an `authorship/`
folder) on your own computer. It doesn't contact Story Town.

```
npm install
npm run check -- "Film - proof of authorship.zip"
# also confirm the Bitcoin blocks with block sources YOU choose:
npm run check -- "Film - proof of authorship.zip" --headers https://mempool.space/api --headers https://blockstream.info/api
```

It checks that every decision is chained to the one before, that each seal is signed by the creator's device key,
that Story Town's witness signatures are genuine, that the OpenTimestamps proofs lead to the Bitcoin blocks they name,
and that the creator's signed credit (name + title) matches its sealed fingerprint.

What it shows: when the decisions were recorded and that nothing changed since. The name is the creator's own signed
claim; it is evidence supporting that claim, not proof of who sat at the keyboard.

Format: `docs/authorship-ledger-v1.md`. Test vectors: `src/lib/authorship/vectors/`.
Exit codes: 0 checks out · 1 failed · 2 couldn't check (e.g. a block source didn't answer).

License: MIT (this checker and the format only; the Story Town app itself is not open source).
Online version: https://storytown.us/verify (runs in your browser; nothing is uploaded).
MD
cat > "$OUT/LICENSE" <<'LIC'
MIT License

Copyright (c) 2026 Thinking Monkeys Studios

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
LIC
printf 'node_modules/\n' > "$OUT/.gitignore"
echo "kit ready: $OUT"
