#!/usr/bin/env python3
"""Check the shape of docs pages against knowledge/page-types.json.

    scripts/docs-shapecheck.py [--all] [--stats] [file ...]
    scripts/docs-shapecheck.py --update-baseline [--allow-growth] [file ...]

With files, checks those pages; `--all` checks every page under docs/. Each
page names its `type` in the frontmatter; the type gives the fixed H2 sections,
their order, the slot for topic sections, and whether the page opens with a
lead paragraph. The style rules (headings, HTML, callouts, normative words,
links that leave docs/) hold for every page. Rules, one finding line each as
`<file>:<line> <rule> <message>`:

  type       no `type`, an unknown type, or a type on the wrong shelf
  key        a frontmatter key that neither every page nor the page's type
             declares (`keys` in knowledge/page-types.json)
  section    an H2 the type does not allow there, a required one missing,
             fixed sections out of order, or a title in the wrong case
  lead       the first block after the H1 is not a plain paragraph
  heading    a numbered heading, an emoji, an em or en dash, or Title Case
  html       a raw HTML tag or comment outside code
  metatable  a two-column table of bold keys between the H1 and the first H2
  toc        a hand-written table of contents
  callout    an admonition that is not a paragraph starting `**Note:**`
  normative  MUST, SHOULD or MAY on a type without `normative: true`, or on a
             page that has not opted in where its type sets `normative: "page"`
  outlink    a relative link that leaves docs/ (write repo:<name>/<path>)
  baseline   a page has fewer findings than the baseline records

knowledge/shape-baseline.json maps file -> {rule: count} for the findings that
are tolerated while pages adopt the standard one by one. A page fails when a
rule finds more than its baseline; fewer (or a page that is gone) is a
`baseline` finding, so the file only shrinks. `--update-baseline` rewrites the
entries of the pages checked (every page when no file is given) and refuses to
raise a count unless `--allow-growth` is passed. `--stats` prints findings per
rule and shelf and exits 0. `--root DIR` and `--baseline FILE` point at
another tree: the fixtures that scripts/docs-check-selftest.sh runs.
Fenced and inline code is never checked. CHANGELOG and generated pages are
skipped. Exits 1 on a finding.
"""
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
SPEC = json.loads((HERE / "knowledge" / "page-types.json").read_text(encoding="utf-8"))
TYPES = SPEC["types"]
# Keys every page may carry, and every key that some type declares.
COMMON = set(SPEC.get("keys", []))
DECLARED = COMMON.union(*(t["keys"] for t in TYPES.values() if isinstance(t.get("keys"), list)))
SHELVES = ("runbooks", "decisions", "_templates")
# These types keep the headings of their own house shape.
FREE_HEADINGS = {"adr", "rfc", "research", "audit", "template"}
UPDATE = "scripts/docs-shapecheck.py --update-baseline"

FENCE = re.compile(r"^\s*(`{3,}|~{3,})")
CODE = re.compile(r"(`+)(?:(?!\1).)+?\1")
HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
LINK = re.compile(r"\]\(([^)\s]+)\)")
REFLINK = re.compile(r"^\s*\[[^\]]+\]:\s+(\S+)")
SCHEME = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*:")
NUMBERED = re.compile(r"^(\d+[.)]\s|\d+(\.\d+)+[.)]?\s)")
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2300-\u23FF\u2600-\u27BF\u2B00-\u2BFF\uFE0F]")
DASH = re.compile("[\u2013\u2014]")
TOC = re.compile(r"^(table of contents|contents|toc)$", re.I)
ADMONITION = re.compile(r"^\s*(>\s*\[![A-Za-z]+\]|:::\s*\w|!!!\s)")
QUOTED_NOTE = re.compile(r"^\s*>\s*\*\*(note|warning|tip|important|caution|info|danger)\b", re.I)
NORMATIVE = re.compile(r"\b(MUST NOT|SHOULD NOT|MUST|SHOULD|MAY)\b")
BREAK = re.compile(r"<br\s*/?>", re.I)
# Element names only: `<name>` in prose is a placeholder, and a URL in angle
# brackets is an autolink.
TAG = re.compile(
    r"</?(a|abbr|article|aside|audio|b|blockquote|br|caption|center|code|col|colgroup|dd|del"
    r"|details|div|dl|dt|em|figcaption|figure|font|footer|h[1-6]|header|hr|i|iframe|img|ins"
    r"|kbd|li|main|mark|nav|ol|p|picture|pre|q|s|samp|script|section|small|source|span|strike"
    r"|strong|style|sub|summary|sup|svg|table|tbody|td|tfoot|th|thead|tr|u|ul|var|video)"
    r"(\s[^<>]*)?/?>", re.I)
META_KEY = re.compile(r"^([A-Za-z_][A-Za-z0-9_-]*):")
BOLD_KEY = re.compile(r"^\*\*[^*]+\*\*:?$")
LIST_ITEM = re.compile(r"^([-*+]|\d+[.)])\s")
MID_SENTENCE = re.compile(r"(?<=[a-z0-9,;] )[A-Z][A-Za-z]+")

# Names that keep their capital in a sentence-case heading. A word that the
# page's own prose capitalises mid-sentence counts as a name too.
NAMES = set("""
Alertmanager Alloy Analytics Apache Argo Aurora Azure Backoffice Benthos Bitnami Buildx Calico Cilium
Citus Claude Cloud Cloudflare Compose Connect Console Context7 Copilot Dashboard Debezium
Dependabot Desktop Docker Draw Envoy Events External Flagger Flink Flux Gateway Gitea
GitHub Go Golang Google Grafana Harbor Helm Homelab Istio Jaeger Java Jira Kafka Karpenter
Keeper Keycloak Kind Kong Kubernetes Kustomize Kyverno Linkerd Linux Loki Markdown Mermaid
Mimir Operator Pages Patroni Podman Postgres Prometheus Pyroscope Python React Redis Redpanda
Renovate Rollouts Secrets Sigstore Slack Sonar Tailscale Tempo Temporal Terraform Traefik
Trivy Ubuntu Valkey Vault Vector Velero Vite Windows Workers Zookeeper Unreleased
Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April June
July August September October November December
""".split())


def options(argv):
    """Split the command line into flags, valued options and files."""
    flags, values, files = set(), {}, []
    it = iter(argv)
    for arg in it:
        if arg in ("--root", "--baseline"):
            values[arg] = next(it, "")
        elif arg.startswith("--"):
            flags.add(arg)
        else:
            files.append(arg)
    return flags, values, files


def read_page(path):
    """Frontmatter, the line of each of its keys, and body lines: (number,
    raw, text, in_code).

    `text` is the line without inline code and HTML comments; a line of a
    fenced block has in_code set and empty text. Comment opening lines are
    returned too.
    """
    raw = path.read_text(encoding="utf-8").split("\n")
    meta, keys, start = {}, {}, 0
    if raw and raw[0] == "---":
        for i, line in enumerate(raw[1:], 1):
            if line == "---":
                start = i + 1
                break
            key, sep, value = line.partition(": ")
            if sep:
                meta[key] = value.strip().strip('"')
            m = META_KEY.match(line)
            if m:
                keys.setdefault(m.group(1), i + 1)
        else:
            meta, keys = {}, {}
    lines, comments = [], []
    fence, in_comment, in_span = "", False, False
    for number, line in enumerate(raw[start:], start + 1):
        if not in_comment:
            m = FENCE.match(line)
            if fence:
                if m and m.group(1)[0] == fence[0] and len(m.group(1)) >= len(fence) \
                        and not line.strip().strip(fence[0]):
                    fence = ""
                lines.append((number, line, "", True))
                continue
            if m:
                fence = m.group(1)
                lines.append((number, line, "", True))
                continue
        # An inline code span may wrap onto the next lines of its paragraph.
        text = line
        if in_span:
            _, tick, text = line.partition("`")
            in_span = not tick and bool(line.strip())
            text = text.lstrip("`")
        text = CODE.sub("", text)
        if "`" in text:
            text, in_span = text.partition("`")[0], True
        if in_comment:
            _, closed, text = text.partition("-->")
            in_comment = not closed
        while "<!--" in text:
            comments.append(number)
            before, _, rest = text.partition("<!--")
            _, closed, after = rest.partition("-->")
            in_comment = not closed
            text = before + after
            if text.strip() == "" and not in_comment:
                text = ""
        hidden = in_comment and not text.strip() or (number in comments and not text.strip())
        lines.append((number, "" if hidden else line, text, False))
    return meta, keys, lines, comments


def shelf_of(rel):
    parts = rel.split("/")
    return parts[1] if len(parts) > 2 and parts[1] in SHELVES else "guides"


def headings(lines):
    """(number, level, title) for every ATX heading outside code."""
    found = []
    for number, raw, text, in_code in lines:
        m = None if in_code else HEADING.match(raw)
        if m and text.strip():
            found.append((number, len(m.group(1)), m.group(2)))
    return found


def check_type(kind, shelf):
    if not kind:
        return [(1, "type", "no `type` in the frontmatter; one of: " + ", ".join(sorted(TYPES)))]
    if kind not in TYPES:
        return [(1, "type", f"`{kind}` is not a type in knowledge/page-types.json")]
    allowed = TYPES[kind]["shelves"]
    if shelf not in allowed:
        return [(1, "type", f"`{kind}` belongs on the shelf {' or '.join(allowed)}, not {shelf}")]
    return []


def check_keys(kind, keys):
    """Frontmatter keys that neither every page nor this type declares."""
    own = TYPES.get(kind, {}).get("keys", [])
    allowed = DECLARED if own == "*" else COMMON | set(own)
    what = f"the type `{kind}`" if kind in TYPES else "a page without a known type"
    return [(number, "key", f"`{key}` is not a frontmatter key of {what}; say it in the page or "
             "declare it in knowledge/page-types.json")
            for key, number in keys.items() if key not in allowed]


def check_sections(kind, heads):
    """Fixed H2 titles in order, topic H2s only in the free slot."""
    spec = TYPES[kind]["sections"]
    fixed = {s["title"]: i for i, s in enumerate(spec) if "title" in s}
    lower = {t.lower(): t for t in fixed}
    slots = [i for i, s in enumerate(spec) if s.get("free")]
    found, seen, topics = [], set(), 0
    at, last = -1, ""
    for number, level, title in heads:
        if level != 2:
            continue
        name = title if title in fixed else lower.get(title.lower())
        if name is None:
            slot = next((i for i in slots if i >= at), None)
            if not slots:
                found.append((number, "section", f"'{title}' is not a section of a {kind} page: "
                              + ", ".join(fixed)))
            elif slot is None:
                found.append((number, "section", f"'{title}' sits after '{last}'; topic sections "
                              f"go {slot_place(spec, slots[-1])}"))
            else:
                at, topics = slot, topics + 1
            continue
        if name != title:
            found.append((number, "section", f"'{title}': write it as '{name}'"))
        if name in seen:
            found.append((number, "section", f"'{name}' appears twice"))
        elif fixed[name] < at:
            found.append((number, "section", f"'{name}' is out of order: it comes before "
                          f"'{last or 'the topic sections'}'"))
        else:
            at, last = fixed[name], name
        seen.add(name)
    for i, s in enumerate(spec):
        if not s.get("required"):
            continue
        if "title" in s and s["title"] not in seen:
            found.append((1, "section", f"required section '{s['title']}' is missing"))
        if s.get("free") and not topics:
            found.append((1, "section", "no topic section " + slot_place(spec, i)))
    return found


def slot_place(spec, slot):
    before = next((s["title"] for s in reversed(spec[:slot]) if "title" in s), None)
    after = next((s["title"] for s in spec[slot + 1:] if "title" in s), None)
    if before and after:
        return f"between '{before}' and '{after}'"
    return f"after '{before}'" if before else f"before '{after}'"


def preamble(lines):
    """The lines between the H1 and the next heading, and the H1's number."""
    start = None
    for i, (number, raw, text, in_code) in enumerate(lines):
        m = None if in_code else HEADING.match(raw)
        if not m:
            continue
        if start is not None:
            return lines[start:i], lines[start - 1][0]
        if len(m.group(1)) != 1:
            return [], None
        start = i + 1
    return (lines[start:], lines[start - 1][0]) if start is not None else ([], None)


def check_lead(lines):
    """The first block after the H1 is a paragraph."""
    block, h1 = preamble(lines)
    if h1 is None:
        return [(1, "lead", "no H1 before the first heading, so no lead paragraph")]
    for number, raw, text, in_code in block:
        if not raw.strip():
            continue
        what = block_kind(raw.strip(), in_code)
        if what:
            return [(number, "lead", f"the page opens with {what}; open with one to three "
                     "sentences that say what the page is")]
        return []
    return [(h1, "lead", "nothing between the H1 and the first heading; open with one to three "
             "sentences that say what the page is")]


def block_kind(line, in_code):
    if in_code:
        return "a code block"
    if line.startswith("|"):
        return "a table"
    if LIST_ITEM.match(line):
        return "a list"
    if line.startswith(">"):
        return "a blockquote"
    if line.startswith("![") or re.fullmatch(r"(-{3,}|\*{3,}|_{3,})", line):
        return "an image or a rule"
    if line.startswith("<") and not re.match(r"<[a-z][a-z0-9+.-]*:", line):
        return "HTML"
    return ""


def title_case(title, local):
    """Conservative: three words or more, and at least two ordinary words of
    four letters or more after the first, every one of them capitalised."""
    plain = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", CODE.sub("", title))
    words = [w.strip("*_()[]{}:;,.!?\"'") for w in re.split(r"[\s/]+", plain)]
    words = [w for w in words if w]
    if len(words) < 3:
        return False
    ordinary = []
    for i, word in enumerate(words):
        after_colon = i > 0 and plain.split(word)[0].rstrip().endswith(":")
        if i == 0 or after_colon or len(word) < 4 or not word.isalpha() or not word.isascii():
            continue
        if word in NAMES or word in local or word[1:] != word[1:].lower():
            continue  # a name, an acronym or a CamelCase identifier
        ordinary.append(word)
    return len(ordinary) >= 2 and all(w[0].isupper() for w in ordinary)


def check_headings(heads, lines):
    local = set()
    for number, raw, text, in_code in lines:
        if not in_code and not raw.startswith(("#", "|")):
            local.update(MID_SENTENCE.findall(text))
    found = []
    for number, level, title in heads:
        bare = CODE.sub("", title)
        if NUMBERED.match(title):
            found.append((number, "heading", f"'{title}' starts with a number"))
        if EMOJI.search(bare):
            found.append((number, "heading", f"'{title}' has an emoji"))
        if DASH.search(bare):
            found.append((number, "heading", f"'{title}' has an em or en dash"))
        if title_case(title, local):
            found.append((number, "heading", f"'{title}' is Title Case; write sentence case"))
    return found


def check_html(lines, comments, kind):
    found = []
    if kind != "template":
        found += [(n, "html", "HTML comment; delete it or say it in prose") for n in comments]
    for number, raw, text, in_code in lines:
        if in_code:
            continue
        if text.lstrip().startswith("|"):
            text = BREAK.sub("", text)
        m = TAG.search(text)
        if m:
            found.append((number, "html", f"raw HTML `{m.group(0)[:40]}`; write Markdown"))
    return found


def cells(row):
    return [c.strip() for c in row.strip().strip("|").split("|")]


def check_metatable(lines):
    """A two-column table of bold keys before the first H2."""
    block, _ = preamble(lines)
    rows = []
    for number, raw, text, in_code in block:
        if raw.lstrip().startswith("|") and not in_code:
            rows.append((number, cells(CODE.sub("x", raw))))
        elif rows:
            break
    if not rows or any(len(c) != 2 for _, c in rows):
        return []
    if len(rows) > 1 and not rows[1][1][0].strip("-: "):
        rows = [r for r in rows[2:]] + ([rows[0]] if BOLD_KEY.match(rows[0][1][0]) else [])
    keys = [c[0] for _, c in rows if c[0]]
    if keys and all(BOLD_KEY.match(k) for k in keys):
        return [(min(n for n, _ in rows), "metatable",
                 "a table of bold keys under the H1; metadata belongs in the frontmatter")]
    return []


def check_lines(lines, heads, kind, opted=False):
    """toc, callout and normative: one finding per line."""
    found = []
    for number, level, title in heads:
        if level == 2 and TOC.match(title):
            found.append((number, "toc", f"'{title}' is a hand-written table of contents; "
                          "the site builds one"))
    normative = TYPES.get(kind, {}).get("normative")
    # "page": a page of the type opts in with `normative: true`.
    normative = opted if normative == "page" else normative
    for number, raw, text, in_code in lines:
        if in_code:
            continue
        if ADMONITION.match(text) or QUOTED_NOTE.match(text):
            found.append((number, "callout", "the one callout form is a paragraph that starts "
                          "`**Note:**`"))
        words = sorted(set(NORMATIVE.findall(text))) if not normative else []
        if words:
            found.append((number, "normative", f"{', '.join(words)} in capitals; only a type "
                          "with `normative: true`, or a page that opts in where its type "
                          "allows it, uses them"))
    return found


def check_outlinks(path, lines, root, repo):
    docs = os.path.join(root, "docs")
    found = []
    for number, raw, text, in_code in lines:
        if in_code:
            continue
        for target in LINK.findall(text) + REFLINK.findall(text):
            rel = target.partition("#")[0]
            if not rel or rel.startswith(("/", "<")) or "{" in rel or SCHEME.match(rel):
                continue  # an anchor, a site address, a placeholder, a URL or repo:
            dest = os.path.normpath(os.path.join(path.parent, rel))
            if dest == docs or dest.startswith(docs + os.sep):
                continue
            inside = os.path.relpath(dest, root)
            hint = f"repo:{repo}/{inside}" if not inside.startswith("..") else "repo:<name>/<path>"
            found.append((number, "outlink", f"{target} leaves docs/; write {hint}"))
    return found


def check(path, rel, root, repo):
    """Every finding of one page as (line, rule, message)."""
    meta, keys, lines, comments = read_page(path)
    kind = meta.get("type", "")
    heads = headings(lines)
    found = check_type(kind, shelf_of(rel))
    found += check_keys(kind, keys)
    spec = TYPES.get(kind)
    if spec and spec["sections"] is not None:
        found += check_sections(kind, heads)
    if spec and spec.get("lead", True):
        found += check_lead(lines)
    if kind not in FREE_HEADINGS:
        found += check_headings(heads, lines)
    found += check_html(lines, comments, kind)
    found += check_metatable(lines)
    found += check_lines(lines, heads, kind, meta.get("normative") == "true")
    found += check_outlinks(path, lines, root, repo)
    return sorted(found)


def skipped(rel):
    name = rel.rsplit("/", 1)[-1]
    return (not rel.startswith("docs/") or not name.endswith(".md")
            or name.startswith("CHANGELOG") or name.endswith(".generated.md"))


def default_repo():
    try:
        return json.loads((HERE / "knowledge" / "repos.json").read_text(encoding="utf-8"))["default"]
    except (OSError, ValueError, KeyError):
        return "<name>"


def counts(found):
    out = {}
    for _, rule, _ in found:
        out[rule] = out.get(rule, 0) + 1
    return out


def stats(results):
    """Pages and findings per rule and shelf."""
    table = {}
    for rel, found in results.items():
        for rule, n in counts(found).items():
            cell = table.setdefault((rule, shelf_of(rel)), [0, 0])
            cell[0] += 1
            cell[1] += n
    print("rule       shelf       pages  findings")
    for (rule, shelf), (pages, n) in sorted(table.items()):
        print(f"{rule:<10} {shelf:<11} {pages:>5}  {n:>8}")


def update(results, baseline, path, whole, growth):
    """Rewrite the entries of the pages checked; refuse a higher count."""
    new = {} if whole else dict(baseline)
    grown = []
    for rel, found in results.items():
        now, old = counts(found), baseline.get(rel, {})
        grown += [f"{rel}:1 baseline {rule} would rise from {old.get(rule, 0)} to {n}; fix the "
                  "page (--allow-growth is for the first baseline only)"
                  for rule, n in sorted(now.items()) if n > old.get(rule, 0)]
        new.pop(rel, None)
        if now:
            new[rel] = dict(sorted(now.items()))
    if grown and not growth:
        print("\n".join(grown))
        return 1
    path.write_text(json.dumps(dict(sorted(new.items())), indent=2) + "\n", encoding="utf-8")
    print(f"docs-shapecheck: baseline has {len(new)} page(s), "
          f"{sum(sum(v.values()) for v in new.values())} finding(s)", file=sys.stderr)
    return 0


def report(results, shown, baseline, whole):
    """Findings above the baseline, and baseline entries that can shrink."""
    out = []
    for rel, found in results.items():
        now, old = counts(found), baseline.get(rel, {})
        for line, rule, message in found:
            if now[rule] > old.get(rule, 0):
                note = f" ({now[rule]} found, the baseline tolerates {old[rule]})" if rule in old else ""
                out.append(f"{shown[rel]}:{line} {rule} {message}{note}")
        out += [f"{shown[rel]}:1 baseline {rule} has {now.get(rule, 0)} finding(s), the baseline "
                f"records {n}: run {UPDATE} {rel}"
                for rule, n in sorted(old.items()) if now.get(rule, 0) < n]
    if whole:
        out += [f"{rel}:1 baseline the page is gone but the baseline lists it: run {UPDATE}"
                for rel in sorted(baseline) if rel not in results]
    return out


def main(argv):
    flags, values, files = options(argv)
    unknown = flags - {"--all", "--stats", "--update-baseline", "--allow-growth"}
    if unknown or (not files and not flags & {"--all", "--update-baseline", "--stats"}):
        print(__doc__.split("\n\n")[1], file=sys.stderr)
        return 2
    root = Path(values.get("--root") or HERE).resolve()
    base_path = Path(values.get("--baseline") or root / "knowledge" / "shape-baseline.json")
    baseline = json.loads(base_path.read_text(encoding="utf-8")) if base_path.is_file() else {}
    whole = not files
    if whole:
        files = sorted(str(p) for p in (root / "docs").rglob("*.md"))
    results, shown = {}, {}
    for file in files:
        path = Path(file).resolve()
        try:
            rel = path.relative_to(root).as_posix()
        except ValueError:
            continue
        if skipped(rel):
            continue
        if not path.is_file():
            # A page that was deleted: its baseline entry goes with it.
            if rel in baseline and "--update-baseline" in flags:
                results[rel] = []
            continue
        results[rel] = check(path, rel, str(root), default_repo())
        shown[rel] = rel if whole else file
    if "--stats" in flags:
        stats(results)
        return 0
    if "--update-baseline" in flags:
        return update(results, baseline, base_path, whole, "--allow-growth" in flags)
    out = report(results, shown, baseline, whole)
    if out:
        print("\n".join(out))
    total = sum(len(f) for f in results.values())
    if whole:
        print(f"docs-shapecheck: {len(results)} page(s), {len(out)} finding(s), "
              f"{total} in the pages ({sum(sum(v.values()) for v in baseline.values())} in the "
              "baseline)", file=sys.stderr)
    return 1 if out else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
