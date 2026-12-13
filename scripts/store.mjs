import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { at, buildMap, lineAt } from './maps.mjs';
import { elementsAt, readShape } from './mark.mjs';
import { cardName, ensureCard, legacyCard } from './card.mjs';

export const PORT = +(process.env.VIDEO_REVIEW_PORT ?? 4795);
export const HOME = process.env.VIDEO_REVIEW_HOME ?? join(homedir(), '.video-review');
const REG = join(HOME, 'registry.json');

const read = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
function write(p, v) {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p + '.tmp', JSON.stringify(v, null, 2));
  renameSync(p + '.tmp', p);
}

export const canon = (p) => realpathSync(resolve(p));
export const idOf = (video) => createHash('sha1').update(video).digest('hex').slice(0, 8);
export const dirOf = (video) => join(dirname(video), basename(video, extname(video)) + '.review');
export const registry = () => read(REG, {});
export const videoOf = (id) => registry()[id] ?? null;
export const load = (id) => { const v = videoOf(id); return v && read(join(dirOf(v), 'notes.json'), null); };
export const save = (r) => write(join(dirOf(r.video), 'notes.json'), r);

function probe(video) {
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt,width,height,r_frame_rate:format=duration', '-of', 'json', video], { encoding: 'utf8' });
  if (p.status !== 0) throw new Error(`ffprobe could not read the video: ${p.stderr || p.error?.message}`);
  const j = JSON.parse(p.stdout), s = j.streams?.[0];
  if (!s) throw new Error('The file has no video track.');
  const [a, b] = s.r_frame_rate.split('/').map(Number);
  return { width: s.width, height: s.height, fps: a / (b || 1), duration: +j.format.duration, codec: s.codec_name, pix: s.pix_fmt };
}

// Browsers only play some codecs; anything else gets an H.264 copy for watching.
function playable(video, info) {
  if ((info.codec === 'h264' && info.pix === 'yuv420p') || ['vp8', 'vp9', 'av1'].includes(info.codec)) return video;
  const out = join(dirOf(video), 'proxy.mp4');
  if (existsSync(out) && statSync(out).mtimeMs > statSync(video).mtimeMs) return out;
  mkdirSync(dirOf(video), { recursive: true });
  const p = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', video, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '20', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-movflags', '+faststart', out], { encoding: 'utf8' });
  if (p.status !== 0) throw new Error(`ffmpeg could not convert the video: ${p.stderr}`);
  return out;
}

export function register(videoArg, opts = {}) {
  const video = canon(videoArg);
  const id = idOf(video), st = statSync(video), stamp = `${st.size}-${Math.round(st.mtimeMs)}`;
  let r = read(join(dirOf(video), 'notes.json'), null);
  const isNew = !r;
  r ??= { id, video, createdAt: new Date().toISOString(), next: 1, notes: [] };
  const rerendered = r.stamp && r.stamp !== stamp;
  const oldMap = r.map;
  const prev = opts.from ? load(idOf(canon(opts.from)))?.opts : null; // a new version reads the same sources
  const srcOpts = { edl: opts.edl ?? r.opts?.edl ?? prev?.edl, script: opts.script ?? r.opts?.script ?? prev?.script, map: opts.map ?? r.opts?.map ?? prev?.map };
  const info = probe(video);
  // The map is a snapshot of the edit this file was rendered from, so only rebuild it for new files or new sources.
  const same = (f) => !f || !existsSync(f) || statSync(f).mtimeMs <= st.mtimeMs;
  const refresh = !r.map || rerendered || (r.map.kind === 'finance-studio' && r.map.v !== 2 && Object.values(r.map.files).every(same)) || opts.edl || opts.script || opts.map;
  Object.assign(r, { id, video, stamp, info, play: playable(video, info), opts: srcOpts, map: refresh ? buildMap(video, srcOpts) : r.map });
  if (rerendered) for (const n of r.notes) retime(n, oldMap, r);
  else if (refresh) for (const n of r.notes) locate(n, r);
  if (opts.from) carry(r, canon(opts.from));
  save(r);
  const reg = registry(); reg[id] = video; write(REG, reg);
  return { r, isNew, rerendered };
}

// Keep a note on the same sentence when the new render moved it.
function retime(n, oldMap, r) {
  const was = lineAt(oldMap?.lines, n.t);
  const now = was && r.map?.lines?.find((l) => l.id === was.id && l.text === was.text);
  if (now) n.t = now.start + Math.min(n.t - was.start, Math.max(0, now.end - now.start));
  n.t = Math.max(0, Math.min(n.t, r.info.duration - 0.05));
  locate(n, r);
}

function carry(r, oldVideo) {
  const old = load(idOf(oldVideo));
  if (!old) throw new Error(`No notes for ${oldVideo}`);
  if (old.id === r.id) return;
  for (const o of old.notes) {
    const key = `${old.id}#${o.n}`;
    if (o.status === 'ok' || r.notes.some((x) => x.origin === key)) continue;
    // Same number in every version: "note 7" is always note 7.
    const n = { ...structuredClone(o), origin: key, n: r.notes.some((x) => x.n === o.n) ? Math.max(r.next, old.next) : o.n };
    r.next = Math.max(r.next, old.next, n.n + 1);
    const bring = (f) => {
      if (!f || !existsSync(join(dirOf(oldVideo), f))) return f;
      mkdirSync(dirOf(r.video), { recursive: true });
      copyFileSync(join(dirOf(oldVideo), f), join(dirOf(r.video), `v-${old.id}-${f}`));
      return `v-${old.id}-${f}`;
    };
    const oldCard = join(dirOf(oldVideo), cardName(o));
    if (existsSync(oldCard)) { mkdirSync(dirOf(r.video), { recursive: true }); copyFileSync(oldCard, join(dirOf(r.video), cardName(n))); }
    n.shot = bring(n.shot); n.clean = bring(n.clean);
    for (const m of [n, ...(n.thread ?? [])]) if (m.images) m.images = m.images.map(bring);
    retime(n, old.map, r);
    r.notes.push(n);
  }
}

// Every picture file a note owns.
export const filesOf = (n) => [...new Set([cardName(n), legacyCard(n), n.shot, n.clean, ...[n, ...(n.thread ?? [])].flatMap((m) => m.images ?? [])].filter(Boolean))];

// Deletes notes for good: pictures too, and the same note in the older versions it came from.
export function drop(r, notes) {
  for (const n of notes) {
    r.notes = r.notes.filter((x) => x !== n);
    for (const f of filesOf(n)) rmSync(join(dirOf(r.video), basename(f)), { force: true });
    const [oid, num] = (n.origin ?? '').split('#');
    if (!num || oid === r.id) continue;
    const old = load(oid), o = old?.notes.find((x) => x.n === +num);
    if (!o) continue;
    drop(old, [o]);
    if (old.notes.length) { save(old); continue; }
    rmSync(dirOf(old.video), { recursive: true, force: true }); // nothing left there: stop keeping that version
    const reg = registry(); delete reg[oid]; write(REG, reg);
  }
}

export function locate(n, r) {
  n.frame = Math.floor(n.t * r.info.fps + 1e-3);
  const s = at(r.map?.scenes, n.t), l = lineAt(r.map?.lines, n.t);
  n.scene = s ? { ...s } : null;
  n.line = l ? { ...l } : null;
  // What the mark points at, read now: an older note keeps what it pointed at in its own version.
  if (n.origin) { n.marks ??= []; n.onScreen ??= []; } else { const els = elementsAt(s, n.t); n.marks = n.shapes.map((x) => readShape(x, els)); n.onScreen = els.map((e) => e.name); }
  return n;
}

export const clock = (t) => { const d = Math.round(t * 10); return `${Math.floor(d / 600)}:${String(Math.floor((d % 600) / 10)).padStart(2, '0')}.${d % 10}`; };

const STATUS = { ok: 'cleared', draft: 'not copied yet', sent: 'pending', read: 'pending', question: 'waiting for the user to answer', done: 'done' };

// “… it moves when ▲the prime rate moves.” with ▲ where the video was stopped.
function spoken(l, t) {
  if (!l) return null;
  if (t > l.end + 0.3) return `silence, just said “${l.text}”`;
  if (!l.words?.length) return `“${l.text}”`;
  const i = Math.max(0, l.words.findLastIndex((w) => w[1] <= t + 1e-3));
  return `“${l.words.map((w, k) => (k === i ? `▲${w[0]}` : w[0])).join(' ')}”`;
}
const brief = (x) => `${x.id}${x.src ? ` (script line ${x.src.line})` : ''}`;

export function markdown(r, notes) {
  const dir = dirOf(r.video), o = [], scenes = r.map?.scenes ?? [], script = r.map?.files?.script;
  o.push(`# ${notes.length} ${notes.length === 1 ? 'note' : 'notes'} · ${basename(r.video)}`, '', `Video: ${r.video} (${clock(r.info.duration)}, ${+r.info.fps.toFixed(3)} fps)`, `Images: ${dir}/`);
  if (script) o.push(`Script: ${script}`);
  if (r.map?.files?.edl) o.push(`Edit list: ${r.map.files.edl} (generated, do not edit by hand)`);
  for (const w of r.map?.warnings ?? []) o.push(`WARNING: ${w}`);
  if (!notes.length) { o.push('', 'No pending notes.'); return o.join('\n') + '\n'; }
  o.push('', 'Read each note\'s CARD with Read, one at a time and at full size, before editing. Top: the exact frame with the mark, and on the right the marked area enlarged (unless it covers almost the whole frame). Bottom: 1 s before, that frame (red border) and 1 s after.', 'The "Marked" and "Says" lines are approximate (▲ = the word where the video stopped). If they disagree with the card, the card wins.');
  for (const n of notes) {
    const i = scenes.findIndex((x) => x.id === n.scene?.id), sc = n.scene;
    o.push('', `## Note ${n.n} · ${clock(n.t)} (frame ${n.frame})${['sent', 'read'].includes(n.status) ? '' : ` · ${STATUS[n.status]}`}`, ...(n.text ? n.text.split('\n').map((l) => `> ${l}`) : [`> (no text: only ${n.images?.length ? 'an image' : 'the mark'})`]));
    for (const m of n.thread ?? []) o.push(`> ${m.who === 'user' ? 'User' : 'Claude'}: ${m.text.replace(/\n/g, ' ') || '(image only)'}`);
    for (const m of [n, ...(n.thread ?? [])]) for (const f of m.images ?? []) o.push(`Image the user pasted (look at it): ${f}`);
    const card = ensureCard(r, n, dir);
    if (card) o.push(`CARD: ${basename(card)}${n.origin ? ' (from the previous version, where the mark was made)' : ''}`);
    else if (n.shot) o.push(`Screenshot: ${n.shot}`);
    if (n.scope === 'video') o.push('Scope chosen: the WHOLE video');
    else if (n.scope === 'scene') o.push('Scope chosen: the whole scene');
    if (n.marks?.length) o.push(`Marked: ${n.marks.join(' + ')}`);
    if (n.marks?.length && n.onScreen?.length) { const rest = n.onScreen.filter((x) => !n.marks.some((m) => m.includes(x))); if (rest.length) o.push(`Also on screen, not marked: ${rest.join(', ')}`); }
    const say = spoken(n.line, n.t); if (say) o.push(`Says: ${say}`);
    if (!sc) continue;
    const into = n.t - sc.start, left = sc.end == null ? Infinity : sc.end - n.t, prev = scenes[i - 1], next = scenes[i + 1];
    o.push(`Shot: ${sc.id}${sc.type ? ` (${sc.type})` : ''}, from ${clock(sc.start)} to ${sc.end == null ? 'the end' : clock(sc.end)}; stopped ${into.toFixed(1)} s in${left < Infinity ? `, ${left.toFixed(1)} s before the cut` : ''}`);
    if (i >= 0 && left < 0.5 && next) o.push(`CAREFUL: right at the cut; the next shot is ${brief(next)}. Check the card to see which one the note means.`);
    else if (i > 0 && into < 0.35) o.push(`CAREFUL: the shot just started; the previous shot is ${brief(prev)}. Check the card to see which one the note means.`);
    if (sc.src) { o.push(`Drawn by these script lines (from line ${sc.src.line}):`, ...sc.src.text.map((l) => `    ${l}`)); }
    else if (sc.ref) o.push(`Source: ${sc.ref}`);
    if (n.line?.ref) o.push(`Voice line: ${n.line.ref.split(':').at(-1)}`);
  }
  return o.join('\n') + '\n';
}
