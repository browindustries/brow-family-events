// The family table. Every chair is a family: plain wood until they answer, yellow for maybe, painted and pulled in when they are coming, faded gray and leaned against the table when they can't.
import * as T from './three/three.min.js';

const SEATS = 24, GAP = 1.5, TABLE_W = 3, TOP = 1.5;
const PAINT = ['#b3163a', '#1f6f78', '#e07a9b', '#4d7a35', '#e2602c', '#2f4f9e', '#7a2e63'], MAYBE = '#ffd21f';
export const THEMES = {
  thanksgiving: { ground: '#f4b52e', check: '#b3163a', sun: '#fff0cf', sky: '#ffe9b8', bounce: '#c67a1e' },
  christmas: { ground: '#bfe0ea', check: '#0f5a4e', sun: '#ffffff', sky: '#f3fbff', bounce: '#7fb0c0' },
};
const mat = (c, o = {}) => new T.MeshLambertMaterial({ color: c, ...o });
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, typeof m === 'string' ? mat(m) : m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; };
const rnd = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(77);

function gingham(color) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = color; g.globalAlpha = .5; g.fillRect(0, 0, 32, 64); g.fillRect(0, 0, 64, 32);
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
}
function nameCard(name, color, heads) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 208; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 208); g.fillStyle = color; g.fillRect(0, 180, 512, 28);
  g.textAlign = 'center'; g.textBaseline = 'middle'; const w = heads ? 372 : 512;
  if (heads) { g.fillRect(w, 0, 140, 208); g.fillStyle = color === MAYBE ? '#2b0a16' : '#fff'; g.font = `${heads > 9 ? 104 : 136}px Caprasimo, Georgia, serif`; g.fillText(heads, w + 70, 108); }
  g.fillStyle = '#2b0a16';
  const words = name.split(' '), cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]).sort((a, b) => Math.max(a[0].length, a[1].length) - Math.max(b[0].length, b[1].length));
  const lines = name.length > 13 && cuts.length ? cuts[0] : [name];
  let s = lines.length > 1 ? 80 : 92; do { g.font = `${s}px Caprasimo, Georgia, serif`; s -= 4; } while (Math.max(...lines.map(l => g.measureText(l).width)) > w - 34 && s > 30);
  lines.forEach((l, i) => g.fillText(l, w / 2, lines.length > 1 ? 52 + i * 78 : 94, w - 24));
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
}
function chairGeo() {
  const b = (w, h, d, x, y, z) => new T.BoxGeometry(w, h, d).translate(x, y, z);
  return T.mergeGeometries([b(.95, .1, .9, 0, .85, 0), ...[-.4, .4].flatMap(x => [b(.09, .85, .09, x, .42, .38), b(.09, 2.05, .09, x, 1.02, -.4)]),
    b(.95, .16, .07, 0, 1.98, -.4), b(.8, .12, .06, 0, 1.6, -.4), b(.8, .12, .06, 0, 1.25, -.4)]);
}
function pumpkinGeo() {
  const g = new T.SphereGeometry(1, 40, 18), p = g.attributes.position, v = new T.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const a = Math.atan2(v.z, v.x), r = 1 + .07 * Math.abs(Math.sin(a * 5)) - .05; const dip = 1 - .28 * Math.exp(-(v.x * v.x + v.z * v.z) * 6); p.setXYZ(i, v.x * r, v.y * .72 * dip, v.z * r); }
  g.computeVertexNormals(); return g;
}

export function createTable(canvas, { onSeat, still = false } = {}) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(42, 1, .1, 140);
  const bg = new T.Color(THEMES.thanksgiving.ground); scene.background = bg; scene.fog = new T.Fog(bg, 22, 62);
  const hemi = new T.HemisphereLight('#fff', '#c67a1e', 2.1), sun = new T.DirectionalLight('#fff', 2.4);
  sun.position.set(-9, 15, 9); sun.target.position.set(0, 0, -6); sun.castShadow = true; sun.shadow.mapSize.setScalar(innerWidth < 900 ? 1024 : 2048); sun.shadow.autoUpdate = false; sun.shadow.radius = 5; sun.shadow.normalBias = .04;
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 17, bottom: -17, near: 1, far: 50 }); scene.add(hemi, sun, sun.target);
  const floor = new T.Mesh(new T.PlaneGeometry(200, 200), new T.ShadowMaterial({ opacity: .2, color: '#3a0d1c' })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  // table
  const L = SEATS / 2 * GAP + 1, Z0 = 4, midZ = Z0 - L / 2;
  const cloth = { thanksgiving: gingham(THEMES.thanksgiving.check), christmas: gingham(THEMES.christmas.check) };
  for (const k in cloth) cloth[k].repeat.set(TABLE_W / .75, L / .75);
  const topMat = mat('#fff', { map: cloth.thanksgiving });
  const sides = [], legs = [], top = mesh(new T.BoxGeometry(TABLE_W, .1, L), topMat, 0, TOP, midZ); scene.add(top);
  const skirtMat = mat('#fff', { map: gingham(THEMES.thanksgiving.check) }), skirtMats = { thanksgiving: skirtMat.map, christmas: gingham(THEMES.christmas.check) };
  for (const k in skirtMats) skirtMats[k].repeat.set(TABLE_W / .75, .7);
  scene.add(mesh(new T.BoxGeometry(TABLE_W, .5, .04), skirtMat, 0, TOP - .25, Z0));
  const sideMaps = {}; for (const k in cloth) { sideMaps[k] = cloth[k].clone(); sideMaps[k].repeat.set(L / .75, .7); }
  const sideMat = mat('#fff', { map: sideMaps.thanksgiving });
  for (const s of [-1, 1]) { const m = mesh(new T.PlaneGeometry(L, .5), sideMat, s * TABLE_W / 2, TOP - .25, midZ); m.rotation.y = s * Math.PI / 2; m.material.side = T.DoubleSide; sides.push(m); scene.add(m); }
  for (const x of [-1.2, 1.2]) for (const f of [0, .5, 1]) { const l = mesh(new T.BoxGeometry(.16, TOP, .16), '#7a4a25', x, TOP / 2, 0); l.userData.f = f; legs.push(l); scene.add(l); }
  let len = L;
  function setRows(n) { len = Math.min(L, n * GAP + 1); const k = len / L; top.scale.z = k; top.position.z = Z0 - len / 2; sides.forEach(m => { m.scale.x = k; m.position.z = Z0 - len / 2; }); for (const t in cloth) { cloth[t].repeat.y = len / .75; sideMaps[t].repeat.x = len / .75; } legs.forEach(l => { l.position.z = Z0 - .5 - l.userData.f * (len - 1); }); }
  setRows(SEATS / 2);

  // seats
  const cg = chairGeo(), plateG = new T.CylinderGeometry(.42, .3, .06, 32), innerG = new T.CylinderGeometry(.29, .29, .065, 32), cupG = new T.CylinderGeometry(.12, .09, .26, 18), cardG = new T.PlaneGeometry(1.05, .427), candleG = new T.CylinderGeometry(.055, .055, .5, 12), flameG = new T.SphereGeometry(.06, 10, 8).scale(1, 1.9, 1);
  const flameM = new T.MeshBasicMaterial({ color: '#ffd23e' }), haloM = new T.MeshBasicMaterial({ color: '#fff3b8', transparent: true, opacity: .45, depthWrite: false }), haloG = new T.SphereGeometry(.15, 12, 10), bare = '#c99455';
  const seats = [];
  for (let i = 0; i < SEATS; i++) {
    const side = i % 2 ? 1 : -1, z = Z0 - 1.05 - Math.floor(i / 2) * GAP, g = new T.Group(); g.position.set(0, 0, z);
    const chair = mesh(cg, mat(bare)); chair.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2; chair.rotation.order = 'YXZ'; chair.userData.seat = i;
    const y = TOP + .08, plate = mesh(plateG, mat('#fff'), side * 1.02, y, 0), inner = mesh(innerG, mat('#fff'), side * 1.02, y + .012, 0), cup = mesh(cupG, mat('#fff'), side * .98, y + .1, -.56);
    const card = mesh(cardG, mat('#fff', { side: T.DoubleSide }), side * .92, y + .2, .5); card.rotation.set(-.35, -side * .12, 0);
    const candle = new T.Group(); candle.position.set(side * .42, y, .1); candle.add(mesh(candleG, '#fffaf0', 0, .25, 0)); const flame = new T.Group(); flame.position.y = .6; flame.add(new T.Mesh(flameG, flameM), new T.Mesh(haloG, haloM)); candle.add(flame);
    g.add(chair, plate, inner, cup, card, candle); scene.add(g);
    seats.push({ side, chair, plate, inner, cup, card, candle, flame, t: 0, goal: 0, a: 0, on: 0, l: 0, info: null, delay: 0, col: new T.Color(bare), key: '' });
  }

  // seasonal things: each entry pops in and out when the holiday changes
  const props = [];
  const put = (theme, obj, x, y, z, s = 1, ry = 0) => { obj.position.set(x, y, z); obj.rotation.y = ry; obj.userData.s = s; const on = theme === 'thanksgiving'; props.push({ theme, obj, left: x < -4, table: y > 1 && x === 0, z, t: on ? 1 : 0, d: rnd() * .5 }); obj.scale.setScalar(on ? s : .0001); scene.add(obj); };
  const grp = (...k) => { const g = new T.Group(); g.add(...k); return g; };
  const Y = TOP + .05;
  const pg = pumpkinGeo(), stemG = new T.CylinderGeometry(.09, .15, .5, 8);
  const pumpkin = c => { const s = mesh(stemG, '#5c6b2a', 0, .72, 0); s.rotation.z = .2; return grp(mesh(pg, c), s); };
  const turkey = () => { const b = '#b8651f', body = mesh(new T.SphereGeometry(.62, 28, 20), b, 0, .55, 0); body.scale.set(1, .8, 1.2); const g = grp(mesh(new T.CylinderGeometry(1.05, .85, .1, 36), '#fff', 0, .05, 0), body);
    for (const s of [-1, 1]) { const leg = mesh(new T.CapsuleGeometry(.2, .4, 6, 14), '#a95616', s * .42, .55, .62); leg.rotation.set(-1.05, 0, s * .3); const bone = mesh(new T.CapsuleGeometry(.07, .3, 4, 8), '#fff4dc', s * .34, .82, 1.02); bone.rotation.set(-1.05, 0, 0); const wing = mesh(new T.CapsuleGeometry(.13, .4, 5, 10), '#a95616', s * .6, .5, -.15); wing.rotation.x = 1.3; g.add(leg, bone, wing); }
    for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; g.add(mesh(new T.IcosahedronGeometry(.13, 1), i % 3 ? '#5e8a32' : '#c21f3f', Math.cos(a) * .82, .14, Math.sin(a) * .88)); } return g; };
  const pie = fill => { const g = grp(mesh(new T.CylinderGeometry(.55, .42, .16, 32), '#d99a4e', 0, .08, 0), mesh(new T.CylinderGeometry(.49, .49, .04, 32), fill, 0, .16, 0)); const rim = mesh(new T.TorusGeometry(.51, .06, 8, 36), '#d99a4e', 0, .17, 0); rim.rotation.x = Math.PI / 2; g.add(rim); for (let i = -1; i < 2; i++) { g.add(mesh(new T.BoxGeometry(.9 - Math.abs(i) * .12, .03, .07), '#e8b36a', 0, .2, i * .24), mesh(new T.BoxGeometry(.07, .03, .9 - Math.abs(i) * .12), '#e8b36a', i * .24, .21, 0)); } return g; };
  const TH = 'thanksgiving', CH = 'christmas';
  put(TH, pie('#c9641c'), 0, Y, 2.5, .7); put(TH, turkey(), 0, Y, -.3, .85); put(TH, pumpkin('#e8761f'), 0, Y + .3, -2.1, .42); put(TH, pie('#8e1230'), 0, Y, -3.7, .8); put(TH, turkey(), 0, Y, -5.6, .85); put(TH, pumpkin('#fff1d8'), 0, Y + .3, -7.4, .4); put(TH, pie('#c9641c'), 0, Y, -9, .8); put(TH, pumpkin('#e8761f'), 0, Y + .35, -11, .5); put(TH, pie('#6b3a1a'), 0, Y, -12.6, .8);
  [[-4.6, 3.4, 1.1, '#e8761f'], [-5.9, 2.2, .7, '#fff1d8'], [4.9, 2.6, .9, '#e8761f'], [6.2, 1.2, 1.25, '#d95f18'], [-5.4, -4, 1.2, '#d95f18'], [5.6, -6, .8, '#fff1d8'], [4.7, -7.2, .55, '#e8761f'], [-6.8, -9, 1, '#e8761f']].forEach(([x, z, s, c]) => put(TH, pumpkin(c), x, s * .7, z, s, x));

  const ribbonBox = (w, h, c, r) => { const g = grp(mesh(new T.BoxGeometry(w, h, w), c, 0, h / 2, 0), mesh(new T.BoxGeometry(w * 1.02, h * 1.02, w * .18), r, 0, h / 2, 0), mesh(new T.BoxGeometry(w * .18, h * 1.02, w * 1.02), r, 0, h / 2, 0)); for (const s of [-1, 1]) { const b = mesh(new T.TorusGeometry(w * .16, w * .05, 8, 18), r, s * w * .16, h + w * .12, 0); b.rotation.z = s * .5; g.add(b); } return g; };
  const wreath = () => { const g = new T.Group(); for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2, b = mesh(new T.IcosahedronGeometry(.2, 0), i % 2 ? '#17695a' : '#0f4f44', Math.cos(a) * .62, .14, Math.sin(a) * .62); b.rotation.set(i, i * 2, 0); g.add(b); if (i % 4 === 0) g.add(mesh(new T.SphereGeometry(.08, 10, 8), '#d3162f', Math.cos(a) * .62, .34, Math.sin(a) * .62)); } g.add(mesh(new T.CylinderGeometry(.16, .16, .75, 16), '#d3162f', 0, .38, 0)); const f = new T.Mesh(flameG, flameM); f.scale.setScalar(1.5); f.position.y = .88; g.add(f); return g; };
  const gingerbread = () => { const b = '#a8622a', ice = '#ffffff', wall = new T.Shape([[-.6, 0], [-.6, .7], [0, 1.25], [.6, .7], [.6, 0]].map(p => new T.Vector2(...p))), g = grp(mesh(new T.CylinderGeometry(1.05, .85, .1, 36), '#fff', 0, .05, 0), mesh(new T.BoxGeometry(1.2, .7, 1.3), b, 0, .45, 0));
    for (const z of [-.65, .652]) g.add(mesh(new T.ShapeGeometry(wall), mat(b, { side: T.DoubleSide }), 0, .1, z));
    for (const s of [-1, 1]) { const roof = mesh(new T.BoxGeometry(.98, .1, 1.6), ice, s * .36, 1.06, 0); roof.rotation.z = -s * .74; g.add(roof); for (let i = 0; i < 5; i++) for (let k = 0; k < 2; k++) g.add(mesh(new T.SphereGeometry(.075, 10, 8), ['#d3162f', '#17695a', '#f0c23b'][(i + k) % 3], s * (.25 + k * .33), 1.24 - k * .3, -.6 + i * .3)); }
    g.add(mesh(new T.BoxGeometry(.3, .42, .04), '#d3162f', 0, .31, .67), mesh(new T.CylinderGeometry(.11, .11, .04, 16), ice, 0, .88, .67)); g.children.at(-1).rotation.x = Math.PI / 2;
    for (const x of [-.4, .4]) g.add(mesh(new T.BoxGeometry(.2, .2, .04), '#fff3b8', x, .52, .67)); for (const x of [-.72, .72]) { const c = mesh(new T.CapsuleGeometry(.06, .5, 5, 10), '#d3162f', x, .4, .78); g.add(c); } return g; };
  put(CH, pie('#8e1230'), 0, Y, 2.5, .7); put(CH, gingerbread(), 0, Y, -.3, .95); put(CH, wreath(), 0, Y, -2.2, .85); put(CH, wreath(), 0, Y, -4, .85); put(CH, gingerbread(), 0, Y, -5.9, .95); put(CH, wreath(), 0, Y, -7.7, .85); put(CH, pie('#c9641c'), 0, Y, -9.3, .8); put(CH, wreath(), 0, Y, -11, .85);
  [[-4.7, 3.2, 1.3, .9, '#d3162f', '#fff'], [-5.7, 2, .9, 1.3, '#0f5a4e', '#f0c23b'], [4.8, 2.7, 1, .8, '#fff', '#d3162f'], [6, 1.3, 1.4, 1.2, '#1f6f78', '#fff'], [5.2, -6, 1.2, 1.5, '#d3162f', '#f0c23b'], [-5.4, -4.4, 1.5, 1, '#f0c23b', '#0f5a4e'], [-6.4, -8.8, 1.2, 1.2, '#d3162f', '#fff']].forEach(([x, z, w, h, c, r]) => put(CH, ribbonBox(w, h, c, r), x, 0, z, 1, x));
  const pine = (deco) => { const g = grp(mesh(new T.CylinderGeometry(.25, .32, 1, 10), '#6b4226', 0, .5, 0)); for (let i = 0; i < 4; i++) { const r = 2 - i * .42; g.add(mesh(new T.ConeGeometry(r, 1.9, 18), i % 2 ? '#17695a' : '#125548', 0, 1.7 + i * 1.05, 0)); if (deco) for (let k = 0; k < 9 - i * 2; k++) { const a = k / (9 - i * 2) * Math.PI * 2 + i; g.add(mesh(new T.SphereGeometry(.15, 12, 10), ['#d3162f', '#f0c23b', '#fff'][k % 3], Math.cos(a) * r * .84, 1.02 + i * 1.05, Math.sin(a) * r * .84)); } else g.add(mesh(new T.ConeGeometry(r * .6, 1.14, 18), '#fff', 0, 2.1 + i * 1.05, 0)); }
    if (deco) { const s = new T.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, r = i % 2 ? .2 : .5; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.add(mesh(new T.ShapeGeometry(s), new T.MeshBasicMaterial({ color: '#ffd23e', side: T.DoubleSide }), 0, 6.1, 0)); } return g; };
  const tree = pine(true); put(CH, tree, 0, 0, -18.5, 1.45);
  [[-9, -12, 1.2], [9, -14, 1.4], [-13, -20, 1.7], [13, -23, 1.8], [-8, -27, 1.5], [8.5, -29, 1.5], [15, -10, 1.2], [-16, -9, 1.3]].forEach(([x, z, s]) => put(CH, pine(false), x, 0, z, s));
  const maple = c => grp(mesh(new T.CylinderGeometry(.2, .32, 2.2, 8), '#6b4226', 0, 1.1, 0), mesh(new T.IcosahedronGeometry(1.7, 1), c, 0, 3.2, 0), mesh(new T.IcosahedronGeometry(1.2, 1), c, 1, 2.6, .3), mesh(new T.IcosahedronGeometry(1.1, 1), c, -1, 2.7, -.2));
  [[-9, -12, 1.2, '#d9471f'], [9.5, -14, 1.4, '#b3163a'], [-13, -21, 1.7, '#e2782c'], [13, -24, 1.8, '#d9471f'], [15, -9, 1.1, '#e2782c'], [-16, -8, 1.2, '#b3163a'], [7.5, -29, 1.4, '#e2782c']].forEach(([x, z, s, c]) => put(TH, maple(c), x, 0, z, s, x));

  // the barn stays all year
  const roofS = new T.Shape([[-3.4, 3.2], [-2.6, 5], [0, 6.2], [2.6, 5], [3.4, 3.2]].map(p => new T.Vector2(...p)));
  const barnWall = new T.Shape([[-3, 0], [-3, 3.4], [-2.4, 4.8], [0, 5.9], [2.4, 4.8], [3, 3.4], [3, 0]].map(p => new T.Vector2(...p)));
  const barn = new T.Group(); const red = mat('#a81a30', { side: T.DoubleSide }), white = mat('#fff', { side: T.DoubleSide }), roofM = mat('#5b2a35', { side: T.DoubleSide });
  barn.add(mesh(new T.ShapeGeometry(barnWall), red, 0, 0, 3), mesh(new T.BoxGeometry(5.9, 3.4, 6), red, 0, 1.7, -.05));
  [[-2.95, 4.1, 1.55, 1.12], [2.95, 4.1, 1.55, -1.12], [-1.3, 5.5, 2.95, .43], [1.3, 5.5, 2.95, -.43]].forEach(([x, y, w, r]) => { const p = mesh(new T.BoxGeometry(w, .16, 7), roofM, x, y, 0); p.rotation.z = r; barn.add(p); });
  barn.add(mesh(new T.BoxGeometry(2.3, 2.6, .08), white, 0, 1.3, 3.03), mesh(new T.BoxGeometry(2, 2.3, .1), red, 0, 1.25, 3.05)); for (const s of [-1, 1]) { const x = mesh(new T.BoxGeometry(.16, 2.95, .12), white, 0, 1.25, 3.07); x.rotation.z = s * .72; barn.add(x); } barn.add(mesh(new T.BoxGeometry(.9, .9, .1), white, 0, 4.2, 3.03));
  barn.position.set(-7.6, 0, -23); barn.rotation.y = .35; barn.scale.setScalar(1.25); scene.add(barn);

  // string lights
  const bulbs = [], leftLights = new T.Group(), rightLights = new T.Group(); scene.add(leftLights, rightLights); const bulbG = new T.SphereGeometry(.13, 12, 10), off = new T.Color('#fff6da'), lit = new T.Color('#ffcf3a');
  for (const s of [-1, 1]) {
    const to = s < 0 ? leftLights : rightLights, x = s * 3.9, zs = [4.6, -2.2, -9, -15.8]; zs.forEach(z => to.add(mesh(new T.CylinderGeometry(.07, .09, 5.2, 8), '#7a4a25', x, 2.6, z)));
    for (let k = 0; k < 3; k++) { const pts = []; for (let i = 0; i <= 8; i++) { const u = i / 8; pts.push(new T.Vector3(x, 5.15 - Math.sin(u * Math.PI) * .95, T.MathUtils.lerp(zs[k], zs[k + 1], u))); } to.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 24, .02, 5), mat('#3a0d1c'))); pts.slice(1, -1).forEach(p => { const b = new T.Mesh(bulbG, new T.MeshBasicMaterial({ color: off })); b.position.copy(p); b.position.y -= .15; to.add(b); bulbs.push(b); }); }
  }

  // leaves and snow
  const N = 170, leafS = new T.Shape(); leafS.moveTo(0, -.2); leafS.quadraticCurveTo(.17, 0, 0, .24); leafS.quadraticCurveTo(-.17, 0, 0, -.2);
  const leaves = new T.InstancedMesh(new T.ShapeGeometry(leafS), mat('#fff', { side: T.DoubleSide }), N), snow = new T.InstancedMesh(new T.IcosahedronGeometry(.055, 1), new T.MeshBasicMaterial({ color: '#fff' }), N * 2); leaves.frustumCulled = snow.frustumCulled = false;
  const fall = Array.from({ length: N * 2 }, (_, i) => { if (i < N) leaves.setColorAt(i, new T.Color(['#b3163a', '#d9471f', '#e2782c', '#8f3b12', '#fff1d8'][i % 5])); return { x: (rnd() - .5) * 26, y: rnd() * 13, z: 9 - rnd() * 32, v: .5 + rnd() * .7, r: rnd() * 6 }; }); scene.add(leaves, snow);

  // state
  let theme = TH, mix = 0, raf = 0, last = 0, clock = 0, visible = true, scroll = 0, px = 0, py = 0, cx = 0, cy = 0, W = 1, H = 1, wide = false, sheet = 0, sheetGoal = 0, settle = 6, close = 0;
  const cA = new T.Color(THEMES[TH].ground), cB = new T.Color(THEMES[CH].ground), bA = new T.Color(THEMES[TH].bounce), bB = new T.Color(THEMES[CH].bounce), dummy = new T.Object3D(), look = new T.Vector3(), bareC = new T.Color(bare), pc = new T.Color(), pc2 = new T.Color();
  const pop = t => t <= 0 ? .0001 : t >= 1 ? 1 : 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);

  function pose(dt) {
    clock += dt; const goal = theme === CH ? 1 : 0, step = still ? 1 : dt;
    mix = still ? goal : mix + Math.sign(goal - mix) * Math.min(Math.abs(goal - mix), dt * 1.5);
    bg.lerpColors(cA, cB, mix); scene.fog.color.copy(bg); hemi.groundColor.lerpColors(bA, bB, mix); roofM.color.set(mix > .5 ? '#ffffff' : '#5b2a35'); const k = mix > .5 ? CH : TH;
    if (topMat.map !== cloth[k]) { topMat.map = cloth[k]; skirtMat.map = skirtMats[k]; sideMat.map = sideMaps[k]; }
    for (const p of props) { const on = p.theme === theme; p.t = still ? +on : T.MathUtils.clamp(p.t + (on ? dt * 1.4 : -dt * 2.4), on ? -p.d : 0, 1); if (on && p.t === 0 && !still) p.t = -p.d; p.obj.visible = p.t > 0 && !(close && !wide && H > W && p.z < -10) && !(wide && p.left) && !(p.table && p.z < Z0 - len + 1); p.obj.scale.setScalar(p.obj.userData.s * pop(p.t) * (p.table && close ? .62 : 1)); }
    let filled = 0, moving = mix !== goal || settle > 0; if (settle > 0) settle--; for (const p of props) if (p.t !== +(p.theme === theme)) { moving = true; break; }
    seats.forEach((s, i) => {
      if (s.goal) filled++; if (s.delay > 0 && !still) s.delay -= dt; else { const to = (v, g, k) => still ? g : v + Math.sign(g - v) * Math.min(Math.abs(g - v), step * k); const tip = s.info?.state === 'no' ? 1 : 0; if (s.a !== s.on || s.t !== s.goal || s.l !== tip) moving = true; s.l = to(s.l, tip, 1.8); s.a = to(s.a, s.on, 2.6); s.t = to(s.t, s.goal, 1.6); }
      const a = pop(s.a), e = pop(s.t), k2 = Math.min(1, Math.max(0, s.t)), no = s.info?.state === 'no';
      s.chair.visible = s.a > 0; s.chair.scale.setScalar(a); s.chair.position.set(s.side * T.MathUtils.lerp(2.75, 2.12, k2), s.t > 0 && s.t < 1 ? Math.sin(s.t * Math.PI) * .35 : 0, 0);
      // not coming: tip the chair onto its front feet until its back rests on the table edge
      const l = s.l * s.l * (3 - 2 * s.l), th = l * .61; s.chair.rotation.x = th; if (l > 0) { s.chair.position.x = s.side * T.MathUtils.lerp(Math.abs(s.chair.position.x), 1.68 + .38 * Math.cos(th), l); s.chair.position.y += .38 * Math.sin(th); }
      const cm = s.chair.material; cm.color.lerpColors(no ? pc2.set('#9aabad') : s.info?.state === 'maybe' ? pc2.set(MAYBE) : bareC, s.col, k2); s.inner.material.color.lerpColors(pc.set('#fff'), s.col, k2); s.cup.material.color.lerpColors(pc.set('#fff'), s.col, k2);
      s.plate.visible = s.inner.visible = s.cup.visible = s.a > 0 && !no; s.card.visible = s.a > 0 && !!s.info?.name; s.card.scale.setScalar(a); s.card.material.transparent = no; s.card.material.opacity = no ? .6 : 1;
      s.candle.visible = s.t > 0; s.candle.scale.setScalar(e); if (!still) s.flame.scale.set(1, 1 + Math.sin(clock * 9 + i * 2) * .12, 1);
    });
    const litN = Math.min(bulbs.length, filled * 3); bulbs.forEach((b, i) => { const j = (i * 7) % bulbs.length; b.material.color.copy(j < litN ? lit : off); b.scale.setScalar(j < litN ? 1.25 : .85); });
    fall.forEach((f, i) => { f.y -= dt * f.v * (mix > .5 ? 1 : .8); if (f.y < 0) f.y = 13; dummy.position.set(f.x + Math.sin(clock * .6 + f.r) * .6, f.y, f.z); dummy.rotation.set(f.r + clock * f.v, f.r * 2 + clock * .7, 0);
      if (i < N) { dummy.scale.setScalar(Math.max(.0001, 1 - mix * 1.6)); dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix); } dummy.scale.setScalar(Math.max(.0001, mix * 1.6 - .6)); dummy.updateMatrix(); snow.setMatrixAt(i, dummy.matrix); });
    leaves.instanceMatrix.needsUpdate = snow.instanceMatrix.needsUpdate = true;
    if (moving) sun.shadow.needsUpdate = true;
    cx += (px - cx) * Math.min(1, dt * 3); cy += (py - cy) * Math.min(1, dt * 3);
    if (sheet !== sheetGoal) { sheet = still ? sheetGoal : sheet + Math.sign(sheetGoal - sheet) * Math.min(Math.abs(sheetGoal - sheet), dt * 2.4); offset(); }
    const tall = H > W, s = scroll; const calm = close && tall; leftLights.visible = !wide && !calm; rightLights.visible = !calm; barn.visible = !calm; // keep the sky clear behind the words on a phone
    const back = close ? Math.max(0, len - 7) * (tall ? 1 : .3) : 0; // longer table, camera steps back so every chair stays in view
    if (close) { cam.position.set(cx * 1.2 + (tall ? 0 : -1.2), (tall ? 11.5 : 7.8) + back * .8 - s * 1.6 - cy * .5, (tall ? 14.5 : 12) + back * .5 - s * 6); look.set(cx * .3, tall ? .6 : 1.2, (tall ? 1.6 : -.6) - back * .5 - s * 4); }
    else { cam.position.set(cx * 1.4 + (tall ? 0 : -1.4), (tall ? 8.6 : 5.6) - s * 1.6 - cy * .5, (tall ? 17.5 : 12.4) - s * 9); look.set(cx * .3, tall ? 1.4 : 1.7, (tall ? -2 : -3.5) - s * 5); } cam.lookAt(look);
  }
  function offset() { const e = sheet * sheet * (3 - 2 * sheet); cam.setViewOffset(W, H, wide ? -W * .2 : 0, H > W ? H * (close ? -.1 + e * .325 : -.16 + e * .44) : 0, W, H); }
  function frame(now) { raf = 0; if (W < 900 && now - last < 30 && !still) { raf = requestAnimationFrame(frame); return; } const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; pose(dt); renderer.render(scene, cam); if (visible && !still) raf = requestAnimationFrame(frame); }
  const kick = () => { if (!raf && visible) raf = requestAnimationFrame(frame); };
  function resize() { W = canvas.clientWidth || 1; H = canvas.clientHeight || 1; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6)); renderer.setSize(W, H, false); cam.aspect = W / H; cam.fov = H > W ? 40 : 38; wide = W >= 900;  tree.userData.s = H > W ? .78 : 1.45; barn.position.set(H > W ? -9.5 : -7.6, 0, H > W ? -27 : -23); barn.scale.setScalar(H > W ? .9 : 1.25); offset(); cam.updateProjectionMatrix(); settle = 6; kick(); }
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  const io = new IntersectionObserver(e => { visible = e[0].isIntersecting && !document.hidden; if (visible) kick(); }); io.observe(canvas);
  document.addEventListener('visibilitychange', () => { visible = !document.hidden && canvas.getBoundingClientRect().bottom > 0; if (visible) { last = performance.now(); kick(); } });
  if (!still) addEventListener('pointermove', e => { px = e.clientX / innerWidth * 2 - 1; py = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  const ray = new T.Raycaster(), hit = e => { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam); const h = ray.intersectObjects(seats.map(s => s.chair))[0]; return h ? seats[h.object.userData.seat] : null; };
  canvas.addEventListener('click', e => { const s = hit(e); if (s?.on) onSeat?.(s.info); });
  canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') canvas.style.cursor = hit(e) ? 'pointer' : ''; });

  return {
    setTheme(t) { theme = t; kick(); },
    setSheet(on) { sheetGoal = on ? 1 : 0; kick(); },
    setScroll(v) { scroll = v; if (still) kick(); },
    // list: [{ id, name, state: 'yes' | 'maybe' | 'wait' | 'no' }], one per family, or null for the full table shown before anyone signs in
    setSeats(list) {
      close = list ? 1 : 0; offset(); setRows(list ? Math.max(4, Math.ceil(list.length / 2) + 1) : SEATS / 2);
      seats.forEach((s, i) => { const h = list ? list[i] : { id: 'x' + i * 7, state: 'yes' }, key = h ? h.id + h.name + h.state + (h.heads || 0) : ''; if (key === s.key) return; const same = h && s.info?.id === h.id; s.key = key; s.info = h || null; s.on = h ? 1 : 0; s.goal = h?.state === 'yes' ? 1 : 0;
        if (h) { const color = PAINT[(list ? h.n ?? i : i * 5) % PAINT.length]; s.col.set(color); if (!same) { s.a = 0; s.t = 0; s.l = 0; } if (h.name) { s.card.material.map?.dispose(); s.card.material.map = nameCard(h.name, h.state === 'yes' ? color : h.state === 'maybe' ? MAYBE : '#b9a08a', h.heads); s.card.material.needsUpdate = true; } s.delay = Math.min(i, 8) * .06; } }); settle = 6; kick();
    },
    render(dt = .016) { pose(dt); renderer.render(scene, cam); },
    pause() { visible = false; }, resume() { visible = true; kick(); },
  };
}
