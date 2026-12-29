import { botReady, connect, handleTelegram, noteButtons, say } from "./telegram.js";

const ALLOWED_ORIGINS = new Set([
  "https://oleksieienko.com",
  "https://www.oleksieienko.com",
  "http://localhost:8791",
]);

const LIVE_ORIGINS = new Set(["https://oleksieienko.com", "https://www.oleksieienko.com"]);

const COLORS = ["#0a84ff", "#30d158", "#ff9f0a", "#ff375f", "#bf5af2", "#64d2ff", "#ffd60a"];

function corsHeaders(origin) {
  const allow = ALLOWED_ORIGINS.has(origin) ? origin : "https://oleksieienko.com";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

// ── Durable Object: one shared room broadcasting live cursor positions ──
export class CursorRoom {
  constructor(state, env) {
    this.state = state;
    this.sessions = new Map(); // websocket -> {id, color}
  }

  async fetch(request) {
    if (new URL(request.url).pathname === "/count") return Response.json(this.people());
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    // A room for people, not for floods: a few tabs per address, a ceiling for everyone.
    const who = request.headers.get("X-Who") || "";
    const mine = [...this.sessions.values()].filter((s) => s.who === who).length;
    if (this.sessions.size >= 150 || mine >= 6) return new Response("busy", { status: 429 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const id = crypto.randomUUID().slice(0, 8);
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    this.sessions.set(server, { id, color, who, second: 0, sent: 0 });

    server.send(JSON.stringify({ type: "hello", id, color }));
    this.broadcastCount();

    server.addEventListener("message", (evt) => {
      const me = this.sessions.get(server);
      const second = Math.floor(Date.now() / 1000);
      if (!me || typeof evt.data !== "string" || evt.data.length > 200) return;
      if (me.second !== second) Object.assign(me, { second, sent: 0 });
      if (++me.sent > 40) return;
      let data;
      try {
        data = JSON.parse(evt.data);
      } catch (e) {
        return;
      }
      if (data?.type !== "move" || !Number.isFinite(data.x) || !Number.isFinite(data.y)) return;
      const meta = me;
      const x = Math.max(0, Math.min(1, Number(data.x)));
      const y = Math.max(0, Math.min(1, Number(data.y)));
      const payload = JSON.stringify({ type: "move", id: meta.id, color: meta.color, x, y });
      for (const s of this.sessions.keys()) {
        if (s !== server && s.readyState === 1) {
          try {
            s.send(payload);
          } catch (e) {}
        }
      }
    });

    const onClose = () => {
      const meta = this.sessions.get(server);
      this.sessions.delete(server);
      this.broadcastCount();
      if (meta) {
        const payload = JSON.stringify({ type: "leave", id: meta.id });
        for (const s of this.sessions.keys()) {
          try {
            s.send(payload);
          } catch (e) {}
        }
      }
    };
    server.addEventListener("close", onClose);
    server.addEventListener("error", onClose);

    return new Response(null, { status: 101, webSocket: client });
  }

  // people, not tabs: several tabs from one address are one visitor
  people() {
    return new Set([...this.sessions].map(([s, m]) => m.who || s)).size;
  }

  broadcastCount() {
    const payload = JSON.stringify({ type: "count", count: this.people() });
    for (const s of this.sessions.keys()) {
      try {
        s.send(payload);
      } catch (e) {}
    }
  }
}

// ── Stats: visits live in their own database (Durable Object with SQLite) ──
// No cookies and no IP addresses are stored. A visitor is a code made from the address with a random
// salt that is thrown away every night, so yesterday's visitors cannot be recognised today.
const DAY = 86400e3;
const KEEP_DAYS = 90;
const day = (ts) => new Date(ts).toLocaleDateString("sv-SE", { timeZone: "Europe/Brussels" });

export class Stats {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sql = state.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS visits(id TEXT PRIMARY KEY, start INTEGER, last INTEGER, seconds INTEGER DEFAULT 0, who TEXT, country TEXT, city TEXT, org TEXT, device TEXT, browser TEXT, os TEXT, ref TEXT, lang TEXT);
      CREATE INDEX IF NOT EXISTS visits_start ON visits(start);
      CREATE TABLE IF NOT EXISTS events(visit TEXT, ts INTEGER, event TEXT, key TEXT);
      CREATE INDEX IF NOT EXISTS events_visit ON events(visit);
      CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
      CREATE TABLE IF NOT EXISTS reads(visit TEXT, key TEXT, seconds INTEGER, depth INTEGER, PRIMARY KEY(visit, key));
      CREATE TABLE IF NOT EXISTS more(visit TEXT PRIMARY KEY, region TEXT, kind TEXT, version TEXT);
      CREATE TABLE IF NOT EXISTS days(day TEXT PRIMARY KEY, views INTEGER DEFAULT 0, people INTEGER DEFAULT 0, cases INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS links(code TEXT PRIMARY KEY, name TEXT, created INTEGER);
      CREATE TABLE IF NOT EXISTS limits(k TEXT PRIMARY KEY, n INTEGER, until INTEGER);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS scores(id INTEGER PRIMARY KEY, ts INTEGER, name TEXT, m INTEGER, car INTEGER);
      CREATE INDEX IF NOT EXISTS scores_m ON scores(m);`);
  }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  meta(k) { return this.all("SELECT v FROM meta WHERE k=?", k)[0]?.v; }
  setMeta(k, v) { this.sql.exec("INSERT INTO meta VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", k, v); }

  async who(ip, ua) {
    const today = day(Date.now());
    if (this.meta("saltDay") !== today) {
      this.setMeta("salt", crypto.randomUUID() + crypto.randomUUID());
      this.setMeta("saltDay", today);
    }
    return (await sha(`${this.meta("salt")}|${ip}|${ua}`)).slice(0, 20);
  }
  // true while `k` was used no more than `max` times in the last `ms`
  allow(k, max, ms) {
    const now = Date.now();
    const row = this.all("SELECT n, until FROM limits WHERE k=?", k)[0];
    if (!row || row.until < now) {
      this.sql.exec("DELETE FROM limits WHERE until<?", now);
      this.sql.exec("INSERT OR REPLACE INTO limits VALUES(?,1,?)", k, now + ms);
      return true;
    }
    this.sql.exec("UPDATE limits SET n=n+1 WHERE k=?", k);
    return row.n < max;
  }

  async fetch(request) {
    const { op, ...a } = await request.json();
    return Response.json((await this[`op_${op}`](a)) ?? null);
  }

  async op_limit({ kind, ip, max, ms }) { return this.allow(`${kind}:${await this.who(network(ip), "")}`, max, ms); }
  op_limit_all({ kind, max, ms }) { return this.allow(`all:${kind}`, max, ms); }
  op_is_mine({ code }) { return !!code && this.mine().some((x) => x.code === code); }
  // signing out ends every open session, on all devices: the signature depends on this number
  op_epoch() { return this.meta("epoch") || ""; }
  op_new_epoch() { this.setMeta("epoch", crypto.randomUUID()); }
  // the game: three letters, metres and the car. Nothing about who it was
  op_top({ n }) { return this.sql.exec("SELECT name, MAX(m) AS m, car FROM scores GROUP BY name ORDER BY m DESC, ts LIMIT ?", n).toArray(); }
  op_scores() { return this.sql.exec("SELECT id, ts, name, m, car FROM scores ORDER BY m DESC, ts LIMIT 50").toArray(); }
  op_score_delete({ id }) { this.sql.exec("DELETE FROM scores WHERE id = ?", id); }
  op_score({ name, m, car }) {
    this.sql.exec("INSERT INTO scores(ts, name, m, car) VALUES(?, ?, ?, ?)", Date.now(), name, m, car);
    this.sql.exec("DELETE FROM scores WHERE id NOT IN (SELECT id FROM scores ORDER BY m DESC, ts LIMIT 500)");
    const [{ n }] = this.sql.exec("SELECT COUNT(DISTINCT name) AS n FROM scores WHERE m > ? AND name <> ?", m, name).toArray();
    return { rank: n + 1, top: this.op_top({ n: 5 }) };
  }

  op_free({ kind }) { this.sql.exec("DELETE FROM limits WHERE k LIKE ?", `${kind}:%`); }

  // networks where the admin was opened in the last 30 days: strangers cannot lock them out of signing in.
  // Visits from them do count: friends and family share the address. Roman's browsers are marked with ?notrack=1
  mine() { return JSON.parse(this.meta("mine") || "[]").filter((x) => x.until > Date.now()); }
  op_mine({ code }) { this.setMeta("mine", JSON.stringify([{ code, until: Date.now() + 30 * DAY }, ...this.mine().filter((x) => x.code !== code)].slice(0, 6))); }

  async op_track(e) {
    const who = await this.who(e.ip, e.ua);
    const net = await this.who(network(e.ip), "");
    if (!this.allow(`track:${who}`, 90, 60e3) || !this.allow(`tracknet:${net}`, 400, 60e3)) return false;
    const now = Date.now(), d = day(now);
    const known = this.all("SELECT id FROM visits WHERE id=?", e.visit)[0];
    if (!known) {
      if (e.event !== "view" || !this.allow(`visits:${net}`, 60, 3600e3) || !this.allow("all:visits", 3000, DAY)) return false;
      const seen = this.all("SELECT 1 FROM visits WHERE who=? AND start>? LIMIT 1", who, now - DAY)[0];
      this.sql.exec("INSERT INTO visits VALUES(?,?,?,0,?,?,?,?,?,?,?,?,?)", e.visit, now, now, who, e.country, e.city, e.org, e.device, e.browser, e.os, e.ref, e.lang);
      this.sql.exec("INSERT OR REPLACE INTO more VALUES(?,?,?,?)", e.visit, e.region, e.kind, e.version);
      this.sql.exec("INSERT INTO days(day,views,people) VALUES(?,1,?) ON CONFLICT(day) DO UPDATE SET views=views+1, people=people+excluded.people", d, seen ? 0 : 1);
      if (!(await this.state.storage.getAlarm())) await this.state.storage.setAlarm(now + DAY);
      // tell Roman at once: one message for a guest in half an hour, and never more than 40 an hour
      const link = e.ref.startsWith("tag:") && this.all("SELECT name FROM links WHERE code=?", e.ref.slice(4))[0];
      return this.allow(`ping:${who}`, 1, 30 * 60e3) && this.allow("all:ping", 40, 3600e3) ? { ping: true, link: link?.name || "" } : true;
    }
    if (this.all("SELECT COUNT(*) n FROM events WHERE visit=?", e.visit)[0].n >= 200) return false;
    if (e.event === "time") {
      this.sql.exec("UPDATE visits SET last=?, seconds=MAX(seconds,?) WHERE id=?", now, Math.min(6 * 3600, Number(e.key) || 0), e.visit);
      return true;
    }
    this.sql.exec("UPDATE visits SET last=? WHERE id=?", now, e.visit);
    if (e.event === "case_read") {
      if (!Object.hasOwn(CASES, e.key)) return false;
      if (this.all("SELECT COUNT(*) n FROM reads WHERE visit=?", e.visit)[0].n >= 30) return false;
      this.sql.exec("INSERT INTO reads VALUES(?,?,?,?) ON CONFLICT(visit,key) DO UPDATE SET seconds=MAX(seconds,excluded.seconds), depth=MAX(depth,excluded.depth)", e.visit, e.key, e.s, e.p);
      return true;
    }
    this.sql.exec("INSERT INTO events VALUES(?,?,?,?)", e.visit, now, e.event, e.key);
    if (e.event === "project_open") this.sql.exec("INSERT INTO days(day,cases) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET cases=cases+1", d);
    return true;
  }

  // Details older than 90 days are removed every night; only the daily totals stay.
  async alarm() {
    const old = Date.now() - KEEP_DAYS * DAY;
    this.sql.exec("DELETE FROM events WHERE ts<?", old);
    this.sql.exec("DELETE FROM visits WHERE start<?", old);
    this.sql.exec("DELETE FROM reads WHERE visit NOT IN (SELECT id FROM visits)");
    this.sql.exec("DELETE FROM more WHERE visit NOT IN (SELECT id FROM visits)");
    this.sql.exec("DELETE FROM limits WHERE until<?", Date.now());
    await this.state.storage.setAlarm(Date.now() + DAY);
  }

  // «Это я»: takes out this visitor's visits of that day, and their share of the daily totals
  op_forget({ id }) {
    const who = this.all("SELECT who FROM visits WHERE id=?", id)[0]?.who;
    if (!who) return 0;
    const gone = this.all("SELECT id, start FROM visits WHERE who=? ORDER BY start", who);
    gone.forEach((v, i) => {
      const opened = this.all("SELECT ts FROM events WHERE visit=? AND event='project_open'", v.id);
      this.sql.exec("UPDATE days SET views=MAX(0,views-1), people=MAX(0,people-?) WHERE day=?", i ? 0 : 1, day(v.start));
      for (const e of opened) this.sql.exec("UPDATE days SET cases=MAX(0,cases-1) WHERE day=?", day(e.ts));
      for (const t of ["events", "reads", "more"]) this.sql.exec(`DELETE FROM ${t} WHERE visit=?`, v.id);
      this.sql.exec("DELETE FROM visits WHERE id=?", v.id);
    });
    return gone.length;
  }
  // start counting from zero. Links, notes, game results and the bot stay
  op_reset() {
    for (const t of ["visits", "events", "reads", "more", "days"]) this.sql.exec(`DELETE FROM ${t}`);
    this.setMeta("imported", "1");
  }

  async op_report({ days }) {
    // Take the daily totals of the first counter over, once.
    if (!this.meta("imported")) {
      const old = JSON.parse((await this.env.GUESTBOOK.get("stats:counts")) || "{}");
      for (const [d, e] of Object.entries(old.days || {})) this.sql.exec("INSERT INTO days VALUES(?,?,0,?) ON CONFLICT(day) DO UPDATE SET views=views+excluded.views, cases=cases+excluded.cases", d, e.view || 0, e.project_open || 0);
      this.setMeta("imported", "1");
    }
    const from = Date.now() - days * DAY;
    const top = (col) => this.all(`SELECT ${col} k, COUNT(*) n FROM visits WHERE start>? AND ${col}<>'' GROUP BY k ORDER BY n DESC LIMIT 12`, from);
    const keys = (event) => this.all("SELECT key k, COUNT(DISTINCT visit) n FROM events WHERE event=? AND ts>? GROUP BY k ORDER BY n DESC LIMIT 14", event, from);
    const visits = this.all("SELECT v.*, m.region, m.kind, m.version, (SELECT COUNT(*) FROM visits x WHERE x.who=v.who AND x.rowid<v.rowid) earlier FROM visits v LEFT JOIN more m ON m.visit=v.id WHERE v.start>? ORDER BY v.start DESC LIMIT 60", from);
    for (const v of visits) {
      v.events = this.all("SELECT ts, event, key FROM events WHERE visit=? ORDER BY ts LIMIT 40", v.id);
      v.reads = this.all("SELECT key, seconds, depth FROM reads WHERE visit=? ORDER BY seconds DESC", v.id);
    }
    return {
      total: this.all("SELECT COUNT(*) visits, COUNT(DISTINCT who) people, COALESCE(AVG(NULLIF(seconds,0)),0) seconds FROM visits WHERE start>?", from)[0],
      cv: this.all("SELECT COUNT(DISTINCT visit) n FROM events WHERE event='cv_download' AND ts>?", from)[0].n,
      series: this.all("SELECT * FROM days WHERE day>? ORDER BY day", day(from)),
      refs: this.all("SELECT ref k, COUNT(*) n FROM visits WHERE start>? GROUP BY k ORDER BY n DESC LIMIT 12", from),
      countries: top("country"), orgs: top("org"), devices: this.all("SELECT COALESCE(m.kind, v.device) k, COUNT(*) n FROM visits v LEFT JOIN more m ON m.visit=v.id WHERE v.start>? GROUP BY k ORDER BY n DESC LIMIT 12", from), browsers: top("browser"),
      cities: this.all("SELECT city||'|'||country k, COUNT(*) n FROM visits WHERE start>? AND city<>'' GROUP BY k ORDER BY n DESC LIMIT 12", from), cases: this.reading(from, Date.now()), out: keys("link"), windows: keys("window_open"), visits,
      links: this.all("SELECT l.*, (SELECT COUNT(*) FROM visits WHERE ref='tag:'||l.code) n, (SELECT MAX(start) FROM visits WHERE ref='tag:'||l.code) last FROM links l ORDER BY created DESC"),
    };
  }
  // which cases were looked at, by how many visits, how long and how far down
  reading(from, to) {
    return this.all(`SELECT k, COUNT(*) n, AVG(seconds) seconds, AVG(depth) depth FROM (
      SELECT key k, visit, MAX(seconds) seconds, MAX(depth) depth FROM (
        SELECT DISTINCT key, visit, NULL seconds, NULL depth FROM events WHERE event='project_open' AND ts>=? AND ts<?
        UNION ALL SELECT r.key, r.visit, r.seconds, r.depth FROM reads r JOIN visits v ON v.id=r.visit WHERE v.start>=? AND v.start<?
      ) GROUP BY key, visit) GROUP BY k ORDER BY n DESC, seconds DESC LIMIT 14`, from, to, from, to);
  }
  op_summary({ from, to }) {
    const by = (col) => this.all(`SELECT ${col} k, COUNT(*) n FROM visits WHERE start>=? AND start<? GROUP BY k ORDER BY n DESC LIMIT 6`, from, to);
    return {
      total: this.all("SELECT COUNT(*) visits, COUNT(DISTINCT who) people, COALESCE(AVG(NULLIF(seconds,0)),0) seconds FROM visits WHERE start>=? AND start<?", from, to)[0],
      cv: this.all("SELECT COUNT(DISTINCT visit) n FROM events WHERE event='cv_download' AND ts>=? AND ts<?", from, to)[0].n,
      cases: this.reading(from, to), refs: by("ref"), countries: by("country"), links: this.all("SELECT code, name FROM links"),
    };
  }
  op_bot() { return { chat: this.meta("tgChat") || "" }; }
  op_bot_code({ code }) { this.setMeta("tgCode", JSON.stringify({ code, until: Date.now() + 15 * 60e3 })); }
  op_bot_pair({ code, chat }) {
    const want = JSON.parse(this.meta("tgCode") || "{}");
    if (!want.code || want.code !== code || want.until < Date.now()) return false;
    this.sql.exec("DELETE FROM meta WHERE k='tgCode'");
    this.setMeta("tgChat", chat);
    return true;
  }
  op_bot_off() { this.sql.exec("DELETE FROM meta WHERE k IN ('tgChat','tgCode')"); }
  op_link({ code, name }) { this.sql.exec("INSERT INTO links VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name", code, name, Date.now()); }
  op_unlink({ code }) { this.sql.exec("DELETE FROM links WHERE code=?", code); }
}

const stats = async (env, op, args = {}) =>
  (await env.STATS.get(env.STATS.idFromName("main")).fetch("https://stats/", { method: "POST", body: JSON.stringify({ op, ...args }) })).json();

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const ipOf = (request) => request.headers.get("CF-Connecting-IP") || "";
// Roman's own networks: a code made from the network and the admin password, never the address itself.
// IPv6 devices change their last half all the time, so only the first half (the home network) counts.
const network = (ip) => {
  if (!ip.includes(":")) return ip;
  const [a, b = ""] = ip.split("::"), left = a.split(":").filter(Boolean), right = b.split(":").filter(Boolean);
  return [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right].slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
};
const mine = async (request, env) => ((env.ADMIN_PASSWORD || "").length >= 12 && ipOf(request) ? sha(`me|${env.ADMIN_PASSWORD}|${network(ipOf(request))}`) : "");
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "X-Content-Type-Options": "nosniff", ...headers } });

// reads at most `max` bytes, then stops: a huge request never fills the memory
async function readText(request, max) {
  if (Number(request.headers.get("Content-Length")) > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}

async function readJson(request, max) {
  const text = await readText(request, max);
  if (text === null) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v : null;
  } catch (e) {
    return null;
  }
}

function agent(ua) {
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /LinkedInApp/.test(ua) ? "LinkedIn" : /Instagram/.test(ua) ? "Instagram" : /FBAN|FBAV/.test(ua) ? "Facebook" : /Telegram/.test(ua) ? "Telegram" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  // only what the browser says by itself. Exact models are hidden by the browsers, so they are not guessed
  const kind = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Телефон Android" : "Планшет Android") : os === "macOS" ? "Mac" : os === "Windows" ? "Компьютер Windows" : os === "Linux" ? "Компьютер Linux" : "";
  const version = (ua.match({ Edge: /Edg\/(\d+)/, Opera: /OPR\/(\d+)/, Firefox: /(?:Firefox|FxiOS)\/(\d+)/, "Samsung Internet": /SamsungBrowser\/(\d+)/, Chrome: /(?:CriOS|Chrome)\/(\d+)/, Safari: /Version\/(\d+)/ }[browser] || /$^/) || [])[1] || "";
  return { os, browser, kind, version, device: /Mobi|Android|iPhone|iPad/i.test(ua) ? "mobile" : "desktop" };
}

async function handleTrack(request, env, origin, ctx) {
  const headers = corsHeaders(origin);
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405, headers);
  // Dev and automated traffic never reaches the stats.
  const ua = request.headers.get("User-Agent") || "";
  if (!LIVE_ORIGINS.has(origin)) return json({ ok: true, skipped: "origin" }, 200, headers);
  if (!ua || /Headless|Playwright|bot|crawler|spider|preview/i.test(ua)) return json({ ok: true, skipped: "bot" }, 200, headers);
  const body = await readJson(request, 2000);
  const event = String(body?.event || "");
  const visit = String(body?.visit || "");
  if (!/^[a-z_]{1,40}$/.test(event) || !/^[0-9a-f-]{36}$/.test(visit)) return json({ error: "bad request" }, 400, headers);
  const cf = request.cf || {};
  const int = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v)) || 0));
  const place = { country: /^[A-Z]{2}$/.test(cf.country || "") ? cf.country : "", city: clean(cf.city, 60), region: clean(cf.region, 60), org: clean(cf.asOrganization, 80), ...agent(ua) };
  const ok = await stats(env, "track", {
    event, visit, ip: ipOf(request), ua: ua.slice(0, 400), key: clean(body.meta?.key, 60), lang: clean(body.lang, 5), ref: clean(body.ref, 120),
    s: int(body.meta?.s, 6 * 3600), p: int(body.meta?.p, 100), ...place,
  });
  if (ok?.ping) {
    const ref = clean(body.ref, 120), robot = SERVERS.test(place.org);
    ctx.waitUntil(say(env, stats, [
      ok.link ? `Открыли ссылку «${ok.link}»` : "Кто-то зашёл на сайт", "",
      [place.city, land(place.country)].filter(Boolean).join(", "),
      [place.kind, place.browser].filter(Boolean).join(", "),
      place.org && `Сеть: ${place.org}`,
      !ok.link && `Пришёл: ${!ref ? "напрямую" : ref.startsWith("tag:") ? `по метке ${ref.slice(4)}` : ref.replace(/^www\./, "")}`,
      robot && "Сеть дата-центра: может быть робот или VPN",
    ].filter((x) => x || x === "").join("\n"), [[{ text: "Открыть админку", url: new URL("/admin", request.url).href }]], robot));
  }
  return json({ ok: !!ok }, ok ? 200 : 429, headers);
}

// ── Guestbook: simple append-only list in KV ──
// A drawing is only numbers: {p: paper 0-4, s: [[pen 0-4, size 0-1, x, y, …], …]} on a 400 × 300 sheet.
function drawing(d) {
  const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  if (!d || typeof d !== "object" || !int(d.p, 4) || !Array.isArray(d.s) || d.s.length > 121) return null;
  let total = 0;
  for (const s of d.s) {
    if (!Array.isArray(s) || s.length < 4 || s.length > 802 || s.length % 2 || !int(s[0], 4) || !int(s[1], 1)) return null;
    for (let i = 2; i < s.length; i++) if (!int(s[i], i % 2 ? 300 : 400)) return null;
    total += s.length;
  }
  return total <= 4800 ? { p: d.p, s: d.s } : null;
}
const entriesOf = async (env) => JSON.parse((await env.GUESTBOOK.get("entries")) || "[]");

async function makeLink(env, raw) {
  const name = clean(raw, 40);
  if (!name) return "";
  const code = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "link-" + crypto.randomUUID().slice(0, 4);
  await stats(env, "link", { code, name });
  return `https://oleksieienko.com/?ref=${code}`;
}

const notes = (env) => ({
  get: async (ts) => (await entriesOf(env)).find((e) => e.ts === ts),
  set: async (ts, ok) => {
    const entries = await entriesOf(env), note = entries.find((e) => e.ts === ts);
    if (!note) return false;
    note.ok = ok;
    await env.GUESTBOOK.put("entries", JSON.stringify(entries));
    return true;
  },
  remove: async (ts) => {
    const entries = await entriesOf(env), i = entries.findIndex((e) => e.ts === ts);
    if (i < 0) return false;
    entries.splice(i, 1);
    await env.GUESTBOOK.put("entries", JSON.stringify(entries));
    return true;
  },
});

// ── the game's best runs. The browser reports the result, so the numbers are only for fun ──
const RUDE = new Set("ASS FAG FUK FUC FCK FKU FUX CUM TIT SEX KKK NIG NGR NGA NAZ SSS HTL JEW GAY HOE DIK DIC COK COC KUT LUL HOR NEG KYS PIS WTF VAG PUS CNT CUN SUC SUK TWT WOP GUK RAP BLT HUY HUI XUY XUI PZD EBL EBA PDR".split(" "));
const CARS = ["Хэтч", "Седан", "Внедорожник", "Купе"];
async function handleScores(request, env, origin) {
  const headers = corsHeaders(origin);
  if (request.method === "GET") return json(await stats(env, "top", { n: 5 }), 200, headers);
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405, headers);
  if (!ALLOWED_ORIGINS.has(origin)) return json({ error: "forbidden" }, 403, headers);
  const body = await readJson(request, 300);
  if (!body) return json({ error: "bad json" }, 400, headers);
  const { name, m, car } = body;
  if (typeof name !== "string" || !/^[A-Z]{3}$/.test(name) || RUDE.has(name)) return json({ error: "name" }, 400, headers);
  if (!Number.isInteger(m) || m < 1 || m > 9999 || !Number.isInteger(car) || !CARS[car]) return json({ error: "bad score" }, 400, headers);
  const ip = ipOf(request);
  if (!(await stats(env, "limit", { kind: "sc", ip, max: 4, ms: 60e3 })) || !(await stats(env, "limit", { kind: "scday", ip, max: 40, ms: DAY }))) return json({ error: "slow down" }, 429, headers);
  if (!(await stats(env, "limit_all", { kind: "scores", max: 2000, ms: DAY }))) return json({ error: "slow down" }, 429, headers);
  return json(await stats(env, "score", { name, m, car }), 200, headers);
}

async function handleGuestbook(request, env, origin, ctx) {
  const headers = corsHeaders(origin);
  if (request.method === "GET") return json((await entriesOf(env)).filter((e) => e.ok !== false).slice(-24).reverse().map(({ ok, ...e }) => e), 200, headers);
  if (request.method !== "POST") return json({ error: "method not allowed" }, 405, headers);
  if (!ALLOWED_ORIGINS.has(origin)) return json({ error: "forbidden" }, 403, headers);
  const body = await readJson(request, 40000);
  if (!body) return json({ error: "bad json" }, 400, headers);
  // a hidden field a real visitor never fills in: pretend success, drop silently
  if (body.hp) return json({ ok: true }, 200, headers);
  const name = clean(body.name, 24);
  const message = clean(body.message, 120);
  const d = body.d === undefined ? null : drawing(body.d);
  if (body.d !== undefined && !d) return json({ error: "bad drawing" }, 400, headers);
  if (!message && !d?.s.length) return json({ error: "empty note" }, 400, headers);
  if (/https?:|www\.|<a\s|\[url/i.test(name + " " + message)) return json({ error: "links are not allowed" }, 400, headers);
  const ip = ipOf(request);
  if (!(await stats(env, "limit", { kind: "gb", ip, max: 1, ms: 60e3 }))) return json({ error: "slow down" }, 429, headers);
  if (!(await stats(env, "limit", { kind: "gbday", ip, max: 2, ms: DAY }))) return json({ error: "day limit" }, 429, headers);
  const entries = await entriesOf(env);
  if (entries.filter((e) => e.ok === false).length >= 40) return json({ error: "board is full" }, 429, headers);
  // ok:false keeps the note off the site until Roman approves it in the admin
  // ts is also the note's number in the admin, so two notes never share one
  const ts = Math.max(Date.now(), ...entries.map((e) => (Number(e.ts) || 0) + 1));
  entries.push({ name, message, ts, ...(d ? { d } : {}), ok: false });
  while (entries.length > 200) entries.shift();
  await env.GUESTBOOK.put("entries", JSON.stringify(entries));
  ctx.waitUntil(say(env, stats, `Новая заметка${name ? ` от ${name}` : ""}\n\n${[message, d?.s.length ? "Есть рисунок, его видно в админке." : ""].filter(Boolean).join("\n\n")}`, [...noteButtons(ts, false), [{ text: "Открыть админку", url: new URL("/admin", request.url).href }]]));
  return json({ ok: true }, 200, headers);
}

// ── Admin: password on the server, signed cookie, no scripts on the page ──
const SESSION = 7 * DAY;
const sign = async (secret, text) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("admin-session|" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
};
// compares digests, so the time it takes says nothing about the password
const same = async (a, b) => {
  const [x, y] = [await sha(a), await sha(b)];
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
};
async function signedIn(request, env, secret) {
  const [, until, mac] = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)__Host-admin=(\d{13})\.([0-9a-f]{64})(?:;|$)/) || [];
  return !!until && Number(until) > Date.now() && (await same(mac, await sign(secret, until + (await stats(env, "epoch")))));
}
const cookie = (value, age) => `__Host-admin=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;

async function handleAdmin(request, env, url) {
  const secret = env.ADMIN_PASSWORD || "";
  if (secret.length < 12) return page("Админка", `<main class="login"><h1>Админка закрыта</h1><p>Пароль ещё не задан или короче 12 символов.</p></main>`, 503);
  const back = (headers = {}) => new Response(null, { status: 303, headers: { Location: "/admin", ...headers } });
  if (request.method === "POST") {
    if (request.headers.get("Origin") !== url.origin) return page("Админка", `<main class="login"><h1>Запрос отклонён</h1></main>`, 403);
    const form = new URLSearchParams((await readText(request, 4000)) || "");
    if (url.pathname === "/admin/login") {
      const ip = ipOf(request);
      if (!(await stats(env, "limit", { kind: "login", ip, max: 8, ms: 15 * 60e3 }))) return loginPage("Слишком много попыток. Подожди 15 минут.", 429);
      // a ceiling for guesses from everywhere together; Roman's own networks are never locked out by strangers
      if (!(await stats(env, "is_mine", { code: await mine(request, env) })) && !(await stats(env, "limit_all", { kind: "login", max: 100, ms: 3600e3 }))) return loginPage("Слишком много попыток. Подожди час.", 429);
      if (!(await same(form.get("password") || "", secret))) return loginPage("Пароль не подошёл.", 401);
      const until = String(Date.now() + SESSION);
      return back({ "Set-Cookie": cookie(`${until}.${await sign(secret, until + (await stats(env, "epoch")))}`, SESSION / 1000) });
    }
    if (!(await signedIn(request, env, secret))) return loginPage("", 401);
    if (url.pathname === "/admin/logout") {
      await stats(env, "new_epoch");
      return back({ "Set-Cookie": cookie("", 0) });
    }
    if (url.pathname === "/admin/link") {
      await makeLink(env, form.get("name"));
      return back();
    }
    if (url.pathname === "/admin/unlink") {
      await stats(env, "unlink", { code: String(form.get("code") || "") });
      return back();
    }
    if (url.pathname === "/admin/note-show" || url.pathname === "/admin/note-hide") {
      await notes(env).set(Number(form.get("ts")), url.pathname.endsWith("show"));
      return back();
    }
    if (url.pathname === "/admin/forget") {
      await stats(env, "forget", { id: String(form.get("id") || "") });
      return back();
    }
    if (url.pathname === "/admin/reset") {
      if (form.get("sure") !== "yes") return page("Начать счёт заново", `<main class="login"><h1>Начать счёт заново?</h1><p>Все заходы и числа по дням удалятся навсегда. Ссылки компаний, заметки, рекорды и бот останутся.</p><form method="post" action="/admin/reset"><input type="hidden" name="sure" value="yes"><button>Удалить заходы навсегда</button></form><p><a href="/admin">Назад, ничего не удалять</a></p></main>`);
      await stats(env, "reset");
      return back();
    }
    if (url.pathname === "/admin/score-delete") {
      await stats(env, "score_delete", { id: Number(form.get("id")) || 0 });
      return back();
    }
    if (url.pathname === "/admin/note-delete") {
      await notes(env).remove(Number(form.get("ts")));
      return back();
    }
    if (url.pathname === "/admin/telegram" && botReady(env)) {
      const r = await connect(env, stats, url.origin);
      return page("Telegram", `<main class="login"><h1>Telegram-бот</h1>${r.error ? `<p>${esc(r.error)}</p>` : `<p>Открой бота и нажми «Start». Ссылка работает 15 минут.</p><p><a href="${esc(r.url)}">Открыть бота</a></p>`}<p><a href="/admin">Назад в админку</a></p></main>`);
    }
    if (url.pathname === "/admin/telegram-off") {
      await stats(env, "bot_off");
      return back();
    }
    return new Response("not found", { status: 404 });
  }
  if (url.pathname !== "/admin") return new Response("not found", { status: 404 });
  if (!(await signedIn(request, env, secret))) return loginPage();
  const me = await mine(request, env);
  if (me) await stats(env, "mine", { code: me });
  const days = [7, 30, 90].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 30;
  const [r, entries, online, bot, scores] = await Promise.all([
    stats(env, "report", { days }),
    entriesOf(env),
    env.CURSOR_ROOM.get(env.CURSOR_ROOM.idFromName("global")).fetch("https://room/count").then((x) => x.json()).catch(() => 0),
    stats(env, "bot"),
    stats(env, "scores"),
  ]);
  return page("Портфолио: гости", adminHtml(r, entries, online, days, !botReady(env) ? "none" : bot.chat ? "on" : "off", scores));
}

// Everything on this page came from visitors, so it is escaped before it goes into HTML.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const flag = (cc) => (/^[A-Z]{2}$/.test(cc || "") ? String.fromCodePoint(...[...cc].map((c) => 127397 + c.charCodeAt(0))) : "");
const land = (cc) => { try { return new Intl.DisplayNames(["ru"], { type: "region" }).of(cc); } catch (e) { return cc; } };
const when = (ts) => new Date(ts).toLocaleString("ru-RU", { timeZone: "Europe/Brussels", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const long = (s) => (s < 1 ? "меньше секунды" : s < 60 ? `${Math.round(s)} с` : `${Math.floor(s / 60)} мин ${Math.round(s % 60)} с`);
const CASES = { youhodler: "YouHodler", homeletter: "Homeletter", coinflip: "CoinFlip", maisonvael: "Maison Vael", designscout: "Design Scout", arctrade: "ARC.TRADE", wagmio: "Wagmio", nexa: "Nexa Agency", motion3d: "3D & Motion", warriors: "Warriors Cats", cherry: "Cherry" };
const WINDOWS = { resume: "Резюме", "win-cv": "Резюме", about: "Обо мне", "win-about": "Обо мне", contact: "Контакты", "win-contact": "Контакты", skills: "Навыки", "win-skills": "Навыки", guestbook: "Гостевая", "win-guestbook": "Гостевая", "win-notes": "Обо мне", "win-mail": "Контакты", "recommendations": "Рекомендации", "win-game": "Игра", "win-recs": "Рекомендации", recs: "Рекомендации", "win-finder": "Все работы", language: "Язык" };
const OUT = { mailto: "Почта", tel: "Телефон", "linkedin.com": "LinkedIn", "behance.net": "Behance", "t.me": "Telegram", "coinflip-wallet.vercel.app": "Сайт CoinFlip", "music.apple.com": "Apple Music" };
// Networks of data centres: robots live there, and so do VPNs and some offices. iCloud Private Relay (Akamai, Cloudflare, Fastly) is people.
const SERVERS = /amazon|aws|google|microsoft|azure|digitalocean|hetzner|ovh|linode|contabo|vultr|choopa|alibaba|tencent|oracle|m247|datacamp|leaseweb|scaleway|hosting|data ?cent|server/i;
const check = (v) => (!SERVERS.test(v.org) ? "" : v.events.length || v.reads.length || v.seconds > 5 ? "Сеть дата-центра: VPN или офис" : "Похоже на робота");
const did = (e) => e.event === "project_open" ? CASES[e.key] || e.key : e.event === "window_open" ? WINDOWS[e.key] || e.key : e.event === "guestbook_post" ? "Оставил(а) заметку" : e.event === "cv_download" ? "Скачал(а) резюме" : e.event === "link" ? `Перешёл(а): ${OUT[e.key] || e.key}` : e.event === "wallpaper" ? "Сменил(а) обои" : e.event === "lang_switch" ? `Язык ${e.key.toUpperCase()}` : `${e.event} ${e.key}`;

const PAPERS = ["#ffe27a", "#ffc9d6", "#c4ecd0", "#c9e1ff", "#fffdf6"], PENS = ["#22232a", "#2457f5", "#e5362b", "#12915a", "#8a3ffc"];
const noteHtml = (n) => {
  const d = drawing(n.d), ts = Number(n.ts), act = (path, label, cls = "") => `<form method="post" action="/admin/${path}"><input type="hidden" name="ts" value="${ts}"><button${cls}>${label}</button></form>`;
  const line = (s) => { let p = `M${s[2]} ${s[3]}`; for (let i = 4; i < s.length; i += 2) p += `L${s[i]} ${s[i + 1]}`; return s.length === 4 ? p + "h.1" : p; };
  const pic = d?.s.length ? `<svg viewBox="0 0 400 300" role="img" aria-label="Рисунок"><rect width="400" height="300" rx="10" fill="${PAPERS[d.p]}"/>${d.s.map((s) => `<path d="${line(s)}" fill="none" stroke="${PENS[s[0]]}" stroke-width="${s[1] ? 10 : 4}" stroke-linecap="round" stroke-linejoin="round"/>`).join("")}</svg>` : "";
  return `<article>${pic}<header><b>${esc(n.name || "Без имени")}</b><time>${when(ts)}</time></header><p>${esc(n.message)}</p><div class="acts">${n.ok === false ? act("note-show", "Показать на сайте") : act("note-hide", "Скрыть", ' class="quiet"')}${act("note-delete", "Удалить навсегда", ' class="quiet"')}</div></article>`;
};

function adminHtml(r, notes, online, days, bot, scores) {
  const waiting = notes.filter((n) => n.ok === false).length;
  const names = Object.fromEntries(r.links.map((l) => [l.code, l.name]));
  const from = (ref) => (!ref ? "Напрямую" : ref.startsWith("tag:") ? names[ref.slice(4)] || ref.slice(4) : ref.replace(/^www\./, ""));
  const list = (title, rows, label) => {
    const max = Math.max(1, ...rows.map((x) => x.n));
    return `<section><h2>${title}</h2>${rows.map((x) => `<div class="row"><span>${esc(label(x.k, x))}</span><b>${x.n}</b><svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect width="${Math.round((x.n / max) * 100)}" height="4" rx="1"/></svg></div>`).join("") || `<p class="none">Пока пусто</p>`}</section>`;
  };
  const byDay = Object.fromEntries(r.series.map((d) => [d.day, d]));
  const series = Array.from({ length: days }, (_, i) => { const d = day(Date.now() - (days - 1 - i) * DAY); return { day: d, views: 0, cases: 0, ...byDay[d] }; });
  const max = Math.max(4, ...series.map((d) => d.views));
  const step = 1000 / days;
  const nice = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  const chart = `<figure class="chart"><svg viewBox="0 0 1000 180" preserveAspectRatio="none" role="img" aria-label="Заходы по дням">${series.map((d, i) => `<g><title>${nice(d.day)}: ${d.views} заходов, ${d.cases} кейсов</title><rect class="hit" x="${i * step}" y="0" width="${step}" height="180"/><rect x="${i * step + step * 0.14}" y="${180 - (d.views / max) * 172}" width="${step * 0.72}" height="${(d.views / max) * 172}" rx="3"/></g>`).join("")}</svg><figcaption><span>${nice(series[0].day)}</span><span>максимум ${Math.max(...series.map((d) => d.views))} за день</span><span>${nice(series.at(-1).day)}</span></figcaption></figure>`;
  const took = (v, key) => { const x = v.reads.find((y) => y.key === key); return x ? ` · ${long(x.seconds)} · ${x.depth}%` : ""; };
  const visits = r.visits.map((v) => `<article><header><b>${flag(v.country)} ${esc(v.city || land(v.country) || "Неизвестно")}</b><time>${when(v.start)}</time></header>
    <dl class="facts">${[["Место", [v.city, v.region === v.city ? "" : v.region, land(v.country)].filter(Boolean).join(", ")], ["Пришёл", from(v.ref)], ["Устройство", v.kind || (v.device === "mobile" ? "Телефон" : "Компьютер") + (v.os ? `, ${v.os}` : "")], ["Браузер", [v.browser, v.version].filter(Boolean).join(" ")], ["Сеть", v.org], ["Язык", (v.lang || "").toUpperCase()]].filter((x) => x[1]).map(([k, x]) => `<div><dt>${k}</dt><dd>${esc(x)}</dd></div>`).join("")}</dl>
    ${check(v) || v.earlier ? `<p class="hint">${[check(v), v.earlier ? `Уже заходил(а) в этот день: ${v.earlier}` : ""].filter(Boolean).join(". ")}</p>` : ""}
    <p class="path">${[...new Set([...v.events.map((e) => did(e) + (e.event === "project_open" ? took(v, e.key) : "")), ...v.reads.filter((x) => !v.events.some((e) => e.event === "project_open" && e.key === x.key)).map((x) => (CASES[x.key] || x.key) + took(v, x.key))])].map((s) => `<span>${esc(s)}</span>`).join("") || "<em>Только главная</em>"}${v.seconds ? `<i>${long(v.seconds)}</i>` : ""}</p><form method="post" action="/admin/forget"><input type="hidden" name="id" value="${esc(v.id)}"><button class="quiet">Это я, убрать</button></form></article>`).join("");
  return `<main><header class="top"><h1>Гости портфолио</h1><nav>${[7, 30, 90].map((d) => `<a href="/admin?days=${d}"${d === days ? ' aria-current="page"' : ""}>${d} дней</a>`).join("")}</nav><form method="post" action="/admin/logout"><button>Выйти</button></form></header>
  <dl class="nums"><div><dt>Сейчас на сайте</dt><dd>${Number(online) || 0}</dd></div><div><dt>Заходы</dt><dd>${r.total.visits}</dd></div><div><dt>Гости</dt><dd>${r.total.people}</dd></div><div><dt>Смотрят в среднем</dt><dd>${r.total.seconds ? long(r.total.seconds) : "0 с"}</dd></div><div><dt>Скачали резюме</dt><dd>${r.cv}</dd></div></dl>
  ${chart}
  <section class="links"><h2>Ссылки для откликов</h2><p>Отправь каждой компании свою ссылку, и здесь будет видно, открыли ли её.</p>
    <form method="post" action="/admin/link"><input name="name" maxlength="40" placeholder="Название компании" aria-label="Название компании" required><button>Создать ссылку</button></form>
    ${r.links.map((l) => `<div class="link"><b>${esc(l.name)}</b><code>https://oleksieienko.com/?ref=${esc(l.code)}</code><span>${l.n ? `Открыли: ${l.n}, последний раз ${when(l.last)}` : "Ещё не открывали"}</span><form method="post" action="/admin/unlink"><input type="hidden" name="code" value="${esc(l.code)}"><button class="quiet">Убрать</button></form></div>`).join("")}</section>
  <div class="lists">${list("Откуда пришли", r.refs, from)}${list("Какие кейсы смотрели", r.cases, (k, x) => (CASES[k] || k) + (x.seconds ? `, ${long(x.seconds)}, до ${Math.round(x.depth)}%` : ""))}${list("Куда перешли", r.out, (k) => OUT[k] || k)}${list("Что ещё открывали", r.windows, (k) => WINDOWS[k] || k)}${list("Страны", r.countries, (k) => `${flag(k)} ${land(k)}`)}${list("Города", r.cities, (k) => `${flag(k.split("|")[1])} ${k.split("|")[0]}`)}${list("Сеть или компания", r.orgs, (k) => k)}${list("Устройства", r.devices, (k) => k === "mobile" ? "Телефон" : k === "desktop" ? "Компьютер" : k || "Неизвестно")}${list("Браузеры", r.browsers, (k) => k)}</div>
  <section class="links"><h2>Telegram-бот</h2>${bot === "none" ? `<p>Токен ещё не задан на сервере.</p>` : bot === "on" ? `<p>Подключён: сводка утром, сразу сообщение о каждом госте и новые заметки.</p><form method="post" action="/admin/telegram-off"><button class="quiet">Отключить</button></form>` : `<p>Бот готов, осталось связать его с твоим чатом.</p><form method="post" action="/admin/telegram"><button>Подключить</button></form>`}</section>
  <section class="links"><h2>Рекорды в игре</h2>${scores.map((x) => `<div class="link"><b>${esc(x.name)}</b><span>${x.m} м · ${esc(CARS[x.car] || "")} · ${when(x.ts)}</span><form method="post" action="/admin/score-delete"><input type="hidden" name="id" value="${x.id}"><button class="quiet">Убрать</button></form></div>`).join("") || `<p class="none">Пока пусто</p>`}</section>
  <section class="links"><h2>Не считать меня</h2><p>Открой эту ссылку один раз в каждом своём браузере, на компьютере и на телефоне. Он больше не попадёт в счёт, в какой бы сети ты ни был.</p><p><a href="https://oleksieienko.com/?notrack=1" target="_blank" rel="noreferrer">Не считать этот браузер</a></p><code>https://oleksieienko.com/?notrack=1</code><form method="post" action="/admin/reset"><button class="quiet">Начать счёт заново</button></form></section>
  <section class="visits"><h2>Последние заходы</h2>${visits || `<p class="none">Пока никого</p>`}</section>
  <section class="notes"><h2>Гостевая книга${waiting ? ` <mark>ждут тебя: ${waiting}</mark>` : ""}</h2><div class="wall">${[...notes].reverse().sort((a, b) => (a.ok === false ? 0 : 1) - (b.ok === false ? 0 : 1)).slice(0, 80).map(noteHtml).join("") || `<p class="none">Записей нет</p>`}</div></section>
  <footer>Не считаются только браузеры, где открыта ссылка «Не считать этот браузер». Место примерное, по сети. Без куки и без IP-адресов. Подробности заходов хранятся ${KEEP_DAYS} дней, потом остаются только числа по дням.</footer></main>`;
}

const loginPage = (error = "", status = 200) => page("Вход", `<main class="login"><h1>Гости портфолио</h1><form method="post" action="/admin/login"><label for="p">Пароль</label><input id="p" type="password" name="password" autocomplete="current-password" autofocus required>${error ? `<p role="alert">${error}</p>` : ""}<button>Войти</button></form></main>`, status);

const CSS = `*{box-sizing:border-box}body{margin:0;background:#f4f4f2;color:#17181c;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}main{max-width:1120px;margin:0 auto;padding:36px 24px 72px}h1{margin:0;font-size:30px;line-height:1.1;letter-spacing:-.03em}h2{margin:0 0 14px;font-size:18px;letter-spacing:-.02em}p{margin:0}
.top{display:flex;align-items:center;gap:18px;flex-wrap:wrap;margin-bottom:32px}.top h1{margin-right:auto}nav{display:flex;padding:3px;border-radius:12px;background:#e6e6e2}nav a{padding:8px 14px;border-radius:9px;color:#5b5d65;text-decoration:none;font-weight:600;font-size:14px}nav a[aria-current]{background:#fff;color:#17181c}
button,input{font:inherit}button{min-height:44px;padding:0 18px;border:0;border-radius:12px;background:#17181c;color:#fff;font-weight:600;cursor:pointer}button.quiet,.top button{background:#e6e6e2;color:#17181c}input{min-height:44px;padding:0 14px;border:1px solid #cfcfca;border-radius:12px;background:#fff;color:inherit;font-size:16px}:focus-visible{outline:2.5px solid #2457f5;outline-offset:2px}
.nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:24px;margin:0 0 28px}.nums dt{color:#6a6c74;font-size:14px}.nums dd{margin:2px 0 0;font-size:32px;line-height:1.15;font-weight:700;letter-spacing:-.03em}
.chart{margin:0 0 44px}.chart svg{display:block;width:100%;height:180px}.chart rect{fill:#2457f5}.chart .hit{fill:transparent}.chart g:hover .hit{fill:rgba(36,87,245,.08)}figcaption{display:flex;justify-content:space-between;margin-top:8px;padding-top:8px;border-top:1px solid #d9d9d4;color:#6a6c74;font-size:13px}
section{min-width:0}.links,.visits,.notes{margin-bottom:44px}.links>p{margin:-8px 0 14px;color:#6a6c74}.links>form{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px}.links>form input{flex:1 1 220px;max-width:340px}.link{display:flex;align-items:center;gap:8px 18px;flex-wrap:wrap;padding:12px 0;border-top:1px solid #d9d9d4}.link code{user-select:all;font:13px ui-monospace,Menlo,monospace;overflow-wrap:anywhere}.link span{margin-left:auto;color:#6a6c74}
.lists{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:40px 36px;margin-bottom:44px}.row{display:grid;grid-template-columns:1fr auto;gap:0 12px;padding:6px 0}.row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.row svg{grid-column:1/-1;width:100%;height:4px;margin-top:4px}.row rect{fill:#2457f5}.none{color:#6a6c74}
article{padding:16px 0;border-top:1px solid #d9d9d4}article header{display:flex;justify-content:space-between;gap:12px}article time{color:#6a6c74;white-space:nowrap}article p{color:#4c4e56;overflow-wrap:anywhere}.path{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.path span{padding:3px 10px;border-radius:8px;background:#e3e9ff;color:#1b3fb8;font-size:13.5px;font-weight:600}.path i,.path em{padding:3px 0;font-style:normal;color:#6a6c74;font-size:13.5px}.wall{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px 28px}.wall svg{display:block;width:100%;margin-bottom:12px}.acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}mark{margin-left:8px;padding:3px 10px;border-radius:8px;background:#ffe27a;color:#22232a;font-size:14px}footer{color:#6a6c74;font-size:13px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px 20px;margin:10px 0 0}.facts dt{color:#6a6c74;font-size:13px}.facts dd{margin:0;overflow-wrap:anywhere}.hint{margin-top:10px;font-weight:600}.path+form{margin-top:12px}.links a{color:#1b3fb8;font-weight:600}.links>code{display:block;margin:6px 0 14px;user-select:all;font:13px ui-monospace,Menlo,monospace;overflow-wrap:anywhere}.login p{margin-top:12px}
.login{max-width:380px;padding-top:18vh}.login h1{margin-bottom:22px}.login form{display:grid;gap:10px}.login label{font-weight:600}.login [role=alert]{color:#b3261e}
@media(prefers-color-scheme:dark){body{background:#121316;color:#f1f1ee}nav,button.quiet,.top button{background:#25272c;color:#f1f1ee}nav a{color:#a2a5ae}nav a[aria-current]{background:#3a3d45;color:#fff}button{background:#f1f1ee;color:#121316}input{background:#1b1d21;border-color:#3a3d45}.chart rect,.row rect{fill:#6f93ff}.chart .hit{fill:transparent}.links a,.login a{color:#9db4ff}.facts dt{color:#9a9da6}figcaption,article,.link{border-color:#2b2d33}article p{color:#c3c5cc}.nums dt,figcaption,.links>p,.link span,article time,.none,.path i,.path em,footer{color:#9a9da6}.path span{background:#22305e;color:#c5d3ff}.login [role=alert]{color:#ff8f86}}`;

function page(title, body, status = 200) {
  const nonce = crypto.randomUUID();
  return new Response(`<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style nonce="${nonce}">${CSS}</style></head><body>${body}</body></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin",
      "Strict-Transport-Security": "max-age=31536000", "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}

// ── Text of the bot's summaries ──
function midnight(d) {
  for (const h of [1, 2]) {
    const t = Date.parse(d + "T00:00:00Z") - h * 3600e3;
    if (day(t) === d && day(t - 1) !== d) return t;
  }
  return Date.parse(d + "T00:00:00Z");
}
async function summary(env, period) {
  const today = midnight(day(Date.now()));
  const [title, from, to] = period === "today" ? ["Сегодня", today, Date.now() + 1] : period === "week" ? ["Последние 7 дней", midnight(day(today - 6 * DAY + 6 * 3600e3)), Date.now() + 1] : ["Вчера", midnight(day(today - 6 * 3600e3)), today];
  const [r, entries] = await Promise.all([stats(env, "summary", { from, to }), entriesOf(env)]);
  const names = Object.fromEntries(r.links.map((l) => [l.code, l.name]));
  const from_ = (ref) => (!ref ? "напрямую" : ref.startsWith("tag:") ? names[ref.slice(4)] || ref.slice(4) : ref.replace(/^www\./, ""));
  const waiting = entries.filter((e) => e.ok === false).length;
  const part = (head, rows) => (rows.length ? `\n\n${head}\n${rows.join("\n")}` : "");
  const text = r.total.visits
    ? `${title}: гостей ${r.total.people}, заходов ${r.total.visits}` + (r.total.seconds ? `\nСмотрят в среднем ${long(r.total.seconds)}` : "") + (r.cv ? `\nСкачали резюме: ${r.cv}` : "")
      + part("Кейсы", r.cases.map((c) => `${CASES[c.k] || c.k}: ${c.n}${c.seconds ? `, ${long(c.seconds)}, до ${Math.round(c.depth)}%` : ""}`))
      + part("Откуда", r.refs.map((x) => `${from_(x.k)}: ${x.n}`)) + part("Страны", r.countries.filter((x) => x.k).map((x) => `${land(x.k)}: ${x.n}`))
    : `${title}: никто не заходил`;
  return { visits: r.total.visits, waiting, text: text + (waiting ? `\n\nЗаметок ждут ответа: ${waiting}` : "") };
}

export default {
  // every morning: yesterday, if somebody came or a note is waiting
  async scheduled(event, env) {
    if (!botReady(env)) return;
    const s = await summary(env, "yesterday");
    if (s.visits || s.waiting) await say(env, stats, s.text);
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders(origin) });
    if (url.pathname === "/ws") {
      if (!ALLOWED_ORIGINS.has(origin)) return new Response("forbidden", { status: 403 });
      const inner = new Request(request);
      inner.headers.set("X-Who", (await sha("room|" + network(ipOf(request)))).slice(0, 16));
      return env.CURSOR_ROOM.get(env.CURSOR_ROOM.idFromName("global")).fetch(inner);
    }
    if (url.pathname === "/guestbook") return handleGuestbook(request, env, origin, ctx);
    if (url.pathname === "/scores") return handleScores(request, env, origin);
    if (url.pathname === "/track") return handleTrack(request, env, origin, ctx);
    if (url.pathname === "/telegram") return handleTelegram(request, env, stats, { readText, notes: notes(env), report: async (p) => (await summary(env, p)).text, link: (name) => makeLink(env, name) });
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) return handleAdmin(request, env, url);
    if (url.pathname === "/stats") return new Response(null, { status: 302, headers: { Location: "/admin" } });
    return new Response("not found", { status: 404, headers: corsHeaders(origin) });
  },
};
