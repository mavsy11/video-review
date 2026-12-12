import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, rmSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT, dirOf, drop, load, locate, markdown, registry, save } from './store.mjs';
import { startCard } from './card.mjs';
import { VERSION } from './version.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/webm', '.png': 'image/png' };
const streams = new Map(); // id → Set<res>

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};
const ping = (id) => { for (const s of streams.get(id) ?? []) s.write('data: x\n\n'); };
const commit = (r) => { save(r); ping(r.id); };
const body = (req) => new Promise((ok, no) => {
  let n = 0; const c = [];
  req.on('data', (d) => { if ((n += d.length) > 40e6) { no(new Error('demasiado grande')); req.destroy(); } else c.push(d); });
  req.on('end', () => { try { ok(c.length ? JSON.parse(Buffer.concat(c)) : {}); } catch (e) { no(e); } });
  req.on('error', no);
});

function media(req, res, file) {
  const { size } = statSync(file);
  const h = { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let a = 0, z = size - 1;
  if (m && (m[1] || m[2])) {
    if (m[1]) { a = +m[1]; if (m[2]) z = Math.min(+m[2], z); } else a = Math.max(0, size - +m[2]);
    if (a > z) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
    h['content-range'] = `bytes ${a}-${z}/${size}`;
  }
  h['content-length'] = z - a + 1;
  res.writeHead(m ? 206 : 200, h);
  const s = createReadStream(file, { start: a, end: z });
  res.on('close', () => s.destroy());
  s.on('error', () => res.destroy());
  s.pipe(res);
}

const TOOLS = new Set(['pen', 'circle', 'rect', 'arrow']);
const cleanShapes = (list) => (Array.isArray(list) ? list : []).slice(0, 60).filter((s) => TOOLS.has(s?.tool) && Array.isArray(s.pts) && s.pts.length > 1)
  .map((s) => ({ tool: s.tool, color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#ff3b30', pts: s.pts.slice(0, 3000).map((p) => [+(+p[0]).toFixed(4), +(+p[1]).toFixed(4)]) }));
const png = (d) => (typeof d === 'string' && d.startsWith('data:image/png;base64,') ? Buffer.from(d.slice(22), 'base64') : null);

function shots(r, n, b) {
  const dir = dirOf(r.video);
  mkdirSync(dir, { recursive: true });
  const clean = png(b.clean), shot = png(b.shot), base = `nota-${String(n.n).padStart(2, '0')}`;
  if (clean) writeFileSync(join(dir, (n.clean = `${base}-limpia.png`)), clean);
  if (shot) writeFileSync(join(dir, (n.shot = `${base}.png`)), shot); else if (clean) n.shot = n.clean;
}

const pictures = (n, list) => (Array.isArray(list) ? list : []).slice(0, 8).map(png).filter(Boolean).map((b, i) => {
  const f = `nota-${String(n.n).padStart(2, '0')}-img-${Date.now().toString(36)}${i}.png`;
  return { f, b };
});
function attach(r, n, to, list) {
  const pics = pictures(n, list);
  if (!pics.length) return;
  mkdirSync(dirOf(r.video), { recursive: true });
  for (const { f, b } of pics) writeFileSync(join(dirOf(r.video), f), b);
  to.images = [...(to.images ?? []), ...pics.map((p) => p.f)];
}

// "Limpiar" gives a few seconds to undo, then everything is deleted for good.
const UNDO = 15000;
function purge(id) {
  const r = load(id), gone = r?.notes.filter((n) => n.status === 'ok' && Date.now() - (n.clearedAt ?? 0) >= UNDO) ?? [];
  if (gone.length) { drop(r, gone); commit(r); }
}

const routes = {
  'POST notes': (r, b) => {
    const n = { n: r.next++, t: Math.max(0, Math.min(+b.t || 0, r.info.duration)), scope: ['scene', 'video'].includes(b.scope) ? b.scope : 'moment', text: String(b.text ?? '').trim().slice(0, 5000), shapes: cleanShapes(b.shapes), status: 'draft', thread: [], createdAt: new Date().toISOString() };
    shots(r, n, b); attach(r, n, n, b.images); locate(n, r); r.notes.push(n); startCard(r, n, dirOf(r.video)); return n;
  },
  'PATCH note': (r, b, n) => {
    if (typeof b.text === 'string') n.text = b.text.trim().slice(0, 5000);
    if (Array.isArray(b.keep)) {
      for (const f of n.images ?? []) if (!b.keep.includes(f)) rmSync(join(dirOf(r.video), basename(f)), { force: true });
      n.images = (n.images ?? []).filter((f) => b.keep.includes(f));
    }
    if (typeof b.reply === 'string' && (b.reply.trim() || b.images?.length)) {
      const m = { who: 'user', text: b.reply.trim().slice(0, 5000) };
      attach(r, n, m, b.images); n.thread.push(m); n.status = 'draft';
    } else attach(r, n, n, b.images);
    if (typeof b.text === 'string' && n.status !== 'question') n.status = 'draft';
    return n;
  },
  'DELETE note': (r, b, n) => {
    drop(r, [n]);
    return { ok: true };
  },
  'POST clear': (r, b) => { setTimeout(purge, UNDO + 200, r.id); return move(r, b, 'done', 'ok'); },
  'POST restore': (r, b) => move(r, b, 'ok', 'done'),
  'POST send': (r) => {
    const d = r.notes.filter((n) => n.status === 'draft');
    for (const n of d) n.status = 'sent';
    return { sent: d.length };
  },
  'POST resolve': (r, b) => agent(r, b, 'done'),
  'POST ask': (r, b) => agent(r, b, 'question'),
};
function move(r, b, from, to) {
  const hit = r.notes.filter((n) => n.status === from && Array.isArray(b.notes) && b.notes.includes(n.n));
  for (const n of hit) { n.status = to; if (to === 'ok') n.clearedAt = Date.now(); else delete n.clearedAt; }
  return { notes: hit.map((n) => n.n) };
}
function agent(r, b, status) {
  const n = r.notes.find((x) => x.n === +b.n);
  if (!n) throw new Error(`No existe la nota #${b.n}`);
  n.status = status;
  if (b.text) n.thread.push({ who: 'claude', text: String(b.text) });
  return n;
}

const page = () => readFileSync(join(here, 'ui.html'), 'utf8');

createServer(async (req, res) => {
  try {
    const host = req.headers.host ?? '';
    // Only this machine's own pages may talk to us (blocks other sites and DNS rebinding).
    if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(host)) return send(res, 403, { error: 'host' });
    if (req.headers.origin && req.headers.origin !== `http://${host}`) return send(res, 403, { error: 'origin' });
    if (req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate') return send(res, 403, { error: 'site' });
    const url = new URL(req.url, `http://${host}`), p = url.pathname.split('/').filter(Boolean);
    if (req.method !== 'GET' && !(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, { error: 'json' });

    if (!p.length) {
      const items = Object.entries(registry()).filter(([, v]) => existsSync(v)).map(([id, v]) => `<li><a href="/v/${id}">${basename(v).replace(/[<&]/g, '')}</a><small>${dirname(v).replace(/[<&]/g, '')}</small></li>`).join('');
      return send(res, 200, `<!doctype html><meta charset=utf-8><title>Videos</title><style>body{font:15px system-ui;background:#141416;color:#eee;padding:40px}a{color:#fff}small{display:block;color:#888;margin:2px 0 16px}ul{list-style:none;padding:0}</style><h1>Videos en revisión</h1><ul>${items || 'Todavía no hay ninguno.'}</ul>`, 'text/html');
    }
    if (p[0] === 'health') return send(res, 200, { app: 'video-review', version: VERSION, pid: process.pid });
    if (p[0] === 'stop' && req.method === 'POST') { send(res, 200, { ok: true }); return setTimeout(() => process.exit(0), 50); }

    const id = p[1], r = id && load(id);
    if (!r) return send(res, 404, { error: 'No encuentro ese video.' });
    if (p[0] === 'v') return send(res, 200, page(), 'text/html');
    if (p[0] === 'media') return existsSync(r.play) ? media(req, res, r.play) : send(res, 404, { error: 'El archivo de video ya no está.' });
    if (p[0] === 'shot') { const f = join(dirOf(r.video), basename(decodeURIComponent(p[2] ?? ''))); return f.endsWith('.png') && existsSync(f) ? media(req, res, f) : send(res, 404, {}); }
    if (p[0] === 'events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write(': hola\n\n');
      const set = streams.get(id) ?? streams.set(id, new Set()).get(id);
      set.add(res);
      const beat = setInterval(() => res.write(': \n\n'), 20000);
      return req.on('close', () => { clearInterval(beat); set.delete(res); });
    }
    if (p[0] !== 'api') return send(res, 404, {});
    const [, , what, num] = p;
    if (req.method === 'GET' && !what) return send(res, 200, { ...r, name: basename(r.video), notes: r.notes.filter((n) => n.status !== 'ok') });
    if (req.method === 'GET' && what === 'poll') return send(res, 200, { ready: false }); // sessions still on the old `wait`: notes only reach Claude when the user pastes them
    if (req.method === 'GET' && what === 'markdown') {
      const want = url.searchParams.get('all') ? r.notes.filter((n) => n.status !== 'ok') : r.notes.filter((n) => ['sent', 'read', ...(url.searchParams.get('drafts') ? ['draft'] : [])].includes(n.status));
      const md = markdown(r, [...want].sort((a, b) => a.t - b.t));
      if (url.searchParams.get('take')) { for (const n of want) if (n.status !== 'ok' && n.status !== 'done' && n.status !== 'question') n.status = 'read'; commit(r); }
      return send(res, 200, md, 'text/markdown');
    }
    const b = await body(req);
    const fresh = load(id), note = num && fresh.notes.find((n) => n.n === +num); // re-read after the await: no lost writes
    const fn = routes[`${req.method} ${num ? 'note' : what}`];
    if (!fn || (num && !note)) return send(res, 404, { error: 'No existe.' });
    const out = fn(fresh, b, note);
    commit(fresh);
    return send(res, 200, out);
  } catch (e) { if (!res.headersSent) send(res, 400, { error: e.message }); }
}).listen(PORT, '127.0.0.1');
for (const id of Object.keys(registry())) purge(id); // whatever a restart left half-cleared
