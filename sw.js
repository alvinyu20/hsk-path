/* Shanlu service worker. GENERATED into sw.js by tools/build-site.js: edit this template, not sw.js.
 *
 * What it does: keeps one complete, matching copy of the site (page, scripts, data, styles, fonts, icons) so the site opens offline
 * and a half-updated mix (new app.js with old data) cannot happen. A new version is downloaded in the background and waits;
 * pages already open keep the scripts they loaded; the next start uses the new copy.
 * What it does not do: it never touches other sites (the Alibaba/Anthropic/GitHub/friends-server calls go straight to the network),
 * and it does not cache recorded audio (Safari asks for audio in byte ranges, which a cache copy answers badly). */
const VERSION = '77bb154081';
const CACHE = 'shanlu-' + VERSION;
const ASSETS = [
  "index.html",
  "boot-check.js?v=49c6ac1223",
  "vendor/morphdom-umd.min.js?v=d5851599ae",
  "runtime.js?v=15180ee247",
  "config.js?v=9dd5bf4caf",
  "friends.js?v=c260dc3574",
  "level.js?v=eb30c776ab",
  "placement.js?v=2187ac2c28",
  "data/levels-index.js?v=c53204758c",
  "data/hsk1-erhua.js?v=161afeaf51",
  "data/lexicon.js?v=51d7334fa2",
  "data/char-glosses.js?v=3f467cfcff",
  "data/hsk2-preview.js?v=e386a66d12",
  "data/hsk3-preview.js?v=1839728984",
  "data/hsk4-preview.js?v=3876a653e6",
  "data/hsk5-preview.js?v=7cc0706b86",
  "ascent.js?v=d2ca2a4903",
  "secrets.js?v=abc49c1923",
  "sync.js?v=aa0ae4fcb9",
  "data/audio-manifest.js?v=c19f0dcd3a",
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
  "data/passages.js?v=82c0327caf",
  "numbers.js?v=997b8744e4",
  "data/games.js?v=39ad1d104a",
  "data/confusers.js?v=9eb18a6a0b",
  "data/path.js?v=8c8c7d7e37",
  "data/finales.js?v=180ddbdff0",
  "speakcheck.js?v=d34182f9d8",
  "fwmark.js?v=73fc51fa6f",
  "pitch.js?v=16ceaf9821",
  "app.js?v=fef10b3c13",
  "data/hsk1-words.js?v=e052f26bf7",
  "data/hsk1-grammar.js?v=13132a7cdf",
  "data/hsk1-webs.js?v=42cedb4560",
  "data/hsk1-speak.js?v=05be984d84",
  "data/hsk1-listen.js?v=250a298e10",
  "data/hsk1-exam.js?v=6259b2a138",
  "data/hsk2-words.js?v=a077018053",
  "data/hsk2-grammar.js?v=f8d75d6c73",
  "data/hsk2-webs.js?v=23d3cb03c3",
  "data/hsk2-speak.js?v=3c0ad22be9",
  "data/hsk2-listen.js?v=7241ccf736",
  "data/hsk2-exam.js?v=0ffdcb0047",
  "data/hsk3-words.js?v=255fb1e5bb",
  "data/hsk3-grammar.js?v=d8fd2864a0",
  "data/hsk3-webs.js?v=6aec53b0fa",
  "data/hsk3-speak.js?v=8f7a6a62c0",
  "data/hsk3-listen.js?v=b8f6db6bd2",
  "data/hsk3-exam.js?v=4cac3e835a",
  "data/hsk4-words.js?v=7238b92cd6",
  "data/hsk4-grammar.js?v=3de55398fa",
  "data/hsk4-webs.js?v=8bb2ca73cb",
  "data/hsk4-speak.js?v=059587e3c0",
  "data/hsk4-listen.js?v=7f9b4c3392",
  "data/hsk4-exam.js?v=dbbedc1097",
  "data/hsk5-words.js?v=6d0b8d5f95",
  "data/hsk5-grammar.js?v=a9a1dc144a",
  "data/hsk5-webs.js?v=b46499cf49",
  "data/hsk5-speak.js?v=9602d3e725",
  "data/hsk5-listen.js?v=27fe3f38e5",
  "data/hsk5-exam.js?v=fc51f959de",
  "data/path-scenes.js?v=cabc535d43",
  "data/speak-scenes.js?v=8fc79e5d01",
  "data/exam-art.js?v=fe9c38d6ea",
  "data/journey-media.js?v=de53596394",
  "vendor/qrcode-generator.js?v=4c79be1679",
  "data/grammar-spots.js?v=be18aef774",
  "data/coverage.js?v=e39263d3fc",
  "styles.css?v=606b500455",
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

const HASHES = {"index.html":"466cab3e9bf50678166ad2a021235a9ceddd3f92","boot-check.js?v=49c6ac1223":"49c6ac122384c1ea766edf5618046ff7ddb8fa79","vendor/morphdom-umd.min.js?v=d5851599ae":"d5851599ae904d4230127c5ef6136be2f2b52f0d","runtime.js?v=15180ee247":"15180ee2471b10c5cde881d1c95b37270b7599c5","config.js?v=9dd5bf4caf":"9dd5bf4caf6266a4165495aac677556dd2b1dd1e","friends.js?v=c260dc3574":"c260dc35743027e73fe7f57c4b2b99a3df958468","level.js?v=eb30c776ab":"eb30c776abf258b1b8fbf31aee0c57fade8f847f","placement.js?v=2187ac2c28":"2187ac2c2878a2fd9d20532643f03d160a6f72d7","data/levels-index.js?v=c53204758c":"c53204758c66bb5e9115bbd57ddfb2e435ea7937","data/hsk1-erhua.js?v=161afeaf51":"161afeaf5182585e4ac557e5e19c74c248d594b3","data/lexicon.js?v=51d7334fa2":"51d7334fa23b2ae8c3e993c92bacbf4888466639","data/char-glosses.js?v=3f467cfcff":"3f467cfcff7cb702adf10d2237e07f85eda49602","data/hsk2-preview.js?v=e386a66d12":"e386a66d1200c27d84891076e4c2ec315413c1e8","data/hsk3-preview.js?v=1839728984":"18397289844426846feb861d0e1decb0d42deecf","data/hsk4-preview.js?v=3876a653e6":"3876a653e67c7dfe726771a85329fcc5efd3e12a","data/hsk5-preview.js?v=7cc0706b86":"7cc0706b86498a7686bea7190644593355aeef96","ascent.js?v=d2ca2a4903":"d2ca2a49035c644ee27b2a30d45ae6834c098d46","secrets.js?v=abc49c1923":"abc49c1923fa11e02c7a9cb21004da7a44d7606b","sync.js?v=aa0ae4fcb9":"aa0ae4fcb94de50b7155ffdb038deb1c4882c662","data/audio-manifest.js?v=c19f0dcd3a":"c19f0dcd3a856784260f597dd12a7ca497c2d4ab","audiolist.js?v=bba834ddb7":"bba834ddb7204be504816d5e67b4c6a357b97dc3","noise.js?v=8dabf13048":"8dabf130481e68be366751611b04c91a9c2ab63b","jyscene.js?v=2210f9fb22":"2210f9fb22b3921a7d9f973cd6640fd88c633283","journey.js?v=cfd5015f5e":"cfd5015f5eaac6bd8938f75ac5879789e8bf5163","stampart.js?v=94be30f98c":"94be30f98cc3acc60c7a3df59bebdfcf9c847a4b","feastart.js?v=84bafd4ee6":"84bafd4ee69f3317f4b84a3871419e7c4bb5d2cd","feastscene.js?v=41bdf943f2":"41bdf943f2f2e41807742ee00bd9730a0c6fd8eb","feastthemes.js?v=1254a4a6a0":"1254a4a6a019cef1c797251a654bf8378f0e7e1a","feastthemes2.js?v=2e728d2e25":"2e728d2e25b74aa1257832c5c238599e34d7e7f7","data/journey.js?v=ec4d79aa59":"ec4d79aa59c591c2f8fc9c3c8f7041cc6191fce7","data/journey-map.js?v=342ace73d8":"342ace73d8d5ec873ed1c48c2854c10f88678069","data/souvenirs.js?v=d383054bee":"d383054beecf1fab20cbbd96869a1798429e57ca","erhua.js?v=33f26a7e59":"33f26a7e59d35835fdead3e9f8346ab3e11162c8","pinyin.js?v=32b63a24bf":"32b63a24bfb09dddcee818fa19d24589aeaefc94","data/pinyin-course.js?v=d811965144":"d811965144b0708fe950be2a320df8f93f96ed08","data/pinyin-chart.js?v=020f946065":"020f94606548e9e1e4ab64c45948b35d3498a81b","data/exam-media.js?v=5719b2b0e0":"5719b2b0e000fc5ec5264d2131d5594374859a96","data/neutral-alt.js?v=63437b41f4":"63437b41f47d496add9f1c8eda178b66006627f3","data/art.js?v=1dd8dd9d7b":"1dd8dd9d7bc38ec4858b5b9d4979043a05796a24","data/passages.js?v=82c0327caf":"82c0327caf7c9fccf9915e27c71e377b3b33148a","numbers.js?v=997b8744e4":"997b8744e462ddbc3bbd1416f8f9e42169d56c2c","data/games.js?v=39ad1d104a":"39ad1d104ad17c72f39fcf292422d3234c12c75f","data/confusers.js?v=9eb18a6a0b":"9eb18a6a0b7caf397b7762f5c92baccb887d1f5d","data/path.js?v=8c8c7d7e37":"8c8c7d7e37e1479343b959e9f21b482166e8fc02","data/finales.js?v=180ddbdff0":"180ddbdff0e350cfe77f10ac9c5e49574977142a","speakcheck.js?v=d34182f9d8":"d34182f9d89326a9071591449061fdba488c743e","fwmark.js?v=73fc51fa6f":"73fc51fa6f2abb2ee589fbbbdf0cf6d216fdb62c","pitch.js?v=16ceaf9821":"16ceaf9821272377753eb5ed9478a004104aa36b","app.js?v=fef10b3c13":"fef10b3c13be497a5420741df63d8251d46df967","data/hsk1-words.js?v=e052f26bf7":"e052f26bf7a9dbc018797938b9a0f28fdf208265","data/hsk1-grammar.js?v=13132a7cdf":"13132a7cdfed4a7b6375cbb4e415f3823b2655d7","data/hsk1-webs.js?v=42cedb4560":"42cedb45608b409f9428b89cf790611c230f5e23","data/hsk1-speak.js?v=05be984d84":"05be984d84dcc9b4a2e88115a937414e52eff6f1","data/hsk1-listen.js?v=250a298e10":"250a298e10037c7bc860577388c43deaedb8a28d","data/hsk1-exam.js?v=6259b2a138":"6259b2a1380d95da9c539ae90aad76d1fb818548","data/hsk2-words.js?v=a077018053":"a077018053097beaed8db64fe3dabe787958b57a","data/hsk2-grammar.js?v=f8d75d6c73":"f8d75d6c738dc43400ddaa1f72d92dbd74d97f69","data/hsk2-webs.js?v=23d3cb03c3":"23d3cb03c3d5df2f642422dbb4a18d15b8c0ef3c","data/hsk2-speak.js?v=3c0ad22be9":"3c0ad22be929bebe83fb651ee780b38bed4c0db1","data/hsk2-listen.js?v=7241ccf736":"7241ccf7366bc6fdea2a640239331442c84e9c1b","data/hsk2-exam.js?v=0ffdcb0047":"0ffdcb00476d761ec1e9c2500d89fb7de5a2a74b","data/hsk3-words.js?v=255fb1e5bb":"255fb1e5bb64235d2548dee6bedbdb89eabf4aca","data/hsk3-grammar.js?v=d8fd2864a0":"d8fd2864a080f111c69ea4dde55182d897ba54ea","data/hsk3-webs.js?v=6aec53b0fa":"6aec53b0fa229674303eb58f9f1b2c44e159a958","data/hsk3-speak.js?v=8f7a6a62c0":"8f7a6a62c04c08c7fee2e07fb60a24803ad9cde5","data/hsk3-listen.js?v=b8f6db6bd2":"b8f6db6bd2120b8b86689f702985502c3e97aa69","data/hsk3-exam.js?v=4cac3e835a":"4cac3e835a31f6212e821fd9ee8907d7c5d09b71","data/hsk4-words.js?v=7238b92cd6":"7238b92cd67898f324698ed0065c462d5da55539","data/hsk4-grammar.js?v=3de55398fa":"3de55398fa0da325e73339592d02f319378d3d68","data/hsk4-webs.js?v=8bb2ca73cb":"8bb2ca73cba080c1422e68872d12ce770a609bfe","data/hsk4-speak.js?v=059587e3c0":"059587e3c0e0070b635096d0709528c47a25a757","data/hsk4-listen.js?v=7f9b4c3392":"7f9b4c339254dd91504c584d933c2671d8163e5b","data/hsk4-exam.js?v=dbbedc1097":"dbbedc10973704c1a660495f0511fb2451fef598","data/hsk5-words.js?v=6d0b8d5f95":"6d0b8d5f954f64b44c00f5937165d39af21a325f","data/hsk5-grammar.js?v=a9a1dc144a":"a9a1dc144ab59ff2234f71f01a6d5a8f6b2ac91a","data/hsk5-webs.js?v=b46499cf49":"b46499cf499ae5984aa1ad75ad1421f4f4efce05","data/hsk5-speak.js?v=9602d3e725":"9602d3e725a8748cc81ff1aa96a163413fce4ec2","data/hsk5-listen.js?v=27fe3f38e5":"27fe3f38e5cc15dc8a8a1cf1c5115dcce6177e3b","data/hsk5-exam.js?v=fc51f959de":"fc51f959dea2bfa8fde7a7356138300e09bc35b3","data/path-scenes.js?v=cabc535d43":"cabc535d43555b6926b653717767838f60579cb6","data/speak-scenes.js?v=8fc79e5d01":"8fc79e5d0166f580e34f5c71040cfe9fe201bd00","data/exam-art.js?v=fe9c38d6ea":"fe9c38d6ea5055056c55aa18d16188e6034ee2df","data/journey-media.js?v=de53596394":"de535963940b1adb016029436f81d130cbbca2bc","vendor/qrcode-generator.js?v=4c79be1679":"4c79be1679603ef9691b98a90617aa1e534e93ef","data/grammar-spots.js?v=be18aef774":"be18aef774eb0c41cc2462ce20ca95f07ad95ea0","data/coverage.js?v=e39263d3fc":"e39263d3fc1cde9e5f0e856786eab770399ef877","styles.css?v=606b500455":"606b500455c9b61388668e71bec94ec4cdfab6fb","fonts/bricolage-latin-ext.woff2":"00f8bc232860e097f31a7a1148f33bc8da8ed2d4","fonts/bricolage-latin.woff2":"a6948112649b85af068db8a4c2a9e94aabb1519a","fonts/noto-serif-sc-500.woff2":"cc51f29ac26f4118ad684dd6c0755dd4b4f6ec97","fonts/noto-serif-sc-700.woff2":"0b6ea1ff97e982ed8c28c4032cfef3ffae52c17a","fonts/sourcesans-latin-ext.woff2":"d46ceab2e646d19c1b4738cb57d48983a359f1bc","fonts/sourcesans-latin.woff2":"233db0efd26b2629904fafc9281fb1e7f4641fee","icons/apple-touch-icon.png":"81c20a34ba8350ff3ad7a54c5556ada8839121c4","icons/icon-192.png":"867b61fde3f5a5778db4250d8b278668719a8d1d","icons/icon-512.png":"2008f21435ec1ff3fbf4da378b5f830b5f0ba6ca","icons/icon-maskable-512.png":"45aa4dcc6dbb3d4462de2b058042cf5712b70b38","manifest.webmanifest":"1a604180864c7f46ca44ad2cf29fb22cd8e1fb34"};   // the SHA-1 of each file of this version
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
