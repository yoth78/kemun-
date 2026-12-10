#!/usr/bin/env node
/**
 * Kemun Addis — web server, admin API and visitor analytics.
 * Zero dependencies: run with `node server.js` (Node 18+).
 *
 * Environment:
 *   PORT                  port to listen on (default 3000)
 *   KEMUN_ADMIN_PASSWORD  initial admin password (used only when no password is stored yet)
 *   KEMUN_DATA_DIR        where menu, visits and admin credentials are stored (default ./data)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.KEMUN_DATA_DIR || path.join(ROOT, 'data'));
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const FILES = {
  menu: path.join(DATA_DIR, 'menu.json'),
  visits: path.join(DATA_DIR, 'visits.json'),
  admin: path.join(DATA_DIR, 'admin.json')
};

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_JSON_BYTES = 512 * 1024;
const CATEGORIES = ['breakfast', 'lunch', 'fasting', 'drinks', 'extras'];
const MEAL_IDS = ['breakfast', 'lunch', 'dinner'];

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------
function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJSON(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

/** Load the default menu out of menu-data.js so the site and server share one source. */
function loadDefaults() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'menu-data.js'), 'utf8'), sandbox);
  return {
    items: sandbox.window.KEMUN_DEFAULT_MENU || [],
    meals: sandbox.window.KEMUN_MEAL_CLASSIFICATIONS || []
  };
}
const DEFAULTS = loadDefaults();

function defaultMealImages() {
  const out = {};
  for (const m of DEFAULTS.meals) out[m.id] = m.image;
  return out;
}

let menu = readJSON(FILES.menu, null);
if (!menu || !Array.isArray(menu.items)) {
  menu = { items: JSON.parse(JSON.stringify(DEFAULTS.items)), mealImages: defaultMealImages(), updatedAt: null };
}
function saveMenu() {
  menu.updatedAt = new Date().toISOString();
  writeJSON(FILES.menu, menu);
}

let visits = readJSON(FILES.visits, null) || { days: {}, months: {}, years: {}, total: { visits: 0 } };
let visitsDirty = false;
setInterval(() => {
  if (visitsDirty) {
    visitsDirty = false;
    writeJSON(FILES.visits, visits);
  }
}, 5000).unref();
process.on('SIGINT', () => { if (visitsDirty) writeJSON(FILES.visits, visits); process.exit(0); });
process.on('SIGTERM', () => { if (visitsDirty) writeJSON(FILES.visits, visits); process.exit(0); });

// ---------------------------------------------------------------------------
// Admin credentials & sessions
// ---------------------------------------------------------------------------
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, stored) {
  const { hash } = hashPassword(password, stored.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(stored.hash, 'hex'));
}

let admin = readJSON(FILES.admin, null);
if (!admin) {
  const initial = process.env.KEMUN_ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  admin = hashPassword(initial);
  writeJSON(FILES.admin, admin);
  if (!process.env.KEMUN_ADMIN_PASSWORD) {
    console.log('\n  No admin password was set, so one was generated for you:');
    console.log(`    ${initial}`);
    console.log('  Sign in at /admin and change it under Settings.\n');
  }
}

const sessions = new Map(); // token -> expiresAt
const loginAttempts = new Map(); // ip -> { count, resetAt }

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isAuthed(req) {
  const token = parseCookies(req).kemun_admin;
  if (!token) return false;
  const exp = sessions.get(token);
  if (!exp || exp < Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function clientIp(req) {
  return req.socket.remoteAddress || 'unknown';
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...headers
  });
  res.end(body);
}

function sendJSON(res, status, data, headers = {}) {
  send(res, status, JSON.stringify(data), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJSONBody(req) {
  const buf = await readBody(req, MAX_JSON_BYTES);
  try {
    return JSON.parse(buf.toString('utf8') || '{}');
  } catch (_) {
    throw Object.assign(new Error('Invalid JSON'), { status: 400 });
  }
}

const PUBLIC_FILES = /^\/(index\.html|admin\.html|app\.js|admin\.js|menu-data\.js|styles\.css|admin\.css)$/;
const PUBLIC_DIRS = /^\/(assets|uploads)\/[A-Za-z0-9._-]+$/;

function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  // The admin page lives at /admin (not linked from the public site). Old links to /admin.html go there too.
  if (pathname === '/admin/' || pathname === '/admin.html') {
    return send(res, 301, '', { Location: '/admin' });
  }
  if (pathname === '/admin') pathname = '/admin.html';
  if (!PUBLIC_FILES.test(pathname) && !PUBLIC_DIRS.test(pathname)) {
    return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  }
  const file = path.join(ROOT, pathname);
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': pathname.startsWith('/uploads/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ...(pathname === '/admin.html' ? { 'X-Frame-Options': 'DENY' } : {})
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
function str(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max);
}

function isImagePath(v) {
  return typeof v === 'string' && (/^assets\/[A-Za-z0-9._-]+$/.test(v) || /^uploads\/[A-Za-z0-9._-]+$/.test(v));
}

function sanitizeItem(input, existing = {}) {
  const item = { ...existing };
  if ('name' in input) item.name = str(input.name, 120);
  if ('amharic' in input) item.amharic = str(input.amharic, 120);
  if ('description' in input) item.description = str(input.description, 600);
  if ('subSection' in input) item.subSection = str(input.subSection, 80) || 'Daily Specials';
  if ('category' in input) {
    if (!CATEGORIES.includes(input.category)) throw Object.assign(new Error('Unknown category'), { status: 400 });
    item.category = input.category;
  }
  if ('price' in input) {
    const p = Number(input.price);
    if (!Number.isFinite(p) || p < 0 || p > 1e7) throw Object.assign(new Error('Price must be a positive number'), { status: 400 });
    if (existing.price !== undefined && existing.price !== p) item.priceUpdated = true;
    item.price = Math.round(p * 100) / 100;
  }
  if ('spice' in input) item.spice = Math.min(5, Math.max(1, Math.round(Number(input.spice) || 1)));
  if ('available' in input) item.available = Boolean(input.available);
  if ('priceUpdated' in input) item.priceUpdated = Boolean(input.priceUpdated);
  if ('tags' in input) {
    item.tags = (Array.isArray(input.tags) ? input.tags : [])
      .map((t) => str(t, 30).toLowerCase())
      .filter(Boolean)
      .slice(0, 10);
  }
  if ('image' in input) {
    if (input.image === null || input.image === '') delete item.image;
    else if (isImagePath(input.image)) item.image = input.image;
    else throw Object.assign(new Error('Invalid image'), { status: 400 });
  }
  if (!item.name) throw Object.assign(new Error('Name is required'), { status: 400 });
  if (!item.category) throw Object.assign(new Error('Category is required'), { status: 400 });
  if (item.price === undefined) throw Object.assign(new Error('Price is required'), { status: 400 });
  item.subSection = item.subSection || 'Daily Specials';
  item.spice = item.spice || 1;
  item.available = item.available !== false;
  item.tags = item.tags || [];
  item.pairings = Array.isArray(item.pairings) ? item.pairings : [];
  item.description = item.description || 'Prepared fresh in the Kemun Addis kitchen.';
  return item;
}

function detectImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|curl|wget|python|monitor/i;

function bucket(map, key) {
  if (!map[key]) map[key] = { visits: 0, visitors: [] };
  return map[key];
}

function recordVisit(req, body) {
  if (BOT_UA.test(req.headers['user-agent'] || '')) return;
  const vid = str(body.visitorId, 64);
  if (!/^[A-Za-z0-9-]{8,64}$/.test(vid)) return;
  // Store a salted hash, never the raw browser id.
  const h = crypto.createHash('sha256').update(`kemun:${vid}`).digest('base64url').slice(0, 16);
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  const year = day.slice(0, 4);

  visits.total.visits += 1;
  for (const [map, key] of [[visits.days, day], [visits.months, month], [visits.years, year]]) {
    const b = bucket(map, key);
    b.visits += 1;
    if (!b.visitors.includes(h)) b.visitors.push(h);
  }
  // Keep day-level detail for ~13 months only.
  const cutoff = new Date(now.getTime() - 400 * 86400000).toISOString().slice(0, 10);
  for (const d of Object.keys(visits.days)) if (d < cutoff) delete visits.days[d];
  visitsDirty = true;
}

function summarize(map) {
  const out = {};
  for (const [k, v] of Object.entries(map)) out[k] = { visits: v.visits, unique: v.visitors.length };
  return out;
}

function statsPayload() {
  const allVisitors = new Set();
  for (const y of Object.values(visits.years)) for (const v of y.visitors) allVisitors.add(v);
  return {
    now: new Date().toISOString(),
    total: { visits: visits.total.visits, unique: allVisitors.size },
    years: summarize(visits.years),
    months: summarize(visits.months),
    days: summarize(visits.days)
  };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
function publicMenu() {
  return { items: menu.items, mealImages: menu.mealImages, updatedAt: menu.updatedAt };
}

async function handleApi(req, res, pathname) {
  const method = req.method;

  // ---- Public ----
  if (pathname === '/api/menu' && method === 'GET') return sendJSON(res, 200, publicMenu());

  if (pathname === '/api/visit' && method === 'POST') {
    recordVisit(req, await readJSONBody(req));
    return send(res, 204, '');
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    const ip = clientIp(req);
    const now = Date.now();
    const att = loginAttempts.get(ip);
    if (att && att.resetAt > now && att.count >= 8) {
      return sendJSON(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
    }
    const { password } = await readJSONBody(req);
    if (!password || !verifyPassword(password, admin)) {
      const next = att && att.resetAt > now ? att : { count: 0, resetAt: now + 10 * 60 * 1000 };
      next.count += 1;
      loginAttempts.set(ip, next);
      return sendJSON(res, 401, { error: 'Incorrect password' });
    }
    loginAttempts.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, now + SESSION_TTL_MS);
    const secure = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted ? '; Secure' : '';
    return sendJSON(res, 200, { ok: true }, {
      'Set-Cookie': `kemun_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`
    });
  }

  if (pathname === '/api/admin/me' && method === 'GET') return sendJSON(res, 200, { authenticated: isAuthed(req) });

  // ---- Everything below requires an admin session ----
  if (!pathname.startsWith('/api/admin/')) return sendJSON(res, 404, { error: 'Not found' });
  if (!isAuthed(req)) return sendJSON(res, 401, { error: 'Please sign in' });
  // CSRF guard: browsers cannot send this header cross-site without a CORS preflight we never approve.
  if (method !== 'GET' && req.headers['x-kemun-admin'] !== '1') return sendJSON(res, 403, { error: 'Forbidden' });

  if (pathname === '/api/admin/logout' && method === 'POST') {
    sessions.delete(parseCookies(req).kemun_admin);
    return sendJSON(res, 200, { ok: true }, { 'Set-Cookie': 'kemun_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
  }

  if (pathname === '/api/admin/stats' && method === 'GET') return sendJSON(res, 200, statsPayload());

  if (pathname === '/api/admin/items' && method === 'POST') {
    const item = sanitizeItem(await readJSONBody(req));
    item.id = `custom-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    menu.items.unshift(item);
    saveMenu();
    return sendJSON(res, 201, item);
  }

  const itemMatch = pathname.match(/^\/api\/admin\/items\/([A-Za-z0-9_-]+)$/);
  if (itemMatch) {
    const idx = menu.items.findIndex((i) => i.id === itemMatch[1]);
    if (idx === -1) return sendJSON(res, 404, { error: 'Item not found' });
    if (method === 'PATCH') {
      menu.items[idx] = sanitizeItem(await readJSONBody(req), menu.items[idx]);
      saveMenu();
      return sendJSON(res, 200, menu.items[idx]);
    }
    if (method === 'DELETE') {
      const [removed] = menu.items.splice(idx, 1);
      for (const i of menu.items) i.pairings = (i.pairings || []).filter((p) => p !== removed.id);
      saveMenu();
      return sendJSON(res, 200, { ok: true });
    }
  }

  if (pathname === '/api/admin/meal-images' && method === 'PUT') {
    const body = await readJSONBody(req);
    for (const id of MEAL_IDS) {
      if (!(id in body)) continue;
      if (!isImagePath(body[id])) return sendJSON(res, 400, { error: 'Invalid image' });
      menu.mealImages[id] = body[id];
    }
    saveMenu();
    return sendJSON(res, 200, menu.mealImages);
  }

  if (pathname === '/api/admin/upload' && method === 'POST') {
    const buf = await readBody(req, MAX_UPLOAD_BYTES);
    const ext = detectImage(buf);
    if (!ext) return sendJSON(res, 400, { error: 'Please upload a JPG, PNG or WebP image' });
    const name = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    return sendJSON(res, 201, { path: `uploads/${name}` });
  }

  if (pathname === '/api/admin/reset-menu' && method === 'POST') {
    menu = { items: JSON.parse(JSON.stringify(DEFAULTS.items)), mealImages: defaultMealImages(), updatedAt: null };
    saveMenu();
    return sendJSON(res, 200, publicMenu());
  }

  if (pathname === '/api/admin/password' && method === 'POST') {
    const { current, next } = await readJSONBody(req);
    if (!current || !verifyPassword(current, admin)) return sendJSON(res, 400, { error: 'Current password is incorrect' });
    if (typeof next !== 'string' || next.length < 8) return sendJSON(res, 400, { error: 'New password must be at least 8 characters' });
    admin = hashPassword(next);
    writeJSON(FILES.admin, admin);
    const keep = parseCookies(req).kemun_admin;
    for (const t of sessions.keys()) if (t !== keep) sessions.delete(t); // sign out other devices
    return sendJSON(res, 200, { ok: true });
  }

  return sendJSON(res, 404, { error: 'Not found' });
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (_) {
    return send(res, 400, 'Bad request');
  }
  try {
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, pathname);
  } catch (err) {
    if (!res.headersSent) sendJSON(res, err.status || 500, { error: err.status ? err.message : 'Server error' });
    if (!err.status) console.error(err);
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Kemun Addis running at http://localhost:${PORT}`);
    console.log(`Admin dashboard:      http://localhost:${PORT}/admin`);
  });
}

module.exports = server;
