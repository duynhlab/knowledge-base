#!/usr/bin/env bash
# Run the docs checkers against fixtures: each `pass-*` page must be clean and
# each `fail-*` page must be reported. A checker that stops finding a known
# fault fails here instead of passing every pull request. A fixture with a
# dead link is named `.fixture`, so the link check of the pull request skips it;
# the link checker reads `.md` only, so that one is copied for the run.
#
#   scripts/docs-check-selftest.sh
set -euo pipefail
cd "$(dirname "$0")/.."
root=scripts/testdata/docs-check
bad=0
groups=0

expect() { # <label> <expected findings> <actual output>
  local got
  groups=$((groups + 1))
  got=$(printf '%s' "$3" | grep -c . || true)
  if [ "$got" -ne "$2" ]; then
    echo "selftest: $1: expected $2 finding(s), got $got"
    printf '%s\n' "$3"
    bad=1
  fi
}

books="$root/docs/runbooks"
expect "alertexpr pass" 0 "$(python3 -I scripts/docs-alertcheck.py --root "$root" "$books"/pass-*.md || true)"
expect "alertexpr fail" 3 "$(python3 -I scripts/docs-alertcheck.py --root "$root" "$books"/fail-*.md || true)"
expect "link pass" 0 "$(python3 -I scripts/docs-linkcheck.py "$root/links/pass.md" || true)"
cp "$root/links/fail.fixture" "$root/links/fail.tmp.md"
trap 'rm -f "$root/links/fail.tmp.md"' EXIT
expect "link fail" 3 "$(python3 -I scripts/docs-linkcheck.py "$root/links/fail.tmp.md" || true)"
expect "status pass" 0 "$(python3 -I scripts/docs-statuscheck.py "$root"/status/pass-*.md || true)"
expect "status fail" 5 "$(python3 -I scripts/docs-statuscheck.py "$root"/status/fail-* || true)"

# repo: links are read in a local copy of the repository, and pass unchecked
# without one; only the unknown repository is still found then.
platform="$root/platform"
repo_tmp=$(mktemp -d)
cp "$platform/links-pass.fixture" "$repo_tmp/pass.md"
cp "$platform/links-fail.fixture" "$repo_tmp/fail.md"
expect "repo link pass" 0 "$(HOMELAB="$platform/checkout" python3 -I scripts/docs-linkcheck.py "$repo_tmp/pass.md" || true)"
expect "repo link fail" 4 "$(HOMELAB="$platform/checkout" python3 -I scripts/docs-linkcheck.py "$repo_tmp/fail.md" || true)"
expect "repo link no copy" 1 "$(HOMELAB="$repo_tmp/none" python3 -I scripts/docs-linkcheck.py "$repo_tmp/pass.md" "$repo_tmp/fail.md" || true)"
rm -rf "$repo_tmp"
expect "verified pass" 0 "$(python3 -I scripts/docs-statuscheck.py "$platform"/verified/pass-*.md || true)"
expect "verified fail" 4 "$(python3 -I scripts/docs-statuscheck.py "$platform"/verified/fail-*.md || true)"
# A changed body under an unchanged `verified` value: scripts/docs-check.sh
# hands the helper the page at the merge base and the page as it is now.
stale() { python3 -I scripts/docs-statuscheck.py --stale "$platform/verified/stale-$1.md" "$platform/verified/stale-$2.md" || true; }
expect "verified stale" 1 "$(stale old body)"
expect "verified stale pass" 0 "$(stale old rechecked; stale old cleared; stale old frontmatter; stale old-unchecked cleared)"

# Page shape: a clean page of each guide type passes (one of them a reference
# page that opts in to normative words), each rule fires on its own fixture,
# and the baseline tolerates, shrinks and refuses to grow.
shape="$root/shape"
shapecheck() { python3 -I scripts/docs-shapecheck.py --root "$shape" "$@" || true; }
expect "shape pass" 0 "$(shapecheck "$shape"/docs/*/pass-*.md)"
expect "shape type" 3 "$(shapecheck "$shape"/docs/*/fail-type-*.md)"
expect "shape key" 2 "$(shapecheck "$shape/docs/guide/fail-key.md")"
expect "shape section" 6 "$(shapecheck "$shape"/docs/guide/fail-section*.md)"
expect "shape lead" 1 "$(shapecheck "$shape/docs/guide/fail-lead.md")"
expect "shape heading" 4 "$(shapecheck "$shape/docs/guide/fail-heading.md")"
expect "shape html" 3 "$(shapecheck "$shape/docs/guide/fail-html.md")"
expect "shape metatable" 1 "$(shapecheck "$shape/docs/guide/fail-metatable.md")"
expect "shape toc" 1 "$(shapecheck "$shape/docs/guide/fail-toc.md")"
expect "shape callout" 4 "$(shapecheck "$shape/docs/guide/fail-callout.md")"
expect "shape normative" 2 "$(shapecheck "$shape/docs/guide/fail-normative.md")"
# A page opts in only where its type sets normative: "page".
expect "shape normative per page" 3 "$(shapecheck "$shape"/docs/guide/fail-normative-*.md)"
expect "shape outlink" 2 "$(shapecheck "$shape/docs/guide/fail-outlink.md")"
expect "shape baseline tolerates" 0 "$(shapecheck --baseline "$shape/baseline-equal.json" "$shape/docs/guide/fail-callout.md")"
expect "shape baseline shrinks" 1 "$(shapecheck --baseline "$shape/baseline-stale.json" "$shape/docs/guide/fail-callout.md")"
shape_tmp=$(mktemp -d)
expect "shape baseline growth refused" 1 "$(shapecheck --update-baseline --baseline "$shape_tmp/new.json" "$shape/docs/guide/fail-callout.md")"
expect "shape baseline not written" 0 "$(ls "$shape_tmp")"
rm -rf "$shape_tmp"

[ "$bad" -eq 0 ] && echo "docs-check-selftest: $groups group(s) passed"
exit "$bad"
