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

`.github/workflows/sync-publications.yml` runs every Monday at 07:00 UK time (or on demand from the Actions tab):

1. Reads your Google Scholar profile and your ORCID record (via OpenAlex).
2. Adds new papers to `data/publications.json` and refreshes citation counts. Fields you edited by hand are kept.
3. Commits the change, and GitHub Pages republishes.

Setup in **Settings → Secrets and variables → Actions**:

- Variable `SCHOLAR_ID` (optional): defaults to `uiZAGXYAAAAJ`, your profile.

Google Scholar often blocks GitHub's servers. When that happens the run still gets your papers from ORCID/OpenAlex, so keep your ORCID record up to date.

Per entry in `publications.json`, `"hidden": true` hides a paper and `"locked": true` stops the sync from editing it.

## LinkedIn posts → Blog

`.github/workflows/linkedin-posts.yml` never logs in to LinkedIn and needs no password or API key. It only reads posts that are visible to the public.

- **One click per post (the reliable way):** Actions → *LinkedIn posts* → *Run workflow*, paste the post URL. This works from the GitHub mobile app too. The date comes from the URL; paste the text as well if LinkedIn hides it.
- **Automatic, every Monday at 07:00 UK time (best effort):** the script checks your public profile and a web search for posts under `linkedin.com/posts/strickersam_…`, accepts only URLs under your own handle and adds new ones. LinkedIn often blocks these checks, so don't rely on it.
- **Feed (optional):** an RSS feed of your activity saved as the secret `LINKEDIN_FEED_URL` is imported too.
- Variable `LINKEDIN_HANDLE` (optional): defaults to `strickersam`.
- Titles are made automatically from the first sentence of each post. Edit `data/posts.json` to change one.

Both workflows are scheduled at 06:00 and 07:00 UTC; a small gate job lets only the one that is 07:00 in London run, so the time stays right in summer and winter. GitHub can start scheduled runs a few minutes late.

News items that aren't LinkedIn posts can be added to `data/posts.json` by hand with `"source": "news"`.
