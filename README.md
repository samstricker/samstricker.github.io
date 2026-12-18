Hey There,
To get to my website go to [samstricker.github.io](https://samstricker.github.io/).

## How the site works

Plain static HTML/CSS/JS served by GitHub Pages, so there is no build step.

| Path | What it is |
| --- | --- |
| `index.html`, `about.html`, `publications.html`, `blog.html` | Pages (`news.html` and `contact.html` redirect) |
| `assets/css/style.css` | All styles (colour tokens at the top) |
| `assets/js/site.js` | Menu, animations, renders publications and posts |
| `assets/icons.svg` | Icon sprite |
| `data/publications.json` | Publications, kept in sync automatically |
| `data/posts.json` | Blog: LinkedIn posts and news |

Preview locally: `python3 -m http.server` and open http://localhost:8000.

## Automatic publications (Google Scholar)

`.github/workflows/sync-publications.yml` runs every Monday (or on demand from the Actions tab):

1. Reads your Google Scholar profile and your ORCID record (via OpenAlex).
2. Adds new papers to `data/publications.json` and refreshes citation counts. Fields you edited by hand are kept.
3. Optionally, a Claude agent tidies titles, venues and types of the new entries.
4. Commits the change, and GitHub Pages republishes.

Setup in **Settings → Secrets and variables → Actions**:

- Variable `SCHOLAR_ID` (optional): defaults to `uiZAGXYAAAAJ`, your profile.
- Secret `ANTHROPIC_API_KEY` (optional): turns on the agent step.

Google Scholar often blocks GitHub's servers. When that happens the run still gets your papers from ORCID/OpenAlex, so keep your ORCID record up to date.

Per entry in `publications.json`, `"hidden": true` hides a paper and `"locked": true` stops the sync from editing it.

## LinkedIn posts → Blog

`.github/workflows/linkedin-posts.yml`:

- **One click per post:** Actions → *LinkedIn posts* → *Run workflow*, paste the post URL. This works from the GitHub mobile app too. The date comes from the URL. Text and image come from the public post page; paste the text yourself if LinkedIn hides it.
- **Fully automatic (optional):** LinkedIn has no public API for your own posts. If you create an RSS feed of your activity (for example with an RSS-bridge service), save it as the secret `LINKEDIN_FEED_URL` and the daily run imports new posts.
- With `ANTHROPIC_API_KEY` set, a Claude agent writes a short title for each new post.

News items that aren't LinkedIn posts can be added to `data/posts.json` by hand with `"source": "news"`.
