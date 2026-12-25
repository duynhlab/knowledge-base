#!/usr/bin/env python3
"""Check `status` and `superseded_by` in the frontmatter of docs pages.

    scripts/docs-statuscheck.py            # every page under docs/
    scripts/docs-statuscheck.py FILE...    # the given pages
    scripts/docs-statuscheck.py --stale OLD NEW [NAME]

`status` is one value from the set of the page's `type`; the detail goes in
`status_note`. A superseded page names its successor in `superseded_by`: one
or more Markdown links, relative to the page, separated by commas. `verified`
is empty until the page has been checked against the platform, then
`YYYY-MM-DD <repo>@<commit>` with a repository of knowledge/repos.json.
Templates are skipped. Prints `file:line rule message` and exits 1 on a finding.

`--stale` compares two versions of one page: OLD as it was at the merge base
and NEW as it is now. When the body (everything after the frontmatter) differs
and `verified` is non-empty and unchanged, the check is out of date: one
`verified` finding, printed under NAME (default NEW). scripts/docs-check.sh
calls it for each changed page that exists at the merge base.
"""
import datetime
import json
import os
import re
import sys

DESIGN = {"proposed", "researching", "provisional", "accepted", "implemented",
          "superseded", "withdrawn", "rejected", "deferred", "deprecated"}
SETS = {
    "adr": DESIGN,
    "rfc": DESIGN,
    "research": DESIGN | {"frozen"},
    "runbook": {"active", "inactive", "inert", "gated", "not deployed"},
}
OTHER = {"active", "archived", "not deployed", "as-executed"}
LINK = re.compile(r"\[[^\]]+\]\(([^)\s]+)\)")
VERIFIED = re.compile(r"(\d{4}-\d{2}-\d{2}) ([^@\s]+)@[0-9a-f]{7,40}")
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "knowledge", "repos.json"),
          encoding="utf-8") as fh:
    REPOS = set(json.load(fh)["repos"])


def verified(value):
    """Why a non-empty `verified` value is wrong, or None."""
    m = VERIFIED.fullmatch(value)
    if not m:
        return f"`{value}` is not `YYYY-MM-DD <repo>@<commit>` (7 to 40 hex digits)"
    try:
        datetime.date.fromisoformat(m.group(1))
    except ValueError:
        return f"`{m.group(1)}` is not a date"
    if m.group(2) not in REPOS:
        return f"`{m.group(2)}` is not a repository in knowledge/repos.json: {', '.join(sorted(REPOS))}"
    return None


def frontmatter(path):
    with open(path, encoding="utf-8") as fh:
        lines = fh.read().split("\n")
    if not lines or lines[0] != "---":
        return {}
    out = {}
    for number, line in enumerate(lines[1:], 2):
        if line == "---":
            return out
        key, sep, value = line.partition(": ")
        if sep:
            if len(value) > 1 and value[0] == value[-1] == '"':
                value = value[1:-1].replace('\\"', '"')
            out[key] = (number, value)
    return {}


def check(path):
    meta = frontmatter(path)
    kind = meta.get("type", (0, ""))[1]
    if kind == "template" or os.path.basename(path).lower().startswith("_template"):
        return []
    found = []
    line, status = meta.get("status", (0, None))
    if status is not None:
        allowed = SETS.get(kind, OTHER)
        if status not in allowed:
            found.append(f"{path}:{line} status `{status}` is not one of: "
                         f"{', '.join(sorted(allowed))} (detail goes in status_note)")
    if "replaced_by" in meta:
        found.append(f"{path}:{meta['replaced_by'][0]} status use superseded_by, not replaced_by")
    line, target = meta.get("superseded_by", (0, None))
    if status == "superseded" and target is None:
        found.append(f"{path}:{meta['status'][0]} status superseded page has no superseded_by")
    if target is not None:
        links = LINK.findall(target)
        rest = LINK.sub("", target).replace(",", "").strip()
        if not links or rest:
            found.append(f"{path}:{line} status superseded_by is not a list of Markdown links")
        for link in links:
            where = os.path.normpath(os.path.join(os.path.dirname(path), link.split("#")[0]))
            if not os.path.exists(where):
                found.append(f"{path}:{line} status superseded_by target does not exist: {link}")
    line, value = meta.get("verified", (0, ""))
    problem = verified(value.strip()) if value.strip() else None
    if problem:
        found.append(f"{path}:{line} verified {problem}")
    return found


def body(path):
    """The text after the frontmatter block."""
    with open(path, encoding="utf-8") as fh:
        lines = fh.read().split("\n")
    if lines and lines[0] == "---" and "---" in lines[1:]:
        return lines[lines.index("---", 1) + 1:]
    return lines


def stale(old, new, name):
    """A page whose body changed while its `verified` value stayed."""
    line, value = frontmatter(new).get("verified", (0, ""))
    was = frontmatter(old).get("verified", (0, ""))[1]
    if not value.strip() or value != was or body(old) == body(new):
        return []
    return [f"{name}:{line} verified the page changed since it was checked; check it again and "
            'update the value, or set verified: ""']


def main(argv):
    if argv[:1] == ["--stale"]:
        if len(argv) not in (3, 4):
            print(__doc__.split("\n\n")[1], file=sys.stderr)
            return 2
        found = stale(argv[1], argv[2], argv[-1])
        print("\n".join(found)) if found else None
        return 1 if found else 0
    files = argv
    if not files:
        files = [os.path.join(d, n) for d, _, names in os.walk("docs") for n in names if n.endswith(".md")]
    found = [f for path in sorted(files) for f in check(path)]
    print("\n".join(found)) if found else None
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
