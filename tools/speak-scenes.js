/* Draws the backdrops of the Speak scenarios (one scene per scenario id, plus one for free chat) as 480x520 SVG pictures and writes them to
 * data/speak-scenes.js (window.SHANLU_SPEAK_SCENES = { id: { u: data URI, c: colour of the floor/counter at the foot of the picture } }).
 * The partner (Mingming) is drawn big, with a dark outline, a light halo and clothes that stand out from the wall. No text is drawn inside the pictures.
 *   node tools/speak-scenes.js          (--sheet writes /tmp/speak-*.svg for a look)
 * Only the top ~330 units are always visible (wide screens crop the rest), so people and key props live above that line. */
const fs = require('fs');
const path = require('path');
const INK = '#14212A';
const R = (x, y, w, h, f, x2 = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" ${x2}/>`;
const RR = (x, y, w, h, r, f, x2 = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${x2}/>`;
const C = (x, y, r, f, x2 = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${x2}/>`;
const E = (x, y, rx, ry, f, x2 = '') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}" ${x2}/>`;
const P = (d, f, x2 = '') => `<path d="${d}" fill="${f}" ${x2}/>`;
const L = (d, s, w = 3, x2 = '') => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${x2}/>`;
const G = (t, inner, op) => `<g transform="${t}"${op ? ` opacity="${op}"` : ''}>${inner}</g>`;
const svg = (inner, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 520" width="480" height="520" preserveAspectRatio="xMidYMin slice">${defs ? '<defs>' + defs + '</defs>' : ''}${inner}</svg>`;
const lg = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

// ---- the partner: big, outlined, haloed. x,y = centre of the head. acc: extra clothing drawn over the shirt (apron, coat, vest, scarf) or on the head
const person = (x, y, shirt, acc = '', o = {}) => {
  const hair = o.hair || INK, skin = o.skin || '#F2C9A0';
  let s = '';
  s += C(x, y + 70, 150, '#fff', 'opacity=".34"') + C(x, y + 70, 112, '#fff', 'opacity=".26"');                                   // halo
  s += P(`M${x - 104} ${y + 200}Q${x - 104} ${y + 92} ${x} ${y + 84}Q${x + 104} ${y + 92} ${x + 104} ${y + 200}z`, shirt, `stroke="${INK}" stroke-width="5" stroke-linejoin="round"`);
  s += acc;
  s += R(x - 15, y + 36, 30, 52, skin, `stroke="${INK}" stroke-width="4"`) + P(`M${x - 26} ${y + 84}Q${x} ${y + 112} ${x + 26} ${y + 84}z`, skin, `stroke="${INK}" stroke-width="4" stroke-linejoin="round"`);
  s += P(`M${x - 54} ${y - 4}Q${x - 58} ${y - 62} ${x} ${y - 62}Q${x + 58} ${y - 62} ${x + 54} ${y - 4}Q${x + 60} ${y + 44} ${x + 46} ${y + 58}L${x - 46} ${y + 58}Q${x - 60} ${y + 44} ${x - 54} ${y - 4}z`, hair, `stroke="${INK}" stroke-width="4" stroke-linejoin="round"`);   // hair behind
  s += C(x, y, 46, skin, `stroke="${INK}" stroke-width="4.5"`);
  s += P(`M${x - 48} ${y - 6}Q${x - 44} ${y - 52} ${x} ${y - 52}Q${x + 44} ${y - 52} ${x + 48} ${y - 6}Q${x + 26} ${y - 30} ${x - 4} ${y - 26}Q${x - 30} ${y - 24} ${x - 48} ${y - 6}z`, hair);        // fringe
  s += C(x - 16, y + 6, 4.6, INK) + C(x + 16, y + 6, 4.6, INK) + C(x - 14.5, y + 4.6, 1.5, '#fff') + C(x + 17.5, y + 4.6, 1.5, '#fff');
  s += E(x - 28, y + 20, 8, 5, '#F29C94', 'opacity=".6"') + E(x + 28, y + 20, 8, 5, '#F29C94', 'opacity=".6"');
  s += L(`M${x - 12} ${y + 22}Q${x} ${y + 32} ${x + 12} ${y + 22}`, INK, 3.6);
  if (o.glasses) s += `<g fill="none" stroke="${INK}" stroke-width="3.4"><circle cx="${x - 16}" cy="${y + 6}" r="12"/><circle cx="${x + 16}" cy="${y + 6}" r="12"/><path d="M${x - 4} ${y + 6}h8"/></g>`;
  if (o.hat) s += o.hat;
  return s;
};
const coat = (x, y, c = '#FFFFFF') => P(`M${x - 104} ${y + 200}Q${x - 104} ${y + 92} ${x - 22} ${y + 86}L${x} ${y + 200}z`, c, `stroke="${INK}" stroke-width="4"`) + P(`M${x + 104} ${y + 200}Q${x + 104} ${y + 92} ${x + 22} ${y + 86}L${x} ${y + 200}z`, c, `stroke="${INK}" stroke-width="4"`);
const apron = (x, y, c = '#F8FAF7') => P(`M${x - 62} ${y + 120}h124v90h-124z`, c, `stroke="${INK}" stroke-width="4"`) + L(`M${x - 62} ${y + 124}Q${x} ${y + 150} ${x + 62} ${y + 124}`, INK, 3);
const scarf = (x, y, c) => P(`M${x - 40} ${y + 84}Q${x} ${y + 120} ${x + 40} ${y + 84}L${x + 34} ${y + 118}Q${x} ${y + 140} ${x - 34} ${y + 118}z`, c, `stroke="${INK}" stroke-width="4"`);
const vest = (x, y, c) => P(`M${x - 98} ${y + 200}Q${x - 98} ${y + 100} ${x - 30} ${y + 92}L${x - 30} ${y + 200}z`, c, `stroke="${INK}" stroke-width="4"`) + P(`M${x + 98} ${y + 200}Q${x + 98} ${y + 100} ${x + 30} ${y + 92}L${x + 30} ${y + 200}z`, c, `stroke="${INK}" stroke-width="4"`);

// ---- shared props
const cloud = (x, y, s = 1, c = '#fff') => G(`translate(${x} ${y}) scale(${s})`, E(0, 4, 34, 11, c) + E(-15, -4, 18, 12, c) + E(12, -7, 20, 13, c), '.92');
const tree = (x, y, s, c = '#4D9A82') => G(`translate(${x} ${y}) scale(${s})`, R(-5, 10, 10, 60, '#8A6A4F') + C(0, -10, 38, c) + C(-16, -22, 14, '#fff', 'opacity=".14"'));
const plant = (x, y, s = 1) => G(`translate(${x} ${y}) scale(${s})`, P('M-16 0h32l-6 36h-20z', '#C2362B') + P('M0 0Q-34-30-18-52Q-6-30 0 0M0 0Q30-34 20-58Q4-30 0 0M0 0Q-4-46 4-64Q12-30 0 0', '#3C8670'));
const lamp = (x, y, c = '#F9D78A') => G(`translate(${x} ${y})`, R(-3, 0, 6, 70, '#6F8793') + P('M-30 0h60l-12-44h-36z', c, `stroke="${INK}" stroke-width="3"`) + E(0, 74, 22, 6, '#6F8793'));
const lantern = (x, y, c = '#C2362B', s = 1) => G(`translate(${x} ${y}) scale(${s})`, L('M0 -40V-18', INK, 2) + E(0, 0, 20, 24, c, `stroke="${INK}" stroke-width="2.5"`) + R(-9, -26, 18, 5, '#E9B44C') + R(-9, 20, 18, 5, '#E9B44C') + L('M-8 -18Q-14 0 -8 20M8 -18Q14 0 8 20', '#8E1F18', 1.6));
const window_ = (x, y, w, h, sky = '#A9D4EA') => RR(x, y, w, h, 8, sky, `stroke="#6B4E3A" stroke-width="8"`) + L(`M${x + w / 2} ${y}V${y + h}M${x} ${y + h / 2}H${x + w}`, '#6B4E3A', 6);
const frame = (x, y, w, h, f) => RR(x, y, w, h, 4, '#fff', 'stroke="#6B4E3A" stroke-width="6"') + R(x + 8, y + 8, w - 16, h - 16, f);
const shelf = (x, y, w) => R(x, y, w, 9, '#8A5A3B', `stroke="${INK}" stroke-width="2"`);
const counter = (y, top, body, h = 520) => R(0, y, 480, h - y, body) + R(0, y - 4, 480, 22, top, `stroke="${INK}" stroke-width="3"`) + R(0, y + 18, 480, 5, INK, 'opacity=".18"');
const bowl = (x, y, s = 1) => G(`translate(${x} ${y}) scale(${s})`, P('M-26 0h52q-4 26-26 26T-26 0z', '#fff', `stroke="${INK}" stroke-width="3"`) + L('M-12-8Q-18-20-10-30M2-8Q-4-20 4-32M16-8Q10-20 18-30', '#fff', 4, 'opacity=".95"'));
const cup = (x, y, s = 1) => G(`translate(${x} ${y}) scale(${s})`, P('M-16 0h30q-2 28-15 28T-16 0z', '#fff', `stroke="${INK}" stroke-width="3"`) + L('M14 4Q28 4 28 14T14 24', INK, 3) + L('M-5-8Q-10-18-4-28M5-8Q0-18 6-28', '#fff', 3.4));
const bird = (x, y) => L(`M${x} ${y}q9-12 18 0 9-12 18 0`, INK, 3);
const bld = (x, y, w, h, c, win = '#fff') => R(x, y, w, h, c) + Array.from({ length: Math.floor(h / 34) }, (_, r) => Array.from({ length: Math.floor(w / 28) }, (_, k) => R(x + 8 + k * 28, y + 10 + r * 34, 14, 18, win, 'opacity=".6"')).join('')).join('');

const S = {}, BASE = {};
const add = (id, base, inner, defs) => { S[id] = svg(inner, defs); BASE[id] = base; };

// ===== HSK 1 =====
add('cafe', '#9A6642',
  R(0, 0, 480, 520, '#F3D6AE') + window_(26, 54, 150, 170, '#9FD0E6') + bld(34, 120, 40, 100, '#6E9FB8') + C(142, 96, 15, '#F9DC7C') +
  RR(300, 44, 150, 100, 8, '#23453B', `stroke="#6B4E3A" stroke-width="8"`) + G('translate(375 94)', L('M-34 -10h54q-4 26-27 26T-34 -10z', '#F8FAF7', 4) + L('M20 -6q16 0 16 10t-16 10M-14 -22q-6-10 0-18M0 -22q-6-10 0-18', '#F8FAF7', 4)) +
  [[200, '#C2362B'], [70, '#E9A24B'], [420, '#C2362B']].map(([x, c]) => L(`M${x} 0V30`, '#6B4E3A', 2) + P(`M${x - 22} 52q22-30 44 0z`, c, `stroke="${INK}" stroke-width="2.5"`)).join('') +
  person(268, 168, '#1D6B58', apron(268, 168)) + counter(352, '#B97D54', '#8A5A3B') +
  G('translate(110 352)', P('M-30 0h60q-4-36-30-36T-30 0z', '#fff', `stroke="${INK}" stroke-width="3"`) + L('M30-14q18 0 18 14t-18 12', INK, 3.5) + R(-7 , -46, 14, 9, '#fff', `stroke="${INK}" stroke-width="2.5"`) + L('M-8-56q-8-12 0-22t0-16M8-56q-8-12 0-22t0-16', '#fff', 4)) +
  G('translate(400 352)', R(-30, -12, 60, 12, '#D8B089', `stroke="${INK}" stroke-width="2.5"`) + P('M-24-12v-14q24-24 48 0v14z', '#F4C7D2', `stroke="${INK}" stroke-width="3"`) + C(0, -36, 4.5, '#C2362B')));

add('intro', '#CFE0D6',
  R(0, 0, 480, 520, '#DCEBE3') + RR(40, 40, 400, 128, 12, '#fff', `stroke="#6F8793" stroke-width="7"`) + G('translate(240 104)', [-120, -40, 40, 120].map((x, i) => C(x, 0, 24, ['#C2362B', '#E9A24B', '#1D6B58', '#6A8FB5'][i], `stroke="${INK}" stroke-width="3"`) + L(`M${x - 12} 6Q${x} 16 ${x + 12} 6`, '#fff', 3)).join('')) +
  tree(46, 210, 1.1, '#6FB06A') + tree(434, 214, 1.1, '#6FB06A') +
  person(250, 176, '#C2362B', scarf(250, 176, '#F8FAF7')) + counter(356, '#B97D54', '#7A4F34') +
  RR(150, 372, 100, 40, 5, '#fff', `stroke="#C2362B" stroke-width="3"`) + L('M162 384h50M162 398h34', INK, 3, 'opacity=".55"') + G('translate(360 356)', RR(-26, -28, 52, 28, 4, '#F8E4CB', `stroke="${INK}" stroke-width="2.5"`) + L('M-14-14h28', INK, 3, 'opacity=".5"')));

add('shop', '#9A6642',
  R(0, 0, 480, 520, '#F4E4C8') + [78, 168, 258].map((y, r) => shelf(14, y + 50, 452) + Array.from({ length: 9 }, (_, i) => C(42 + i * 49, y + 30, 18, ['#C2362B', '#E9A24B', '#7DB56C', '#F7D054'][(i + r) % 4], `stroke="${INK}" stroke-width="2"`) + C(36 + i * 49, y + 23, 5, '#fff', 'opacity=".35"')).join('') + Array.from({ length: 5 }, (_, i) => RR(28 + i * 96, y + 60, 34, 16, 3, '#fff', `stroke="${INK}" stroke-width="1.6"`)).join('')).join('') +
  person(300, 176, '#3D6FA3', vest(300, 176, '#E9A24B')) + counter(352, '#B97D54', '#8A5A3B') +
  G('translate(104 352)', R(-40, -10, 80, 10, '#6F8793') + C(0, -38, 26, '#fff', `stroke="#6F8793" stroke-width="4"`) + L('M0-38l12-14', '#C2362B', 3.4)) + G('translate(400 352)', RR(-30, -34, 60, 34, 5, '#F8E4CB', `stroke="${INK}" stroke-width="3"`) + L('M-16-18h32', '#C2362B', 4)));

add('where', '#5F6B73',
  R(0, 0, 480, 520, '#C2E3F1') + C(404, 62, 28, '#F7D054') + cloud(90, 64, 1.1) + [[0, 150, '#E8C9A0', '#1D6B58'], [160, 160, '#F0D9B5', '#C2362B'], [320, 160, '#E6D3B8', '#E9A24B']].map(([x, w, c, a]) => R(x, 116, w, 250, c) + RR(x + 14, 128, w - 28, 40, 5, '#23453B') + C(x + w / 2, 148, 11, '#F8FAF7') + P(`M${x} 214h${w}l-10-34h-${w - 20}z`, a, `stroke="${INK}" stroke-width="2.5"`) + RR(x + 18, 238, w - 36, 100, 6, '#F8FAF7', 'opacity=".6"')).join('') +
  person(236, 190, '#C2362B', '') + R(0, 366, 480, 154, '#5F6B73') + R(0, 352, 480, 30, '#CDBB9B', `stroke="${INK}" stroke-width="3"`) + [0, 1, 2, 3, 4, 5, 6].map(i => R(14 + i * 70, 420, 42, 100, '#fff', 'opacity=".85"')).join('') +
  G('translate(60 300)', R(-4, -60, 8, 130, '#6F8793') + C(0, -70, 26, '#1D6B58', `stroke="${INK}" stroke-width="3"`) + L('M-12-70h24M6-80l8 10-8 10', '#fff', 4)));

add('family', '#C9A47C',
  R(0, 0, 480, 520, '#F3E3D0') + [[30, 40, '#9FD0E6'], [128, 30, '#F0C9A0'], [226, 44, '#F7B6C6'], [330, 32, '#B9D9CE']].map(([x, y, c]) => frame(x, y, 84, 100, c) + C(x + 42, y + 46, 18, '#F2C9A0') + P(`M${x + 14} ${y + 92}q28-44 56 0z`, '#6A8FB5')).join('') +
  lamp(432, 214) + RR(20, 276, 260, 100, 26, '#6A8FB5', `stroke="${INK}" stroke-width="4"`) + RR(10, 238, 280, 62, 26, '#5B7FA3', `stroke="${INK}" stroke-width="4"`) +
  person(180, 196, '#C2362B') + R(0, 380, 480, 140, '#C9A47C') + RR(60, 390, 150, 46, 10, '#8A5A3B', `stroke="${INK}" stroke-width="3"`) + cup(110, 388, .9) + cup(160, 388, .9) + plant(430, 372, 1.1) +
  G('translate(300 226)', R(-6, 50, 12, 70, '#8A6A4F') + P('M-40 120q0-60 40-60t40 60z', '#E9A24B', `stroke="${INK}" stroke-width="4"`) + C(0, 36, 26, '#F2C9A0', `stroke="${INK}" stroke-width="4"`) + P('M-26 30Q-24 6 0 6T26 30Q10 16 0 18T-26 30z', '#6B4E3A')));

add('plan', '#CDBB9B',
  R(0, 0, 480, 520, '#BFE3F0') + C(396, 70, 30, '#F9DC7C') + cloud(100, 78, 1.2) + P('M0 250Q110 200 230 236T480 220V520H0z', '#9CCDB2') + tree(70, 210, 1.7) + tree(410, 224, 1.5) + tree(226, 238, 1.0, '#6FB06A') +
  person(250, 176, '#C2362B', '') + R(0, 380, 480, 140, '#CDBB9B') + G('translate(240 372)', R(-150, -30, 300, 12, '#8A5A3B', `stroke="${INK}" stroke-width="3"`) + R(-150, -78, 300, 12, '#8A5A3B', `stroke="${INK}" stroke-width="3"`) + L('M-130-18V30M130-18V30M-130-78V-30M130-78V-30', '#6B4E3A', 8)) + bird(70, 120) + bird(380, 130));

add('phone', '#3B2F2A',
  R(0, 0, 480, 520, '#2A3350') + RR(300, 46, 140, 170, 8, '#16243A', `stroke="#6F8793" stroke-width="8"`) + C(370, 100, 24, '#F8E4CB') + C(382, 92, 21, '#16243A') + [[330, 70], [418, 150], [326, 176], [396, 192]].map(([x, y]) => C(x, y, 2.4, '#fff')).join('') +
  G('translate(60 70)', R(-4, 0, 8, 90, '#6F8793') + C(0, 100, 36, '#F9D78A', 'opacity=".25"') + C(0, 100, 20, '#F9D78A')) +
  person(220, 190, '#E9A24B', '', { hat: '' }) + R(0, 380, 480, 140, '#3B2F2A') + RR(10, 330, 330, 120, 18, '#6A8FB5', `stroke="${INK}" stroke-width="4"`) + RR(10, 296, 70, 150, 18, '#8FB0D0', `stroke="${INK}" stroke-width="4"`) +
  G('translate(330 250) rotate(-12)', RR(-34, -58, 68, 116, 12, INK, 'stroke="#B9D9CE" stroke-width="4"') + RR(-28, -50, 56, 100, 8, '#6AAE9A') + C(0, 34, 7, '#fff', 'opacity=".85"') + L('M-30-70q30-26 60 0M-46-86q46-40 92 0', '#B9D9CE', 3.4, 'opacity=".75"')));

add('weather', '#8A6A4F',
  R(0, 0, 480, 520, '#E6D9C8') + RR(44, 44, 392, 240, 8, '#9FB4C4', `stroke="#6B4E3A" stroke-width="10"`) + L('M240 44V284M44 164H436', '#6B4E3A', 6) + P('M54 284V210h60v-34h56v60h50v-90h66v70h46v-50h80v118z', '#5D7384', 'opacity=".85"') +
  Array.from({ length: 26 }, (_, i) => L(`M${58 + (i * 41) % 370} ${58 + (i * 59) % 210}l-7 20`, '#EAF5FA', 2.8, 'opacity=".9"')).join('') +
  person(130, 196, '#C2362B', scarf(130, 196, '#E9A24B')) + R(0, 380, 480, 140, '#8A6A4F') + R(0, 366, 480, 22, '#A87A55', `stroke="${INK}" stroke-width="3"`) + cup(250, 366, 1.1) +
  G('translate(400 380)', P('M0-110Q-52-104-60-48H60Q52-104 0-110z', '#C2362B', `stroke="${INK}" stroke-width="4"`) + L('M0-48V30Q0 46 -14 46', INK, 5)));

// ===== HSK 2 =====
add('way', '#5F6B73',
  R(0, 0, 480, 520, '#BEE2F1') + cloud(380, 60, 1.2) + bld(10, 90, 110, 270, '#D9B88F') + bld(130, 120, 90, 240, '#B7C8B0') + bld(330, 80, 140, 280, '#E5C9A6') +
  person(248, 176, '#3D6FA3', '', { glasses: false }) + R(0, 366, 480, 154, '#5F6B73') + R(0, 352, 480, 30, '#CDBB9B', `stroke="${INK}" stroke-width="3"`) + R(190, 400, 100, 120, '#F8FAF7', 'opacity=".25"') + [0, 1, 2, 3, 4, 5].map(i => R(20 + i * 78, 430, 44, 90, '#fff', 'opacity=".8"')).join('') +
  G('translate(60 300)', R(-4, -90, 8, 160, '#6F8793') + [[-70, '#C2362B', 1], [-40, '#1D6B58', -1]].map(([y, c, d]) => P(`M${d > 0 ? -2 : 2} ${y - 12}h${d * 56}l${d * 14} 12-${d * 14} 12h-${d * 56}z`, c, `stroke="${INK}" stroke-width="2.5"`)).join('')));

add('cafe2', '#7A4F34',
  R(0, 0, 480, 520, '#F2DDBE') + [60, 160, 260, 360, 440].map((x, i) => lantern(x, 50 + (i % 2) * 14, i % 2 ? '#E9A24B' : '#C2362B', 1)).join('') + L('M0 24Q240 56 480 24', INK, 2.5) +
  RR(30, 130, 120, 110, 8, '#23453B', `stroke="#6B4E3A" stroke-width="7"`) + G('translate(90 186)', bowl(0, -12, 1.3)) +
  person(300, 178, '#C2362B', apron(300, 178, '#F4E7CF')) + counter(352, '#B97D54', '#7A4F34') + bowl(110, 352, 1.3) + bowl(190, 352, 1.3) + G('translate(410 352)', R(-28, -42, 56, 42, '#6F8793', `stroke="${INK}" stroke-width="3"`) + L('M-12-48q-6-12 0-22M6-48q-6-12 0-22', '#fff', 4)));

add('pharmacy', '#9CB6AA',
  R(0, 0, 480, 520, '#E4F1EA') + [92, 176, 260].map((y, r) => shelf(14, y + 44, 190) + shelf(276, y + 44, 190) + Array.from({ length: 5 }, (_, i) => RR(24 + i * 36, y + 4 + (i % 2) * 6, 24, 40 - (i % 2) * 6, 4, ['#6AAE9A', '#E9A24B', '#fff', '#6A8FB5', '#C2362B'][(i + r) % 5], `stroke="${INK}" stroke-width="2"`) + RR(286 + i * 36, y + 8 + (i % 2) * 4, 24, 36 - (i % 2) * 4, 4, ['#E9A24B', '#fff', '#6AAE9A', '#C2362B', '#6A8FB5'][(i + r) % 5], `stroke="${INK}" stroke-width="2"`)).join('')).join('') +
  G('translate(240 56)', RR(-44, -36, 88, 72, 12, '#1D6B58', `stroke="${INK}" stroke-width="4"`) + R(-8, -26, 16, 52, '#fff') + R(-26, -8, 52, 16, '#fff')) +
  person(240, 196, '#E9A24B', coat(240, 196) + '') + counter(366, '#E8F0EA', '#9CB6AA') + G('translate(110 366)', RR(-26, -44, 52, 44, 6, '#fff', `stroke="${INK}" stroke-width="3"`) + R(-5, -34, 10, 24, '#C2362B') + R(-12, -27, 24, 10, '#C2362B')) + G('translate(380 366)', RR(-22, -50, 44, 50, 6, '#6AAE9A', `stroke="${INK}" stroke-width="3"`) + C(0, -26, 9, '#fff')));

add('hobby', '#C79A64',
  R(0, 0, 480, 520, '#C7E6F0') + R(0, 250, 480, 270, '#D7A06A') + R(0, 250, 480, 8, '#fff', 'opacity=".7"') + L('M0 330H480M240 250V520', '#fff', 5, 'opacity=".75"') +
  G('translate(80 130)', R(-5, 0, 10, 130, '#6F8793') + RR(-46, -62, 92, 64, 6, '#fff', `stroke="${INK}" stroke-width="4"`) + L('M-26-18h52', '#C2362B', 4) + L('M-26 0Q0 36 26 0', INK, 3)) +
  person(300, 178, '#C2362B', P('M-0 0', 'none')) + G('translate(300 300)', R(-110, 0, 220, 14, '#1D6B58', `stroke="${INK}" stroke-width="3"`)) + R(0, 380, 480, 140, '#B98050') +
  G('translate(400 372)', C(0, -34, 34, '#E9863B', `stroke="${INK}" stroke-width="4"`) + L('M-34-34h68M0-68V0M-24-58Q-10-34-24-10M24-58Q10-34 24-10', INK, 3)) + G('translate(150 380)', E(0, 0, 40, 8, INK, 'opacity=".2"') + R(-26, -30, 52, 30, '#6A8FB5', `stroke="${INK}" stroke-width="3"`)));

add('airport', '#5F6B73',
  R(0, 0, 480, 520, '#BFE0F0') + R(0, 90, 480, 230, '#E6EDF1') + R(0, 90, 480, 14, '#C2362B') + [0, 1, 2, 3, 4].map(i => RR(20 + i * 92, 130, 80, 150, 4, '#A9D4EA', `stroke="#6F8793" stroke-width="4"`)).join('') +
  G('translate(60 70)', P('M-30 0l60-16 18 6-18 10-4 18-8-14-34 6z', '#6F8793')) + G('translate(400 60)', P('M-30 0l60-16 18 6-18 10-4 18-8-14-34 6z', '#C2362B')) +
  G('translate(100 330)', RR(-70, -40, 140, 60, 18, '#E9B44C', `stroke="${INK}" stroke-width="4"`) + P('M-40-40l16-30h52l16 30z', '#F8E4CB', `stroke="${INK}" stroke-width="4"`) + C(-40, 24, 14, INK) + C(40, 24, 14, INK) + RR(-18, -82, 36, 14, 4, '#1D6B58')) +
  person(318, 186, '#1D6B58', vest(318, 186, '#E9A24B')) + R(0, 366, 480, 154, '#5F6B73') + R(0, 352, 480, 28, '#CDBB9B', `stroke="${INK}" stroke-width="3"`) + G('translate(420 352)', RR(-30, -64, 60, 64, 6, '#C2362B', `stroke="${INK}" stroke-width="3"`) + L('M-12-64V-82h24V-64', INK, 4)));

add('birthday', '#B07A5A',
  R(0, 0, 480, 520, '#F9E1E6') + [[60, 90, '#C2362B'], [120, 60, '#E9A24B'], [380, 70, '#6A8FB5'], [430, 110, '#1D6B58'], [330, 40, '#C2362B']].map(([x, y, c]) => L(`M${x} ${y + 30}Q${x - 8} ${y + 80} ${x + 6} ${y + 130}`, INK, 1.8) + E(x, y, 26, 32, c, `stroke="${INK}" stroke-width="3"`) + E(x - 8, y - 10, 6, 9, '#fff', 'opacity=".4"')).join('') + L('M0 20Q120 70 240 24T480 28', '#C2362B', 3) +
  [40, 100, 160, 220, 280, 340, 400, 450].map((x, i) => P(`M${x} ${30 + (i % 2) * 8}l14 4-8 18z`, ['#E9A24B', '#1D6B58', '#6A8FB5', '#C2362B'][i % 4])).join('') +
  person(300, 188, '#1D6B58', scarf(300, 188, '#F9D78A')) + R(0, 380, 480, 140, '#B07A5A') + R(0, 362, 480, 26, '#E9D3B8', `stroke="${INK}" stroke-width="3"`) +
  G('translate(130 362)', R(-62, -26, 124, 26, '#F4C7D2', `stroke="${INK}" stroke-width="3"`) + R(-46, -54, 92, 28, '#fff', `stroke="${INK}" stroke-width="3"`) + [-28, 0, 28].map(x => R(x - 3, -78, 6, 24, '#6A8FB5') + P(`M${x} -92q8 10 0 16-8-6 0-16z`, '#F7D054')).join('') + C(0, -60, 5, '#C2362B')));

add('exam', '#B98050',
  R(0, 0, 480, 520, '#E3EBDD') + RR(40, 44, 400, 160, 8, '#23453B', `stroke="#8A5A3B" stroke-width="10"`) + L('M70 90h120M70 120h200M70 150h90M300 80l30 30 50-50', '#F0F4EE', 4, 'opacity=".75"') + R(60, 206, 360, 8, '#8A5A3B') + R(120, 192, 30, 12, '#fff') + R(160, 192, 20, 12, '#E9A24B') +
  G('translate(404 270)', C(0, 0, 40, '#fff', `stroke="${INK}" stroke-width="4"`) + L('M0 0V-26M0 0l18 10', INK, 4)) + person(190, 196, '#C2362B', vest(190, 196, '#E9A24B'), { glasses: true }) +
  R(0, 372, 480, 148, '#C79A64') + RR(70, 358, 340, 34, 8, '#E9D3B8', `stroke="${INK}" stroke-width="3"`) + G('translate(150 358)', RR(-40, -36, 80, 38, 3, '#fff', `stroke="${INK}" stroke-width="3"`) + L('M-26-22h52M-26-10h34', '#C2362B', 3)) + G('translate(300 358)', R(-8, -34, 16, 34, '#E9A24B', `stroke="${INK}" stroke-width="3"`)));

add('trousers', '#9A7A5C',
  R(0, 0, 480, 520, '#F0E8F6') + L('M20 96H460', '#6F8793', 6) + [[50, '#3D6FA3'], [112, '#6A8FB5'], [354, '#1D6B58'], [416, '#3C3C44']].map(([x, c]) => L(`M${x} 96v-14`, '#6F8793', 4) + P(`M${x - 24} 100h48l-4 120h-16l-4-70-4 70h-16z`, c, `stroke="${INK}" stroke-width="3"`)).join('') +
  person(234, 190, '#C2362B', scarf(234, 190, '#F9D78A')) + counter(366, '#E8D8C0', '#9A7A5C') + G('translate(90 366)', R(-40, -14, 80, 14, '#6A8FB5', `stroke="${INK}" stroke-width="3"`) + R(-40, -28, 80, 14, '#3D6FA3', `stroke="${INK}" stroke-width="3"`)) + G('translate(390 366)', RR(-34, -58, 68, 58, 6, '#fff', `stroke="${INK}" stroke-width="3"`) + L('M-20-40h40M-20-26h26', '#C2362B', 3.4)));

// ===== HSK 3 =====
add('hotel', '#7A4F34',
  R(0, 0, 480, 520, '#F2E3CB') + RR(36, 50, 120, 150, 6, '#6B4E3A') + [0, 1, 2, 3].map(r => [0, 1, 2].map(c => RR(46 + c * 34, 62 + r * 34, 26, 26, 3, '#F9D78A', `stroke="${INK}" stroke-width="2"`) + L(`M${59 + c * 34} ${88 + r * 34}v8`, '#E9B44C', 3)).join('')).join('') +
  G('translate(400 80)', C(0, 0, 40, '#fff', `stroke="${INK}" stroke-width="4"`) + L('M0 0V-24M0 0l18 8', INK, 4)) + G('translate(400 160)', C(0, 0, 34, '#fff', `stroke="${INK}" stroke-width="4"`) + L('M0 0V-20M0 0l14 6', INK, 4)) +
  person(260, 190, '#1D6B58', vest(260, 190, '#C2362B') + '') + counter(360, '#B97D54', '#7A4F34') + G('translate(110 360)', E(0, 0, 36, 10, '#E9B44C', `stroke="${INK}" stroke-width="3"`) + P('M-26 0Q0-34 26 0z', '#E9B44C', `stroke="${INK}" stroke-width="3"`) + C(0, -30, 5, '#E9B44C', `stroke="${INK}" stroke-width="2.5"`)) + G('translate(400 360)', RR(-30, -44, 60, 44, 5, '#F8E4CB', `stroke="${INK}" stroke-width="3"`) + C(0, -22, 8, '#E9B44C')));

add('doctor', '#B8D3CF',
  R(0, 0, 480, 520, '#E3F1F0') + G('translate(76 90)', RR(-44, -44, 88, 88, 14, '#fff', `stroke="${INK}" stroke-width="4"`) + R(-9, -30, 18, 60, '#C2362B') + R(-30, -9, 60, 18, '#C2362B')) +
  RR(330, 50, 120, 150, 8, '#fff', `stroke="#6F8793" stroke-width="6"`) + L('M350 90h80M350 114h60M350 138h72M350 162h40', '#6AAE9A', 5) + G('translate(60 220)', plant(0, 0, 1.1)) +
  person(230, 190, '#6A8FB5', coat(230, 190), { glasses: true }) + G('translate(230 330)', P('M-60 0Q0 56 60 0', 'none', `stroke="${INK}" stroke-width="6"`) + C(-60, 0, 8, '#6F8793') + C(60, 0, 8, '#6F8793')) + counter(372, '#E8F0EA', '#B8D3CF') + G('translate(110 372)', RR(-30, -22, 60, 22, 5, '#fff', `stroke="${INK}" stroke-width="3"`) + L('M-18-11h36', '#C2362B', 4)) + G('translate(390 372)', RR(-24, -50, 48, 50, 6, '#6AAE9A', `stroke="${INK}" stroke-width="3"`) + C(0, -26, 9, '#fff')));

add('weekend', '#C9A47C',
  R(0, 0, 480, 520, '#F3E3D0') + RR(36, 50, 190, 160, 8, '#fff', `stroke="#6B4E3A" stroke-width="7"`) + R(36, 50, 190, 36, '#C2362B') + [0, 1, 2, 3, 4, 5, 6].map(i => [0, 1, 2].map(r => C(54 + i * 24, 108 + r * 30, 7, (i === 5 || i === 6) && r === 1 ? '#E9A24B' : '#DDE5DF')).join('')).join('') +
  RR(270, 54, 170, 130, 8, '#BCDDEB', `stroke="#6B4E3A" stroke-width="7"`) + P('M276 184l40-60 30 34 30-48 54 74z', '#7DB56C') + C(400, 94, 14, '#F7D054') +
  person(300, 214, '#1D6B58', '', {}) + R(0, 386, 480, 134, '#C9A47C') + RR(14, 346, 300, 80, 24, '#6A8FB5', `stroke="${INK}" stroke-width="4"`) + RR(330, 330, 130, 76, 10, '#fff', `stroke="${INK}" stroke-width="3"`) + L('M344 350h100M344 366h70M344 382h86', '#6AAE9A', 4));

add('moving', '#B79A78',
  R(0, 0, 480, 520, '#EFE6D8') + window_(300, 54, 140, 160, '#A9D4EA') + R(0, 380, 480, 140, '#C9AE86') + L('M0 396H480', '#B79A78', 3) +
  person(180, 204, '#C2362B', P('M0 0', 'none')) + [[330, 330, 100, 90, '#C98B4A'], [400, 270, 70, 70, '#D9A464'], [60, 350, 120, 80, '#D9A464']].map(([x, y, w, h, c]) => RR(x, y, w, h, 4, c, `stroke="${INK}" stroke-width="4"`) + R(x + w / 2 - 14, y, 28, 14, '#F2E3CB', `stroke="${INK}" stroke-width="2.5"`)).join('') +
  G('translate(250 354)', RR(-70, -40, 140, 40, 6, '#D9A464', `stroke="${INK}" stroke-width="4"`) + R(-14, -40, 28, 12, '#F2E3CB', `stroke="${INK}" stroke-width="2.5"`)) + plant(450, 370, 1.1) + G('translate(60 240)', R(-3, 0, 6, 100, '#8A6A4F') + L('M-30 0h60', '#8A6A4F', 6) + C(0, 20, 6, '#E9A24B')));

add('train', '#6F7B83',
  R(0, 0, 480, 520, '#BFE0F0') + cloud(90, 50, 1.2) + cloud(380, 74, .9) + P('M0 240Q100 180 220 226T480 200V520H0z', '#9CCDB2') +
  G('translate(0 130)', P('M0 0h390q60 0 90 70v40H0z', '#F8FAF7', `stroke="${INK}" stroke-width="4"`) + R(0, 70, 480, 12, '#C2362B') + [0, 1, 2, 3].map(i => RR(24 + i * 90, 20, 70, 34, 6, '#A9CBE8', `stroke="${INK}" stroke-width="3"`)).join('') + P('M392 14q50 6 70 40H392z', '#A9CBE8', `stroke="${INK}" stroke-width="3"`)) +
  person(190, 218, '#3D6FA3', vest(190, 218, '#E9A24B'), { hat: P('M-52-34h104q-6-34-52-34t-52 34z', '#3D6FA3', `transform="translate(190 218)" stroke="${INK}" stroke-width="4"`) }) +
  R(0, 380, 480, 140, '#6F7B83') + R(0, 366, 480, 22, '#CDBB9B', `stroke="${INK}" stroke-width="3"`) + R(0, 396, 480, 8, '#E9B44C') + G('translate(400 366)', RR(-28, -56, 56, 56, 6, '#C2362B', `stroke="${INK}" stroke-width="3"`) + L('M-12-56V-72h24V-56', INK, 4)));

add('school', '#C79A64',
  R(0, 0, 480, 520, '#C7E6F0') + C(410, 66, 28, '#F9DC7C') + cloud(110, 70, 1.1) + R(40, 110, 400, 180, '#EBDCC0') + R(24, 96, 432, 22, '#C2362B') + P('M10 98l36-44h388l36 44z', '#8E1F18') + [0, 1, 2, 3].map(i => RR(66 + i * 92, 150, 56, 70, 4, '#A9CBE8', `stroke="${INK}" stroke-width="3"`)).join('') +
  tree(36, 250, 1.3) + tree(446, 254, 1.3) + person(240, 222, '#C2362B', '') + R(0, 390, 480, 130, '#CDBB9B') + R(0, 376, 480, 24, '#E4D8C2', `stroke="${INK}" stroke-width="3"`) + G('translate(110 376)', RR(-40, -44, 80, 44, 4, '#fff', `stroke="${INK}" stroke-width="3"`) + L('M-24-26h48M-24-14h30', '#6A8FB5', 4)) + G('translate(380 376)', RR(-26, -40, 52, 40, 3, '#6A8FB5', `stroke="${INK}" stroke-width="3"`) + L('M-14-20h28', '#fff', 4)));

add('exchange', '#9A7A5C',
  R(0, 0, 480, 520, '#E9F0F6') + L('M20 90H460', '#6F8793', 6) + [[56, '#6A8FB5'], [128, '#C2362B'], [350, '#1D6B58'], [422, '#E9A24B']].map(([x, c]) => L(`M${x} 90v-12`, '#6F8793', 4) + P(`M${x - 38} 100l16-10h44l16 10-8 18-12-8v78h-36v-78l-12 8z`, c, `stroke="${INK}" stroke-width="3"`)).join('') +
  person(240, 194, '#3D6FA3', vest(240, 194, '#F9D78A')) + counter(366, '#E8D8C0', '#9A7A5C') + G('translate(110 366)', RR(-34, -52, 68, 52, 5, '#fff', `stroke="${INK}" stroke-width="3"`) + L('M-20-36h40M-20-22h28', '#C2362B', 3.5)) + G('translate(390 366)', P('M-34 0v-46l16-10h36l16 10v46z', '#C2362B', `stroke="${INK}" stroke-width="3"`)));

add('abroad', '#3B3560',
  R(0, 0, 480, 520, '#3A3660') + [[40, 40], [110, 90], [160, 30], [380, 36], [440, 100], [300, 80], [60, 150], [430, 170]].map(([x, y]) => C(x, y, 2.6, '#fff')).join('') +
  G('translate(400 90)', C(0, 0, 50, '#6AAE9A', `stroke="${INK}" stroke-width="4"`) + P('M-30-14q16-10 26 6t-10 22q-16-6-16-28M10-30q20 0 24 20-8 10-24 0z', '#7DB56C') + L('M-50 0H50', '#fff', 2, 'opacity=".5"')) +
  person(180, 196, '#E9A24B', scarf(180, 196, '#C2362B')) + R(0, 380, 480, 140, '#4A4378') + R(0, 366, 480, 22, '#6B5FA0', `stroke="${INK}" stroke-width="3"`) +
  G('translate(340 366)', RR(-86, -140, 172, 120, 10, INK, 'stroke="#B9D9CE" stroke-width="5"') + RR(-78, -132, 156, 104, 6, '#6AAE9A') + C(0, -92, 20, '#F2C9A0', `stroke="${INK}" stroke-width="3"`) + P('M-30-30q30-52 60 0z', '#C2362B', `stroke="${INK}" stroke-width="3"`) + R(-92, -20, 184, 14, '#6F8793', `stroke="${INK}" stroke-width="3"`)) + cup(80, 366, 1));

// ===== HSK 4 =====
add('interview', '#5F6B73',
  R(0, 0, 480, 520, '#DCE6EC') + window_(300, 52, 150, 170, '#A9D4EA') + cloud(338, 104, .8) + G('translate(84 96)', C(0, 0, 40, '#fff', `stroke="${INK}" stroke-width="4"`) + L('M0 0V-24M0 0l16 10', INK, 4) + C(0, 0, 3.5, INK)) + frame(36, 156, 110, 76, '#E9D9A6') +
  person(240, 190, '#F8FAF7', coat(240, 190, '#2B3F5C') + P('M232 280h16l-4 48-4 10-4-10z', '#C2362B', `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`), { glasses: true }) +
  counter(372, '#B97D54', '#7A5A44') + G('translate(108 372)', RR(-44, -34, 88, 34, 4, '#E9D9A6', `stroke="${INK}" stroke-width="3"`) + RR(-44, -42, 34, 10, 3, '#E9D9A6', `stroke="${INK}" stroke-width="3"`) + L('M-28-18h56M-28-8h38', '#8A6A4F', 3)) + G('translate(390 372)', RR(-38, -12, 76, 12, 3, '#fff', `stroke="${INK}" stroke-width="3"`) + L('M-24-6h40', '#6A8FB5', 3)) + cup(310, 372, 1));

add('rent', '#C9A47C',
  R(0, 0, 480, 520, '#F3E6D2') + R(0, 372, 480, 148, '#C9A47C') + L('M0 372H480', '#A8845A', 4) + window_(34, 54, 150, 150, '#A9D4EA') + cloud(70, 100, .8) +
  G('translate(400 108)', P('M-48-6L0-48 48-6z', '#C2362B', `stroke="${INK}" stroke-width="4" stroke-linejoin="round"`) + RR(-36, -6, 72, 62, 3, '#fff', `stroke="${INK}" stroke-width="4"`) + RR(-9, 20, 18, 36, 2, '#8A5A3B') + RR(-28, 6, 14, 14, 2, '#A9CBE8') + RR(14, 6, 14, 14, 2, '#A9CBE8')) +
  RR(14, 320, 170, 76, 24, '#1D6B58', `stroke="${INK}" stroke-width="4"`) + RR(24, 290, 150, 46, 18, '#2C8A72', `stroke="${INK}" stroke-width="4"`) + plant(450, 372, 1.1) +
  person(260, 196, '#6A8FB5', vest(260, 196, '#E9B44C')) +
  G('translate(386 330) rotate(-24)', C(0, 0, 18, 'none', 'stroke="#E9B44C" stroke-width="8"') + C(0, 0, 18, 'none', `stroke="${INK}" stroke-width="2" opacity=".5"`) + L('M18 0H84M64 0v18M78 0v14', '#E9B44C', 8) + L('M18 0H84', INK, 1.6, 'opacity=".4"')));

add('parcel', '#B79A78',
  R(0, 0, 480, 520, '#EFE3CE') + shelf(26, 150, 150) + shelf(26, 250, 150) + RR(36, 104, 52, 46, 3, '#D9A464', `stroke="${INK}" stroke-width="3"`) + RR(96, 118, 44, 32, 3, '#C98B4A', `stroke="${INK}" stroke-width="3"`) + RR(40, 206, 64, 44, 3, '#C98B4A', `stroke="${INK}" stroke-width="3"`) + RR(112, 214, 50, 36, 3, '#D9A464', `stroke="${INK}" stroke-width="3"`) +
  RR(300, 56, 150, 62, 8, '#1D6B58', `stroke="${INK}" stroke-width="4"`) + RR(342, 70, 66, 36, 3, '#fff') + L('M342 70l33 20 33-20', INK, 2.5) +
  person(250, 196, '#1D6B58', vest(250, 196, '#E9B44C')) +
  counter(372, '#D8C3A0', '#B79A78') + G('translate(104 372)', RR(-44, -22, 88, 22, 5, '#6F8793', `stroke="${INK}" stroke-width="3"`) + RR(-34, -36, 68, 14, 4, '#E4D8C2', `stroke="${INK}" stroke-width="3"`) + C(0, -11, 6, '#fff')) +
  G('translate(392 372)', RR(-52, -58, 104, 58, 4, '#D9A464', `stroke="${INK}" stroke-width="4"`) + R(-9, -58, 18, 58, '#F2E3CB') + RR(16, -44, 30, 22, 2, '#fff', `stroke="${INK}" stroke-width="2"`) + L('M21-36h20M21-30h14', '#6A8FB5', 2.5)));

add('late', '#5F6B73',
  R(0, 0, 480, 520, '#C7DDE9') + cloud(100, 70, 1.1) + cloud(400, 110, .9) + bld(18, 160, 80, 230, '#9DB3C4') + bld(104, 210, 60, 180, '#8FA9BC') + bld(384, 150, 84, 240, '#8FA9BC') + bld(330, 230, 50, 160, '#9DB3C4') +
  G('translate(240 66)', C(0, 0, 38, '#fff', `stroke="${INK}" stroke-width="4"`) + L('M0 0V-26M0 0l-18 10', INK, 4) + C(0, 0, 3.5, INK) + P('M-14-46l14-12 14 12z', '#C2362B', `stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"`)) +
  person(240, 196, '#E9A24B', scarf(240, 196, '#C2362B')) + R(0, 392, 480, 128, '#5F6B73') + R(0, 386, 480, 10, '#CDBB9B', `stroke="${INK}" stroke-width="3"`) + L('M0 486H480', '#F2E3CB', 5, 'stroke-dasharray="26 18"') +
  [[84, '#C2362B'], [240, '#E9A24B'], [396, '#3D6FA3']].map(([x, c]) => RR(x - 56, 438, 112, 36, 10, c, `stroke="${INK}" stroke-width="4"`) + RR(x - 34, 410, 68, 34, 12, c, `stroke="${INK}" stroke-width="4"`) + RR(x - 26, 417, 52, 20, 5, '#BFE0F0') + C(x - 32, 476, 12, INK) + C(x + 32, 476, 12, INK) + C(x - 32, 476, 5, '#CFD8DC') + C(x + 32, 476, 5, '#CFD8DC') + C(x + 54, 452, 4, '#F9D78A')).join(''));

add('booking', '#7A4F34',
  R(0, 0, 480, 520, '#F2D9B5') + lantern(70, 84, '#C2362B', 1.2) + lantern(410, 84, '#C2362B', 1.2) + lantern(240, 46, '#E9A24B', .9) + RR(30, 150, 100, 130, 6, '#3B3530', `stroke="#8A5A3B" stroke-width="6"`) + L('M46 180h64M46 204h48M46 228h60M46 252h36', '#F2E3CB', 4) +
  RR(350, 150, 100, 130, 6, '#F8E4CB', `stroke="#8A5A3B" stroke-width="6"`) + C(400, 200, 26, '#C2362B') + L('M386 200h28M400 186v28', '#F8E4CB', 4) +
  person(240, 192, '#C2362B', apron(240, 192)) + counter(372, '#B97D54', '#7A4F34') +
  G('translate(110 372)', P('M-46-4Q-24-16 0-4Q24-16 46-4V-34Q24-46 0-34Q-24-46-46-34z', '#fff', `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`) + L('M0-34V-4M-34-24h24M-34-14h20M10-24h24M10-14h18', '#8A6A4F', 2.5)) + bowl(390, 372, 1.1));

add('visa', '#9CB6AA',
  R(0, 0, 480, 520, '#E4EFEA') + G('translate(88 106)', C(0, 0, 52, '#6AAE9A', `stroke="${INK}" stroke-width="4"`) + P('M-34-18q18-12 28 6t-12 24q-18-8-16-30M10-34q22 2 26 22-8 12-26 2z', '#7DB56C') + L('M-52 0H52M0-52Q-22 0 0 52M0-52Q22 0 0 52', '#fff', 2, 'opacity=".55"')) +
  R(386, 40, 6, 170, '#6F8793') + P('M392 46h62v44h-62z', '#C2362B', `stroke="${INK}" stroke-width="3"`) + C(423, 68, 9, '#F9D78A') +
  person(240, 192, '#3D6FA3', vest(240, 192, '#6F8793'), { glasses: true }) + counter(372, '#E8F0EA', '#9CB6AA') +
  G('translate(104 372)', RR(-32, -66, 64, 66, 4, '#1F3E6B', `stroke="${INK}" stroke-width="3"`) + C(0, -40, 13, 'none', 'stroke="#E9B44C" stroke-width="3"') + L('M-13-40h26M0-53V-27', '#E9B44C', 2)) +
  G('translate(392 372)', RR(-26, -56, 52, 28, 6, '#8A5A3B', `stroke="${INK}" stroke-width="3"`) + R(-5, -30, 10, 22, '#6F8793', `stroke="${INK}" stroke-width="2"`) + RR(-22, -10, 44, 10, 3, '#C2362B', `stroke="${INK}" stroke-width="3"`)));

add('coach', '#6AAE9A',
  R(0, 0, 480, 520, '#DDEEE8') + RR(30, 60, 140, 190, 8, '#BFE0F0', `stroke="#6F8793" stroke-width="6"`) + L('M60 220L120 90M90 226L150 96', '#fff', 6, 'opacity=".6"') + G('translate(404 96)', C(0, 0, 38, '#fff', `stroke="${INK}" stroke-width="4"`) + L('M0 0V-24M0 0l18 8', INK, 4)) + R(0, 388, 480, 132, '#C9A47C') + L('M0 388H480', '#A8845A', 4) +
  person(250, 196, '#E9A24B', '') + P('M204 176Q250 160 296 176L296 188Q250 172 204 188z', '#C2362B', `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`) +
  G('translate(96 424)', R(-44, -5, 88, 10, '#6F8793', `stroke="${INK}" stroke-width="2"`) + RR(-58, -22, 18, 44, 4, INK) + RR(40, -22, 18, 44, 4, INK) + RR(-66, -14, 10, 28, 3, '#6F8793') + RR(56, -14, 10, 28, 3, '#6F8793')) +
  RR(160, 462, 190, 24, 8, '#6A8FB5', `stroke="${INK}" stroke-width="3"`) + G('translate(412 444)', RR(-44, -14, 88, 14, 4, '#6F8793', `stroke="${INK}" stroke-width="3"`) + RR(-30, -46, 60, 32, 5, '#E4D8C2', `stroke="${INK}" stroke-width="3"`) + L('M-18-30h36', '#C2362B', 4)));

add('cheer', '#CDBB9B',
  R(0, 0, 480, 520, '#F6E3C4') + window_(30, 50, 150, 150, '#26324F') + C(68, 92, 15, '#F9DC7C') + C(148, 80, 2.4, '#fff') + C(130, 150, 2.4, '#fff') + C(70, 160, 2.4, '#fff') + lamp(436, 130, '#F9D78A') +
  G('translate(370 96)', P('M0-24L7-8 25-6 12 6 16 24 0 15-16 24-12 6-25-6-7-8z', '#F9D78A', `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`)) +
  person(240, 196, '#6A8FB5', scarf(240, 196, '#F9D78A')) + counter(372, '#B97D54', '#8A5A3B') +
  G('translate(100 372)', RR(-42, -18, 84, 18, 3, '#C2362B', `stroke="${INK}" stroke-width="3"`) + RR(-36, -36, 72, 18, 3, '#3D6FA3', `stroke="${INK}" stroke-width="3"`) + RR(-46, -54, 92, 18, 3, '#E9B44C', `stroke="${INK}" stroke-width="3"`)) + cup(390, 372, 1.1) +
  G('translate(382 262)', P('M0 14C-34-12-24-40 0-24 24-40 34-12 0 14z', '#C2362B', `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"`)));

const pagodaSvg = () => [0, 1, 2, 3, 4].map(i => { const w = 40 - i * 7, y = -i * 26; return R(-w + 6, y - 16, 2 * w - 12, 16, '#EBDCC0', `stroke="${INK}" stroke-width="2"`) + P(`M${-w - 10} ${y - 15}Q${-w} ${y - 18} ${-w + 6} ${y - 30}H${w - 6}Q${w} ${y - 18} ${w + 10} ${y - 15}z`, '#7A3B22', `stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"`); }).join('') + R(-2, -148, 4, 20, '#7A3B22');
// ===== HSK 5 =====
const cap = (x, y) => P(`M${x - 40} ${y - 44}Q${x} ${y - 90} ${x + 40} ${y - 44}L${x + 34} ${y - 30}H${x - 34}z`, '#fff', `stroke="${INK}" stroke-width="4" stroke-linejoin="round"`) + R(x - 5, y - 70, 10, 26, '#C2362B') + R(x - 13, y - 62, 26, 10, '#C2362B');
const mask = (x, y) => L(`M${x - 40} ${y + 6}L${x - 26} ${y + 16}M${x + 40} ${y + 6}L${x + 26} ${y + 16}`, INK, 3) + RR(x - 28, y + 10, 56, 32, 10, '#CFE9F2', `stroke="${INK}" stroke-width="3.5"`) + L(`M${x - 18} ${y + 22}H${x + 18}M${x - 18} ${y + 30}H${x + 18}`, '#8FB8C8', 2.5);
const hardhat = (x, y) => P(`M${x - 48} ${y - 36}Q${x - 44} ${y - 84} ${x} ${y - 84}Q${x + 44} ${y - 84} ${x + 48} ${y - 36}z`, '#F2B632', `stroke="${INK}" stroke-width="4" stroke-linejoin="round"`) + RR(x - 58, y - 40, 116, 12, 6, '#F2B632', `stroke="${INK}" stroke-width="4"`) + R(x - 5, y - 82, 10, 40, '#E39A18');
const sunhat = (x, y) => E(x, y - 42, 84, 16, '#F2D07A', `stroke="${INK}" stroke-width="4"`) + P(`M${x - 44} ${y - 44}Q${x - 40} ${y - 88} ${x} ${y - 88}Q${x + 40} ${y - 88} ${x + 44} ${y - 44}z`, '#F2D07A', `stroke="${INK}" stroke-width="4" stroke-linejoin="round"`) + R(x - 44, y - 56, 88, 9, '#C2362B');
const heart = (x, y, s = 1, c = '#C2362B') => G(`translate(${x} ${y}) scale(${s})`, P('M0 14C-34-12-24-40 0-24 24-40 34-12 0 14z', c, `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"`));
const box = (x, y, w, h) => RR(x, y, w, h, 3, '#D9A464', `stroke="${INK}" stroke-width="3"`) + R(x + w / 2 - 7, y, 14, h, '#EBC48C') ;

add('refund', '#9A7A5C',
  R(0, 0, 480, 520, '#F3E6D2') + shelf(26, 160, 150) + shelf(300, 160, 150) + RR(36, 112, 48, 48, 3, '#D9A464', `stroke="${INK}" stroke-width="3"`) + RR(94, 124, 44, 36, 3, '#C98B4A', `stroke="${INK}" stroke-width="3"`) + RR(312, 114, 56, 46, 3, '#C98B4A', `stroke="${INK}" stroke-width="3"`) + RR(380, 128, 52, 32, 3, '#D9A464', `stroke="${INK}" stroke-width="3"`) +
  G('translate(240 78)', RR(-72, -38, 144, 76, 12, '#C2362B', `stroke="${INK}" stroke-width="4"`) + L('M-26 8a26 26 0 1 1 10 22', '#fff', 8) + P('M-36 30l-4-24 22 10z', '#fff')) +
  person(240, 196, '#C2362B', vest(240, 196, '#F8FAF7')) + counter(372, '#D8C3A0', '#9A7A5C') +
  G('translate(110 372)', P('M-30 0h60l-6-46h-48z', '#8FA3B5', `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"`) + RR(-14, -58, 28, 12, 4, '#6F8793', `stroke="${INK}" stroke-width="3"`) + P('M30-34q24-6 22-26', 'none', `stroke="${INK}" stroke-width="5"`) + L('M-6-44l6 14-8 10 8 12', '#C2362B', 3.5)) +
  G('translate(392 372)', P('M-26 0V-70h52V0l-8-7-8 7-9-7-9 7-9-7-9 7z', '#fff', `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`) + L('M-15-54h30M-15-42h30M-15-30h18', '#6A8FB5', 3) + C(10, -20, 8, 'none', 'stroke="#C2362B" stroke-width="3"')));

add('clinic', '#A9C9CF',
  R(0, 0, 480, 520, '#DCEEF2') + RR(300, 46, 150, 76, 8, '#14212A', `stroke="#6F8793" stroke-width="5"`) + [0, 1, 2].map(i => RR(318 + i * 44, 62, 34, 44, 4, 'none', 'stroke="#7BE0A2" stroke-width="3.5"') + L(`M${326 + i * 44} 84h18`, '#7BE0A2', 3.5)).join('') +
  G('translate(80 96)', RR(-40, -40, 80, 80, 12, '#fff', `stroke="${INK}" stroke-width="4"`) + R(-8, -28, 16, 56, '#2C8A72') + R(-28, -8, 56, 16, '#2C8A72')) + RR(30, 170, 130, 12, 5, '#8FA3B5', `stroke="${INK}" stroke-width="3"`) + L('M44 182v56M146 182v56', '#6F8793', 5) +
  person(240, 192, '#2C8A72', '', { hat: cap(240, 192) + mask(240, 192) }) + counter(372, '#E8F0EA', '#A9C9CF') +
  RR(110, 238, 260, 134, 8, '#BFE0F0', `stroke="#6F8793" stroke-width="4" opacity=".4"`) +
  G('translate(100 372)', RR(-34, -52, 68, 52, 5, '#fff', `stroke="${INK}" stroke-width="3"`) + RR(-12, -58, 24, 10, 3, '#8FA3B5', `stroke="${INK}" stroke-width="2.5"`) + L('M-22-34h44M-22-22h30', '#6AAE9A', 3.5)) +
  G('translate(392 372)', L('M-30-14l50-24', '#fff', 8) + L('M-30-14l50-24', INK, 2, 'opacity=".5"') + C(-32, -13, 9, '#C2362B', `stroke="${INK}" stroke-width="3"`)));

add('bank', '#8E9AAA',
  R(0, 0, 480, 520, '#E6ECF4') + G('translate(94 116)', C(0, 0, 70, '#8E9AAA', `stroke="${INK}" stroke-width="5"`) + C(0, 0, 50, '#B9C4D2', `stroke="${INK}" stroke-width="3"`) + C(0, 0, 14, '#E9B44C', `stroke="${INK}" stroke-width="3"`) + L('M0-48V-14M0 14V48M-48 0H-14M14 0H48M-34-34L-10-10M10 10L34 34M-34 34L-10 10M10-10L34-34', INK, 4)) +
  RR(350, 54, 100, 160, 10, '#3A4A5E', `stroke="${INK}" stroke-width="4"`) + RR(364, 70, 72, 48, 5, '#9FD0E6', `stroke="${INK}" stroke-width="3"`) + RR(380, 132, 40, 8, 2, '#14212A') + G('translate(400 168)', [0, 1, 2].map(r => [0, 1, 2].map(c => RR(-24 + c * 18, r * 12, 12, 8, 2, '#C9D3DF')).join('')).join('')) +
  person(240, 192, '#1F3E6B', coat(240, 192, '#2B3F5C') + P('M232 280h16l-4 48-4 10-4-10z', '#E9B44C', `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`), { glasses: true }) + counter(372, '#E8F0EA', '#8E9AAA') +
  G('translate(104 372)', RR(-34, -52, 68, 52, 5, '#1F3E6B', `stroke="${INK}" stroke-width="3"`) + C(0, -28, 13, 'none', 'stroke="#E9B44C" stroke-width="3"') + L('M-13-28h26M0-41V-15', '#E9B44C', 2)) +
  G('translate(392 372)', [0, 1, 2].map(i => E(0, -6 - i * 9, 22, 7, '#E9B44C', `stroke="${INK}" stroke-width="2.5"`)).join('') + RR(-54, -22, 26, 18, 3, '#F8FAF7', `stroke="${INK}" stroke-width="2.5"`) + C(-41, -13, 4, '#6A8FB5')));

add('meeting', '#6F7B83',
  R(0, 0, 480, 520, '#E4EBF0') + window_(30, 50, 140, 160, '#A9D4EA') + bld(40, 130, 34, 80, '#8FA9BC') + bld(86, 100, 40, 110, '#7E98AE') + bld(134, 142, 28, 68, '#9DB3C4') + cloud(110, 84, .7) +
  RR(262, 40, 190, 128, 8, '#fff', `stroke="#6F8793" stroke-width="6"`) + [[286, 130, 38], [326, 112, 56], [366, 96, 72], [406, 82, 86]].map(([x, y, h]) => RR(x, 156 - h, 28, h, 3, '#6A8FB5', `stroke="${INK}" stroke-width="2.5"`)).join('') + L('M282 140L342 112 384 100 440 70', '#C2362B', 5) + P('M440 70l-18 3 8 14z', '#C2362B') +
  person(240, 200, '#F8FAF7', coat(240, 200, '#2B3F5C'), { glasses: true }) + counter(380, '#C9926B', '#7A5A44') +
  G('translate(110 380)', RR(-48, -8, 96, 8, 3, '#6F8793', `stroke="${INK}" stroke-width="3"`) + P('M-40-8L-32-44H32L40-8z', '#8FA3B5', `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`) + RR(-27, -39, 54, 28, 2, '#BFE0F0') + C(0, -25, 5, '#fff')) + cup(250, 380, 1) + cup(310, 380, 1) +
  G('translate(398 380)', RR(-40, -40, 80, 40, 4, '#fff', `stroke="${INK}" stroke-width="3"`) + L('M-26-28h52M-26-18h36M-26-8h44', '#6A8FB5', 3)));

add('repair', '#C9A47C',
  R(0, 0, 480, 520, '#F3E6D2') + R(0, 0, 480, 262, '#DCEBEE') + [0, 1, 2, 3, 4, 5, 6, 7].map(i => L(`M${i * 60} 0V262`, '#fff', 2, 'opacity=".7"')).join('') + [1, 2, 3, 4].map(i => L(`M0 ${i * 52}H480`, '#fff', 2, 'opacity=".7"')).join('') +
  RR(0, 70, 480, 18, 4, '#8FA3B5', `stroke="${INK}" stroke-width="3"`) + RR(60, 66, 26, 26, 3, '#6F8793', `stroke="${INK}" stroke-width="3"`) + P('M72 94q-10 20 0 30t0 18', 'none', `stroke="#4FA8E8" stroke-width="6" stroke-linecap="round"`) + [[72, 160], [66, 190], [78, 214]].map(([x, y]) => P(`M${x} ${y - 10}q8 10 0 18-8-8 0-18z`, '#4FA8E8', `stroke="${INK}" stroke-width="2"`)).join('') + E(72, 246, 30, 8, '#4FA8E8', 'opacity=".55"') +
  G('translate(400 150)', RR(-60, -6, 120, 36, 8, '#fff', `stroke="${INK}" stroke-width="4"`) + R(-8, -50, 16, 44, '#8FA3B5', `stroke="${INK}" stroke-width="3"`) + P('M-8-50h36q10 0 10 12', 'none', `stroke="${INK}" stroke-width="6"`)) +
  person(250, 200, '#3D6FA3', vest(250, 200, '#E9A24B'), { hat: hardhat(250, 200) }) + counter(380, '#D8C3A0', '#C9A47C') +
  G('translate(110 380)', RR(-52, -34, 104, 34, 6, '#C2362B', `stroke="${INK}" stroke-width="4"`) + P('M-18-34v-12q0-6 6-6h24q6 0 6 6v12', 'none', `stroke="${INK}" stroke-width="5"`) + R(-52, -22, 104, 5, INK, 'opacity=".25"')) +
  G('translate(392 380) rotate(-18)', L('M0 0V-62', '#8FA3B5', 12) + L('M0 0V-62', INK, 2, 'opacity=".4"') + P('M-18-62a18 18 0 1 1 36 0v-6a8 8 0 1 0-36 0z', '#8FA3B5', `stroke="${INK}" stroke-width="3"`)));

add('guide', '#8FA37A',
  R(0, 0, 480, 520, '#CFE8F2') + cloud(90, 70, 1.1) + cloud(380, 56, .9) + P('M0 250 90 150 150 200 240 110 330 210 400 140 480 220V300H0z', '#8DB8A0') + P('M240 110 270 150 250 170 226 140z', '#fff', 'opacity=".5"') +
  G('translate(392 150)', pagodaSvg()) + tree(40, 220, 1.2, '#5FA06A') + tree(440, 240, 1.1, '#4D9A82') + bird(300, 60) +
  person(236, 196, '#E9A24B', scarf(236, 196, '#F8FAF7'), { hat: sunhat(236, 196) }) +
  G('translate(398 340)', L('M0 0V-230', '#6B4E3A', 7) + P('M0-230h74l-16 24 16 24H0z', '#C2362B', `stroke="${INK}" stroke-width="3"`)) +
  R(0, 372, 480, 148, '#A8B79A') + R(0, 366, 480, 22, '#CDBB9B', `stroke="${INK}" stroke-width="3"`) + [20, 90, 160, 330, 400, 460].map(x => RR(x, 388, 14, 40, 3, '#B8A688', `stroke="${INK}" stroke-width="2.5"`)).join('') +
  G('translate(100 372)', RR(-46, -64, 92, 64, 4, '#F8E4CB', `stroke="${INK}" stroke-width="4"`) + L('M-30-44q14-12 26 2t24-10M-30-22h56', '#6AAE9A', 3.5) + C(8, -32, 5, '#C2362B')));

add('volunteer', '#CDBB9B',
  R(0, 0, 480, 520, '#F6E8D0') + L('M0 36Q120 76 240 36T480 36', '#E9A24B', 5) + [[40, '#C2362B'], [110, '#1D6B58'], [180, '#E9A24B'], [250, '#6A8FB5'], [320, '#C2362B'], [390, '#1D6B58'], [450, '#E9A24B']].map(([x, c], i) => P(`M${x - 14} ${44 + (i % 2) * 8}h28l-14 26z`, c, `stroke="${INK}" stroke-width="2"`)).join('') +
  RR(56, 80, 368, 52, 8, '#C2362B', `stroke="${INK}" stroke-width="5"`) + heart(240, 106, 1, '#fff') + G('translate(100 106)', heart(0, 0, .6, '#F9D78A')) + G('translate(380 106)', heart(0, 0, .6, '#F9D78A')) + G('translate(160 106)', heart(0, 0, .45, '#F9D78A')) + G('translate(320 106)', heart(0, 0, .45, '#F9D78A')) +
  person(240, 196, '#6A8FB5', vest(240, 196, '#C2362B') + heart(240, 330, .7, '#fff')) + counter(372, '#D8C3A0', '#B79A78') +
  G('translate(110 372)', RR(-50, -62, 100, 62, 4, '#D9A464', `stroke="${INK}" stroke-width="4"`) + RR(-26, -70, 52, 10, 3, '#B97D54', `stroke="${INK}" stroke-width="3"`) + heart(0, -30, .7)) +
  G('translate(392 372)', RR(-36, -46, 72, 46, 4, '#fff', `stroke="${INK}" stroke-width="3"`) + RR(-14, -52, 28, 10, 3, '#8FA3B5', `stroke="${INK}" stroke-width="2.5"`) + L('M-24-30h48M-24-18h34', '#6A8FB5', 3) + L('M30-4L54-30', '#C2362B', 5)));

add('contract', '#7A5A44',
  R(0, 0, 480, 520, '#E9E1D3') + G('translate(80 100)', RR(-46, -48, 92, 96, 6, '#fff', `stroke="#6F8793" stroke-width="5"`) + P('M-30 6a30 30 0 0 1 60 0z', '#C2362B', `stroke="${INK}" stroke-width="3"`) + L('M0 6V34q0 8 8 8', INK, 4) + L('M-30 6q10-8 15 0t15 0 15 0', INK, 2)) +
  G('translate(400 104)', C(0, 0, 44, '#fff', `stroke="${INK}" stroke-width="5"`) + L('M0 0V-26M0 0L24 12', INK, 5) + C(0, 0, 4, INK) + [0, 1, 2, 3].map(i => L(`M${(Math.sin(i * Math.PI / 2) * 36).toFixed(1)} ${(-Math.cos(i * Math.PI / 2) * 36).toFixed(1)}l0 0`, INK, 6)).join('')) +
  person(240, 196, '#F8FAF7', coat(240, 196, '#2B3F5C') + P('M232 280h16l-4 48-4 10-4-10z', '#C2362B', `stroke="${INK}" stroke-width="3" stroke-linejoin="round"`), { glasses: true }) + counter(372, '#B97D54', '#7A5A44') +
  G('translate(150 372)', P('M-60 0l8-70h104l8 70z', '#fff', `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"`) + L('M-40-52h80M-42-40h84M-44-28h60', '#8FA3B5', 3) + L('M8-14q10-14 18 0t14-4t12 4', '#3D6FA3', 3.5)) +
  G('translate(300 372)', L('M0 0l-6-56', '#14212A', 8) + P('M-6-56l-4-8h6z', '#E9B44C')) + G('translate(380 372)', RR(-24, -14, 48, 14, 3, '#8E1F18', `stroke="${INK}" stroke-width="3"`) + RR(-10, -42, 20, 28, 4, '#C2362B', `stroke="${INK}" stroke-width="3"`) + RR(-14, -48, 28, 8, 3, '#8E1F18', `stroke="${INK}" stroke-width="3"`)));

// ===== HSK 6 =====
add('horse', '#9DB56F',
  R(0, 0, 480, 520, '#BFE0F0') + C(404, 66, 28, '#F7D054') + cloud(110, 62, 1.2) + cloud(300, 48, .8) + P('M0 232L70 170 130 210 220 140 310 214 390 166 480 226V300H0z', '#9DB9C4') + P('M220 140l26 22-20 6-18-4z', '#fff', 'opacity=".8"') +
  P('M0 262Q120 226 240 258T480 246V520H0z', '#A9C778') + P('M0 320Q140 290 280 322T480 312V520H0z', '#9DB56F') +
  G('translate(66 262)', P('M-44 0Q-44-34 0-42Q44-34 44 0z', '#F8F4EA', `stroke="${INK}" stroke-width="3.5"`) + P('M-50 0Q0-16 50 0L44-14Q0-30-44-14z', '#C2362B', `stroke="${INK}" stroke-width="2.5"`) + R(-9, -26, 18, 26, '#8A5A3B', `stroke="${INK}" stroke-width="2.5"`)) +
  person(206, 196, '#C2362B', scarf(206, 196, '#F9D78A'), { hat: P('M150 166Q206 96 262 166Q206 150 150 166z', '#8A5A3B', `stroke="${INK}" stroke-width="4"`) + P('M134 168Q206 142 278 168Q206 182 134 168z', '#A87A55', `stroke="${INK}" stroke-width="4"`) }) +
  G('translate(398 232)', P('M62 168V10Q60-52 22-78L18-98 4-74-46-20Q-58-4-46 6-34 12-20 2L8-14Q12 30 0 70-14 120-40 168z', '#9A6642', `stroke="${INK}" stroke-width="5" stroke-linejoin="round"`) +
    P('M18-80Q58-66 72-4L74 90Q58 80 60 40 44 40 50 4 34 0 38-30 22-34 18-80z', '#4A3123', `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"`) + P('M10-78Q-10-70-8-44 2-52 12-66z', '#4A3123') + C(-4, -38, 5, INK) + C(-3, -39.5, 1.6, '#fff') + C(-44, -7, 2.8, INK) + L('M-34-32L-18 0M-26-10L14-26M14-26L16-66', '#C2362B', 4.5) + L('M-22-2Q-10 50 30 60', '#C2362B', 4)) +
  P('M0 392Q120 372 240 394T480 386V520H0z', '#8FA862') + [[40, 420], [120, 440], [300, 430], [430, 424]].map(([x, y]) => L(`M${x} ${y}q-6-14-10-16M${x} ${y}q2-16 2-20M${x} ${y}q8-12 12-14`, '#6F8A48', 3)).join(''));

add('rescue', '#6B7468',
  R(0, 0, 480, 520, '#DDE6E4') + RR(28, 40, 190, 130, 10, '#2C4652', `stroke="${INK}" stroke-width="6"`) + P('M40 150L80 92 104 118 138 70 206 150z', '#6AAE9A') + P('M138 70l16 20-16 8-12-8z', '#fff') + C(120, 116, 9, '#C2362B', 'stroke="#fff" stroke-width="3"') + L('M120 116q30 20 60 24', '#F9D78A', 3.5, 'stroke-dasharray="7 7"') +
  RR(330, 46, 122, 92, 8, '#fff', `stroke="#6F8793" stroke-width="6"`) + P('M382 62h18v20h20v18h-20v20h-18v-20h-20V82h20z', '#C2362B') +
  person(262, 192, '#E0702C', vest(262, 192, '#F2C14A') + L('M180 342h30M314 342h30', '#fff', 7), {}) +
  L('M212 190Q206 132 262 130T318 190', INK, 7) + RR(202, 182, 20, 34, 9, '#2B3F5C', `stroke="${INK}" stroke-width="3.5"`) + RR(302, 182, 20, 34, 9, '#2B3F5C', `stroke="${INK}" stroke-width="3.5"`) + L('M212 214Q214 240 244 236', INK, 4) + C(246, 235, 5, INK) +
  counter(372, '#8FA3B5', '#6B7468') + G('translate(100 372)', P('M-52 0l10-62h84l10 62z', '#2B3F5C', `stroke="${INK}" stroke-width="4" stroke-linejoin="round"`) + R(-32, -52, 64, 36, '#6AAE9A') + C(0, -36, 6, '#C2362B') + L('M-12-36a12 12 0 0 1 24 0M-20-36a20 20 0 0 1 40 0', '#fff', 2.6)) +
  G('translate(398 372)', P('M-40 0Q-40-40 0-40T40 0z', '#E0702C', `stroke="${INK}" stroke-width="4"`) + R(-46, -6, 92, 8, '#C2362B', `stroke="${INK}" stroke-width="2.5"`) + R(-10, -52, 20, 14, '#F9D78A', `stroke="${INK}" stroke-width="3"`)));

add('antique', '#7A4F34',
  R(0, 0, 480, 520, '#EAD3AE') + [104, 190].map(y => shelf(14, y, 180) + shelf(330, y, 138)).join('') +
  [[48, 104, '#6A8FB5'], [104, 104, '#F8FAF7'], [158, 104, '#6AAE9A'], [48, 190, '#C2362B'], [110, 190, '#F8FAF7'], [162, 190, '#6A8FB5'], [362, 104, '#F8FAF7'], [424, 104, '#C2362B'], [364, 190, '#6AAE9A'], [428, 190, '#E9B44C']].map(([x, y, c]) => P(`M${x - 9} ${y}Q${x - 26} ${y - 30} ${x - 7} ${y - 44}V${y - 56}H${x + 7}V${y - 44}Q${x + 26} ${y - 30} ${x + 9} ${y}z`, c, `stroke="${INK}" stroke-width="3"`) + L(`M${x - 13} ${y - 22}q7-8 13 0t13 0`, c === '#F8FAF7' ? '#3D6FA3' : '#fff', 2.6)).join('') +
  lantern(222, 40) + lantern(304, 40) + person(262, 196, '#3D5A4C', coat(262, 196, '#4E7364'), { glasses: true }) + counter(372, '#B97D54', '#7A4F34') +
  G('translate(110 372)', P('M-22 0Q-62-52-18-88V-112H18V-88Q62-52 22 0z', '#F8FAF7', `stroke="${INK}" stroke-width="4.5"`) + L('M-40-52q14-16 28 0t28 0 24 0M-16-98h32M-24-12h48', '#3D6FA3', 4) + C(0, -72, 7, '#3D6FA3')) +
  G('translate(396 372)', R(-44, -14, 88, 14, '#8A5A3B', `stroke="${INK}" stroke-width="3"`) + C(0, -46, 32, '#B98A3E', `stroke="${INK}" stroke-width="4"`) + R(-9, -55, 18, 18, '#EAD3AE', `stroke="${INK}" stroke-width="3"`)));

add('choir', '#6E2A22',
  R(0, 0, 480, 520, '#F2D9A8') + P('M0 0H480V44Q440 74 400 44Q360 74 320 44Q280 74 240 44Q200 74 160 44Q120 74 80 44Q40 74 0 44z', '#C2362B', `stroke="${INK}" stroke-width="4"`) + P('M0 40Q58 170 20 360H0zM480 40Q422 170 460 360H480z', '#A82C22', `stroke="${INK}" stroke-width="4"`) +
  lantern(112, 104) + lantern(372, 104) +
  G('translate(122 232)', P('M-46 90Q-46 30 0 26T46 90V140H-46z', '#1D6B58', `stroke="${INK}" stroke-width="4"`) + C(0, 0, 32, '#C2362B', `stroke="${INK}" stroke-width="4"`) + P('M-18-6q8-10 14 0M4-6q8-10 14 0', '#fff', `stroke="${INK}" stroke-width="2.5"`) + P('M-10 14Q0 22 10 14L0 74z', INK) + P('M-36-14Q0-64 36-14z', '#E9B44C', `stroke="${INK}" stroke-width="3.5"`) + C(-30, -30, 7, '#F8FAF7', `stroke="${INK}" stroke-width="2.5"`) + C(30, -30, 7, '#F8FAF7', `stroke="${INK}" stroke-width="2.5"`) + C(0, -48, 8, '#C2362B', `stroke="${INK}" stroke-width="2.5"`) + L('M52 120V-50', '#8A5A3B', 6) + P('M52-50Q84-60 78-16Q66-30 52-24z', '#DDE6E4', `stroke="${INK}" stroke-width="3"`)) +
  person(304, 190, '#6A8FB5', scarf(304, 190, '#F8FAF7')) + R(0, 366, 480, 154, '#6E2A22') + [-10, 92, 194, 296, 398].map(x => RR(x, 384, 92, 120, 20, '#A82C22', `stroke="${INK}" stroke-width="4"`)).join(''));

// ===== free chat =====
add('free', '#8A5A3B',
  R(0, 0, 480, 520, '#F3DDC2') + window_(30, 56, 150, 160, '#9FD0E6') + frame(300, 54, 120, 90, '#B9D9CE') + lamp(446, 200) + plant(60, 300, 1.2) +
  person(250, 190, '#3D6FA3', scarf(250, 190, '#F9D78A')) + counter(366, '#B97D54', '#8A5A3B') + cup(110, 366, 1.1) + cup(390, 366, 1.1));

const out = {};
Object.keys(S).forEach(k => { out[k] = { u: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(S[k]), c: BASE[k] }; });
const text = '/* Backdrops of the Speak scenarios (one per scenario id, and "free" for free chat). GENERATED by tools/speak-scenes.js. Do not edit by hand. */\nwindow.SHANLU_SPEAK_SCENES = ' + JSON.stringify(out) + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'data', 'speak-scenes.js'), text);
if (process.argv.includes('--sheet')) Object.keys(S).forEach(k => fs.writeFileSync('/tmp/speak-' + k + '.svg', S[k]));
console.log('wrote data/speak-scenes.js (' + Object.keys(S).length + ' scenes, ' + Math.round(text.length / 1024) + ' KB)');
