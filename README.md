# Growth Ledger

A personal growth tracker. You log what you learn each month, grouped by the medium you learned it from (books, algorithm problems, work challenges, and so on). Each month is a fresh sheet built from the same set of mediums, and a finished month gets a score.

A sheet runs from the 21st of one month to the 20th of the next and is named after the month it ends in, so **December 2026** covers Nov 21 – Dec 20.

It runs in two places from the same frontend file:

- **Self-hosted:** FastAPI + SQLite, packaged with Docker. This is what this repository deploys.
- **claude.ai artifact:** https://claude.ai/artifact/6YiHZK2PCiX44vszhuvzUF (private). Data lives in claude.ai's storage.

A second page, **Last Month's Sheet**, shows a read-only copy of the last sheet: https://claude.ai/artifact/LqYWcP8K7H8h2t54xSMhrt (private). See [Last month's sheet](#last-months-sheet).

## Repository layout

```
artifact/index.html      The whole frontend (HTML, CSS, JS in one file)
scripts/render-sheet.mjs Builds the read-only "last month's sheet" page
backend/app/main.py      FastAPI app: REST API, sign-in, serves the frontend
backend/app/db.py        SQLite schema, default mediums, queries
backend/app/models.py    Validation for mediums, entries, months
backend/app/auth.py      scrypt password hashing, session check
backend/app/hashpw.py    CLI that prints a password hash for .env
backend/tests/           API tests (pytest)
Dockerfile, docker-compose.yml, .env.example
```

## Run it with Docker

```bash
cp .env.example .env
python3 -c "import secrets; print(secrets.token_urlsafe(32))"      # paste as SECRET_KEY
docker compose build
docker compose run --rm -it growth-ledger python -m app.hashpw     # paste as ADMIN_PASSWORD_HASH
docker compose up -d
```

Open http://127.0.0.1:8000 and sign in with `ADMIN_USERNAME` and the password you hashed.

- Data is stored in the `growth-ledger-data` Docker volume at `/data/growth-ledger.db`.
- The six default mediums are created on first start. Their ids match the claude.ai artifact, so importing its export doesn't duplicate them.
- The compose file binds to `127.0.0.1` only. To reach it from other machines, put a reverse proxy with TLS in front (Caddy, nginx, Traefik) and set `COOKIE_SECURE=true`.

### Backups

The database is one SQLite file. Two ways to back it up:

```bash
# Copy the database out of the volume
docker compose cp growth-ledger:/data/growth-ledger.db ./growth-ledger-backup.db
```

Or use **Admin → Export JSON** in the app. The JSON export can be imported into any copy of Growth Ledger.

## Run it locally without Docker

```bash
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
export SECRET_KEY=dev-secret ADMIN_PASSWORD_HASH="$(.venv/bin/python -m app.hashpw)"
.venv/bin/uvicorn --factory app.main:create_app --reload
```

The database is created at `data/growth-ledger.db` in the repo root (git-ignored).

Run the tests:

```bash
cd backend && .venv/bin/python -m pytest
```

## Move your data from claude.ai

1. In the claude.ai artifact, open **Admin → Export JSON**.
2. In the self-hosted app, open **Admin → Import JSON…** and pick that file.

Import upserts every record by `id`. Records that exist only in the target stay as they are.

## Features

- **Monthly sheets:** each sheet covers the 21st to the 20th (`SHEET_START_DAY` in `artifact/index.html`). One card per active medium. Each entry has a title, notes, an optional link, a date and a depth from 1 to 5 (Encountered, Understood, Applied, Shipped, Mastered/taught). Notes start collapsed.
- **Past sheets are inactive:** only the current sheet takes new or changed entries, and an entry's date must fall in it. A past sheet shows its entries read-only with a red **Enable entries** button. That button opens the sheet until you switch to another month. The rule is enforced in the browser only. The API still accepts any date.
- **Month score:** a finished sheet with entries gets a score. Each entry is worth 5 points (depth doesn't count yet), and touching 4, 5 or 6+ mediums adds 10%, 20% or 30% to that total, rounded to a whole number. Scores are out of 100 but can pass it: the sheet shows "115/100" and the month strip just "115". Above 100 the score turns purple, below 40 red. The "?" next to the score shows this formula on hover. Scores aren't stored. They're calculated from the sheet's entries every time it's shown, so adding, editing or deleting an entry updates the score, and a sheet with no entries left has none. The formula is `monthScore()` in `artifact/index.html`; when it changes, update `SCORE_HINT` beside it too.
- **Admin panel** (admin role only): add, edit, reorder, archive and restore mediums. Each medium has a weight that is stored for the future scoring formula.
- **Export and import:** Markdown export for reading, and a JSON export/import holding all the data.
- **Last month's sheet:** a separate read-only page with the last sheet, updated every month on the 20th. You can also publish any sheet to it with **Publish to view-only page** (claude.ai only). See below.

## How the frontend runs in two places

`artifact/index.html` has no `<!doctype>`, `<html>`, `<head>` or `<body>` tags because claude.ai adds them when it publishes. The FastAPI server wraps the file the same way when it serves `/`.

At startup the page checks for `window.claude` (only present on claude.ai):

| | claude.ai | Self-hosted |
|---|---|---|
| Storage | the artifact's `db` capability | `restDb()` adapter → REST API → SQLite |
| Sign-in | static `USERS` list in the page (salted SHA-256) | `POST /api/login`, session cookie, `ADMIN_*` env vars (scrypt) |
| File export | `downloads` capability | browser download |

## API

All `/api/*` routes except `/api/login` need a signed-in session. Collections are `mediums`, `entries` and `months`. Writing `mediums` needs the admin role.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/login` | `{username, password}` → sets the session cookie |
| POST | `/api/logout` | Clears the session |
| GET | `/api/me` | Current user |
| GET | `/api/{collection}` | List all documents |
| PUT | `/api/{collection}/{id}` | Create or replace a document |
| PATCH | `/api/{collection}/{id}` | Merge fields into an existing document |
| DELETE | `/api/{collection}/{id}` | Delete a document |
| GET | `/healthz` | Health check |

Interactive docs: `/api/docs`.

## Data model

| Table | Columns |
|---|---|
| `mediums` | `id`, `name`, `description`, `weight`, `sort_order`, `archived`, `created_at` |
| `entries` | `id`, `medium_id` → mediums, `date` (YYYY-MM-DD), `month` (YYYY-MM), `title`, `notes`, `link`, `depth` (1–5), `created_at`, `updated_at` |
| `months` | `id` (YYYY-MM), `score`, `mediums` (JSON snapshot), `finalized_at`. Unused since scores are calculated on the fly; kept so old data and exports still load. |

The API and the JSON export use camelCase names (`mediumId`, `createdAt`, `order`, `finalizedAt`).

An entry's `month` is its calendar month (`date[:7]`). The sheet it appears on is worked out from its `date`, so an entry dated 2026-11-28 has `month` `2026-11` but shows on the December 2026 sheet. `months` documents are keyed by sheet (`2026-12` = Nov 21 – Dec 20).

## JSON export format (version 1)

```json
{
  "app": "growth-ledger",
  "version": 1,
  "exportedAt": "2026-11-24T12:00:00.000Z",
  "mediums": [{ "id": "books", "name": "Books", "description": "...", "weight": 1, "order": 0, "archived": false, "createdAt": "..." }],
  "entries": [{ "id": "...", "mediumId": "books", "date": "2026-11-24", "month": "2026-11", "title": "...", "notes": "...", "link": "", "depth": 3, "createdAt": "...", "updatedAt": "..." }]
}
```

Older exports also have a `months` list of stored scores. Import ignores it.

## Updating the claude.ai artifact

Edit `artifact/index.html`, then republish it to its artifact URL (from Claude Code: publish this file with `url` set to the artifact link). Publishing without the URL creates a new artifact.

`USERS` has two accounts: `admin` (role `admin`) and `guest` (role `user`). A `user` can log, edit and delete entries and unlock past sheets, but has no Admin tab, so it can't manage mediums, import or export.

Each account has its own sheets. New entries get an `owner` (the username), and the page shows only the signed-in user's entries, so their sheets, scores, month strip and Markdown export are theirs alone. Entries without an `owner` (saved before there were two accounts) belong to the admin. The mediums are shared: the admin manages one list for everyone. The admin's JSON export is a full backup with every account's entries, and the Last Month's Sheet page shows only the admin's sheets (only the admin has the publish button).

This is a filter in the page, not a lock: on claude.ai every account's entries sit in the same artifact database, which anyone with edit access to the artifact can read. The self-hosted backend has only the `ADMIN_*` account and doesn't store `owner`.

To change a password, generate a new salt and hash and replace them in `USERS` (use that account's username):

```bash
SALT=$(openssl rand -hex 8)
printf '%s' "$SALT:admin:<new password>" | sha256sum
```

Never commit a plain-text password.

## Last month's sheet

https://claude.ai/artifact/LqYWcP8K7H8h2t54xSMhrt shows the last sheet read-only: the same cards and stats as the app, with no edit controls and no scripts. Notes are collapsible.

- **Which sheet:** on the 20th of each month, the last day of a sheet, it switches to that sheet. From Nov 20 to Dec 19 it shows November (Oct 21 – Nov 20). Entries logged on the 20th after the run aren't included. Only the admin's entries appear on it. The day is `PUBLISH_DAY` in `scripts/render-sheet.mjs`.
- **How it's updated:** two Claude Code cloud tasks read the artifact's database with the ArtifactData tool, run `node scripts/render-sheet.mjs gl-dump > last-sheet.html` and publish the result to the page's URL:
  - **Monthly** ([trig_01WdK3xJCTqbDNGEXhDN1SCX](https://claude.ai/code/routines/trig_01WdK3xJCTqbDNGEXhDN1SCX)), on the 20th at 06:00 UTC (09:30 in Tehran). It reads only `mediums`, `entries` and `months`, so it always applies the monthly rule, whatever was published by hand before.
  - **Manual** ([trig_01PhSURsnswr7hZLiNM5syN6](https://claude.ai/code/routines/trig_01PhSURsnswr7hZLiNM5syN6)), no schedule, started with Run now. It also reads `publish` and renders the sheet you chose.
- **Publishing any sheet by hand:** on claude.ai, each sheet's month bar has **Publish to view-only page**. It saves `{sheet, requestedAt}` as `publish/request` in the app's data and opens the manual task's page in a new tab. Click **Run now** there and the page shows that sheet about a minute later. Run now always publishes the sheet you chose last. A page can't publish another page itself, which is why a task does the publishing. The next monthly run replaces it as usual. The self-hosted app hides the button.
- **Same look as the app:** the script loads the `sheet-render` script and the `app-style` stylesheet from `artifact/index.html` and uses them to draw the page.

Run it by hand with a JSON export or a database dump:

```bash
node scripts/render-sheet.mjs growth-ledger-export.json            # the sheet due today
node scripts/render-sheet.mjs growth-ledger-export.json 2026-11    # a specific sheet
```

The output contains your entries. `last-sheet.html` and `gl-dump/` are git-ignored: don't commit them, because this repository is public.

## Roadmap

- [ ] Scoring formula: count depth (`monthScore` ignores it for now)
- [ ] Daily sync of the JSON/Markdown export to Google Drive
- [ ] Multiple user accounts and profiles
