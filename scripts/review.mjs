#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { HOME, PORT, canon, idOf, load, register, registry } from './store.mjs';
import { VERSION } from './version.mjs';

const URL_ = `http://localhost:${PORT}`;
const USAGE = `review.mjs — review a video with drawn marks and notes

  open <video> [--edl edl.json] [--script script.md] [--map map.json] [--from <previous version>]
  notes <video> [--all|--drafts]  print the pending notes
  resolve <video> <n> "what changed"
  ask <video> <n> "question"
  check                          check that Node 18+, ffmpeg and ffprobe are installed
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
    { what: `Node 18 or newer (you have ${process.versions.node})`, ok: major >= 18, fix: 'Install Node LTS from https://nodejs.org (or brew install node)' },
    { what: 'ffprobe (reads the video)', ok: has('ffprobe'), fix: `Comes with ffmpeg. ${FFMPEG}` },
    { what: 'ffmpeg (cards, and videos the browser cannot play)', ok: has('ffmpeg'), fix: FFMPEG },
  ];
}
function ready() {
  const miss = needs().filter((x) => !x.ok);
  if (miss.length) throw new Error(`video-review needs something installed first:\n${miss.map((x) => `- ${x.what}\n  ${x.fix}`).join('\n')}\nInstall it, then run the command again.`);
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
  if (h && h.app !== 'video-review') throw new Error(`Port ${PORT} is used by another program. Try VIDEO_REVIEW_PORT=4796.`);
  if (h) { await post('/stop'); await sleep(300); }
  mkdirSync(HOME, { recursive: true });
  const log = openSync(join(HOME, 'server.log'), 'a');
  spawn(process.execPath, [new URL('server.mjs', import.meta.url).pathname], { detached: true, stdio: ['ignore', log, log] }).unref();
  for (let i = 0; i < 40; i++) { await sleep(100); if ((await health())?.version === VERSION) return; }
  throw new Error(`The server did not start. See ${join(HOME, 'server.log')}`);
}
function known(v) {
  if (!v) throw new Error('Missing the video.\n\n' + USAGE);
  const id = idOf(canon(v));
  if (!load(id)) throw new Error('That video is not in review. First: review.mjs open <video>');
  return id;
}
const print = async (id, q) => console.log(await (await fetch(`${URL_}/api/${id}/markdown?${q}`)).text());

const commands = {
  async open() {
    if (!pos[0]) throw new Error('Missing the video.\n\n' + USAGE);
    ready();
    const { r, isNew, rerendered } = register(pos[0], opt);
    await up();
    console.log(`${URL_}/v/${r.id}`);
    const count = (s) => r.notes.filter((n) => s.includes(n.status)).length;
    console.log(r.map?.scenes?.length ? `Map: ${r.map.scenes.length} scenes, ${r.map.lines.length} sentences${r.map.files.script ? `, script ${r.map.files.script}` : ''}` : 'No scene map (notes carry time, frame and screenshot). You can pass --edl or --map.');
    for (const w of r.map?.warnings ?? []) console.log(`WARNING: ${w}`);
    if (rerendered) console.log('The file changed since the last review: notes were moved to match.');
    if (!isNew || opt.from) console.log(`Notes: ${count(['draft'])} not copied yet, ${count(['sent', 'read'])} pending, ${count(['done'])} done`);
  },
  async wait() { console.log('There is no waiting any more: the user copies the notes from the player and pastes them into the chat when ready. End your turn and do not start any change until they paste them.'); },
  async notes() { const id = known(pos[0]); await up(); await print(id, opt.all ? 'all=1' : opt.drafts ? 'drafts=1' : 'take=1'); },
  async resolve() { const id = known(pos[0]); await up(); await post(`/api/${id}/resolve`, { n: pos[1], text: pos[2] }); console.log(`#${pos[1]} done`); },
  async ask() { const id = known(pos[0]); await up(); await post(`/api/${id}/ask`, { n: pos[1], text: pos[2] }); console.log(`#${pos[1]} question sent`); },
  async check() {
    const all = needs(); for (const x of all) console.log(`${x.ok ? 'OK     ' : 'MISSING'}  ${x.what}${x.ok ? '' : `\n         ${x.fix}`}`);
    const h = await health(); console.log(h && h.app !== 'video-review' ? `MISSING  free port ${PORT} (another program uses it: set VIDEO_REVIEW_PORT=4796)` : `OK       port ${PORT}`);
    if (all.some((x) => !x.ok)) process.exit(1);
  },
  async list() { for (const [id, v] of Object.entries(registry())) { const r = load(id); if (r) console.log(`${URL_}/v/${id}  ${r.notes.filter((n) => ['draft', 'sent', 'read', 'question'].includes(n.status)).length} open  ${v}`); } },
  async stop() { if ((await health())?.app === 'video-review') await post('/stop'); console.log('Stopped'); },
};
if (!commands[cmd]) { console.log(USAGE); process.exit(cmd ? 1 : 0); }
try { await commands[cmd](); } catch (e) { console.error(e.message); process.exit(1); }
