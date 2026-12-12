// Changes whenever any script changes, so `open` can replace an outdated server.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const h = createHash('sha1');
for (const f of ['maps.mjs', 'store.mjs', 'server.mjs', 'mark.mjs', 'card.mjs']) h.update(readFileSync(new URL(f, import.meta.url)));
export const VERSION = h.digest('hex').slice(0, 10);
