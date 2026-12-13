// Turns a second of the video into the source that draws it.
// A map is {kind, canvas:[w,h], scenes:[{id,type,start,end,ref,props}], lines:[{id,text,start,end,ref,vis}], files:{}, warnings:[]}
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const dirs = (p) => (existsSync(p) ? readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);

export const at = (list, t) => list?.findLast((x) => x.start <= t + 1e-3 && t < (x.end ?? Infinity)) ?? null;
// Between two sentences there is silence: the note belongs to the one just said.
export const lineAt = (list, t) => list?.findLast((x) => x.start <= t + 1e-3) ?? null;

function autodetectEdl(video) {
  for (let d = dirname(video); d !== dirname(d); d = dirname(d)) {
    const eps = join(d, 'public', 'episodes');
    if (!existsSync(eps)) continue;
    const key = basename(dirname(video));
    const hits = dirs(eps).filter((s) => (s === key || s.startsWith(key + '-')) && existsSync(join(eps, s, 'edl.json')));
    return hits.length === 1 ? join(eps, hits[0], 'edl.json') : null;
  }
  return null;
}

const bare = (s) => s.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

// finance-studio projects keep each video's script at finance-channel/videos/<video>/guion.md
function findScript(edlPath, lines) {
  const probe = lines.slice(0, 3).map((l) => bare(l.text));
  for (let d = dirname(edlPath), i = 0; i < 6; d = dirname(d), i++) {
    const videos = join(d, 'finance-channel', 'videos');
    for (const v of dirs(videos)) {
      const g = join(videos, v, 'guion.md');
      if (existsSync(g) && probe.every((p) => bare(readFileSync(g, 'utf8')).includes(p))) return g;
    }
  }
  return null;
}

function linkScript(script, lines) {
  const src = readFileSync(script, 'utf8').split('\n');
  let from = 0;
  for (const l of lines) {
    const text = bare(l.text);
    const i = src.findIndex((s, k) => k >= from && s.startsWith('VO:') && bare(s).includes(text));
    if (i < 0) continue;
    from = i;
    l.ref = `${script}:${i + 1}`;
    const v = src.slice(i + 1, i + 4).findIndex((s) => s.startsWith('VIS:'));
    if (v >= 0) l.vis = { ref: `${script}:${i + 2 + v}`, text: src[i + 1 + v] };
  }
}

function shotsOf(script) { // [{line, text:[VIS…, + …]}]
  const out = []; let beat = false, skip = false, open = null, seen = false;
  readFileSync(script, 'utf8').split('\n').forEach((raw, i) => {
    const s = raw.trim();
    if (/^##\s+B\d+/.test(s)) { beat = true; open = null; return; }
    if (s.startsWith('VO:')) { skip = s.slice(3).trim().startsWith('['); open = null; if (beat && !skip) seen = true; }
    else if (/^VIS(~[^:\s]+)?:/.test(s) && seen && !skip) out.push((open = { line: i + 1, text: [s] }));
    else if (s.startsWith('+ ') && open && !skip) open.text.push(s);
  });
  return out;
}

function fromEdl(edlPath, video, scriptPath) {
  const edl = json(edlPath);
  const warnings = [];
  let root = dirname(edlPath);
  while (basename(root) !== 'public' && root !== dirname(root)) root = dirname(root);
  const tp = edl.voice?.timings ? join(root, edl.voice.timings) : join(dirname(edlPath), 'timings.json');
  const lines = existsSync(tp) ? json(tp).sentences.map(({ id, text, start, end, words, words_est: est }) => ({ id, text, start, end, words: (words ?? est)?.map((w) => [w.w, w.t ?? w.start]) })) : [];
  const sec = (r) => {
    if (typeof r === 'number') return r;
    const m = /^([A-Za-z0-9_-]+?)(?:\.(start|end))?([+-]\d+(?:\.\d+)?)?$/.exec(r ?? '');
    const s = m && lines.find((l) => l.id === m[1]);
    return s ? (m[2] === 'end' ? s.end : s.start) + (m[3] ? +m[3] : 0) : NaN;
  };
  const starts = edl.beats.map((b) => sec(b.start));
  const sorted = starts.filter(Number.isFinite).sort((a, b) => a - b);
  const scenes = edl.beats
    .map((b, i) => ({ id: b.id ?? `beat${i + 1}`, type: b.type, start: starts[i], end: b.end !== undefined ? sec(b.end) : sorted.find((s) => s > starts[i]) ?? null, ref: `${edlPath} → beats[${i}]`, props: b.props }))
    .filter((s) => Number.isFinite(s.start))
    .sort((a, b) => a.start - b.start);
  const script = scriptPath ?? findScript(edlPath, lines);
  if (script) linkScript(script, lines);
  // The script lists its shots in the same order as the edit: that tells exactly which lines draw each scene.
  if (script) {
    const blocks = shotsOf(script);
    if (blocks.length === scenes.length) scenes.forEach((s, i) => { s.src = blocks[i]; });
    else warnings.push(`The script has ${blocks.length} shots and the video ${scenes.length}: could not tie each shot to its script line.`);
  }
  if (statSync(edlPath).mtimeMs > statSync(video).mtimeMs + 1000) warnings.push('edl.json changed after this video was rendered: scene times may be off. Check against the screenshot.');
  return { v: 2, kind: 'finance-studio', canvas: [1920, 1080], scenes, lines, files: { edl: edlPath, timings: tp, script }, warnings };
}

// Any other editor: a hand-made {scenes:[{id,start,end,ref,label}], lines:[…], canvas}.
export function buildMap(video, { edl, script, map } = {}) {
  if (map) return { kind: 'custom', canvas: null, scenes: [], lines: [], files: { map: resolve(map) }, warnings: [], ...json(resolve(map)) };
  const e = edl ? resolve(edl) : autodetectEdl(video);
  if (!e) return null;
  try { return fromEdl(e, video, script && resolve(script)); } catch (err) {
    return { kind: 'none', canvas: null, scenes: [], lines: [], files: {}, warnings: [`Could not read ${e}: ${err.message}`] };
  }
}
