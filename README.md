# Void website

The voidbp.com front page: a static site built with [Vite](https://vite.dev).

## Run it

```
npm install
npm run dev      # local preview at http://localhost:5173
npm run build    # production files in dist/
```

Serve `dist/` from the backend (or any static host).

## What's where

| File | What it is |
| --- | --- |
| `index.html` | All the page content and copy |
| `src/style.css` | All styling |
| `src/main.js` | Nav, FAQ, scroll effects, button links |
| `src/particle-logo.js` | The void particle logo (see below) |
| `src/icons.js` | Small inline icons |
| `public/` | Logo, favicons, OG image, robots.txt |

## Button links

`src/main.js` has one `LINKS` object. Edit it if routes change:

- `discord`: Discord invite
- `signin`: Discord sign-in (`/auth/discord`)
- `checkout`: where plan buttons send people (`/pricing`)

## The void logo

`src/particle-logo.js` turns `public/logo.png` into dots that spiral in out of an
orbiting disk, with a dark core, a slow 3D tilt that follows the mouse, and a gravity
well around the cursor. Options are listed at the top of the file (`fill`, `gap`,
`diskDots`, `assembleMs`, `wellRadius` and so on). Visitors who turned on "reduce
motion" get a still logo.

Use the full-size `logo.png` (372×512). The old 81×112 `mark.png` is too small and
makes the logo look fuzzy.

## Backend

`backend/` is the Python (aiohttp) side: settings, database, sessions, prices and
currencies, and the legal page templates.

```
cd backend
pip install -r requirements.txt
copy site.env.example site.env   # then fill in the keys
```

All keys (Discord, Stripe, Turnstile, bot) are read from `backend/site.env`, which is
gitignored. Never commit real keys. The SQLite database lives in `backend/data/`,
also gitignored.

The repo has `core.py` and `db.py` only. The file that defines the routes and starts
the server isn't on the server this was copied from, so add it here when you have it.
