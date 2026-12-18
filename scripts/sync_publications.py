#!/usr/bin/env python3
"""Sync data/publications.json from Google Scholar (and OpenAlex via ORCID).

Sources
-------
* Google Scholar, via the `scholarly` package, when SCHOLAR_ID is set.
  Scholar has no official API and often blocks CI runners, so a failure here
  is logged and the run continues.
* OpenAlex, looked up by ORCID. Free, reliable, and gives DOIs and abstracts.

Merge rules
-----------
* Papers are matched by DOI or by normalised title.
* Existing entries keep every field you edited by hand; only empty fields are
  filled in, and the citation count is refreshed.
* Set "locked": true on an entry to stop the sync touching it at all
  (except the citation count). Set "hidden": true to hide it on the site.

Environment
-----------
SCHOLAR_ID   Google Scholar user id (the `user=` part of your profile URL)
ORCID        ORCID iD (default: the one linked on the site)
SCHOLAR_PROXY  optional: "free" to route scholarly through free proxies
"""

from __future__ import annotations

import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "publications.json"
ORCID = os.environ.get("ORCID", "0009-0008-2261-8430").strip()
SCHOLAR_ID = os.environ.get("SCHOLAR_ID", "").strip()
USER_AGENT = "personal-website-publication-sync/1.0"


# ---------------------------------------------------------------- helpers
def norm_title(title: str) -> str:
    title = re.sub(r"^\s*preprint\s*:\s*", "", title or "", flags=re.I)
    return re.sub(r"[^a-z0-9]", "", title.lower())


def norm_doi(doi: str | None) -> str:
    if not doi:
        return ""
    doi = doi.strip().lower()
    return re.sub(r"^https?://(dx\.)?doi\.org/", "", doi)


def clean(text: str | None) -> str:
    text = html.unescape(text or "")
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\s+", " ", text).strip()


def infer_type(venue: str, kind: str = "") -> str:
    v = f"{venue} {kind}".lower()
    if any(k in v for k in ("arxiv", "biorxiv", "chemrxiv", "medrxiv", "preprint", "ssrn", "research square")):
        return "preprint"
    if any(k in v for k in ("conference", "proceedings", "symposium", "workshop", "escape", "congress", "meeting")):
        return "conference"
    if any(k in v for k in ("thesis", "dissertation")):
        return "other"
    return "journal"


def get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)


# ---------------------------------------------------------------- OpenAlex
def from_openalex() -> list[dict]:
    if not ORCID:
        return []
    params = urllib.parse.urlencode({"filter": f"author.orcid:{ORCID}", "per-page": 200})
    try:
        data = get_json(f"https://api.openalex.org/works?{params}")
    except Exception as exc:  # noqa: BLE001
        print(f"::warning::OpenAlex lookup failed: {exc}")
        return []

    out = []
    for w in data.get("results", []):
        loc = w.get("primary_location") or {}
        src = loc.get("source") or {}
        venue = clean(src.get("display_name"))
        abstract = ""
        inv = w.get("abstract_inverted_index")
        if inv:
            words = sorted((pos, word) for word, positions in inv.items() for pos in positions)
            abstract = " ".join(word for _, word in words)
        doi = norm_doi(w.get("doi"))
        out.append(
            {
                "title": clean(w.get("title") or w.get("display_name")),
                "authors": [clean((a.get("author") or {}).get("display_name")) for a in w.get("authorships", [])],
                "venue": venue,
                "year": w.get("publication_year"),
                "date": w.get("publication_date") or "",
                "type": infer_type(venue, w.get("type", "")),
                "abstract": clean(abstract),
                "doi": doi,
                "url": f"https://doi.org/{doi}" if doi else (loc.get("landing_page_url") or ""),
                "citations": w.get("cited_by_count") or 0,
                "openalex_id": w.get("id", ""),
                "source": "openalex",
            }
        )
    print(f"OpenAlex: {len(out)} works for ORCID {ORCID}")
    return out


# ---------------------------------------------------------------- Scholar
def from_scholar(known_titles: set[str]) -> list[dict]:
    if not SCHOLAR_ID:
        print("Google Scholar: SCHOLAR_ID not set, skipping")
        return []
    try:
        from scholarly import ProxyGenerator, scholarly  # type: ignore
    except ImportError:
        print("::warning::scholarly is not installed; skipping Google Scholar")
        return []

    try:
        if os.environ.get("SCHOLAR_PROXY") == "free":
            pg = ProxyGenerator()
            if pg.FreeProxies():
                scholarly.use_proxy(pg)
        author = scholarly.search_author_id(SCHOLAR_ID)
        author = scholarly.fill(author, sections=["publications"])
    except Exception as exc:  # noqa: BLE001
        print(f"::warning::Google Scholar lookup failed (often rate-limited on CI): {exc}")
        return []

    out = []
    for pub in author.get("publications", []):
        bib = pub.get("bib", {})
        title = clean(bib.get("title"))
        if not title:
            continue
        # Only fetch full details (abstract, venue) for papers we don't have yet:
        # each fill is a separate Scholar request.
        if norm_title(title) not in known_titles:
            try:
                pub = scholarly.fill(pub)
                bib = pub.get("bib", {})
            except Exception as exc:  # noqa: BLE001
                print(f"::warning::Could not fill '{title[:60]}': {exc}")
        venue = clean(bib.get("journal") or bib.get("conference") or bib.get("venue") or bib.get("citation") or "")
        authors = bib.get("author") or ""
        if isinstance(authors, str):
            authors = [a.strip() for a in re.split(r"\s+and\s+|,", authors) if a.strip()]
        year = bib.get("pub_year")
        out.append(
            {
                "title": title,
                "authors": authors,
                "venue": venue,
                "year": int(year) if str(year or "").isdigit() else None,
                "date": "",
                "type": infer_type(venue, bib.get("pub_type", "")),
                "abstract": clean(bib.get("abstract")),
                "doi": "",
                "url": pub.get("pub_url") or pub.get("eprint_url") or "",
                "citations": pub.get("num_citations") or 0,
                "scholar_id": pub.get("author_pub_id", ""),
                "source": "scholar",
            }
        )
    print(f"Google Scholar: {len(out)} publications for {SCHOLAR_ID}")
    return out


# ---------------------------------------------------------------- merge
FILLABLE = ("authors", "venue", "year", "date", "abstract", "doi", "url", "scholar_id", "openalex_id")


def merge(existing: list[dict], incoming: list[dict]) -> tuple[list[dict], list[str], int]:
    by_doi = {norm_doi(p.get("doi")): p for p in existing if p.get("doi")}
    by_title = {norm_title(p.get("title", "")): p for p in existing}
    added, updated = [], 0

    for item in incoming:
        if not item.get("title"):
            continue
        match = by_doi.get(item["doi"]) if item.get("doi") else None
        match = match or by_title.get(norm_title(item["title"]))

        if match is None:
            item = {k: v for k, v in item.items() if v not in (None, "", [])}
            item.setdefault("citations", 0)
            item["id"] = item.get("doi") or norm_title(item["title"])[:80]
            item["added"] = date.today().isoformat()
            existing.append(item)
            by_title[norm_title(item["title"])] = item
            if item.get("doi"):
                by_doi[item["doi"]] = item
            added.append(item["id"])
            continue

        before = json.dumps(match, sort_keys=True)
        cites = item.get("citations") or 0
        if cites > (match.get("citations") or 0):
            match["citations"] = cites
        if not match.get("locked"):
            for key in FILLABLE:
                if not match.get(key) and item.get(key):
                    match[key] = item[key]
        if json.dumps(match, sort_keys=True) != before:
            updated += 1

    return existing, added, updated


def main() -> int:
    doc = json.loads(DATA.read_text(encoding="utf-8")) if DATA.exists() else {"publications": []}
    pubs = doc.get("publications", [])
    known = {norm_title(p.get("title", "")) for p in pubs}

    incoming = from_scholar(known) + from_openalex()
    if not incoming:
        print("No sources returned data; nothing to do.")
        return 0

    before = json.dumps(pubs, sort_keys=True)
    pubs, added, updated = merge(pubs, incoming)
    changed = json.dumps(pubs, sort_keys=True) != before

    if changed:
        doc["publications"] = pubs
        doc["updated"] = date.today().isoformat()
        DATA.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    summary = f"Publications sync: {len(added)} added, {updated} updated, {len(pubs)} total."
    print(summary)
    for pid in added:
        print(f"  + {pid}")

    # Hand results to the GitHub workflow.
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as fh:
            fh.write(f"changed={'true' if changed else 'false'}\n")
            fh.write(f"added={len(added)}\n")
            fh.write(f"added_ids={json.dumps(added)}\n")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as fh:
            fh.write(f"### {summary}\n" + "".join(f"- `{pid}`\n" for pid in added))
    return 0


if __name__ == "__main__":
    sys.exit(main())
