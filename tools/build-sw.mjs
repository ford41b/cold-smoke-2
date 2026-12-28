// Writes dist/sw.js: every built file, versioned by its own hash, so an update
// downloads only what changed and the game opens with no signal at all.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const dist = new URL('../dist', import.meta.url).pathname, files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
walk(dist);
const list = files.map((p) => [relative(dist, p).split(sep).join('/'), createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 10), statSync(p).size])
  .filter(([n]) => n !== 'sw.js' && !n.endsWith('.map')).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const version = createHash('sha256').update(list.map((l) => l.join()).join()).digest('hex').slice(0, 10);

writeFileSync(join(dist, 'sw.js'), `const V = 'coldsmoke-${version}', FILES = ${JSON.stringify(Object.fromEntries(list.map(([n, h]) => [n, h])))};
const url = (n) => new URL(n === 'index.html' ? './' : n, self.registration.scope).href;
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const c = await caches.open(V), old = [];
  for (const k of await caches.keys()) if (k.startsWith('coldsmoke-') && k !== V) old.push(await caches.open(k));
  await Promise.all(Object.entries(FILES).map(async ([n, h]) => {
    // an unchanged file comes across from the last version instead of the network
    for (const o of old) { const r = await o.match(url(n)); if (r && r.headers.get('x-hash') === h) return c.put(url(n), r); }
    const r = await fetch(url(n), { cache: n === 'index.html' ? 'no-store' : 'default' });
    if (!r.ok) throw new Error(n + ' ' + r.status);
    const hd = new Headers(r.headers); hd.set('x-hash', h); hd.delete('content-encoding'); hd.delete('content-length');
    return c.put(url(n), new Response(await r.blob(), { status: 200, headers: hd }));
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('coldsmoke-') && k !== V) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== location.origin) return;
  u.search = ''; u.hash = '';
  e.respondWith((async () => {
    const hit = await (await caches.open(V)).match(q.mode === 'navigate' ? url('index.html') : u.href);
    return hit || fetch(q);
  })());
});
`);
console.log(`sw.js ${version}: ${list.length} files, ${(list.reduce((a, l) => a + l[2], 0) / 1e6).toFixed(2)} MB`);
