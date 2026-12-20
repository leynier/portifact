#!/usr/bin/env bash
# Builds the musl CLI target of this machine's architecture inside Alpine, because `bun compile`
# only builds for the machine it runs on and a glibc host is not a musl one.
#
#   bash scripts/build-cli-musl.sh
#
# Run from the repository root after `bun install` on the host: the container reads the host's
# node_modules (the CLI's dependencies are plain JavaScript) and writes dist/release like
# scripts/build-cli.ts does. Requires Docker. Downloads the musl build of the Bun version that
# package.json pins and checks it against the release's SHASUMS256.txt.
set -euo pipefail

case "$(uname -m)" in
  x86_64) arch=x64 asset=bun-linux-x64-musl-baseline ;;
  aarch64 | arm64) arch=arm64 asset=bun-linux-aarch64-musl ;;
  *) echo "No musl CLI target for $(uname -m)" >&2; exit 1 ;;
esac

version="$(sed -n 's/.*"packageManager": *"bun@\([^"]*\)".*/\1/p' package.json)"
if [ -z "$version" ]; then
  echo "package.json does not pin a Bun version in packageManager" >&2
  exit 1
fi

bun_dir="$(mktemp -d)"
trap 'rm -rf "$bun_dir"' EXIT
base="https://github.com/oven-sh/bun/releases/download/bun-v$version"
curl -fsSL --retry 3 -o "$bun_dir/$asset.zip" "$base/$asset.zip"
curl -fsSL --retry 3 -o "$bun_dir/SHASUMS256.txt" "$base/SHASUMS256.txt"
(cd "$bun_dir" && grep "  $asset.zip\$" SHASUMS256.txt | sha256sum -c --quiet -)
unzip -q "$bun_dir/$asset.zip" -d "$bun_dir"

# Root inside the container to install the C++ runtime Bun needs, then the output is handed
# back to the caller's user.
docker run --rm \
  -v "$PWD:/repo" -v "$bun_dir/$asset:/bun:ro" -w /repo \
  -e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
  alpine:3.20 sh -euc "
    apk add -q libstdc++ libgcc >/dev/null
    status=0
    /bun/bun scripts/build-cli.ts --target linux-$arch-musl || status=\$?
    chown -R \"\$HOST_UID:\$HOST_GID\" dist
    exit \$status
  "
