import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

describe('wrangler run_worker_first routing', () => {
  it('routes every exact-path Worker handler past static assets', () => {
    const toml = read('wrangler.toml');
    const listMatch = toml.match(/^run_worker_first\s*=\s*\[([^\]]*)\]/m);
    expect(listMatch).toBeTruthy();
    const patterns = [...listMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);

    const source = read('src/worker/index.js');
    const paths = new Set([...source.matchAll(/url\.pathname === '([^']+)'/g)].map((m) => m[1]));
    // `/index.html` is a static asset; the Worker only decorates it when it is reached via `/`.
    paths.delete('/index.html');
    expect(paths.size).toBeGreaterThan(5);

    const covered = (path) =>
      patterns.some((p) => (p.endsWith('/*') ? path.startsWith(p.slice(0, -1)) : p === path));
    const missing = [...paths].filter((path) => !covered(path));
    // A path missing here is served as a static asset (405 on POST) and never reaches the Worker.
    expect(missing).toEqual([]);
  });
});
