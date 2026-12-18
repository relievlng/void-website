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
- `dashboard`: shown instead of "Sign in" once someone is signed in (`/dashboard`)

## Pricing and Stripe checkout

`src/pricing.js` builds the plan cards from the backend, the same way the old site did:

- `GET /api/plans`: plans, features and prices (in cents) per term. The site shows
  3 Months, 6 Months and Lifetime; edit `TERMS` to change that.
- `GET /api/me`: whether the visitor is signed in. If not, "Sign in to buy" sends them
  to `/auth/discord`.
- `POST /api/codes/validate` with `{code, plan, term}`: discount codes (percent off,
  amount off, or gift).
- `POST /checkout` with `{plan, term, code}`: returns the Stripe checkout `url`, and the
  page sends the buyer there.

Invite-only plans, or plans with no price, get a Discord button instead. If
`/api/plans` can't be reached, the plan cards written into `index.html` show instead.

In `npm run dev`, these routes are proxied to the live site so real plans show up. Set
`VOID_API=http://127.0.0.1:8090` to use a local backend instead (`vite.config.js`).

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
