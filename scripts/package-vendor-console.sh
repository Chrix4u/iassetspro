#!/usr/bin/env bash
set -euo pipefail
# Assemble a new, independent runtime from the already installed reviewed dependency tree.
[[ $# == 2 && "$2" =~ ^[a-f0-9]{40}$ ]] || { echo 'Usage: package-vendor-console.sh NEW_DIRECTORY RELEASE_SHA' >&2; exit 1; }
OUT="$1"; SHA="$2"
[[ "$OUT" = /* && ! -e "$OUT" && ! -L "$OUT" ]] || { echo 'New absolute output directory required' >&2; exit 1; }
[[ "$(git rev-parse HEAD)" = "$SHA" ]] || { echo 'Release revision mismatch' >&2; exit 1; }
mkdir -m 755 "$OUT"
mkdir -p "$OUT/scripts" "$OUT/node_modules/@prisma" "$OUT/node_modules/.prisma" "$OUT/ops"
# Bundle only the private console and its source dependency graph. Keep the generated
# Prisma runtime external because it loads local query-compiler assets at runtime.
bun --no-env-file build scripts/vendor-console.ts --target=bun --external @prisma/client --outfile "$OUT/scripts/vendor-console.js"
for service in issuer dispatch; do
  bun --no-env-file build "scripts/vendor-portal-$service.ts" --target=bun --external @prisma/client --outfile "$OUT/scripts/vendor-portal-$service.js"
done
cp ops/vendor-console/iassetspro-portal-* "$OUT/ops/"
for name in client client-runtime-utils; do
  cp -aL "node_modules/@prisma/$name" "$OUT/node_modules/@prisma/$name"
done
cp -aL node_modules/.prisma/client "$OUT/node_modules/.prisma/client"
cp ops/vendor-console/iassetspro-vendor-console.service ops/vendor-console/README.md "$OUT/ops/"
printf '%s\n' "$SHA" > "$OUT/RELEASE_SHA"
# Never copy application configuration, user data, or the full source checkout.
if find "$OUT" \( -name '.env' -o -name '.env.*' -o -name '*.dsn' -o -type l \) -print -quit | grep -q .; then
  echo 'Unexpected secret/configuration or symbolic link in console runtime' >&2; exit 1
fi
chmod -R go-w "$OUT"
# A no-configuration invocation must reach the application's refusal rather than fail to import.
set +e
result=$(cd "$OUT" && env -i PATH="$PATH" NODE_ENV=production bun --no-env-file scripts/vendor-console.js 2>&1)
status=$?
set -e
[[ "$status" == 1 && "$result" == 'Vendor console refused: verify dedicated operator account, private registry, connection permissions and port.' ]] || { echo 'Standalone console import smoke test failed' >&2; exit 1; }
echo 'Independent console runtime assembled and import checked.'
