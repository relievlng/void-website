"""Shared by every part of the site: settings, the database, sessions, money, codes, page rendering."""
import hmac
import json
import os
import re
import secrets
import time
from datetime import datetime, timezone

import aiohttp_jinja2
from aiohttp import web

from db import DB, now

HERE = os.path.dirname(os.path.abspath(__file__))


def _load_env(path: str) -> dict:
    out = {}
    if os.path.isfile(path):
        for line in open(path, encoding="utf-8-sig"):
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip()
    return out


ENV_PATH = os.environ.get("VOID_SITE_ENV", os.path.join(HERE, "site.env"))
_ENV = _load_env(ENV_PATH)


def cfg(key: str, default: str = "") -> str:
    return (_ENV.get(key) or os.environ.get(key) or default).strip()


SITE_URL = cfg("SITE_URL", "https://voidbp.com").rstrip("/")
PORT = int(cfg("PORT", "8090"))
INVITE = cfg("DISCORD_INVITE", "https://discord.gg/voidbyp")
ADMIN_IDS = set(re.findall(r"\d{5,}", cfg("ADMIN_DISCORD_IDS")))
DESCRIPTION = ("Void is a FiveM menu that takes a couple of minutes to set up. Save your configs, get updates, "
               "and get help from the team on Discord.")

db = DB(cfg("DB_PATH", os.path.join(HERE, "data", "site.db")))

# ---------------------------------------------------------------- what is switched on
def oauth_on() -> bool:
    return bool(cfg("DISCORD_CLIENT_ID") and cfg("DISCORD_CLIENT_SECRET"))


def stripe_on() -> bool:
    return bool(cfg("STRIPE_SECRET_KEY"))


def turnstile_on() -> bool:
    return bool(cfg("TURNSTILE_SITE_KEY") and cfg("TURNSTILE_SECRET"))


def bot_on() -> bool:
    return bool(cfg("BOT_API_KEY"))


# ---------------------------------------------------------------- money
CURRENCIES = json.load(open(os.path.join(HERE, "currencies.json"), encoding="utf-8"))     # [code, symbol, name]
CUR = {c[0]: {"code": c[0], "sym": c[1], "name": c[2]} for c in CURRENCIES}
ZERO_DECIMAL = {"JPY", "KRW"}                       # Stripe takes these in whole units
WHOLE = {"JPY", "KRW", "HUF", "ISK", "IDR"}         # shown and charged without cents
COUNTRY_CUR = {"AU": "AUD", "US": "USD", "GB": "GBP", "CA": "CAD", "NZ": "NZD", "CH": "CHF", "SE": "SEK", "NO": "NOK",
               "DK": "DKK", "PL": "PLN", "CZ": "CZK", "HU": "HUF", "RO": "RON", "BG": "BGN", "IS": "ISK", "TR": "TRY",
               "IL": "ILS", "ZA": "ZAR", "BR": "BRL", "MX": "MXN", "IN": "INR", "ID": "IDR", "JP": "JPY", "KR": "KRW",
               "CN": "CNY", "HK": "HKD", "SG": "SGD", "MY": "MYR", "PH": "PHP", "TH": "THB",
               **{c: "EUR" for c in "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split()}}
# Used only until the first live rates arrive (the site refreshes them twice a day); 1 USD = this many
DEFAULT_RATES = {"USD": 1, "AUD": 1.52, "EUR": 0.92, "GBP": 0.79, "CAD": 1.37, "NZD": 1.66, "CHF": 0.88, "SEK": 10.5,
                 "NOK": 10.7, "DKK": 6.87, "PLN": 3.95, "CZK": 23.2, "HUF": 360, "RON": 4.58, "BGN": 1.8, "ISK": 138,
                 "TRY": 34.5, "ILS": 3.7, "ZAR": 18.2, "BRL": 5.6, "MXN": 19.5, "INR": 84, "IDR": 15800, "JPY": 150,
                 "KRW": 1380, "CNY": 7.2, "HKD": 7.8, "SGD": 1.34, "MYR": 4.4, "PHP": 57, "THB": 34}

TERMS = {"month": "1 Month", "quarter": "3 Months", "half": "6 Months", "lifetime": "Lifetime"}
TERM_ORDER = ["month", "quarter", "half", "lifetime"]


def rates() -> dict:
    try:
        return {**DEFAULT_RATES, **json.loads(db.get("rates", "{}"))}
    except ValueError:
        return dict(DEFAULT_RATES)


def to_local(usd_cents: int, cur: str) -> int:
    """A USD price in the buyer's currency, in that currency's smallest unit (what Stripe is asked to charge)."""
    if cur == "USD" or cur not in CUR:
        return int(usd_cents)
    value = usd_cents / 100 * float(rates().get(cur, 1))
    if cur in WHOLE:
        return round(value) if cur in ZERO_DECIMAL else round(value) * 100
    return round(value * 100)


def fmt(amount: int, cur: str) -> str:
    sym = CUR.get(cur, CUR["USD"])["sym"]
    value = amount if cur in ZERO_DECIMAL else amount / 100
    text = f"{value:,.0f}" if cur in WHOLE or float(value).is_integer() else f"{value:,.2f}"
    return f"{sym}{text}"


def price(usd_cents: int, cur: str) -> str:
    return fmt(to_local(usd_cents, cur), cur)


def day(ts) -> str:
    return datetime.fromtimestamp(int(ts), timezone.utc).strftime("%b %d, %Y").replace(" 0", " ") if ts else ""


# ---------------------------------------------------------------- sessions and people
COOKIE = "void_sid"


def session(request: web.Request, create: bool = False):
    s = request.get("sess")
    if s is not None or not create:
        return s
    sid = secrets.token_urlsafe(32)
    db.run("INSERT INTO sessions (id, csrf, created_at, seen_at) VALUES (?,?,?,?)", (sid, secrets.token_urlsafe(24), now(), now()))
    request["sess"] = dict(db.one("SELECT * FROM sessions WHERE id=?", (sid,)))
    request["new_sid"] = sid
    return request["sess"]


def session_set(request: web.Request, **fields) -> None:
    s = session(request, create=True)
    s.update(fields)
    sets = ", ".join(f"{k}=?" for k in fields)
    db.run(f"UPDATE sessions SET {sets} WHERE id=?", (*fields.values(), s["id"]))


def load_session(request: web.Request) -> None:
    request["sess"] = None
    request["user"] = None
    sid = request.cookies.get(COOKIE, "")
    if sid:
        row = db.one("SELECT * FROM sessions WHERE id=?", (sid,))
        if row:
            request["sess"] = dict(row)
            if row["user_id"]:
                user = db.one("SELECT * FROM users WHERE id=?", (row["user_id"],))
                request["user"] = dict(user) if user else None


def is_admin(user) -> bool:
    return bool(user) and (user["role"] == "admin" or user["discord_id"] in ADMIN_IDS)


def is_team(user) -> bool:
    return bool(user) and (user["role"] in ("admin", "management") or user["discord_id"] in ADMIN_IDS)


def team_discord_id(discord_id: str) -> bool:
    if discord_id in ADMIN_IDS:
        return True
    row = db.one("SELECT role FROM users WHERE discord_id=?", (str(discord_id),))
    return bool(row) and row["role"] in ("admin", "management")


def currency_of(request: web.Request) -> str:
    s = request.get("sess")
    if s and s.get("currency") in CUR:
        return s["currency"]
    return COUNTRY_CUR.get(request.headers.get("CF-IPCountry", "").upper(), "USD")


def safe_next(value: str, default: str = "/") -> str:
    value = value or ""
    return value if value.startswith("/") and not value.startswith("//") and "\\" not in value else default


def redirect(to: str) -> web.Response:
    return web.Response(status=303, headers={"Location": to})


async def post(request: web.Request) -> dict:
    """A submitted form, once its session token checks out (every form on the site carries one)."""
    data = await request.post()
    s = request.get("sess")
    if not s or not hmac.compare_digest(str(data.get("csrf", "")), s["csrf"]):
        raise web.HTTPForbidden(text="This page was open too long. Go back, reload it and try again.")
    return {k: (v if isinstance(v, str) else "") for k, v in data.items()}


def flash(request: web.Request, text: str, ok: bool = True) -> None:
    session_set(request, oauth_next=None) if False else None
    db.set(f"flash:{session(request, create=True)['id']}", json.dumps([text, ok]))


def take_flash(request: web.Request):
    s = request.get("sess")
    if not s:
        return None
    raw = db.get(f"flash:{s['id']}")
    if raw is None:
        return None
    db.run("DELETE FROM settings WHERE key=?", (f"flash:{s['id']}",))
    text, ok = json.loads(raw)
    return {"text": text, "ok": ok}


def render(request: web.Request, name: str, status: int = 200, **ctx) -> web.Response:
    user = request.get("user")
    cur = currency_of(request)
    s = request.get("sess")
    base = {
        "user": user, "team": is_team(user), "admin": is_admin(user), "cur": CUR[cur], "currencies": CURRENCIES,
        "path": request.path, "next_here": request.path_qs, "nonce": request["nonce"], "csrf": s["csrf"] if s else "",
        "invite": INVITE, "site_url": SITE_URL, "description": DESCRIPTION, "year": datetime.now().year,
        "private": db.get("private_mode") == "1", "announce": db.get("announce", ""), "flash": take_flash(request),
        "price": lambda cents: price(cents, cur), "fmt": fmt, "day": day, "TERMS": TERMS,
        "stripe_on": stripe_on(), "oauth_on": oauth_on(), "turnstile_on": turnstile_on(), "bot_on": bot_on(),
        "turnstile_key": cfg("TURNSTILE_SITE_KEY"),
    }
    base.update(ctx)
    return aiohttp_jinja2.render_template(name, request, base, status=status)


# ---------------------------------------------------------------- plans
def plans(only_active: bool = True) -> list:
    out = []
    for p in db.all("SELECT * FROM plans" + (" WHERE active=1" if only_active else "") + " ORDER BY sort, id"):
        d = dict(p)
        d["features"] = json.loads(p["features"] or "[]")
        got = {r["term"]: r["cents"] for r in db.all("SELECT term, cents FROM prices WHERE plan_id=?", (p["id"],))}
        d["prices"] = [(t, got[t]) for t in TERM_ORDER if t in got]
        out.append(d)
    return out


def plan_by_id(plan_id) -> dict:
    return next((p for p in plans(False) if str(p["id"]) == str(plan_id)), None)


# ---------------------------------------------------------------- discount and gift codes
def code_state(row) -> str:
    if not row["active"]:
        return "off"
    if row["expires_at"] and row["expires_at"] < now():
        return "expired"
    if row["max_uses"] and row["uses"] >= row["max_uses"]:
        return "used up"
    return "active"


def code_summary(row) -> str:
    plan = plan_by_id(row["plan_id"]) if row["plan_id"] else None
    term = TERMS.get(row["term"] or "", "")
    if row["kind"] == "gift":
        return f"{plan['name'] if plan else 'A plan'}, {term or 'Lifetime'}"
    off = f"{row['percent_off']}% off" if row["percent_off"] else f"${row['amount_off_cents'] / 100:,.2f} off".replace(".00 ", " ")
    where = plan["name"] if plan else "any plan"
    return f"{off} {where}" + (f" ({term})" if term else "")


def expires_on(row) -> str:
    return day(row["expires_at"]) if row["expires_at"] else ""


def make_code(kind: str, d: dict):
    """Create a code from the admin panel or the Discord bot. Returns (row, None) or (None, why not)."""
    code = re.sub(r"[^A-Z0-9_-]", "", str(d.get("code") or "").upper())
    if d.get("code") and (len(code) < 3 or len(code) > 32):
        return None, "A code is 3 to 32 letters and numbers."
    if not code:
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        code = ("GIFT-" if kind == "gift" else "VOID-") + "".join(secrets.choice(alphabet) for _ in range(8))
    if db.one("SELECT 1 FROM codes WHERE code=?", (code,)):
        return None, f"The code {code} already exists."
    plan_id = int(d.get("plan_id") or 0)
    term = str(d.get("term") or "")
    plan = plan_by_id(plan_id) if plan_id else None
    if plan_id and not plan:
        return None, "That plan doesn't exist."
    if term and term not in TERMS:
        return None, "That length doesn't exist."
    percent = amount = None
    if kind == "gift":
        if not plan or not term:
            return None, "A gift code needs a plan and a length."
        if term not in dict(plan["prices"]):
            return None, f"{plan['name']} isn't sold for that length."
    else:
        percent = int(d["percent_off"]) if d.get("percent_off") not in (None, "", 0, "0") else None
        amount = int(d["amount_off_cents"]) if d.get("amount_off_cents") not in (None, "", 0, "0") else None
        if (percent is None) == (amount is None):
            return None, "Fill in a percent off or an amount off (one of them)."
        if percent is not None and not 1 <= percent <= 99:
            return None, "Percent off is 1 to 99."
        if amount is not None and amount < 1:
            return None, "Amount off must be more than zero."
    days = int(d.get("days") or 0)
    cid = db.run(
        "INSERT INTO codes (code, kind, percent_off, amount_off_cents, plan_id, term, max_uses, expires_at, once_per_user, "
        "note, by_discord_id, by_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (code, kind, percent, amount, plan_id, term, max(0, int(d.get("max_uses") or 0)),
         now() + days * 86400 if days > 0 else 0, 0 if d.get("once_per_user") in (False, 0, "0") else 1,
         str(d.get("note") or "")[:200], str(d.get("by_discord_id") or ""), str(d.get("by_name") or "")[:80], now()))
    return db.one("SELECT * FROM codes WHERE id=?", (cid,)), None


def find_code(code: str, kind: str, user_id=None, plan_id=None, term=None):
    """(row, None) if this person can use the code on this plan and length, else (None, why not)."""
    row = db.one("SELECT * FROM codes WHERE code=? AND kind=?", (re.sub(r"\s+", "", code or "").upper(), kind))
    if not row:
        return None, "That code doesn't exist."
    state = code_state(row)
    if state != "active":
        return None, {"off": "That code is switched off.", "expired": "That code has expired.",
                      "used up": "That code has been used up."}[state]
    if kind == "discount":
        if row["plan_id"] and str(row["plan_id"]) != str(plan_id):
            return None, "That code is for a different plan."
        if row["term"] and row["term"] != term:
            return None, f"That code only works on {TERMS.get(row['term'], row['term'])}."
    if user_id and (row["once_per_user"] or kind == "gift") and \
            db.one("SELECT 1 FROM code_uses WHERE code_id=? AND user_id=?", (row["id"], user_id)):
        return None, "You've already used that code."
    return row, None


def discounted(row, base_cents: int):
    """(price after the code in USD cents, label). The price never drops under 50 cents (the least a card can pay)."""
    if row["percent_off"]:
        return max(50, round(base_cents * (100 - row["percent_off"]) / 100)), f"{row['percent_off']}% off"
    return max(50, base_cents - row["amount_off_cents"]), f"${row['amount_off_cents'] / 100:,.2f} off"


def use_code(row, user_id: int, order_id: int) -> None:
    db.run("UPDATE codes SET uses=uses+1 WHERE id=?", (row["id"],))
    db.run("INSERT INTO code_uses VALUES (?,?,?,?)", (row["id"], user_id, order_id, now()))


# ---------------------------------------------------------------- orders
def new_order_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        code = "VOID-" + "".join(secrets.choice(alphabet) for _ in range(4)) + "-" + "".join(secrets.choice(alphabet) for _ in range(4))
        if not db.one("SELECT 1 FROM orders WHERE code=?", (code,)):
            return code


def create_order(user, plan: dict, term: str, kind: str, status: str, cur: str = "USD", code_row=None) -> dict:
    base = dict(plan["prices"])[term]
    final, _ = discounted(code_row, base) if code_row is not None and kind != "gift" else (base, "")
    if kind == "gift":
        final = 0
    oid = db.run(
        "INSERT INTO orders (code, user_id, plan_id, plan_name, plan_slug, term, kind, status, base_cents, discount_cents, "
        "discount_code, currency, amount, paid_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (new_order_code(), user["id"], plan["id"], plan["name"], plan["slug"], term, kind, status, base, base - final,
         code_row["code"] if code_row is not None else None, cur, to_local(final, cur),
         now() if status == "paid" else None, now()))
    if code_row is not None:
        use_code(code_row, user["id"], oid)
    return dict(db.one("SELECT * FROM orders WHERE id=?", (oid,)))


def paid_with(o) -> str:
    if o["kind"] == "gift":
        return f"Gift code {o['discount_code']}"
    state = {"pending": "not paid yet", "paid": "paid", "confirmed": "paid, confirmed by staff",
             "cancelled": "cancelled", "refunded": "refunded"}.get(o["status"], o["status"])
    return ("Card (Stripe)" if o["kind"] == "card" else "Through a ticket") + f", {state}"


STATUS_LABEL = {"pending": "Waiting for payment", "paid": "Paid", "confirmed": "Confirmed", "cancelled": "Cancelled", "refunded": "Refunded"}
