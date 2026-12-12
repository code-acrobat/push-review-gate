#!/usr/bin/env bash
# Install push-review-gate into opencode's auto-load plugin dir. Re-run to update; rm -rf the target dir to uninstall.
set -euo pipefail
src="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
dst="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/push-review-gate"
mkdir -p "$dst"
cp "$src"/index.ts "$src"/gate.ts "$src"/package.json "$dst/"
echo "push-review-gate installed to $dst (auto-loads in every opencode session, sandboxes included)"
