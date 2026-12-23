const scope = self.registration.scope;
const prefix = `finance-v2:${scope}:`;
const cacheName = prefix + '20';
const files = [
    './', './index.html', './style.css', './app.mjs', './engine.mjs', './cards.mjs',
    './finance.mjs', './daily-budget.mjs', './budget-policy.mjs', './budget-migration.mjs', './planning.mjs', './goal-finance.mjs', './planning-ui.mjs', './reports.mjs', './wallet.mjs', './workspace-ui.mjs', './ui.mjs', './promotions.mjs', './promo-search.mjs', './member-ui.mjs', './memberships.mjs', './promo-ui.mjs', './storage.mjs', './manifest.json',
    './icon-192.png', './icon-512.png', './demo.json', './wallet-demo.json', './promotions-demo.json'
];
const shell = new Set(files.map(file => new URL(file, scope).href));

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(cacheName);
        await cache.addAll(files.map(file => new Request(new URL(file, scope), {cache:'reload'})));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
    const url = new URL(request.url);
    url.search = '';
    const target = url.href;
    if (!shell.has(target)) return;
    event.respondWith((async () => {
        const cache = await caches.open(cacheName);
        const cached = await cache.match(target);
        return cached || fetch(request);
    })());
});
