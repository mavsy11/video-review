// Turns a drawn mark into words: which things on screen it points at, and where.
// An element is {name, box:[x0,y0,x1,y1] in 0..1, back?:true}. Its box comes from the edit, so it is approximate.

const at2 = (tl, key, base, t) => { let v = base; for (const k of [...(tl ?? [])].sort((a, b) => a.at - b.at)) { if (k.at > t) break; if (k[key] !== undefined) v = k[key]; } return v; };
const bounds = (pts) => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
const around = (x, y, w, h) => [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
const q = (s) => `“${String(s).replace(/\n/g, ' ').slice(0, 40)}”`;

// finance-studio: the elements of a Stage beat that are visible `t` seconds into it.
export function stageElements(scene, t) {
  if (!Array.isArray(scene?.props?.items)) return [];
  const out = [];
  const add = (name, b, back) => out.push({ name, box: [b[0] / 1920, b[1] / 1080, b[2] / 1920, b[3] / 1080].map((v) => Math.max(0, Math.min(1, v))), ...(back && { back }) });
  for (const i of scene.props.items) {
    if (t < (i.at ?? 0) - 0.02 || (i.out !== undefined && t >= i.out)) continue;
    try {
      if (i.kind === 'guy' || i.kind === 'folk') {
        const s = i.size ?? 620, expr = at2(i.timeline, 'expr', i.expr ?? 'neutral', t), who = i.kind === 'guy' ? 'del personaje' : `del extra "${i.who}"`;
        const a = (i.rotate ?? 0) * Math.PI / 180, turn = (b) => bounds([[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map(([x, y]) => [i.x + (x - i.x) * Math.cos(a) - (y - i.y) * Math.sin(a), i.y + (x - i.x) * Math.sin(a) + (y - i.y) * Math.cos(a)]));
        add(`la cabeza ${who} (cara: ${expr})`, turn([i.x - s * 0.17, i.y - s * 0.94, i.x + s * 0.17, i.y - s * 0.5]));
        add(`el cuerpo ${who}`, turn([i.x - s * 0.15, i.y - s * 0.5, i.x + s * 0.15, i.y]));
      } else if (i.kind === 'person') add(`el busto de ${i.who}`, around(i.x, i.y, i.size ?? 520, i.size ?? 520));
      else if (i.kind === 'prop') {
        const s = i.size ?? 300, f = (i.face ?? []).filter((x) => x.at <= t).at(-1);
        add(`el objeto "${i.name}"${f ? ` (con cara: ${f.mood})` : ''}`, around(i.x, i.y, s * 0.9, s * 0.9));
      } else if (i.kind === 'text') {
        const s = i.size ?? 72, ls = String(i.text).split('\n'), w = Math.max(...ls.map((l) => l.length)) * s * 0.46, x = i.align === 'start' ? i.x + w / 2 : i.align === 'end' ? i.x - w / 2 : i.x;
        add(`el texto ${q(i.text)}`, around(x, i.y, w, ls.length * s * 1.1));
      } else if (i.kind === 'bubble') { const s = i.size ?? 66, n = Math.ceil(i.text.length / 15); add(`el globo ${q(i.text)}`, around(i.x, i.y, Math.min(15, i.text.length) * s * 0.46 + 100, n * s * 1.06 + 76)); }
      else if (i.kind === 'shot') add(`la captura de página${i.source ? ` (${i.source})` : ''}`, [i.box.x, i.box.y, i.box.x + i.box.w, i.box.y + i.box.h]);
      else if (i.kind === 'board') add(`el cartel ${q(i.text)}`, around(i.x, i.y, i.w, i.h));
      else if (i.kind === 'card') add(`la ficha ${q(i.term)}`, around(i.x, i.y, i.w, 450));
      else if (i.kind === 'rect') add('un recuadro de color', [i.x, i.y, i.x + i.w, i.y + i.h], true);
      else if (i.kind === 'flames') add('las llamas', [i.x0, i.y - i.h, i.x1, i.y], true);
      else if (['arrow', 'line', 'chain', 'zig'].includes(i.kind)) { const b = bounds(i.points ?? [i.from, i.to]); add({ arrow: 'la flecha', line: 'la línea', chain: 'la cadena', zig: 'la flecha quebrada' }[i.kind], [b[0] - 30, b[1] - 30, b[2] + 30, b[3] + 30]); }
      else if (i.kind === 'circle') add('el círculo dibujado', around(i.x, i.y, i.w, i.h), true);
      else if (i.kind === 'cross') add('la cruz', around(i.x, i.y, i.size, i.size));
      else if (i.kind === 'underline') add('el subrayado', around(i.x, i.y, i.w, 60));
    } catch { /* an element with unexpected fields is just not named */ }
  }
  return out.filter((e) => e.box[2] > e.box[0] && e.box[3] > e.box[1] && e.box.every(Number.isFinite));
}

const inside = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if (b > y !== e > y && x < (d - a) * (y - b) / (e - b) + a) c = !c; } return c; };
export function zone([x0, y0, x1, y1]) {
  if ((x1 - x0) * (y1 - y0) > 0.6) return 'casi todo el cuadro';
  const x = (x0 + x1) / 2, y = (y0 + y1) / 2;
  const h = x < 0.36 ? 'izquierda' : x > 0.64 ? 'derecha' : 'centro', v = y < 0.36 ? 'arriba' : y > 0.64 ? 'abajo' : 'a media altura';
  return `${h}, ${v}`;
}

function region(s) { // what a shape encloses, as a polygon; null if it is a stroke that encloses nothing
  const a = s.pts[0], b = s.pts.at(-1), [x0, y0, x1, y1] = bounds(s.pts);
  if (s.tool === 'arrow') return null;
  if (s.tool === 'rect') return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  if (s.tool === 'circle') return Array.from({ length: 24 }, (_, i) => [(x0 + x1) / 2 + (x1 - x0) / 2 * Math.cos(i * Math.PI / 12), (y0 + y1) / 2 + (y1 - y0) / 2 * Math.sin(i * Math.PI / 12)]);
  const span = Math.hypot(x1 - x0, y1 - y0);
  return s.pts.length > 8 && x1 - x0 > 0.015 && y1 - y0 > 0.015 && Math.hypot(a[0] - b[0], a[1] - b[1]) < span * 0.4 ? s.pts : null;
}
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const gap = (b, x, y) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]) * 1.78, Math.max(b[1] - y, 0, y - b[3]));
const list = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} y ${a.at(-1)}`;
const near = (els, x, y) => els.filter((e) => !e.back).map((e) => [gap(e.box, x, y), e]).sort((a, b) => a[0] - b[0]);

export function readShape(s, els) {
  const b = bounds(s.pts), poly = region(s), where = zone(b);
  if (!poly) {
    const tip = s.pts.at(-1), side = s.pts[0], [d, e] = near(els, tip[0], tip[1])[0] ?? [];
    if (s.tool === 'arrow') return `flecha (${zone([side[0], side[1], side[0], side[1]])} → ${zone([tip[0], tip[1], tip[0], tip[1]])})${e && d < 0.06 ? `, la punta cae sobre o al lado de ${e.name}` : els.length ? `, la punta cae en un lugar vacío${e ? `; lo más cercano es ${e.name}` : ''}` : ''}`;
    const hit = els.filter((x) => !x.back && s.pts.some((p) => gap(x.box, p[0], p[1]) < 0.03)).map((x) => x.name);
    return `trazo sin cerrar (${where})${hit.length ? `, sobre ${list(hit)}` : ''}`;
  }
  const cover = els.map((e) => { // how much of the element is inside the mark
    let n = 0; for (let i = 0; i < 400; i++) if (inside(poly, e.box[0] + (e.box[2] - e.box[0]) * ((i % 20) + 0.5) / 20, e.box[1] + (e.box[3] - e.box[1]) * (Math.floor(i / 20) + 0.5) / 20)) n++;
    const area = (e.box[2] - e.box[0]) * (e.box[3] - e.box[1]);
    return { e, c: n / 400, of: n / 400 * area / Math.max(1e-6, (b[2] - b[0]) * (b[3] - b[1])) };
  });
  const full = cover.filter((x) => x.c >= 0.5 && !x.e.back), part = cover.filter((x) => x.c > 0.04 && x.c < 0.5 && !x.e.back);
  const within = part.filter((x) => x.of > 0.6), touch = part.filter((x) => !within.includes(x));
  const o = [];
  if (full.length) o.push(`encierra ${list(full.map((x) => x.e.name))}`);
  if (within.length) o.push(`marca una parte de ${list(within.map((x) => x.e.name))}`);
  if (touch.length) o.push(`${o.length ? 'roza' : 'abarca en parte'} ${list(touch.map((x) => x.e.name))}`);
  if (!o.length && els.length) {
    const n = near(els, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2).slice(0, 2).map((x) => x[1].name), bk = cover.filter((x) => x.e.back && x.c > 0).map((x) => x.e.name);
    o.push(`marca un lugar sin objetos${bk.length ? ` (sobre ${list(bk)})` : ''}${n.length ? `; lo más cercano: ${list(n)}` : ''}`);
  }
  return `${{ pen: 'trazo', circle: 'círculo', rect: 'recuadro' }[s.tool]} (${where})${o.length ? `: ${o.join('; ')}` : ''}`;
}

export const elementsAt = (scene, t) => (scene?.elements ?? stageElements(scene, scene ? t - scene.start : 0));
