#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { HOME, PORT, canon, idOf, load, register, registry } from './store.mjs';
import { VERSION } from './version.mjs';

const URL_ = `http://localhost:${PORT}`;
const USAGE = `review.mjs — revisar un video con marcas y notas

  open <video> [--edl edl.json] [--script guion.md] [--map mapa.json] [--from <versión anterior>]
  notes <video> [--all|--drafts]  imprime las notas pendientes
  resolve <video> <n> "qué cambió"
  ask <video> <n> "pregunta"
  check                          revisa que estén Node 18+, ffmpeg y ffprobe
  list | stop`;

const [cmd, ...rest] = process.argv.slice(2);
const pos = [], opt = {};
for (let i = 0; i < rest.length; i++) {
  if (!rest[i].startsWith('--')) pos.push(rest[i]);
  else if (['--all', '--drafts'].includes(rest[i])) opt[rest[i].slice(2)] = true;
  else opt[rest[i].slice(2)] = rest[++i];
}
// What the machine needs. `open` refuses to start without it, so the agent can tell the user exactly what to install.
const FFMPEG = 'macOS: brew install ffmpeg · Ubuntu/Debian: sudo apt install ffmpeg · Windows: winget install Gyan.FFmpeg';
function needs() {
  const has = (bin) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0, major = +process.versions.node.split('.')[0];
  return [
    { what: `Node 18 o más nuevo (tenés ${process.versions.node})`, ok: major >= 18, fix: 'Instalá Node LTS desde https://nodejs.org (o brew install node)' },
    { what: 'ffprobe (lee el video)', ok: has('ffprobe'), fix: `Viene con ffmpeg. ${FFMPEG}` },
    { what: 'ffmpeg (capturas y videos que el navegador no reproduce)', ok: has('ffmpeg'), fix: FFMPEG },
  ];
}
function ready() {
  const miss = needs().filter((x) => !x.ok);
  if (miss.length) throw new Error(`Falta instalar algo para usar video-review:\n${miss.map((x) => `- ${x.what}\n  ${x.fix}`).join('\n')}\nDespués de instalarlo, volvé a correr el comando.`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const health = async () => { try { return await (await fetch(`${URL_}/health`, { signal: AbortSignal.timeout(1500) })).json(); } catch { return null; } };
const post = async (path, data = {}) => {
  const r = await fetch(URL_ + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error); return j;
};
async function up() {
  const h = await health();
  if (h?.version === VERSION) return;
  if (h && h.app !== 'video-review') throw new Error(`El puerto ${PORT} lo usa otro programa. Probá con VIDEO_REVIEW_PORT=4796.`);
  if (h) { await post('/stop'); await sleep(300); }
  mkdirSync(HOME, { recursive: true });
  const log = openSync(join(HOME, 'server.log'), 'a');
  spawn(process.execPath, [new URL('server.mjs', import.meta.url).pathname], { detached: true, stdio: ['ignore', log, log] }).unref();
  for (let i = 0; i < 40; i++) { await sleep(100); if ((await health())?.version === VERSION) return; }
  throw new Error(`El servidor no arrancó. Ver ${join(HOME, 'server.log')}`);
}
function known(v) {
  if (!v) throw new Error('Falta el video.\n\n' + USAGE);
  const id = idOf(canon(v));
  if (!load(id)) throw new Error('Ese video no está en revisión. Primero: review.mjs open <video>');
  return id;
}
const print = async (id, q) => console.log(await (await fetch(`${URL_}/api/${id}/markdown?${q}`)).text());

const commands = {
  async open() {
    if (!pos[0]) throw new Error('Falta el video.\n\n' + USAGE);
    ready();
    const { r, isNew, rerendered } = register(pos[0], opt);
    await up();
    console.log(`${URL_}/v/${r.id}`);
    const count = (s) => r.notes.filter((n) => s.includes(n.status)).length;
    console.log(r.map?.scenes?.length ? `Mapa: ${r.map.scenes.length} escenas, ${r.map.lines.length} frases${r.map.files.script ? `, guion ${r.map.files.script}` : ''}` : 'Sin mapa de escenas (las notas llevan tiempo, cuadro y captura). Se puede pasar --edl o --map.');
    for (const w of r.map?.warnings ?? []) console.log(`AVISO: ${w}`);
    if (rerendered) console.log('El archivo cambió desde la última revisión: reubiqué las notas.');
    if (!isNew || opt.from) console.log(`Notas: ${count(['draft'])} sin copiar, ${count(['sent', 'read'])} pendientes, ${count(['done'])} hechas`);
  },
  async wait() { console.log('Ya no se espera: el usuario copia sus notas del reproductor y las pega en el chat cuando quiere. Terminá el turno y no empieces ningún cambio hasta que las pegue.'); },
  async notes() { const id = known(pos[0]); await up(); await print(id, opt.all ? 'all=1' : opt.drafts ? 'drafts=1' : 'take=1'); },
  async resolve() { const id = known(pos[0]); await up(); await post(`/api/${id}/resolve`, { n: pos[1], text: pos[2] }); console.log(`#${pos[1]} hecha`); },
  async ask() { const id = known(pos[0]); await up(); await post(`/api/${id}/ask`, { n: pos[1], text: pos[2] }); console.log(`#${pos[1]} pregunta enviada`); },
  async check() {
    const all = needs(); for (const x of all) console.log(`${x.ok ? 'OK   ' : 'FALTA'}  ${x.what}${x.ok ? '' : `\n       ${x.fix}`}`);
    const h = await health(); console.log(h && h.app !== 'video-review' ? `FALTA  el puerto ${PORT} libre (lo usa otro programa: usá VIDEO_REVIEW_PORT=4796)` : `OK     puerto ${PORT}`);
    if (all.some((x) => !x.ok)) process.exit(1);
  },
  async list() { for (const [id, v] of Object.entries(registry())) { const r = load(id); if (r) console.log(`${URL_}/v/${id}  ${r.notes.filter((n) => ['draft', 'sent', 'read', 'question'].includes(n.status)).length} abiertas  ${v}`); } },
  async stop() { if ((await health())?.app === 'video-review') await post('/stop'); console.log('Detenido'); },
};
if (!commands[cmd]) { console.log(USAGE); process.exit(cmd ? 1 : 0); }
try { await commands[cmd](); } catch (e) { console.error(e.message); process.exit(1); }
