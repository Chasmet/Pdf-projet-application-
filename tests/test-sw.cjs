const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const handlers = {};
let installed = [], deleted = [], skipped = 0, claimed = 0, requests = [];
const cache = {
  addAll: async items => { installed = items; },
  match: async input => {
    const key = typeof input === 'string' ? input : input.url;
    return key.endsWith('index.html') ? 'cached-home' : null;
  }
};
const root = 'https://test.github.io/repo/';
const old = 'pdf-pro-shell:' + root + ':old';
const workerSource = fs.readFileSync(__dirname + '/../pdf-pro-sw.js', 'utf8');
const current = 'pdf-pro-shell:' + root + ':' + workerSource.match(/const VERSION = '([^']+)'/)[1];
const self = { location: new URL(root + 'pdf-pro-sw.js'),
  addEventListener: (type, f) => handlers[type] = f,
  skipWaiting: async () => ++skipped, clients: { claim: async () => ++claimed } };
const caches = {
  open: async () => cache, keys: async () => [old, current, 'unrelated'],
  delete: async key => deleted.push(key)
};
const fetch = async request => { requests.push(request.url); return 'network'; };
vm.runInNewContext(fs.readFileSync(__dirname + '/../pdf-pro-sw.js', 'utf8'),
  {self, caches, URL, Request, Response, fetch});
async function fire(type, input = {}) {
  let response;
  handlers[type]({...input, waitUntil: p => response = p, respondWith: p => response = p});
  return response;
}
(async () => {
  await fire('install');
  assert.equal(installed.length, 6);
  assert(installed.every(req => req.cache === 'reload' && req.url.startsWith(root)));
  assert.equal(skipped, 0);
  await fire('message', {data: {type: 'arbitrary'}});
  assert.equal(skipped, 0);
  await fire('message', {data: {type: 'PDF_PRO_APPLY_UPDATE'}});
  assert.equal(skipped, 1);
  await fire('activate');
  assert.deepEqual(deleted, [old]);
  assert.equal(claimed, 1);
  const req = (file, mode = 'cors') => ({request: {method: 'GET', url: new URL(file, root).href, mode}});
  assert.equal(await fire('fetch', req('./?standalone=1', 'navigate')), 'cached-home');
  assert.equal(await fire('fetch', req('./pdf-pro-update.js')), 'network');
  assert.equal(await fire('fetch', req('./private.pdf')), undefined);
  assert.equal(await fire('fetch', req('https://cdn.example.com/lib.js')), undefined);
  assert.deepEqual(requests, [root + 'pdf-pro-update.js']);
  console.log('SW install, explicit apply, cache isolation, offline shell and private-file exclusion: OK');
})().catch(err => { console.error(err); process.exitCode = 1; });
