"""The website's own data: one SQLite file (data/site.db). Accounts, plans, orders, codes, tickets, page content."""
import json
import os
import sqlite3
import time

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, discord_id TEXT UNIQUE NOT NULL, username TEXT, name TEXT, avatar TEXT,
    role TEXT NOT NULL DEFAULT 'user',            -- user | management | admin
    created_at INTEGER NOT NULL, last_login INTEGER);
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, user_id INTEGER, csrf TEXT NOT NULL, currency TEXT, human_until INTEGER DEFAULT 0,
    oauth_state TEXT, oauth_next TEXT, created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, tagline TEXT DEFAULT '',
    description TEXT DEFAULT '', features TEXT DEFAULT '[]', active INTEGER DEFAULT 1,
    invite_only INTEGER DEFAULT 0, highlight INTEGER DEFAULT 0, sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS prices (plan_id INTEGER NOT NULL, term TEXT NOT NULL, cents INTEGER NOT NULL,
    PRIMARY KEY (plan_id, term));
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, user_id INTEGER NOT NULL, plan_id INTEGER NOT NULL,
    plan_name TEXT NOT NULL, plan_slug TEXT NOT NULL, term TEXT NOT NULL,
    kind TEXT NOT NULL,                           -- card | ticket | gift
    status TEXT NOT NULL,                         -- pending | paid | confirmed | cancelled | refunded
    base_cents INTEGER NOT NULL, discount_cents INTEGER DEFAULT 0, discount_code TEXT,
    currency TEXT NOT NULL, amount INTEGER NOT NULL,      -- what is charged, in that currency's smallest unit
    stripe_session TEXT, stripe_payment TEXT, invoice_id TEXT, paid_at INTEGER, confirmed_by TEXT,
    ticket_guild TEXT, ticket_channel TEXT, note TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS codes (
    id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, kind TEXT NOT NULL,          -- discount | gift
    percent_off INTEGER, amount_off_cents INTEGER, plan_id INTEGER DEFAULT 0, term TEXT DEFAULT '',
    max_uses INTEGER DEFAULT 0, uses INTEGER DEFAULT 0, expires_at INTEGER DEFAULT 0,
    once_per_user INTEGER DEFAULT 1, note TEXT DEFAULT '', active INTEGER DEFAULT 1,
    by_discord_id TEXT, by_name TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS code_uses (code_id INTEGER NOT NULL, user_id INTEGER NOT NULL, order_id INTEGER, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ticket_requests (
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',       -- pending | sent | open | failed
    error TEXT, guild_id TEXT, channel_id TEXT, created_at INTEGER NOT NULL, sent_at INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS videos (id INTEGER PRIMARY KEY, yt TEXT NOT NULL, title TEXT NOT NULL, author TEXT DEFAULT '', sort INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS releases (id INTEGER PRIMARY KEY, version TEXT NOT NULL, day TEXT NOT NULL, title TEXT DEFAULT '', body TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS components (id INTEGER PRIMARY KEY, name TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'operational', note TEXT DEFAULT '', sort INTEGER DEFAULT 0);
"""

# Plans and prices as the Discord bot lists them (void_bot.py PRODUCTS, 2026-12-12). Editable in Admin -> Plans.
SEED_PLANS = [
    {"slug": "public", "name": "Public Bypass", "tagline": "Standard tier", "invite_only": 0, "highlight": 1,
     "description": "Our public build delivers strong, reliable performance for everyday use. Active and consistent "
                    "users may later qualify for access to our private build.",
     "features": ["Windows 10 / 11 compatible", "Fully streamproof - NVIDIA, AMD, Discord, OBS, AnyDesk",
                  "Taskbar and Alt Tab proof", "Bypasses all scanners and checking tools", "User friendly GUI",
                  "Force crack, force freeze, and more exclusive features", "Anti AnyDesk / RustDesk / TeamViewer",
                  "Destruction in under a second"],
     "prices": {"month": 4500, "quarter": 11000, "lifetime": 25000}},
    {"slug": "private", "name": "Private Bypass", "tagline": "Invite only", "invite_only": 1, "highlight": 0,
     "description": "Our private build is reserved for trusted, vetted users. Access is granted exclusively through "
                    "existing private members or staff - a more advanced, refined experience with a strictly "
                    "limited user base.",
     "features": ["Windows 10 / 11 compatible", "Fully streamproof - NVIDIA, AMD, Discord, OBS, AnyDesk",
                  "Taskbar and Alt Tab proof", "Bypasses all scanners and checking tools", "User friendly GUI",
                  "Advanced exclusive features not in public build", "Force crack, force freeze, and more",
                  "Anti AnyDesk / RustDesk / TeamViewer", "Destruction in under a second"],
     "prices": {"month": 7000, "quarter": 19500, "half": 27000, "lifetime": 32500}},
]


class DB:
    def __init__(self, path: str):
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self.c = sqlite3.connect(path, isolation_level=None)      # autocommit; one process, one event loop
        self.c.row_factory = sqlite3.Row
        self.c.execute("PRAGMA journal_mode=WAL")
        self.c.execute("PRAGMA foreign_keys=ON")
        self.c.executescript(SCHEMA)
        self._seed()

    def _seed(self) -> None:
        if not self.one("SELECT 1 FROM plans LIMIT 1"):
            for n, p in enumerate(SEED_PLANS):
                pid = self.run("INSERT INTO plans (slug, name, tagline, description, features, invite_only, highlight, sort) "
                               "VALUES (?,?,?,?,?,?,?,?)", (p["slug"], p["name"], p["tagline"], p["description"],
                                                            json.dumps(p["features"]), p["invite_only"], p["highlight"], n))
                for term, cents in p["prices"].items():
                    self.run("INSERT INTO prices VALUES (?,?,?)", (pid, term, cents))
        if not self.one("SELECT 1 FROM components LIMIT 1"):
            for n, name in enumerate(("Public Bypass", "Private Bypass", "Website", "Discord bots")):
                self.run("INSERT INTO components (name, sort) VALUES (?,?)", (name, n))
        if self.get("private_mode") is None:
            self.set("private_mode", "1")          # the old site was in "Coming soon" mode; open it in Admin -> Settings

    # ---- small helpers
    def run(self, sql: str, args=()) -> int:
        return self.c.execute(sql, args).lastrowid

    def one(self, sql: str, args=()):
        return self.c.execute(sql, args).fetchone()

    def all(self, sql: str, args=()) -> list:
        return self.c.execute(sql, args).fetchall()

    def get(self, key: str, default=None):
        row = self.one("SELECT value FROM settings WHERE key=?", (key,))
        return row["value"] if row else default

    def set(self, key: str, value: str) -> None:
        self.run("INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, str(value)))


def now() -> int:
    return int(time.time())
