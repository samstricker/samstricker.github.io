#!/usr/bin/env python3
"""Add LinkedIn posts to data/posts.json (shown on the Blog page).

LinkedIn has no public API for reading your own posts, so there are two ways in:

  add   Add one post from its URL (run from the "LinkedIn posts" workflow,
        e.g. from the GitHub mobile app right after you post).
        The post date is decoded from the activity id in the URL; text and
        image are read from the public post page when LinkedIn serves them,
        otherwise pass --text yourself.

  feed  Import every new item from an RSS/Atom feed of your LinkedIn activity
        (set LINKEDIN_FEED_URL, e.g. a feed from an RSS-bridge service).

  discover
        No login needed: look for your *public* posts (linkedin.com/posts/<handle>_...)
        on your public profile page and in a web search, then import the new ones.
        Only URLs under your own handle are ever accepted.

Usage:
  python scripts/linkedin_posts.py add --url URL [--text T] [--title T] [--image URL]
  python scripts/linkedin_posts.py feed
  python scripts/linkedin_posts.py discover [--handle strickersam]
"""

from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "posts.json"
IMG_DIR = ROOT / "img" / "posts"
BROWSER_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)


def activity_id(url: str) -> str:
    for pat in (r"urn:li:(?:activity|share|ugcPost):(\d{15,})", r"activity[-:](\d{15,})", r"(\d{19})"):
        m = re.search(pat, url)
        if m:
            return m.group(1)
    return ""


def date_from_id(aid: str) -> str:
    """LinkedIn ids embed a millisecond timestamp in their top 41 bits."""
    try:
        ms = int(aid) >> 22
        return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).date().isoformat()
    except (ValueError, OverflowError, OSError):
        return ""


def clean(text: str | None) -> str:
    text = html.unescape(text or "")
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def scrape_meta(url: str) -> dict:
    """Best effort: read og: tags from the public post page."""
    try:
        req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA, "Accept-Language": "en"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            page = resp.read(600_000).decode("utf-8", "replace")
    except Exception as exc:  # noqa: BLE001
        print(f"::warning::Could not read the post page ({exc}); using only the inputs you gave.")
        return {}

    def meta(prop: str) -> str:
        m = re.search(
            rf'<meta[^>]+(?:property|name)=["\']{prop}["\'][^>]+content=["\']([^"\']*)["\']', page, re.I
        ) or re.search(rf'<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']{prop}["\']', page, re.I)
        return clean(m.group(1)) if m else ""

    if "authwall" in page or "Sign in" in meta("og:title"):
        print("::warning::LinkedIn returned a sign-in wall; pass --text to include the post text.")
        return {}
    return {"text": meta("og:description") or meta("description"), "image": meta("og:image")}


def store_image(url: str, post_id: str) -> str:
    """LinkedIn image URLs are signed and expire, so keep a local copy."""
    if not url or not url.startswith("http"):
        return url
    try:
        req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA})
        with urllib.request.urlopen(req, timeout=30) as resp:
            ctype = resp.headers.get("Content-Type", "")
            body = resp.read(8_000_000)
        if not ctype.startswith("image/"):
            raise ValueError(f"not an image ({ctype})")
        ext = {"image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}.get(ctype.split(";")[0], ".jpg")
        IMG_DIR.mkdir(parents=True, exist_ok=True)
        path = IMG_DIR / f"{post_id}{ext}"
        path.write_bytes(body)
        return path.relative_to(ROOT).as_posix()
    except Exception as exc:  # noqa: BLE001
        print(f"::warning::Could not download image ({exc}); keeping the remote URL.")
        return url


def auto_title(text: str, max_words: int = 10) -> str:
    """Short headline from the post's first sentence (no hashtags, links or emoji)."""
    first = re.split(r"(?<=[.!?])\s|\n", text.strip(), maxsplit=1)[0] if text else ""
    first = re.sub(r"https?://\S+|#\w+|@\w+", "", first)
    first = re.sub(r"[^\w\s&,:;'’\-()/.!?]", "", first).strip(" .,:;-")
    words = first.split()
    if not words:
        return ""
    title = " ".join(words[:max_words])
    return title + ("…" if len(words) > max_words else "")


def load() -> dict:
    if DATA.exists():
        return json.loads(DATA.read_text(encoding="utf-8"))
    return {"posts": []}


def save(doc: dict) -> None:
    doc["updated"] = date.today().isoformat()
    DATA.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def upsert(doc: dict, post: dict) -> bool:
    posts = doc.setdefault("posts", [])
    for existing in posts:
        if existing.get("id") == post["id"] or (post.get("url") and existing.get("url") == post["url"]):
            changed = False
            for k, v in post.items():
                if v and not existing.get(k):
                    existing[k] = v
                    changed = True
            return changed
    posts.append({k: v for k, v in post.items() if v not in (None, "")})
    return True


def write_outputs(new_ids: list[str]) -> None:
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as fh:
            fh.write(f"added={len(new_ids)}\n")
            fh.write(f"added_ids={json.dumps(new_ids)}\n")


# ---------------------------------------------------------------- commands
def cmd_add(args: argparse.Namespace) -> int:
    url = args.url.strip().split("?")[0]
    if not re.match(r"^https://(www\.)?linkedin\.com/", url):
        print("::error::Please pass a https://www.linkedin.com/... post URL")
        return 1
    aid = activity_id(url)
    scraped = {} if (args.text and args.image) else scrape_meta(url)
    post = {
        "id": f"linkedin-{aid}" if aid else f"linkedin-{abs(hash(url))}",
        "source": "linkedin",
        "date": args.date or date_from_id(aid) or date.today().isoformat(),
        "title": clean(args.title),
        "text": clean(args.text) or scraped.get("text", ""),
        "url": url,
        "image": args.image or scraped.get("image", ""),
    }
    post["title"] = post["title"] or auto_title(post["text"])
    post["image"] = store_image(post["image"], post["id"])
    doc = load()
    changed = upsert(doc, post)
    if changed:
        save(doc)
        print(f"Saved {post['id']} ({post['date']})")
        write_outputs([post["id"]])
    else:
        print("Post already present; nothing changed.")
        write_outputs([])
    return 0


def cmd_feed(_: argparse.Namespace) -> int:
    feed_url = os.environ.get("LINKEDIN_FEED_URL", "").strip()
    if not feed_url:
        print("LINKEDIN_FEED_URL not set; skipping feed import.")
        write_outputs([])
        return 0
    req = urllib.request.Request(feed_url, headers={"User-Agent": BROWSER_UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        root = ET.fromstring(resp.read())

    atom = "{http://www.w3.org/2005/Atom}"
    items = root.findall(".//item") or root.findall(f".//{atom}entry")
    doc, new_ids = load(), []
    for it in items:
        def t(tag: str) -> str:
            el = it.find(tag) if it.find(tag) is not None else it.find(f"{atom}{tag}")
            return (el.text or "") if el is not None else ""

        link = t("link")
        if not link:
            el = it.find(f"{atom}link")
            link = el.get("href", "") if el is not None else ""
        if "linkedin.com" not in link:
            continue
        aid = activity_id(link)
        published = t("pubDate") or t("published") or t("updated")
        try:
            d = parsedate_to_datetime(published).date().isoformat()
        except (TypeError, ValueError):
            d = published[:10] if published else date_from_id(aid)
        desc = t("description") or t("content") or t("summary")
        img = re.search(r'<img[^>]+src=["\']([^"\']+)', desc or "")
        post = {
            "id": f"linkedin-{aid}" if aid else f"linkedin-{abs(hash(link))}",
            "source": "linkedin",
            "date": d or date_from_id(aid),
            "title": auto_title(clean(desc) or clean(t("title"))),
            "text": clean(desc) or clean(t("title")),
            "url": link.split("?")[0],
            "image": img.group(1) if img else "",
        }
        existed = any(p.get("id") == post["id"] for p in doc.get("posts", []))
        if not existed:
            post["image"] = store_image(post["image"], post["id"])
        if upsert(doc, post) and not existed:
            new_ids.append(post["id"])
    if new_ids:
        save(doc)
    print(f"Feed import: {len(new_ids)} new post(s)")
    write_outputs(new_ids)
    return 0


def fetch_text(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": BROWSER_UA, "Accept-Language": "en"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.read(2_000_000).decode("utf-8", "replace")


def post_url_pattern(handle: str) -> re.Pattern:
    return re.compile(
        rf"https://(?:[a-z]{{2,3}}\.|www\.)?linkedin\.com/posts/{re.escape(handle)}_[A-Za-z0-9_%\-]*?activity-\d{{15,}}[A-Za-z0-9_\-]*",
        re.I,
    )


def cmd_discover(args: argparse.Namespace) -> int:
    handle = (args.handle or "").strip().lower()
    pattern = post_url_pattern(handle)
    found: dict[str, str] = {}

    def collect(text: str, source: str) -> None:
        text = html.unescape(urllib.parse.unquote(text))
        n = 0
        for m in pattern.finditer(text):
            url = re.sub(r"^https://[a-z]{2,3}\.", "https://www.", m.group(0).split("?")[0])
            aid = activity_id(url)
            if aid and aid not in found:
                found[aid] = url
                n += 1
        print(f"{source}: {n} post URL(s)")

    sources = [
        ("public profile", f"https://www.linkedin.com/in/{handle}"),
        ("web search", "https://html.duckduckgo.com/html/?q=" + urllib.parse.quote(f'site:linkedin.com/posts "{handle}_"')),
    ]
    for name, url in sources:
        try:
            collect(fetch_text(url), name)
        except Exception as exc:  # noqa: BLE001
            print(f"{name}: not reachable ({exc})")

    doc = load()
    known = {activity_id(p.get("url", "")) for p in doc.get("posts", [])} | {
        p.get("id", "").removeprefix("linkedin-") for p in doc.get("posts", [])
    }
    new_ids = []
    for aid, url in sorted(found.items()):
        if aid in known:
            continue
        scraped = scrape_meta(url)
        if not scraped.get("text"):
            print(f"::warning::Skipped {url}: LinkedIn did not show the post text publicly.")
            continue
        post = {
            "id": f"linkedin-{aid}",
            "source": "linkedin",
            "date": date_from_id(aid) or date.today().isoformat(),
            "title": auto_title(scraped["text"]),
            "text": scraped["text"],
            "url": url,
            "image": store_image(scraped.get("image", ""), f"linkedin-{aid}"),
        }
        if upsert(doc, post):
            new_ids.append(post["id"])
            print(f"Saved {post['id']} ({post['date']})")
    if new_ids:
        save(doc)
    print(f"Discover: {len(found)} public post(s) found, {len(new_ids)} new")
    write_outputs(new_ids)
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add", help="add one post by URL")
    a.add_argument("--url", required=True)
    a.add_argument("--text", default="")
    a.add_argument("--title", default="")
    a.add_argument("--image", default="")
    a.add_argument("--date", default="", help="YYYY-MM-DD (default: decoded from the URL)")
    a.set_defaults(func=cmd_add)
    f = sub.add_parser("feed", help="import from LINKEDIN_FEED_URL")
    f.set_defaults(func=cmd_feed)
    d = sub.add_parser("discover", help="find and import your public posts (no login)")
    d.add_argument("--handle", default=os.environ.get("LINKEDIN_HANDLE", "strickersam"))
    d.set_defaults(func=cmd_discover)
    args = p.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
