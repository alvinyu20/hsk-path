/* Shanlu service worker. GENERATED into sw.js by tools/build-site.js: edit this template, not sw.js.
 *
 * What it does: keeps one complete, matching copy of the site (page, scripts, data, styles, fonts, icons) so the site opens offline
 * and a half-updated mix (new app.js with old data) cannot happen. A new version is downloaded in the background and waits;
 * pages already open keep the scripts they loaded; the next start uses the new copy.
 * What it does not do: it never touches other sites (the Alibaba/Anthropic/GitHub/friends-server calls go straight to the network),
 * and it does not cache recorded audio (Safari asks for audio in byte ranges, which a cache copy answers badly). */
const VERSION = '2390693eea';
const CACHE = 'shanlu-' + VERSION;
const ASSETS = [
  "index.html",
  "boot-check.js?v=49c6ac1223",
  "vendor/morphdom-umd.min.js?v=d5851599ae",
  "runtime.js?v=efad794d1b",
  "config.js?v=9dd5bf4caf",
  "friends.js?v=94f6c0a781",
  "level.js?v=e6c6c74753",
  "placement.js?v=8b6f2b8170",
  "data/levels-index.js?v=f7c3293543",
  "data/hsk1-erhua.js?v=161afeaf51",
  "data/lexicon.js?v=d14cf32d35",
  "data/char-glosses.js?v=3f467cfcff",
  "data/hsk2-preview.js?v=e386a66d12",
  "data/hsk3-preview.js?v=1839728984",
  "data/hsk4-preview.js?v=3876a653e6",
  "data/hsk5-preview.js?v=7cc0706b86",
  "ascent.js?v=d2ca2a4903",
  "secrets.js?v=abc49c1923",
  "sync.js?v=f26238ee81",
  "data/audio-manifest.js?v=7534900d04",
  "audiolist.js?v=bba834ddb7",
  "noise.js?v=8dabf13048",
  "jyscene.js?v=2210f9fb22",
  "journey.js?v=cfd5015f5e",
  "stampart.js?v=94be30f98c",
  "feastart.js?v=84bafd4ee6",
  "feastscene.js?v=41bdf943f2",
  "feastthemes.js?v=1254a4a6a0",
  "feastthemes2.js?v=2e728d2e25",
  "data/journey.js?v=ec4d79aa59",
  "data/journey-map.js?v=342ace73d8",
  "data/souvenirs.js?v=d383054bee",
  "erhua.js?v=33f26a7e59",
  "pinyin.js?v=32b63a24bf",
  "data/pinyin-course.js?v=d811965144",
  "data/pinyin-chart.js?v=020f946065",
  "data/exam-media.js?v=5719b2b0e0",
  "data/neutral-alt.js?v=63437b41f4",
  "data/art.js?v=1dd8dd9d7b",
  "data/passages.js?v=dffcbb42ed",
  "numbers.js?v=997b8744e4",
  "data/games.js?v=39ad1d104a",
  "data/confusers.js?v=2d21e34783",
  "data/path.js?v=64ef43dcc8",
  "data/finales.js?v=180ddbdff0",
  "speakcheck.js?v=d34182f9d8",
  "pitch.js?v=16ceaf9821",
  "app.js?v=5dee87c798",
  "data/hsk1-words.js?v=3b25e91807",
  "data/hsk1-grammar.js?v=13132a7cdf",
  "data/hsk1-webs.js?v=42cedb4560",
  "data/hsk1-speak.js?v=05be984d84",
  "data/hsk1-listen.js?v=250a298e10",
  "data/hsk1-exam.js?v=6259b2a138",
  "data/hsk2-words.js?v=ea70659def",
  "data/hsk2-grammar.js?v=f8d75d6c73",
  "data/hsk2-webs.js?v=23d3cb03c3",
  "data/hsk2-speak.js?v=3c0ad22be9",
  "data/hsk2-listen.js?v=7241ccf736",
  "data/hsk2-exam.js?v=e68b40df12",
  "data/hsk3-words.js?v=75012fb646",
  "data/hsk3-grammar.js?v=b49e190f08",
  "data/hsk3-webs.js?v=413242a34f",
  "data/hsk3-speak.js?v=2c08eaa1d4",
  "data/hsk3-listen.js?v=b8f6db6bd2",
  "data/hsk3-exam.js?v=83118bfc91",
  "data/hsk4-words.js?v=8092d12410",
  "data/hsk4-grammar.js?v=721c933e56",
  "data/hsk4-webs.js?v=3b1ebf51a4",
  "data/hsk4-speak.js?v=f5a957fc86",
  "data/hsk4-listen.js?v=7f9b4c3392",
  "data/hsk4-exam.js?v=9799c042fb",
  "data/hsk5-words.js?v=b77ce1d40c",
  "data/hsk5-grammar.js?v=0f59d606f8",
  "data/hsk5-webs.js?v=66961c4c7d",
  "data/hsk5-speak.js?v=8eb6f63d69",
  "data/hsk5-listen.js?v=27fe3f38e5",
  "data/hsk5-exam.js?v=8cc3a1f816",
  "data/path-scenes.js?v=cabc535d43",
  "data/speak-scenes.js?v=8fc79e5d01",
  "data/exam-art.js?v=fe9c38d6ea",
  "data/journey-media.js?v=de53596394",
  "vendor/qrcode-generator.js?v=4c79be1679",
  "data/grammar-spots.js?v=797f813e8f",
  "styles.css?v=65569bf62a",
  "fonts/bricolage-latin-ext.woff2",
  "fonts/bricolage-latin.woff2",
  "fonts/noto-serif-sc-500.woff2",
  "fonts/noto-serif-sc-700.woff2",
  "fonts/sourcesans-latin-ext.woff2",
  "fonts/sourcesans-latin.woff2",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "manifest.webmanifest"
];   // addresses relative to this file, as the page requests them (with ?v=)

const HASHES = {"index.html":"18b7cd33e295b22a0dde4e3a7b18962a4107ae4e","boot-check.js?v=49c6ac1223":"49c6ac122384c1ea766edf5618046ff7ddb8fa79","vendor/morphdom-umd.min.js?v=d5851599ae":"d5851599ae904d4230127c5ef6136be2f2b52f0d","runtime.js?v=efad794d1b":"efad794d1b68672fc7491e3ff2668232b6bb9a37","config.js?v=9dd5bf4caf":"9dd5bf4caf6266a4165495aac677556dd2b1dd1e","friends.js?v=94f6c0a781":"94f6c0a7813808580fc10de541c138af61983345","level.js?v=e6c6c74753":"e6c6c74753a686b06abd024a3d556420578148bb","placement.js?v=8b6f2b8170":"8b6f2b817025063058384d3cadf3fe32369140a8","data/levels-index.js?v=f7c3293543":"f7c32935433a0c51db4811555af10b8191c9ac7c","data/hsk1-erhua.js?v=161afeaf51":"161afeaf5182585e4ac557e5e19c74c248d594b3","data/lexicon.js?v=d14cf32d35":"d14cf32d35aed37e1ed1c8a78d862c92e3de1b7a","data/char-glosses.js?v=3f467cfcff":"3f467cfcff7cb702adf10d2237e07f85eda49602","data/hsk2-preview.js?v=e386a66d12":"e386a66d1200c27d84891076e4c2ec315413c1e8","data/hsk3-preview.js?v=1839728984":"18397289844426846feb861d0e1decb0d42deecf","data/hsk4-preview.js?v=3876a653e6":"3876a653e67c7dfe726771a85329fcc5efd3e12a","data/hsk5-preview.js?v=7cc0706b86":"7cc0706b86498a7686bea7190644593355aeef96","ascent.js?v=d2ca2a4903":"d2ca2a49035c644ee27b2a30d45ae6834c098d46","secrets.js?v=abc49c1923":"abc49c1923fa11e02c7a9cb21004da7a44d7606b","sync.js?v=f26238ee81":"f26238ee81cfec5f3d5af891bf5c69faee6adca9","data/audio-manifest.js?v=7534900d04":"7534900d041ec2ef2557a9c81061a2305d0c308d","audiolist.js?v=bba834ddb7":"bba834ddb7204be504816d5e67b4c6a357b97dc3","noise.js?v=8dabf13048":"8dabf130481e68be366751611b04c91a9c2ab63b","jyscene.js?v=2210f9fb22":"2210f9fb22b3921a7d9f973cd6640fd88c633283","journey.js?v=cfd5015f5e":"cfd5015f5eaac6bd8938f75ac5879789e8bf5163","stampart.js?v=94be30f98c":"94be30f98cc3acc60c7a3df59bebdfcf9c847a4b","feastart.js?v=84bafd4ee6":"84bafd4ee69f3317f4b84a3871419e7c4bb5d2cd","feastscene.js?v=41bdf943f2":"41bdf943f2f2e41807742ee00bd9730a0c6fd8eb","feastthemes.js?v=1254a4a6a0":"1254a4a6a019cef1c797251a654bf8378f0e7e1a","feastthemes2.js?v=2e728d2e25":"2e728d2e25b74aa1257832c5c238599e34d7e7f7","data/journey.js?v=ec4d79aa59":"ec4d79aa59c591c2f8fc9c3c8f7041cc6191fce7","data/journey-map.js?v=342ace73d8":"342ace73d8d5ec873ed1c48c2854c10f88678069","data/souvenirs.js?v=d383054bee":"d383054beecf1fab20cbbd96869a1798429e57ca","erhua.js?v=33f26a7e59":"33f26a7e59d35835fdead3e9f8346ab3e11162c8","pinyin.js?v=32b63a24bf":"32b63a24bfb09dddcee818fa19d24589aeaefc94","data/pinyin-course.js?v=d811965144":"d811965144b0708fe950be2a320df8f93f96ed08","data/pinyin-chart.js?v=020f946065":"020f94606548e9e1e4ab64c45948b35d3498a81b","data/exam-media.js?v=5719b2b0e0":"5719b2b0e000fc5ec5264d2131d5594374859a96","data/neutral-alt.js?v=63437b41f4":"63437b41f47d496add9f1c8eda178b66006627f3","data/art.js?v=1dd8dd9d7b":"1dd8dd9d7bc38ec4858b5b9d4979043a05796a24","data/passages.js?v=dffcbb42ed":"dffcbb42ed8c8d0756b309d9bbe7070023a85101","numbers.js?v=997b8744e4":"997b8744e462ddbc3bbd1416f8f9e42169d56c2c","data/games.js?v=39ad1d104a":"39ad1d104ad17c72f39fcf292422d3234c12c75f","data/confusers.js?v=2d21e34783":"2d21e347835840c13fbda5b76b1565b29cf3feee","data/path.js?v=64ef43dcc8":"64ef43dcc82b877a680c182a5956674e09d59b0a","data/finales.js?v=180ddbdff0":"180ddbdff0e350cfe77f10ac9c5e49574977142a","speakcheck.js?v=d34182f9d8":"d34182f9d89326a9071591449061fdba488c743e","pitch.js?v=16ceaf9821":"16ceaf9821272377753eb5ed9478a004104aa36b","app.js?v=5dee87c798":"5dee87c798f93e8ceb6fee444c60d27ec91882a7","data/hsk1-words.js?v=3b25e91807":"3b25e91807f5968f2025a7b2179a22deea890798","data/hsk1-grammar.js?v=13132a7cdf":"13132a7cdfed4a7b6375cbb4e415f3823b2655d7","data/hsk1-webs.js?v=42cedb4560":"42cedb45608b409f9428b89cf790611c230f5e23","data/hsk1-speak.js?v=05be984d84":"05be984d84dcc9b4a2e88115a937414e52eff6f1","data/hsk1-listen.js?v=250a298e10":"250a298e10037c7bc860577388c43deaedb8a28d","data/hsk1-exam.js?v=6259b2a138":"6259b2a1380d95da9c539ae90aad76d1fb818548","data/hsk2-words.js?v=ea70659def":"ea70659defad53d3ec0be8993b5a55075ed5d8ac","data/hsk2-grammar.js?v=f8d75d6c73":"f8d75d6c738dc43400ddaa1f72d92dbd74d97f69","data/hsk2-webs.js?v=23d3cb03c3":"23d3cb03c3d5df2f642422dbb4a18d15b8c0ef3c","data/hsk2-speak.js?v=3c0ad22be9":"3c0ad22be929bebe83fb651ee780b38bed4c0db1","data/hsk2-listen.js?v=7241ccf736":"7241ccf7366bc6fdea2a640239331442c84e9c1b","data/hsk2-exam.js?v=e68b40df12":"e68b40df12bc775f3353f93443a960abdce3aeff","data/hsk3-words.js?v=75012fb646":"75012fb646c1ee9abd45e25e30524a3a2efd7e50","data/hsk3-grammar.js?v=b49e190f08":"b49e190f0867fb283db379f0d69aa3793a6647a0","data/hsk3-webs.js?v=413242a34f":"413242a34faa70199b3759cdc04dd277ba78c0f4","data/hsk3-speak.js?v=2c08eaa1d4":"2c08eaa1d4525b2ec32cc0a2c564deaefce43450","data/hsk3-listen.js?v=b8f6db6bd2":"b8f6db6bd2120b8b86689f702985502c3e97aa69","data/hsk3-exam.js?v=83118bfc91":"83118bfc9161d0d4a49cc72d7b7d7556471a7296","data/hsk4-words.js?v=8092d12410":"8092d12410b101dfceeb75c820cd7e3cc7edea7f","data/hsk4-grammar.js?v=721c933e56":"721c933e563ae42d85259666da4b3a1170e02626","data/hsk4-webs.js?v=3b1ebf51a4":"3b1ebf51a42fb69659c8a1d85e66950a75f0fe07","data/hsk4-speak.js?v=f5a957fc86":"f5a957fc86968c68e564674b027b924381ea1336","data/hsk4-listen.js?v=7f9b4c3392":"7f9b4c339254dd91504c584d933c2671d8163e5b","data/hsk4-exam.js?v=9799c042fb":"9799c042fb79afed703f0a9acbc06a1338201cfe","data/hsk5-words.js?v=b77ce1d40c":"b77ce1d40cac8859b816c79c7cf3df68630953f5","data/hsk5-grammar.js?v=0f59d606f8":"0f59d606f8a61db762ccefb46036caeaf562cba4","data/hsk5-webs.js?v=66961c4c7d":"66961c4c7deaa87fdeeaaf4aafdaf59b879cf397","data/hsk5-speak.js?v=8eb6f63d69":"8eb6f63d69d03ec9a53b0ebed44f574375cf22bd","data/hsk5-listen.js?v=27fe3f38e5":"27fe3f38e5cc15dc8a8a1cf1c5115dcce6177e3b","data/hsk5-exam.js?v=8cc3a1f816":"8cc3a1f8165310cdb87e0c8218e1aca61b43dae9","data/path-scenes.js?v=cabc535d43":"cabc535d43555b6926b653717767838f60579cb6","data/speak-scenes.js?v=8fc79e5d01":"8fc79e5d0166f580e34f5c71040cfe9fe201bd00","data/exam-art.js?v=fe9c38d6ea":"fe9c38d6ea5055056c55aa18d16188e6034ee2df","data/journey-media.js?v=de53596394":"de535963940b1adb016029436f81d130cbbca2bc","vendor/qrcode-generator.js?v=4c79be1679":"4c79be1679603ef9691b98a90617aa1e534e93ef","data/grammar-spots.js?v=797f813e8f":"797f813e8f24c28502f3c81761ca793d0f17b841","styles.css?v=65569bf62a":"65569bf62a8a576f076bfd7210a0795a8c677e54","fonts/bricolage-latin-ext.woff2":"00f8bc232860e097f31a7a1148f33bc8da8ed2d4","fonts/bricolage-latin.woff2":"a6948112649b85af068db8a4c2a9e94aabb1519a","fonts/noto-serif-sc-500.woff2":"cc51f29ac26f4118ad684dd6c0755dd4b4f6ec97","fonts/noto-serif-sc-700.woff2":"0b6ea1ff97e982ed8c28c4032cfef3ffae52c17a","fonts/sourcesans-latin-ext.woff2":"d46ceab2e646d19c1b4738cb57d48983a359f1bc","fonts/sourcesans-latin.woff2":"233db0efd26b2629904fafc9281fb1e7f4641fee","icons/apple-touch-icon.png":"81c20a34ba8350ff3ad7a54c5556ada8839121c4","icons/icon-192.png":"867b61fde3f5a5778db4250d8b278668719a8d1d","icons/icon-512.png":"2008f21435ec1ff3fbf4da378b5f830b5f0ba6ca","icons/icon-maskable-512.png":"45aa4dcc6dbb3d4462de2b058042cf5712b70b38","manifest.webmanifest":"1a604180864c7f46ca44ad2cf29fb22cd8e1fb34"};   // the SHA-1 of each file of this version
// every stored file must have the content this version expects: a stale copy from a network cache (a site update still spreading) is fetched
// again under a changed address; if it is still wrong the install fails, so the old version keeps running and the next check tries again.
// A file that did not change since the version already stored (same address, same content) is copied from that copy, not downloaded.
const hex = (buf) => Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, '0')).join('');
const shaOf = (res) => res.clone().arrayBuffer().then((b) => crypto.subtle.digest('SHA-1', b)).then(hex);
const fetchRight = (u) => {
  const want = HASHES[u];
  const get = (addr) => fetch(new Request(addr, { cache: 'reload' })).then((r) => (r.ok ? r : Promise.reject(new Error('HTTP ' + r.status + ' ' + addr))));
  return get(u).then((r) => shaOf(r).then((h) => (h === want ? r : get(u + (u.indexOf('?') >= 0 ? '&' : '?') + 'r=' + Date.now()).then((r2) => shaOf(r2).then((h2) => (h2 === want ? r2 : Promise.reject(new Error('wrong content ' + u))))))));
};
// the same file in an earlier offline copy, if its content is exactly right
const reuse = (u) => caches.keys().then((keys) => keys.filter((k) => k.indexOf('shanlu-') === 0 && k !== CACHE).reduce((p, k) => p.then((hit) => hit || caches.open(k).then((c) => c.match(new Request(u))).then((r) => (r ? shaOf(r).then((h) => (h === HASHES[u] ? r : null)) : null))), Promise.resolve(null)));
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(ASSETS.map((u) => (u === 'index.html' ? Promise.resolve(null) : reuse(u)).then((old) => old || fetchRight(u)).then((r) => cache.put(new Request(u), r)))))
      .then(() => self.skipWaiting())   // the new copy takes over at once, so a phone stuck on a bad copy gets the good one on its next start
      .catch((err) => caches.delete(CACHE).then(() => { throw err; }))
  );
});

self.addEventListener('message', (event) => { if (event.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf('shanlu-') === 0 && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // opening the site (any address of it, with or without ?level=): the stored page, which names exactly the stored scripts
  if (req.mode === 'navigate' && /\/grammar-check-test\.html$/.test(url.pathname)) return;   // the checker-comparison page is a separate page: straight from the network
  if (req.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(new URL('index.html', self.registration.scope).href)).then((hit) => hit || fetch(req)));
    return;
  }
  // a file of this version: from the stored copy
  event.respondWith(caches.open(CACHE).then((cache) => cache.match(req)).then((hit) => hit || fetch(req)));
});

// Phone reminders (Web Push, sent by the friends server's hourly cron): show the message; a tap opens Shanlu (or brings an open Shanlu forward).
self.addEventListener('push', (event) => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch (e) { m = { body: event.data ? event.data.text() : '' }; }
  const title = String(m.title || 'Time for Chinese').slice(0, 80);
  event.waitUntil(self.registration.showNotification(title, {
    body: String(m.body || 'A few minutes of Chinese today?').slice(0, 200), tag: String(m.tag || 'shanlu-daily'), renotify: false,
    icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: String(m.url || './') }
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.registration.scope));
    if (open) { open.focus(); if ('navigate' in open && url !== open.url) return open.navigate(url).catch(() => null); return null; }
    return self.clients.openWindow(url);
  }));
});
