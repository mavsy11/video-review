// One picture per note with everything the agent must see: the whole frame with the mark, the marked
// area enlarged, and the moments around it.
import { existsSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

export const cardName = (n) => `card-${String(n.n).padStart(2, '0')}.png`;
export const legacyCard = (n) => `ficha-${String(n.n).padStart(2, '0')}.png`; // name used before 2026-12-13

function args(r, n, dir) {
  const out = join(dir, cardName(n)), shot = n.shot && join(dir, n.shot);
  if (!shot || !existsSync(shot)) return null;
  const AR = r.info.width / r.info.height, H = 560, W = Math.round(H * AR / 2) * 2, S = 600;
  const pts = n.shapes.flatMap((s) => s.pts), f = [], inp = ['-i', shot];
  f.push(`[0:v]scale=${W}:${H},setsar=1[a]`);
  let top = 'a', total = W;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  if (pts.length && (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) < 0.45) { // a bigger mark is already big
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    // a window with the same shape as its slot, a bit wider than the mark
    let h = Math.max((Math.max(...ys) - Math.min(...ys)) * 1.3, (Math.max(...xs) - Math.min(...xs)) * 1.3 * AR / (S / H), 0.22);
    let w = h * (S / H) / AR;
    if (h > 1) { w = Math.min(1, w / h); h = 1; }
    if (w > 1) w = 1;
    const x = Math.max(0, Math.min(1 - w, cx - w / 2)), y = Math.max(0, Math.min(1 - h, cy - h / 2));
    f.push(`[0:v]crop=iw*${w.toFixed(4)}:ih*${h.toFixed(4)}:iw*${x.toFixed(4)}:ih*${y.toFixed(4)},scale=${S - 12}:${H - 12}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${S}:${H}:(ow-iw)/2:(oh-ih)/2:color=0xff3b30,setsar=1[b]`);
    f.push('[a][b]hstack[ab]'); top = 'ab'; total = W + S;
  }
  // Around the note: 1 s before, that frame, 1 s after. Notes from an older render have no film to show.
  if (!n.origin) {
    const fw = Math.floor(total / 3 / 2) * 2, fh = Math.round(fw / AR / 2) * 2, last = r.info.duration - 1 / r.info.fps;
    [-1, 0, 1].forEach((d, i) => {
      const t = Math.max(0, Math.min(last, n.frame / r.info.fps + d));
      inp.push('-ss', t.toFixed(3), '-i', r.video);
      f.push(`[${i + 1}:v]trim=end_frame=1,scale=${fw - 8}:${fh - 8},pad=${fw}:${fh}:4:4:color=${d ? '0x777777' : '0xff3b30'},setsar=1[s${i}]`);
    });
    f.push(`[s0][s1][s2]hstack=3,pad=${total}:ih:0:0[st]`, `[${top}][st]vstack[o]`); top = 'o';
  }
  return ['-y', '-v', 'error', ...inp, '-filter_complex', f.join(';'), '-map', `[${top}]`, '-frames:v', '1', '-update', '1', out];
}
// In the background when the note is saved, so reading the notes later is instant…
export function startCard(r, n, dir) { const a = args(r, n, dir); if (a) spawn('ffmpeg', a, { stdio: 'ignore' }).on('error', () => {}); }
// …and here for whatever is missing.
export function ensureCard(r, n, dir) {
  const p = join(dir, cardName(n)), old = join(dir, legacyCard(n));
  if (!existsSync(p) && existsSync(old)) renameSync(old, p);
  if (existsSync(p)) return p;
  const a = args(r, n, dir);
  return a && spawnSync('ffmpeg', a, { timeout: 20000 }).status === 0 && existsSync(p) ? p : null;
}
