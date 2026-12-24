#!/usr/bin/env bash
# Vendor the event catalog the registry generates (duynhlab/pkg, semconv/) at a
# pinned commit. Bump REF in the change that updates the table in logs.md.
set -euo pipefail
REF=${SEMCONV_PKG_REF:-7032b6b}
out=docs/observability/instrumentation/event-catalog.generated.md
gh api "repos/duynhlab/pkg/contents/semconv/docs/event-catalog.md?ref=$REF" \
  -H 'Accept: application/vnd.github.raw' > "$out.tmp"
{
  head -n 1 "$out.tmp" | sed "s|-- do not edit; run make semconv-generate -->||; s|\$| pkg @ $REF — refresh with npm run docs:events:refresh -->|"
  tail -n +2 "$out.tmp"
} > "$out"
rm "$out.tmp"
