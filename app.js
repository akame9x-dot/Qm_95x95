'use strict';
/* QUỲNH MAI LAND – Bản đồ thực địa (PWA). Không phụ thuộc thư viện ngoài. */
const TS = 256, PI = Math.PI;
const $ = id => document.getElementById(id);
const BASES = {
  esri:  { name: 'Vệ tinh Esri', short: '🛰 Vệ tinh', max: 19, url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attr: 'Esri, Maxar, Earthstar Geographics, GIS User Community', sat: true },
  vnsdi: { name: 'Sentinel-2 VNSDI (10 m)', short: '🛰 Sentinel', max: 19, url: 'https://vnsdi.mae.gov.vn/basemap/rest/services/Sentinel2/MapServer/tile/{z}/{y}/{x}', attr: 'Trung tâm Hạ tầng dữ liệu không gian địa lý', sat: true },
  eox:   { name: 'EOX Sentinel-2 2016', short: '🛰 EOX 2016', max: 14, url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg', attr: 'EOX – Sentinel-2 cloudless 2016', sat: true },
  osm:   { name: 'Đường phố OSM', short: '🗺 Đường phố', max: 19, url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© OpenStreetMap contributors', sat: false }
};
const LABELS = { max: 19, url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}' };
const MAXZ = 22, MINZ = 8;

/* ---------- trạng thái & lưu cấu hình ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('qm_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('qm_' + k, JSON.stringify(v)); } catch (e) { } }
};
const cfg = Object.assign({ base: 'esri', labels: true, zones: true, outlines: true, lines: true, zoneOp: 0.45, outlineBright: true, offE: 0, offN: 0, baseOp: 1, planOp: 1, cadOp: 1, cadShow: true, cadLabels: true, cE: 0, cN: 0, glyphs: true }, store.get('cfg', {}));
if (!BASES[cfg.base]) cfg.base = 'esri';
const saveCfg = () => store.set('cfg', cfg);

const view = Object.assign({ cx: (105.7167 + 180) / 360, cy: mercY(19.2555), z: 13 }, store.get('view', {}));
let W = 0, H = 0, DPR = 1;

function mercY(lat) { const s = Math.sin(lat * PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * PI); }
function mercX(lon) { return (lon + 180) / 360; }
function unX(x) { return x * 360 - 180; }
function unY(y) { const n = PI - 2 * PI * y; return 180 / PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); }
const S = () => TS * Math.pow(2, view.z);
function toScreen(nx, ny) { const s = S(); return [(nx - view.cx) * s + W / 2, (ny - view.cy) * s + H / 2]; }
function toNorm(px, py) { const s = S(); return [(px - W / 2) / s + view.cx, (py - H / 2) / s + view.cy]; }
function mPerPx(lat) { return 156543.03392 * Math.cos(lat * PI / 180) / Math.pow(2, view.z) * (256 / TS); }
function mToNorm(lat) { return 1 / (40075016.686 * Math.cos(lat * PI / 180)); }
function haversine(a, b, c, d) { const R = 6371008.8, r = PI / 180, dl = (c - a) * r, dp = (d - b) * r; const h = Math.sin(dp / 2) ** 2 + Math.cos(b * r) * Math.cos(d * r) * Math.sin(dl / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
const fmt = (v, n = 6) => v.toFixed(n);
function toast(t, ms = 2600) { const e = $('toast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(toast._t); toast._t = setTimeout(() => e.classList.add('hidden'), ms); }
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- canvas ---------- */
const cBase = $('cBase'), cVec = $('cVec'), cCad = $('cCad'), cTop = $('cTop');
const gB = cBase.getContext('2d'), gV = cVec.getContext('2d'), gC = cCad.getContext('2d'), gT = cTop.getContext('2d');
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 3);
  const r = $('map').getBoundingClientRect(); W = r.width; H = r.height;
  for (const c of [cBase, cVec, cCad, cTop]) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); }
  vecState = null; requestRender(true);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 250));

/* ---------- ô nền (tile) ---------- */
const tileCache = new Map(); // url -> {img, ok}
function tileUrl(tpl, z, x, y) { return tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y); }
function getTile(tpl, z, x, y, load = true) {
  const n = 1 << z; if (y < 0 || y >= n) return null; x = ((x % n) + n) % n;
  const u = tileUrl(tpl, z, x, y); let t = tileCache.get(u);
  if (t) { t.used = frameNo; return t; }
  if (!load) return null;
  t = { ok: false, fail: false, used: frameNo, img: new Image() };
  t.img.onload = () => { t.ok = true; requestRender(); };
  t.img.onerror = () => { t.fail = true; setTimeout(() => { if (t.fail) tileCache.delete(u); }, 4000); };
  t.img.decoding = 'async'; t.img.src = u; tileCache.set(u, t);
  if (tileCache.size > 900) { // dọn bớt ô cũ
    const arr = [...tileCache.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, 250);
    for (const [k] of arr) tileCache.delete(k);
  }
  return t;
}
function drawTiles(g, base, alpha) {
  const z = view.z, s = S();
  const tz = Math.max(0, Math.min(base.max, Math.round(z + 0.3)));
  const k = s / (TS * Math.pow(2, tz)); // hệ số co giãn của ô
  const [x0, y0] = toNorm(0, 0), [x1, y1] = toNorm(W, H);
  const n = 1 << tz;
  const ix0 = Math.floor(x0 * n), ix1 = Math.floor(x1 * n), iy0 = Math.floor(y0 * n), iy1 = Math.floor(y1 * n);
  g.globalAlpha = alpha;
  for (let ty = iy0; ty <= iy1; ty++) for (let tx = ix0; tx <= ix1; tx++) {
    const sx = (tx / n - view.cx) * s + W / 2, sy = (ty / n - view.cy) * s + H / 2, sz = TS * k;
    const t = getTile(base.url, tz, tx, ty);
    if (t && t.ok) { g.drawImage(t.img, sx, sy, sz + 0.5, sz + 0.5); continue; }
    // dự phòng: dùng ô cấp thấp hơn đã tải
    for (let d = 1; d <= 5 && tz - d >= 0; d++) {
      const pz = tz - d, f = 1 << d, p = getTile(base.url, pz, Math.floor(tx / f), Math.floor(ty / f), d <= 2 ? true : false);
      if (p && p.ok) {
        const sub = TS / f, ox = (((tx % f) + f) % f) * sub, oy = (((ty % f) + f) % f) * sub;
        g.drawImage(p.img, ox, oy, sub, sub, sx, sy, sz + 0.5, sz + 0.5); break;
      }
    }
  }
  g.globalAlpha = 1;
}

/* ---------- dữ liệu quy hoạch ---------- */
let D = null, C = null; // D: quy hoạch, C: địa chính (tùy chọn)
const grid = { N: 384, cells: null, big: [], x0: 0, y0: 0, dx: 1, dy: 1 };
/* --- khóa dữ liệu bằng mật khẩu (AES-GCM, PBKDF2) --- */
const kdb = () => new Promise(r => { try { const q = indexedDB.open('qm_key', 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch (e) { r(null); } });
async function kget() { const d = await kdb(); if (!d) return null; return new Promise(r => { const q = d.transaction('k').objectStore('k').get('key'); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); }); }
async function kput(k) { const d = await kdb(); if (!d) return; return new Promise(r => { const q = d.transaction('k', 'readwrite').objectStore('k').put(k, 'key'); q.onsuccess = q.onerror = () => r(); }); }
async function deriveKey(pw, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
const decBuf = (b, key) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, key, b.slice(28));
function askPassword(first, msg) {
  return new Promise(res => {
    const l = $('loading'); l.innerHTML = `<div style="width:min(86%,340px);text-align:center"><div style="font-size:18px;font-weight:700;margin-bottom:6px">🔒 Quỳnh Mai Land</div><div class="mut small" style="margin-bottom:10px">${msg || 'Nhập mật khẩu để mở dữ liệu quy hoạch (chỉ nhập một lần trên máy này)'}</div><input id="pw" type="password" class="inp" placeholder="Mật khẩu" autocomplete="current-password" style="text-align:center"><button class="btn pri" id="pwGo" style="width:100%;margin:6px 0">Mở khóa</button></div>`;
    const go = () => { const v = $('pw').value; if (v) res(v); }; $('pwGo').onclick = go; $('pw').onkeydown = e => { if (e.key === 'Enter') go(); }; setTimeout(() => $('pw').focus(), 100);
  });
}
async function loadData() {
  const [jb, bb] = await Promise.all([fetch('qm.json.enc').then(r => r.arrayBuffer()), fetch('qm.bin.enc').then(r => r.arrayBuffer())]);
  const jbU = new Uint8Array(jb), salt = jbU.slice(0, 16); let key = await kget(), plain = null;
  if (key) { try { plain = await decBuf(jbU, key); } catch (e) { key = null; } }
  let msg = '';
  while (!plain) {
    const pw = await askPassword(true, msg);
    try { const k = await deriveKey(pw, salt); plain = await decBuf(jbU, k); key = k; await kput(k); } catch (e) { msg = '❌ Sai mật khẩu, thử lại'; }
  }
  const meta = JSON.parse(new TextDecoder().decode(plain));
  const buf = await decBuf(new Uint8Array(bb), key);
  D = buildDS(meta, buf);
  try { await loadCadastre(key); } catch (e) { console.warn('Địa chính:', e); }
}
async function loadCadastre(key) {
  const r = await fetch('dc.json.enc'); if (!r.ok) return;
  const jb = new Uint8Array(await r.arrayBuffer()), bb = await fetch('dc.bin.enc').then(x => x.arrayBuffer());
  let meta; try { meta = JSON.parse(new TextDecoder().decode(await decBuf(jb, key))); } catch (e) { toast('Gói địa chính mã hóa bằng mật khẩu khác – hãy tạo lại bằng NAP_DIA_CHINH.html', 7000); return; }
  C = buildDS(meta, await decBuf(new Uint8Array(bb), key));
  $('rowCad').classList.remove('hidden'); requestRender(true);
}
function buildDS(meta, buf) {
  const dv = new DataView(buf), Q = meta.q;
  function section(off, m) {
    const n = dv.getUint32(off, true), nr = dv.getUint32(off + 4, true), nv = dv.getUint32(off + 8, true);
    let o = off + 12;
    const ringStart = new Uint32Array(buf, o, n + 1); o += (n + 1) * 4;
    const vertStart = new Uint32Array(buf, o, nr + 1); o += (nr + 1) * 4;
    const d = new Int32Array(buf, o, nv * 2); o += nv * 8;
    const xy = new Float64Array(nv * 2), bb = new Float64Array(n * 4);
    for (let r = 0; r < nr; r++) {
      let lx = 0, ly = 0;
      for (let v = vertStart[r]; v < vertStart[r + 1]; v++) {
        lx += d[2 * v]; ly += d[2 * v + 1];
        xy[2 * v] = mercX(lx / Q); xy[2 * v + 1] = mercY(ly / Q);
      }
    }
    for (let f = 0; f < n; f++) {
      let a = 9, b = 9, c = -9, e = -9;
      for (let v = vertStart[ringStart[f]]; v < vertStart[ringStart[f + 1]]; v++) {
        const x = xy[2 * v], y = xy[2 * v + 1];
        if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > e) e = y;
      }
      bb[4 * f] = a; bb[4 * f + 1] = b; bb[4 * f + 2] = c; bb[4 * f + 3] = e;
    }
    return { n, ringStart, vertStart, xy, bb, style: m.style, cls: m.cls || [], fol: m.fol || [], area: m.area || [] };
  }
  const ds = { poly: section(0, meta.poly), line: section(meta.pbytes, meta.line), styles: meta.styles, classes: meta.classes || [''], folders: meta.folders || [''], props: meta.props || [], plab: meta.plab || [] };
  if (meta.labels && meta.labels.length) {
    const n = meta.labels.length; ds.lab = { n, x: new Float64Array(n), y: new Float64Array(n), t: new Array(n) };
    meta.labels.forEach((l, i) => { ds.lab.x[i] = mercX(l[0]); ds.lab.y[i] = mercY(l[1]); ds.lab.t[i] = l[2]; });
  }
  buildGrid(ds); return ds;
}
function buildGrid(ds) {
  let a = 9, b = 9, c = -9, e = -9;
  for (const L of [ds.poly, ds.line]) for (let f = 0; f < L.n; f++) { a = Math.min(a, L.bb[4 * f]); b = Math.min(b, L.bb[4 * f + 1]); c = Math.max(c, L.bb[4 * f + 2]); e = Math.max(e, L.bb[4 * f + 3]); }
  if (a > c) { a = 0.5; b = 0.5; c = 0.5001; e = 0.5001; }
  const N = 384, g = ds.grid = { N, x0: a - 1e-6, y0: b - 1e-6 };
  g.dx = (c - a + 2e-6) / N; g.dy = (e - b + 2e-6) / N; g.cells = new Array(N * N);
  for (const L of [ds.poly, ds.line]) {
    L.big = [];
    for (let f = 0; f < L.n; f++) {
      const i0 = Math.max(0, Math.floor((L.bb[4 * f] - g.x0) / g.dx)), i1 = Math.min(N - 1, Math.floor((L.bb[4 * f + 2] - g.x0) / g.dx));
      const j0 = Math.max(0, Math.floor((L.bb[4 * f + 1] - g.y0) / g.dy)), j1 = Math.min(N - 1, Math.floor((L.bb[4 * f + 3] - g.y0) / g.dy));
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 80) { L.big.push(f); continue; }
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * N + i; (g.cells[k] || (g.cells[k] = [])).push(L === ds.poly ? f : ~f); }
    }
  }
}
function query(ds, x0, y0, x1, y1) {
  const P = [], Ln = [];
  if (!ds) return { P, Ln };
  const g = ds.grid;
  const a = Math.max(0, Math.floor((x0 - g.x0) / g.dx)), c = Math.min(g.N - 1, Math.floor((x1 - g.x0) / g.dx));
  const b = Math.max(0, Math.floor((y0 - g.y0) / g.dy)), e = Math.min(g.N - 1, Math.floor((y1 - g.y0) / g.dy));
  const seenP = ds.sp || (ds.sp = new Uint32Array(ds.poly.n)), seenL = ds.sl || (ds.sl = new Uint32Array(ds.line.n));
  const st = (ds.st = (ds.st || 0) + 1);
  function chk(L, f, out, seen) {
    if (seen[f] === st) return; seen[f] = st;
    const bb = L.bb; if (bb[4 * f] > x1 || bb[4 * f + 2] < x0 || bb[4 * f + 1] > y1 || bb[4 * f + 3] < y0) return;
    out.push(f);
  }
  if (c >= a && e >= b) for (let j = b; j <= e; j++) for (let i = a; i <= c; i++) {
    const cell = g.cells[j * g.N + i]; if (!cell) continue;
    for (const v of cell) { if (v >= 0) chk(ds.poly, v, P, seenP); else chk(ds.line, ~v, Ln, seenL); }
  }
  for (const f of ds.poly.big) chk(ds.poly, f, P, seenP);
  for (const f of ds.line.big) chk(ds.line, f, Ln, seenL);
  return { P, Ln };
}
const isBlack = c => c === '#000000';
function isGlyph(f) { const L = D.poly; if (L.glyph === undefined) { L.glyph = new Uint8Array(L.n); for (let i = 0; i < L.n; i++) { const st = D.styles[L.style[i]]; L.glyph[i] = (!st.fill && isBlack(st.l) && /^Vùng tô/.test(D.classes[L.cls[i]]) && L.area[i] < 300000) ? 1 : 0; } } return L.glyph[f] === 1; }
function offN(w) { // độ lệch chuẩn hóa của lớp (m → chuẩn hóa)
  const m = mToNorm(unY(view.cy)); return w === 'cad' ? [cfg.cE * m, -cfg.cN * m] : [cfg.offE * m, -cfg.offN * m];
}

/* ---------- vẽ vector ---------- */
let vecState = null, vecTimer = 0;
function drawVec() {
  vecTimer = 0; vecState = { cx: view.cx, cy: view.cy, z: view.z };
  cVec.style.transform = ''; cCad.style.transform = '';
  drawPlan(); drawCad();
}
function ringPath(g, Lr, f, minD, ox, oy, s) {
  const xyz = Lr.xy;
  for (let r = Lr.ringStart[f]; r < Lr.ringStart[f + 1]; r++) {
    const v0 = Lr.vertStart[r], v1 = Lr.vertStart[r + 1]; let px = 0, py = 0, first = true;
    for (let v = v0; v < v1; v++) {
      const X = (xyz[2 * v] + ox - view.cx) * s + W / 2, Y = (xyz[2 * v + 1] + oy - view.cy) * s + H / 2;
      if (first) { g.moveTo(X, Y); px = X; py = Y; first = false; }
      else if (v === v1 - 1 || Math.abs(X - px) + Math.abs(Y - py) >= minD) { g.lineTo(X, Y); px = X; py = Y; }
    }
  }
}
function drawCad() {
  const g = gC; g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, W, H);
  if (!C || !cfg.cadShow) return;
  const s = S(), [ox, oy] = offN('cad'), [nx0, ny0] = toNorm(-20, -20), [nx1, ny1] = toNorm(W + 20, H + 20);
  const { P, Ln } = query(C, nx0 - ox, ny0 - oy, nx1 - ox, ny1 - oy), L = C.poly, LL = C.line;
  const sat = BASES[cfg.base].sat, lw = Math.max(1, Math.min(2.4, (view.z - 12) * 0.4));
  g.lineJoin = 'round'; g.lineCap = 'round';
  const big = f => Math.max(L.bb[4 * f + 2] - L.bb[4 * f], L.bb[4 * f + 3] - L.bb[4 * f + 1]) * s;
  const stroke = (col) => {
    if (sat) { g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = lw + 1.8; g.stroke(); }
    g.strokeStyle = col; g.lineWidth = lw; g.stroke();
  };
  g.beginPath(); for (const f of P) { if (big(f) < 1.5) continue; ringPath(g, L, f, 0.6, ox, oy, s); } stroke(sat ? '#00e5ff' : '#0050c8');
  g.beginPath(); for (const f of Ln) { if (Math.max(LL.bb[4 * f + 2] - LL.bb[4 * f], LL.bb[4 * f + 3] - LL.bb[4 * f + 1]) * s < 1.5) continue; ringPath(g, LL, f, 0.6, ox, oy, s); } stroke(sat ? '#ffb020' : '#c05a00');
  if (cfg.cadLabels && view.z >= 17) { // nhãn: số thửa, diện tích, loại đất…
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = '600 ' + Math.max(10, Math.min(15, (view.z - 17) * 2 + 11)) + 'px -apple-system,sans-serif';
    let cnt = 0; const lab = (t, X, Y) => { g.lineWidth = 3; g.strokeStyle = sat ? 'rgba(0,0,0,.85)' : 'rgba(255,255,255,.9)'; g.strokeText(t, X, Y); g.fillStyle = sat ? '#fff' : '#000'; g.fillText(t, X, Y); cnt++; };
    if (C.lab) { const Z = C.lab; for (let i = 0; i < Z.n && cnt < 1800; i++) { const X = (Z.x[i] + ox - view.cx) * s + W / 2, Y = (Z.y[i] + oy - view.cy) * s + H / 2; if (X < -30 || Y < -10 || X > W + 30 || Y > H + 10) continue; lab(Z.t[i], X, Y); } }
    else for (const f of P) { const t = C.plab[f]; if (!t || big(f) < 28 || cnt > 1800) continue; lab(t, ((L.bb[4 * f] + L.bb[4 * f + 2]) / 2 + ox - view.cx) * s + W / 2, ((L.bb[4 * f + 1] + L.bb[4 * f + 3]) / 2 + oy - view.cy) * s + H / 2); }
  }
}
function drawPlan() {
  const g = gV; g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, W, H);
  if (!D || !(cfg.zones || cfg.outlines || cfg.lines)) return;
  const s = S(), [ox, oy] = offN('plan');
  const [nx0, ny0] = toNorm(-20, -20), [nx1, ny1] = toNorm(W + 20, H + 20);
  const { P, Ln } = query(D, nx0 - ox, ny0 - oy, nx1 - ox, ny1 - oy);
  const L = D.poly, xy = L.xy, wpx = Math.max(0.8, Math.min(2.2, (view.z - 11) * 0.35));
  g.lineJoin = 'round'; g.lineCap = 'round';
  const sat = BASES[cfg.base].sat;
  function path(Lr, f, minD) {
    const r0 = Lr.ringStart[f], r1 = Lr.ringStart[f + 1], xyz = Lr.xy;
    for (let r = r0; r < r1; r++) {
      const v0 = Lr.vertStart[r], v1 = Lr.vertStart[r + 1]; let px = 0, py = 0, first = true;
      for (let v = v0; v < v1; v++) {
        const X = (xyz[2 * v] + ox - view.cx) * s + W / 2, Y = (xyz[2 * v + 1] + oy - view.cy) * s + H / 2;
        if (first) { g.moveTo(X, Y); px = X; py = Y; first = false; }
        else if (v === v1 - 1 || Math.abs(X - px) + Math.abs(Y - py) >= minD) { g.lineTo(X, Y); px = X; py = Y; }
      }
    }
  }
  const sizePx = (bb, f) => Math.max(bb[4 * f + 2] - bb[4 * f], bb[4 * f + 3] - bb[4 * f + 1]) * s;
  // lượt 1: vùng tô màu
  if (cfg.zones) {
    for (const f of P) {
      const st = D.styles[L.style[f]]; if (!st.fill) continue;
      if (sizePx(L.bb, f) < 0.7) continue;
      g.beginPath(); path(L, f, 0.6);
      g.globalAlpha = Math.min(1, st.fa * cfg.zoneOp / 0.35 * 0.8); g.fillStyle = st.f; g.fill('evenodd');
      g.globalAlpha = Math.min(1, 0.35 + cfg.zoneOp * 0.8); g.strokeStyle = st.l; g.lineWidth = wpx; g.stroke();
    }
  }
  // lượt 2: ranh / ô nét mảnh
  if (cfg.outlines) {
    for (const f of P) {
      const st = D.styles[L.style[f]]; if (st.fill) continue;
      const sz = sizePx(L.bb, f);
      if (sz < 3) continue;
      const blk = isBlack(st.l), bright = blk && cfg.outlineBright && sat;
      if (isGlyph(f)) { // chữ nhãn của bản vẽ (ODT, LUC…)
        if (sz < 5 || !cfg.glyphs) continue;
        g.beginPath(); path(L, f, 0.5); g.globalAlpha = 1;
        if (sat) { g.strokeStyle = '#000'; g.lineWidth = 2.4; g.stroke(); g.fillStyle = '#fff'; } else g.fillStyle = '#000';
        g.fill('evenodd'); continue;
      }
      g.beginPath(); path(L, f, 0.7);
      if (bright) { g.globalAlpha = .55; g.strokeStyle = '#000'; g.lineWidth = wpx + 1.6; g.stroke(); }
      g.globalAlpha = 1; g.strokeStyle = bright ? '#ffe83a' : st.l; g.lineWidth = wpx; g.stroke();
    }
  }
  // tuyến
  if (cfg.lines) {
    const LL = D.line;
    for (const f of Ln) {
      const st = D.styles[LL.style[f]]; if (sizePx(LL.bb, f) < 2) continue;
      const blk = isBlack(st.l), bright = blk && cfg.outlineBright && sat;
      g.beginPath(); path(LL, f, 0.7);
      if (bright) { g.globalAlpha = .55; g.strokeStyle = '#000'; g.lineWidth = wpx + 1.6; g.stroke(); }
      g.globalAlpha = 1; g.strokeStyle = bright ? '#ffe83a' : st.l; g.lineWidth = wpx; g.stroke();
    }
  }
  g.globalAlpha = 1;
}
function applyVecTransform() { // trong lúc kéo/zoom: co giãn bản vẽ cũ
  if (!vecState) return;
  const s = S(), k = Math.pow(2, view.z - vecState.z);
  const tx = (vecState.cx - view.cx) * s + W / 2 * (1 - k), ty = (vecState.cy - view.cy) * s + H / 2 * (1 - k);
  cVec.style.transform = cCad.style.transform = `translate(${tx}px,${ty}px) scale(${k})`;
}
function scheduleVec(delay = 90) { clearTimeout(vecTimer); vecTimer = setTimeout(() => requestAnimationFrame(drawVec), delay); }

/* ---------- lớp trên cùng: GPS, điểm, đo, chọn ---------- */
const gps = { on: false, follow: false, pos: null, watch: null, heading: null, compass: null };
let selected = null;   // {f} polygon được tô sáng
let selPt = null;      // điểm chạm [lon,lat]
let points = [];       // ghi nhận
let measure = { on: false, pts: [] };

function drawTop() {
  const g = gT; g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, W, H);
  const s = S();
  // vùng chọn
  if (selected && (selected.layer === 'cad' ? C : D)) {
    const cadSel = selected.layer === 'cad', L = cadSel ? C.poly : D.poly, f = selected.f, [ox, oy] = offN(cadSel ? 'cad' : 'plan'); g.beginPath();
    for (let r = L.ringStart[f]; r < L.ringStart[f + 1]; r++) for (let v = L.vertStart[r]; v < L.vertStart[r + 1]; v++) {
      const X = (L.xy[2 * v] + ox - view.cx) * s + W / 2, Y = (L.xy[2 * v + 1] + oy - view.cy) * s + H / 2;
      v === L.vertStart[r] ? g.moveTo(X, Y) : g.lineTo(X, Y);
    }
    g.lineJoin = 'round'; g.fillStyle = 'rgba(255,255,255,.18)'; g.fill('evenodd');
    g.strokeStyle = '#000'; g.lineWidth = 6; g.stroke(); g.strokeStyle = '#00e5ff'; g.lineWidth = 3; g.stroke();
  }
  // điểm đã ghi
  for (const p of points) {
    const [X, Y] = toScreen(mercX(p.lon), mercY(p.lat));
    if (X < -20 || Y < -20 || X > W + 20 || Y > H + 20) continue;
    g.fillStyle = '#ff5a36'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(X, Y, 7, 0, 2 * PI); g.fill(); g.stroke();
  }
  // điểm chạm
  if (selPt) {
    const [X, Y] = toScreen(mercX(selPt[0]), mercY(selPt[1]));
    g.strokeStyle = '#000'; g.lineWidth = 4; g.beginPath(); g.moveTo(X - 9, Y); g.lineTo(X + 9, Y); g.moveTo(X, Y - 9); g.lineTo(X, Y + 9); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
  }
  // đo
  if (measure.pts.length) {
    const sp = measure.pts.map(p => toScreen(mercX(p[0]), mercY(p[1])));
    g.beginPath(); sp.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
    if (sp.length > 2) { g.closePath(); g.fillStyle = 'rgba(255,200,0,.2)'; g.fill(); }
    g.lineJoin = 'round'; g.strokeStyle = '#000'; g.lineWidth = 5; g.stroke(); g.strokeStyle = '#ffd400'; g.lineWidth = 2.5; g.stroke();
    for (const p of sp) { g.beginPath(); g.arc(p[0], p[1], 5, 0, 2 * PI); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1.5; g.stroke(); }
  }
  // GPS
  if (gps.pos) {
    const { lon, lat, acc } = gps.pos, [X, Y] = toScreen(mercX(lon), mercY(lat));
    // chỉ vẽ chấm nhỏ ở giữa (không vẽ vùng sai số/hình quạt hướng để không che bản đồ)
    g.beginPath(); g.arc(X, Y, 6, 0, 2 * PI); g.fillStyle = '#fff'; g.fill();
    g.beginPath(); g.arc(X, Y, 4, 0, 2 * PI); g.fillStyle = '#1a8cff'; g.fill();
  }
}
function drawScale() {
  if (!W) return;
  const lat = unY(view.cy), mpp = mPerPx(lat), steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  let best = steps[0]; for (const v of steps) if (v / mpp <= 110) best = v;
  $('scaleBar').style.width = (best / mpp) + 'px';
  $('scaleTxt').textContent = best >= 1000 ? (best / 1000) + ' km' : best + ' m';
  $('zoomTxt').textContent = 'z' + view.z.toFixed(1) + ' · ' + BASES[cfg.base].attr.split(',')[0];
}

/* ---------- vòng lặp vẽ ---------- */
let frameNo = 0, raf = 0, needVec = false;
function requestRender(vec) { if (vec) needVec = true; if (!raf) raf = requestAnimationFrame(render); }
function render() {
  raf = 0; frameNo++;
  if (!W) return;
  gB.setTransform(DPR, 0, 0, DPR, 0, 0); gB.clearRect(0, 0, W, H);
  drawTiles(gB, BASES[cfg.base], cfg.baseOp);
  if (cfg.labels && BASES[cfg.base].sat) drawTiles(gB, LABELS, cfg.baseOp);
  if (needVec) { needVec = false; if (gesture.active) applyVecTransform(); scheduleVec(gesture.active ? 220 : 40); } else applyVecTransform();
  drawTop(); drawScale();
}
function setView(cx, cy, z, vec = true) {
  view.z = Math.max(MINZ, Math.min(MAXZ, z)); view.cx = cx; view.cy = Math.max(0, Math.min(1, cy));
  requestRender(vec);
  clearTimeout(setView._t); setView._t = setTimeout(() => store.set('view', view), 600);
}
function zoomAt(px, py, nz) {
  nz = Math.max(MINZ, Math.min(MAXZ, nz)); const [nx, ny] = toNorm(px, py); view.z = nz; const s = S();
  setView(nx - (px - W / 2) / s, ny - (py - H / 2) / s, nz);
}
function flyTo(lon, lat, z) { setView(mercX(lon), mercY(lat), z != null ? z : view.z); scheduleVec(10); }

/* ---------- cử chỉ ---------- */
const gesture = { active: false };
(function gestures() {
  const el = $('map'), ptrs = new Map(); let last = null, tapStart = null, lastTap = null, tapTimer = 0;
  const mid = () => { const a = [...ptrs.values()]; return [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2, Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1])]; };
  el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); gesture.active = true;
    if (ptrs.size === 1) { tapStart = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false }; last = [e.clientX, e.clientY]; }
    else { tapStart = null; last = mid(); }
  });
  el.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1) {
      const dx = e.clientX - last[0], dy = e.clientY - last[1]; last = [e.clientX, e.clientY];
      if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 8) tapStart.moved = true;
      if (!tapStart || tapStart.moved) { const s = S(); if (gps.follow && (Math.abs(dx) + Math.abs(dy)) > 0) setFollow(false); setView(view.cx - dx / s, view.cy - dy / s, view.z); }
    } else if (ptrs.size >= 2) {
      const [mx, my, d] = mid(), [lx, ly, ld] = last; last = [mx, my, d];
      if (gps.follow) setFollow(false);
      const [nx, ny] = toNorm(lx, ly); view.z = Math.max(MINZ, Math.min(MAXZ, view.z + Math.log2(d / (ld || d))));
      const s = S(); setView(nx - (mx - W / 2) / s, ny - (my - H / 2) / s, view.z);
    }
  });
  function up(e) {
    if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
    if (ptrs.size === 0) {
      gesture.active = false; scheduleVec(30);
      if (tapStart && !tapStart.moved && performance.now() - tapStart.t < 500) {
        const x = e.clientX, y = e.clientY, now = performance.now();
        if (lastTap && now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
          clearTimeout(tapTimer); lastTap = null; zoomAt(x, y, view.z + 1);
        } else { lastTap = { x, y, t: now }; tapTimer = setTimeout(() => onTap(x, y), 240); }
      }
      tapStart = null;
    } else if (ptrs.size === 1) { const a = [...ptrs.values()][0]; last = [a[0], a[1]]; tapStart = null; }
  }
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, view.z - e.deltaY * 0.0025); }, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());
})();

function onTap(x, y) {
  const [nx, ny] = toNorm(x, y), lon = unX(nx), lat = unY(ny);
  if (measure.on) { measure.pts.push([lon, lat]); updateMeasure(); requestRender(); return; }
  identifyAt(lon, lat, { tol: 10 });
}

/* ---------- tra cứu tại điểm ---------- */
function pip(L, f, x, y) {
  let ins = false;
  for (let r = L.ringStart[f]; r < L.ringStart[f + 1]; r++) {
    const v0 = L.vertStart[r], v1 = L.vertStart[r + 1];
    for (let v = v0, w = v1 - 1; v < v1; w = v++) {
      const xi = L.xy[2 * v], yi = L.xy[2 * v + 1], xj = L.xy[2 * w], yj = L.xy[2 * w + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
    }
  }
  return ins;
}
function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function hitLines(L, f, x, y, tolN) {
  let best = 1e9;
  for (let r = L.ringStart[f]; r < L.ringStart[f + 1]; r++) for (let v = L.vertStart[r]; v < L.vertStart[r + 1] - 1; v++)
    best = Math.min(best, distSeg(x, y, L.xy[2 * v], L.xy[2 * v + 1], L.xy[2 * v + 2], L.xy[2 * v + 3]));
  return best <= tolN ? best : -1;
}
function hexName(cn) { const m = /([0-9A-F]{6})/i.exec(cn || ''); return m ? m[1].toUpperCase() : ''; }
function zoneInfo(f) {
  const L = D.poly, st = D.styles[L.style[f]], cn = D.classes[L.cls[f]], fp = D.folders[L.fol[f]] || '';
  const cell = fp.includes('/') ? fp.split('/').pop() : '';
  return { f, st, fill: !!st.fill, code: hexName(cn), cell, area: L.area[f], cls: cn, folder: fp, color: st.f };
}
function hitsAt(lon, lat, tolPx) {
  if (!D) return { zones: [], outl: [], lines: [] };
  const [ox, oy] = offN('plan'), x = mercX(lon) - ox, y = mercY(lat) - oy, tn = tolPx / S();
  const { P, Ln } = query(D, x - tn, y - tn, x + tn, y + tn);
  const zones = [], outl = [], lines = [];
  for (const f of P) if (pip(D.poly, f, x, y)) { if (isGlyph(f)) continue; const z = zoneInfo(f); if (!z.fill && z.area > 5e7) continue; (z.fill ? zones : outl).push(z); }
  zones.sort((a, b) => a.area - b.area); outl.sort((a, b) => a.area - b.area);
  for (const f of Ln) { const d = hitLines(D.line, f, x, y, tn); if (d >= 0) lines.push({ f, d, st: D.styles[D.line.style[f]], folder: D.folders[D.line.fol[f]] }); }
  lines.sort((a, b) => a.d - b.d);
  return { zones, outl, lines };
}
const CAD_KEYS = { so_thua: 'Số thửa', sothua: 'Số thửa', so_to: 'Số tờ', soto: 'Số tờ', dien_tich: 'Diện tích', dientich: 'Diện tích', loai_dat: 'Loại đất', loaidat: 'Loại đất', muc_dich: 'Mục đích', chu_sd: 'Chủ sử dụng', chu: 'Chủ sử dụng', dia_chi: 'Địa chỉ', ten: 'Tên' };
function hitsCad(lon, lat, tolPx) {
  if (!C || !cfg.cadShow) return null;
  const [ox, oy] = offN('cad'), x = mercX(lon) - ox, y = mercY(lat) - oy, tn = tolPx / S();
  const { P } = query(C, x - tn, y - tn, x + tn, y + tn);
  const parcels = P.filter(f => pip(C.poly, f, x, y)).sort((a, b) => C.poly.area[a] - C.poly.area[b]);
  return { parcels, x, y };
}
function cadInfo(f) {
  const L = C.poly, p = C.props[f] || null, labs = [];
  if (C.lab) { const bb = L.bb, x0 = bb[4 * f], y0 = bb[4 * f + 1], x1 = bb[4 * f + 2], y1 = bb[4 * f + 3]; for (let i = 0; i < C.lab.n && labs.length < 14; i++) { const X = C.lab.x[i], Y = C.lab.y[i]; if (X >= x0 && X <= x1 && Y >= y0 && Y <= y1 && pip(L, f, X, Y)) labs.push(C.lab.t[i]); } }
  const title = (C.plab[f]) || labs.slice(0, 2).join(' · ');
  return { f, area: L.area[f], props: p, labels: labs, title };
}
function cadCard(c, main) {
  const rows = c.props ? Object.entries(c.props).map(([k, v]) => `<div class="kv"><span>${esc(CAD_KEYS[k.toLowerCase()] || k)}</span><span>${esc(v)}</span></div>`).join('') : '';
  return `<div class="card ${main ? 'main' : ''}"><div class="row"><span class="sw" style="background:#00e5ff"></span><b>Thửa đất (địa chính)${c.title ? ' · ' + esc(c.title) : ''}</b></div>${rows}
  <div class="kv"><span>Diện tích hình học</span><span>${fmtArea(c.area)}</span></div>${c.labels.length ? `<div class="kv"><span>Nhãn trong thửa</span><span>${c.labels.map(esc).join(' · ')}</span></div>` : ''}</div>`;
}
const grp = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtArea = a => a >= 10000 ? (a / 10000).toFixed(2).replace('.', ',') + ' ha (' + grp(a) + ' m²)' : grp(a) + ' m²';
function zoneCard(z, main) {
  return `<div class="card ${main ? 'main' : ''}"><div class="row"><span class="sw" style="background:${z.color}"></span><b>${z.fill ? 'Vùng quy hoạch · mã màu ' + z.code : 'Ranh/ô bản vẽ'}</b></div>
  ${z.cell ? `<div class="kv"><span>Ô/mảnh</span><span>${esc(z.cell)}</span></div>` : ''}
  <div class="kv"><span>Diện tích (theo bản vẽ)</span><span>${fmtArea(z.area)}</span></div></div>`;
}
function identifyAt(lon, lat, opt = {}) {
  selPt = [lon, lat];
  const h = hitsAt(lon, lat, opt.tol || 10);
  const main = h.zones[0] || h.outl[0];
  const hc = hitsCad(lon, lat, opt.tol || 10), cp = hc && hc.parcels.length ? hc.parcels : null;
  selected = cp ? { layer: 'cad', f: cp[0] } : (main ? { layer: 'plan', f: main.f } : null); requestRender();
  const gm = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(7)},${lon.toFixed(7)}`;
  let acc = '';
  if (opt.gps && gps.pos) acc = `<div class="kv"><span>Sai số GPS</span><span>± ${gps.pos.acc.toFixed(1)} m</span></div>`;
  let html = `<h3>${opt.gps ? '📍 Tại vị trí tôi đứng' : 'Điểm đã chạm'}</h3>
  <div class="kv"><span>Vĩ độ, Kinh độ</span><span>${fmt(lat)}, ${fmt(lon)}</span></div>${acc}`;
  if (cp) { html += '<h4>Địa chính</h4>'; cp.slice(0, 3).forEach((f, i) => html += cadCard(cadInfo(f), i === 0)); }
  else if (C && cfg.cadShow) html += '<div class="card"><b>Không có thửa địa chính tại điểm này</b><div class="mut small">Ngoài vùng dữ liệu địa chính đã nạp.</div></div>';
  if (!D) html += '<p class="mut">Dữ liệu quy hoạch chưa nạp xong.</p>';
  else if (!main) html += '<div class="card"><b>Ngoài vùng dữ liệu quy hoạch</b><div class="mut small">Không có vùng/ô nào chứa điểm này (hoặc lớp quy hoạch bị tắt/lệch).</div></div>';
  else {
    html += '<h4>Quy hoạch tại điểm</h4>';
    h.zones.forEach((z, i) => html += zoneCard(z, i === 0));
    if (h.outl.length) { html += '<h4>Ranh/ô bản vẽ chứa điểm</h4>'; h.outl.slice(0, 4).forEach((z, i) => html += zoneCard(z, !h.zones.length && i === 0)); }
  }
  if (h.lines.length) {
    html += '<h4>Tuyến gần điểm chạm</h4>';
    h.lines.slice(0, 3).forEach(l => html += `<div class="card"><div class="row"><span class="sw" style="background:${l.st.l}"></span><span>${esc((l.folder || '').split('/').pop() || 'Tuyến')} · cách ${(l.d * (1 / mToNorm(lat) > 0 ? 1 / (mToNorm(lat)) : 1)).toFixed(1)} m</span></div></div>`);
  }
  html += `<div class="row" style="margin-top:10px"><a class="btn pri" href="${gm}" target="_blank" rel="noopener">Google Maps</a>
  <button class="btn" id="aCopy">Sao chép tọa độ</button><button class="btn" id="aSave">＋ Ghi điểm tại đây</button></div>
  <div class="mut small" style="margin-top:6px">Quy hoạch chỉ mang tính tham khảo – không thay thế bản đồ địa chính hoặc đo đạc GNSS.</div>`;
  openSheet(html, () => {
    $('aCopy').onclick = () => { const t = lat.toFixed(7) + ', ' + lon.toFixed(7); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Đã sao chép ' + t), () => toast(t)); };
    $('aSave').onclick = () => openAdd({ lon, lat, src: opt.gps ? 'gps' : 'chạm', acc: opt.gps && gps.pos ? gps.pos.acc : null });
  });
}

/* ---------- bảng trượt ---------- */
function openSheet(html, mount) { $('sheetBody').innerHTML = html; $('sheet').classList.remove('hidden'); $('sheetBody').scrollTop = 0; if (mount) mount(); }
function closeSheet() { $('sheet').classList.add('hidden'); selected = null; selPt = null; requestRender(); }
$('sheetClose').onclick = closeSheet;

/* ---------- GPS ---------- */
function setFollow(on) { gps.follow = on; $('bLocate').classList.toggle('follow', on && gps.on); }
let wakeLock = null;
async function keepAwake(on) { try { if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); else if (wakeLock) { wakeLock.release(); wakeLock = null; } } catch (e) { } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && gps.on) keepAwake(true); });
function startGPS() {
  if (!('geolocation' in navigator)) { toast('Thiết bị không hỗ trợ định vị'); return; }
  if (gps.on) return;
  gps.on = true; $('bLocate').classList.add('on'); $('gpsHud').classList.remove('hidden');
  $('gpsLine1').textContent = 'Đang tìm tín hiệu GPS…'; $('gpsLine2').textContent = 'Cho phép “Vị trí chính xác” khi iPhone hỏi';
  gps.watch = navigator.geolocation.watchPosition(onPos, e => {
    const m = { 1: 'Bị từ chối quyền vị trí. Vào Cài đặt ▸ Safari ▸ Vị trí (hoặc Cài đặt ▸ Quyền riêng tư ▸ Dịch vụ định vị) để cho phép.', 2: 'Không xác định được vị trí. Ra nơi thoáng.', 3: 'Hết thời gian chờ GPS, đang thử lại…' };
    $('gpsLine1').textContent = m[e.code] || e.message; if (e.code === 1) stopGPS();
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
  keepAwake(true); initCompass();
}
function stopGPS() {
  if (gps.watch != null) navigator.geolocation.clearWatch(gps.watch);
  gps.on = false; gps.watch = null; setFollow(false); $('bLocate').classList.remove('on'); keepAwake(false);
}
let lastZoneKey = '';
function onPos(p) {
  const c = p.coords; const first = !gps.pos;
  gps.pos = { lon: c.longitude, lat: c.latitude, acc: c.accuracy, alt: c.altitude, t: p.timestamp };
  gps.heading = (c.heading != null && !isNaN(c.heading) && c.speed > 0.7) ? c.heading : null;
  if (first && gps.wantHere) { gps.wantHere = false; setTimeout(() => identifyAt(c.longitude, c.latitude, { gps: true, tol: 0.5 }), 50); }
  if (first) { setFollow(true); setView(mercX(c.longitude), mercY(c.latitude), Math.max(view.z, 18)); scheduleVec(10); }
  else if (gps.follow) setView(mercX(c.longitude), mercY(c.latitude), view.z);
  const q = c.accuracy <= 5 ? '🟢' : c.accuracy <= 15 ? '🟡' : '🔴';
  $('gpsLine1').textContent = `${q} ±${c.accuracy.toFixed(0)} m · ${fmt(c.latitude, 6)}, ${fmt(c.longitude, 6)}`;
  const h = hitsAt(c.longitude, c.latitude, 0.5), z = h.zones[0], o = h.outl[0];
  const t = z || o;
  const hc = hitsCad(c.longitude, c.latitude, 0.5), cpf = hc && hc.parcels[0], cin = cpf !== undefined && hc ? cadInfo(cpf) : null;
  const cadTxt = cin ? `<div style="flex-basis:100%"><span class="sw" style="background:#00e5ff"></span> Thửa${cin.title ? ' ' + esc(cin.title) : ''} · ${fmtArea(cin.area)}</div>` : '';
  $('gpsLine2').innerHTML = cadTxt + (t ? `<div style="flex-basis:100%"><span class="sw" style="background:${t.color}"></span> ${z ? 'Vùng ' + z.code : 'Ranh/ô'}${t.cell ? ' · ' + esc(t.cell) : ''} · ${fmtArea(t.area)}</div>` : '<div>Ngoài vùng dữ liệu quy hoạch</div>');
  requestRender();
}
function initCompass() {
  const on = e => { const h = e.webkitCompassHeading != null ? e.webkitCompassHeading : (e.absolute && e.alpha != null ? 360 - e.alpha : null); if (h != null) { gps.compass = h; requestRender(); } };
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then(r => { if (r === 'granted') window.addEventListener('deviceorientation', on, true); }).catch(() => { });
    } else { window.addEventListener('deviceorientationabsolute', on, true); window.addEventListener('deviceorientation', on, true); }
  } catch (e) { }
}
$('bLocate').onclick = () => {
  if (!gps.on) { startGPS(); return; }
  if (gps.pos) { if (!gps.follow) { setFollow(true); setView(mercX(gps.pos.lon), mercY(gps.pos.lat), Math.max(view.z, 18)); scheduleVec(10); } else { stopGPS(); toast('Đã tắt định vị'); $('gpsHud').classList.add('hidden'); gps.pos = null; requestRender(); } }
};
$('gpsHud').onclick = () => { if (gps.pos) identifyAt(gps.pos.lon, gps.pos.lat, { gps: true, tol: 0.5 }); };
$('bHere').onclick = () => {
  if (!gps.on) startGPS();
  if (!gps.pos) { gps.wantHere = true; toast('Đang chờ tín hiệu GPS…'); return; }
  setFollow(true); setView(mercX(gps.pos.lon), mercY(gps.pos.lat), Math.max(view.z, 19)); scheduleVec(10);
  identifyAt(gps.pos.lon, gps.pos.lat, { gps: true, tol: 0.5 });
};
$('bZoomIn').onclick = () => zoomAt(W / 2, H / 2, Math.round(view.z) + 1);
$('bZoomOut').onclick = () => zoomAt(W / 2, H / 2, Math.round(view.z) - 1);

/* ---------- độ trong suốt ---------- */
function applyOpacity() {
  cVec.style.opacity = cfg.planOp; cCad.style.opacity = cfg.cadOp;
  $('map').style.background = cfg.baseOp < 0.999 ? '#ffffff' : '#1b2b36';
}
(function opacityUI() {
  const map = { sBase: 'baseOp', sPlan: 'planOp', sCad: 'cadOp' };
  for (const [id, k] of Object.entries(map)) {
    const el = $(id), v = $(id + 'v'); el.value = Math.round(cfg[k] * 100); v.textContent = el.value + '%';
    el.oninput = () => { cfg[k] = el.value / 100; v.textContent = el.value + '%'; applyOpacity(); requestRender(); };
    el.onchange = saveCfg;
  }
  $('bOpacity').onclick = () => { const st = $('opStrip'); const on = st.classList.contains('hidden'); st.classList.toggle('hidden', !on); $('bOpacity').classList.toggle('on', on); if (on) $('sheet').classList.add('hidden'); };
  $('opClose').onclick = () => { $('opStrip').classList.add('hidden'); $('bOpacity').classList.remove('on'); };
  $('opReset').onclick = () => { cfg.baseOp = cfg.planOp = cfg.cadOp = 1; for (const [id, k] of Object.entries(map)) { $(id).value = 100; $(id + 'v').textContent = '100%'; } applyOpacity(); saveCfg(); requestRender(); };
})();

/* ---------- tra cứu theo số tờ / số thửa / tên người sử dụng ---------- */
const norm = x => String(x == null ? '' : x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
const stripZ = x => String(x).trim().replace(/^0+(?=\d)/, '');
const K_TO = ['soto', 'sheet', 'tobando', 'to', 'sohieuto', 'tbd', 'mato', 'sotobd'];
const K_THUA = ['sothua', 'thua', 'sohieu', 'sohieuthua', 'mathua', 'parcel', 'sothututhua', 'sohieuthuadat'];
let sIdx = null, lastSearch = { to: '', thua: '', kw: '' };
function buildSearchIndex() {
  if (!C || sIdx) return;
  const L = C.poly, n = L.n, labs = new Array(n);
  if (C.lab) for (let i = 0; i < C.lab.n; i++) { const x = C.lab.x[i], y = C.lab.y[i], { P } = query(C, x, y, x, y); for (const f of P) if (pip(L, f, x, y)) (labs[f] || (labs[f] = [])).push(C.lab.t[i]); }
  sIdx = { text: new Array(n), to: new Array(n), thua: new Array(n), labs };
  for (let f = 0; f < n; f++) {
    const p = C.props[f] || {}, parts = []; let to = '', thua = '';
    for (const k in p) { const kk = norm(k).replace(/[^a-z0-9]/g, ''), v = p[k]; if (K_TO.includes(kk) && !to) to = String(v); if (K_THUA.includes(kk) && !thua) thua = String(v); parts.push(v); }
    const lb = labs[f] || [];
    if (!thua) { const t = lb.find(t => /^\d+$/.test(String(t).trim())); if (t) thua = t; }
    if (!thua && C.plab[f] && /^\d+$/.test(C.plab[f])) thua = C.plab[f];
    if (!to && p['Tệp']) { const m = /(?:to|tờ|sheet|tbd)[^\d]{0,3}(\d+)/i.exec(p['Tệp']) || /(\d+)/.exec(p['Tệp']); if (m) to = m[1]; }
    parts.push(...lb); if (C.plab[f]) parts.push(C.plab[f]);
    sIdx.text[f] = norm(parts.join(' | ')); sIdx.to[f] = to ? stripZ(to) : ''; sIdx.thua[f] = thua ? stripZ(thua) : '';
  }
}
function parseQuery(q) {
  let s = norm(q), to = '', thua = '', m;
  if ((m = /^(\d+)\s*[\/\-]\s*(\d+)$/.exec(s))) return { to: stripZ(m[1]), thua: stripZ(m[2]), kw: '' };
  if ((m = /\b(?:so to|to|tbd)\s*[:.]?\s*(\d+)/.exec(s))) { to = stripZ(m[1]); s = s.replace(m[0], ' '); }
  if ((m = /\b(?:so thua|thua|th)\s*[:.]?\s*(\d+)/.exec(s))) { thua = stripZ(m[1]); s = s.replace(m[0], ' '); }
  s = s.trim();
  if (!to && !thua && /^\d+$/.test(s)) return { to: '', thua: stripZ(s), kw: '' };
  return { to, thua, kw: (!to && !thua) ? q.trim() : s };
}
function searchParcels(q) {
  const out = [], toks = norm(q.kw).split(' ').filter(Boolean);
  if (C) {
    buildSearchIndex();
    for (let f = 0; f < C.poly.n; f++) {
      if (q.to && sIdx.to[f] !== q.to) continue;
      if (q.thua && sIdx.thua[f] !== q.thua) continue;
      if (toks.length && !toks.every(t => sIdx.text[f].includes(t))) continue;
      out.push(f);
    }
    out.sort((a, b) => (+sIdx.to[a] || 0) - (+sIdx.to[b] || 0) || (+sIdx.thua[a] || 0) - (+sIdx.thua[b] || 0));
  }
  const pts = (q.to || q.thua) && !toks.length ? [] : points.filter(p => toks.every(t => norm([p.ref, p.note, p.status, p.zone].join(' ')).includes(t)));
  return { parcels: out, pts };
}
function parcelTitle(f) { const t = sIdx && sIdx.to[f], h = sIdx && sIdx.thua[f]; return (t ? 'Tờ ' + t : '') + (t && h ? ' · ' : '') + (h ? 'Thửa ' + h : (t ? '' : 'Thửa #' + (f + 1))); }
function parcelSub(f) {
  const p = C.props[f] || {}, bits = [];
  for (const k in p) { const kk = norm(k).replace(/[^a-z0-9]/g, ''); if (['chusd', 'chu', 'tenchu', 'nguoisd', 'tennguoisd', 'ten', 'tenchusd', 'chusudung'].includes(kk) || /loaidat|mucdich|diachi|dctt|ldat/.test(kk)) bits.push(p[k]); }
  if (!bits.length && sIdx.labs[f]) bits.push(sIdx.labs[f].filter(t => t !== sIdx.thua[f]).slice(0, 3).join(' · '));
  bits.push(fmtArea(C.poly.area[f])); return bits.filter(Boolean).join(' · ');
}
function showParcel(f) {
  buildSearchIndex();
  const L = C.poly, bb = L.bb, [ox, oy] = offN('cad'), w = bb[4 * f + 2] - bb[4 * f], h = bb[4 * f + 3] - bb[4 * f + 1];
  const cx = (bb[4 * f] + bb[4 * f + 2]) / 2 + ox, cy = (bb[4 * f + 1] + bb[4 * f + 3]) / 2 + oy;
  const z = Math.max(16, Math.min(20.5, Math.log2(Math.min(W * 0.8 / Math.max(w, 1e-9), H * 0.3 / Math.max(h, 1e-9)) / TS)));
  setFollow(false); const sc = TS * Math.pow(2, z);
  view.z = z; setView(cx, cy + H * 0.2 / sc, z); scheduleVec(10);
  const lon = unX(cx), lat = unY(cy), gm = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(7)},${lon.toFixed(7)}`;
  openSheet(`<h3>${esc(parcelTitle(f))}</h3>${cadCard(cadInfo(f), true)}<div class="row"><button class="btn" id="aBack">← Kết quả</button><a class="btn pri" href="${gm}" target="_blank" rel="noopener">Google Maps</a><button class="btn" id="aSaveP">＋ Ghi điểm</button></div>`, () => {
    $('aBack').onclick = () => openSearch(lastSearch, true); $('aSaveP').onclick = () => openAdd({ lon, lat, src: 'tra cứu thửa', acc: null });
  });
  selected = { layer: 'cad', f }; selPt = null; requestRender();
}
function openSearch(q, run) {
  q = Object.assign({ to: '', thua: '', kw: '' }, q || {});
  openSheet(`<h3>🔍 Tra cứu</h3>
  <div class="mut small">${C ? 'Tìm theo số tờ, số thửa, tên người sử dụng, địa chỉ, loại đất…' : 'Chưa nạp địa chính: chỉ tìm được trong các điểm đã ghi. Xem hướng dẫn NAP_DIA_CHINH để nạp dữ liệu địa chính.'}</div>
  <div class="row" style="margin-top:6px"><div style="flex:1"><label class="mut small">Số tờ</label><input class="inp" id="sTo" inputmode="numeric" value="${esc(q.to)}" placeholder="vd 12"></div>
  <div style="flex:1"><label class="mut small">Số thửa</label><input class="inp" id="sThua" inputmode="numeric" value="${esc(q.thua)}" placeholder="vd 45"></div></div>
  <label class="mut small">Tên người sử dụng / địa chỉ / loại đất / ghi chú</label><input class="inp" id="sKw" value="${esc(q.kw)}" placeholder="vd Nguyễn Văn A, ONT, khối 3" enterkeyhint="search">
  <div class="row"><button class="btn pri" id="sGo">Tìm</button><button class="btn" id="sClr">Xóa</button></div><div id="sRes"></div>`, () => {
    const go = () => {
      const qq = { to: stripZ($('sTo').value.replace(/\D/g, '')), thua: stripZ($('sThua').value.replace(/\D/g, '')), kw: $('sKw').value.trim() }; lastSearch = qq;
      if (!qq.to && !qq.thua && !qq.kw) { $('sRes').innerHTML = '<p class="mut">Nhập số tờ, số thửa hoặc từ khóa.</p>'; return; }
      $('sRes').innerHTML = '<p class="mut">Đang tìm…</p>';
      setTimeout(() => {
        const r = searchParcels(qq), cap = 60, shown = r.parcels.slice(0, cap);
        let h = `<h4>Địa chính: ${r.parcels.length} kết quả${r.parcels.length > cap ? ' (hiện ' + cap + ' đầu – hãy thu hẹp từ khóa)' : ''}</h4>`;
        h += shown.map(f => `<div class="card res" data-f="${f}"><b>${esc(parcelTitle(f))}</b><div class="small mut">${esc(parcelSub(f))}</div></div>`).join('');
        if (r.pts.length) h += `<h4>Điểm đã ghi: ${r.pts.length}</h4>` + r.pts.slice(0, 30).map(p => `<div class="card res" data-p="${p.id}"><b>📌 ${esc(p.ref || 'Điểm ghi')}</b><div class="small mut">${esc(p.status)}${p.note ? ' · ' + esc(p.note) : ''}</div></div>`).join('');
        if (!r.parcels.length && !r.pts.length) h = '<div class="card"><b>Không tìm thấy</b><div class="mut small">Thử bỏ dấu, rút gọn từ khóa hoặc chỉ nhập số thửa.</div></div>';
        $('sRes').innerHTML = h;
        document.querySelectorAll('#sRes .res').forEach(c => c.onclick = () => { if (c.dataset.f != null) showParcel(+c.dataset.f); else { const p = points.find(x => x.id === c.dataset.p); closeSheet(); setFollow(false); flyTo(p.lon, p.lat, 19); } });
      }, 20);
    };
    $('sGo').onclick = go; $('sClr').onclick = () => { $('sTo').value = $('sThua').value = $('sKw').value = ''; $('sRes').innerHTML = ''; };
    for (const id of ['sTo', 'sThua', 'sKw']) $(id).onkeydown = e => { if (e.key === 'Enter') { e.target.blur(); go(); } };
    if (run) go();
  });
}
$('bSearch').onclick = () => openSearch(lastSearch, false);

/* ---------- tìm tọa độ ---------- */
$('searchForm').onsubmit = e => {
  e.preventDefault(); const t = $('searchInp').value.trim(); if (!t) return;
  const cn = t.replace(/[°,;]/g, ' ').match(/-?\d+(?:\.\d+)?/g);
  const isCoord = cn && cn.length === 2 && /^[\d\s.,;°+-]+$/.test(t) && (() => { let a = +cn[0], b = +cn[1]; if (Math.abs(a) > 90) [a, b] = [b, a]; return a >= 5 && a <= 25 && b >= 100 && b <= 112; })();
  if (!isCoord) { $('searchInp').blur(); openSearch(parseQuery(t), true); return; }
  const m = t.replace(/[°,;]/g, ' ').match(/-?\d+(?:\.\d+)?/g);
  if (!m || m.length < 2) { toast('Nhập dạng: 19.2500, 105.7000'); return; }
  let a = parseFloat(m[0]), b = parseFloat(m[1]); let lat = a, lon = b; if (Math.abs(a) > 90 && Math.abs(b) <= 90) { lat = b; lon = a; }
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) { toast('Tọa độ không hợp lệ'); return; }
  $('searchInp').blur(); setFollow(false); flyTo(lon, lat, 18); identifyAt(lon, lat, { tol: 8 });
};

/* ---------- panel lớp ---------- */
function layersHTML() {
  const radios = Object.entries(BASES).map(([k, b]) => `<label class="opt"><input type="radio" name="bs" value="${k}" ${cfg.base === k ? 'checked' : ''}><span>${b.name}${k === 'esri' ? ' <span class="mut small">· chi tiết nhất</span>' : ''}${k === 'vnsdi' || k === 'eox' ? ' <span class="mut small">· độ phân giải thấp</span>' : ''}</span></label>`).join('');
  const chk = (id, t, v) => `<label class="opt"><input type="checkbox" id="${id}" ${v ? 'checked' : ''}><span>${t}</span></label>`;
  return `<h3>Lớp bản đồ</h3><h4>Nền</h4>${radios}${chk('lbl', 'Địa danh / nhãn trên ảnh vệ tinh', cfg.labels)}
  <h4>Quy hoạch (chồng lên nền)</h4>${chk('lz', 'Vùng quy hoạch (tô màu)', cfg.zones)}${chk('lo', 'Ranh giới / ô bản vẽ', cfg.outlines)}${chk('ll', 'Tuyến (đường, ranh tuyến)', cfg.lines)}${chk('lg', 'Chữ nhãn của bản vẽ quy hoạch (ODT, LUC…)', cfg.glyphs)}${chk('lb', 'Ranh sáng (vàng) để dễ nhìn trên ảnh vệ tinh', cfg.outlineBright)}
  <div class="row" style="margin-top:8px"><span>Độ đậm vùng tô</span><span class="mut" id="opv">${Math.round(cfg.zoneOp * 100)}%</span></div><input type="range" id="op" min="0" max="100" value="${Math.round(cfg.zoneOp * 100)}">
  ${C ? `<h4>Địa chính</h4>${chk('lcs', 'Hiện lớp địa chính (thửa, tuyến)', cfg.cadShow)}${chk('lcl', 'Nhãn số thửa / diện tích / loại đất (zoom ≥ 17)', cfg.cadLabels)}` : '<div class="mut small" style="margin-top:10px">Chưa có gói địa chính (xem hướng dẫn NAP_DIA_CHINH).</div>'}
  <h4>Hiệu chỉnh lệch lớp</h4>
  ${C ? `<select id="offTarget" class="inp"><option value="plan" ${offTarget === 'plan' ? 'selected' : ''}>Áp dụng cho: lớp Quy hoạch</option><option value="cad" ${offTarget === 'cad' ? 'selected' : ''}>Áp dụng cho: lớp Địa chính</option></select>` : ''}
  <div class="mut small">Nếu ranh trên bản đồ lệch so với ảnh/thực địa, dịch cả lớp cho khớp. Hiện lệch: <b id="offv">${offTxt()}</b></div>
  <div class="row" style="justify-content:center;margin-top:6px"><span class="mut small">Bước:</span>
  <select id="offStep" class="inp" style="width:auto;margin:0"><option value="0.5">0,5 m</option><option value="1" selected>1 m</option><option value="5">5 m</option><option value="20">20 m</option></select></div>
  <div class="pad"><span></span><button data-d="n">▲</button><span></span><button data-d="w">◀</button><button data-d="0" style="font-size:13px">Đặt lại</button><button data-d="e">▶</button><span></span><button data-d="s">▼</button><span></span></div>
  <div class="mut small" style="margin-top:10px">Ảnh vệ tinh: ${esc(BASES[cfg.base].attr)}. Ảnh có thể cũ, ghép nhiều nguồn và ngày chụp khác nhau.</div>
  <div class="row" style="margin-top:8px"><button class="btn" id="aAbout">Giới thiệu & lưu ý dữ liệu</button><button class="btn" id="aCache">Xóa bộ nhớ ảnh nền</button></div>`;
}
let offTarget = 'plan';
function offTxt() { const e = offTarget === 'cad' ? cfg.cE : cfg.offE, n = offTarget === 'cad' ? cfg.cN : cfg.offN; return (e || n) ? `${Math.abs(e)} m ${e >= 0 ? 'Đông' : 'Tây'}, ${Math.abs(n)} m ${n >= 0 ? 'Bắc' : 'Nam'}` : 'không'; }
function openLayers() {
  openSheet(layersHTML(), () => {
    const sb = $('sheetBody'), re = () => { saveCfg(); updBaseBtn(); requestRender(true); scheduleVec(10); };
    sb.querySelectorAll('input[name=bs]').forEach(r => r.onchange = () => { cfg.base = r.value; re(); });
    $('lbl').onchange = e => { cfg.labels = e.target.checked; re(); };
    $('lz').onchange = e => { cfg.zones = e.target.checked; re(); };
    $('lo').onchange = e => { cfg.outlines = e.target.checked; re(); };
    $('ll').onchange = e => { cfg.lines = e.target.checked; re(); };
    $('lg').onchange = e => { cfg.glyphs = e.target.checked; re(); };
    $('lb').onchange = e => { cfg.outlineBright = e.target.checked; re(); };
    $('op').oninput = e => { cfg.zoneOp = e.target.value / 100; $('opv').textContent = e.target.value + '%'; re(); };
    sb.querySelectorAll('.pad button').forEach(b => b.onclick = () => {
      const st = parseFloat($('offStep').value), d = b.dataset.d;
      const kE = offTarget === 'cad' ? 'cE' : 'offE', kN = offTarget === 'cad' ? 'cN' : 'offN';
      if (d === '0') { cfg[kE] = 0; cfg[kN] = 0; } else { if (d === 'n') cfg[kN] += st; if (d === 's') cfg[kN] -= st; if (d === 'e') cfg[kE] += st; if (d === 'w') cfg[kE] -= st; }
      cfg[kE] = Math.round(cfg[kE] * 10) / 10; cfg[kN] = Math.round(cfg[kN] * 10) / 10; $('offv').textContent = offTxt(); re();
    });
    if (C) { $('lcs').onchange = e => { cfg.cadShow = e.target.checked; re(); }; $('lcl').onchange = e => { cfg.cadLabels = e.target.checked; re(); }; $('offTarget').onchange = e => { offTarget = e.target.value; $('offv').textContent = offTxt(); }; }
    $('aAbout').onclick = openAbout;
    $('aCache').onclick = async () => { try { await caches.delete('qm-tiles-v1'); } catch (e) { } tileCache.clear(); requestRender(); toast('Đã xóa bộ nhớ ảnh nền'); };
  });
}
function updBaseBtn() { $('bBase').textContent = BASES[cfg.base].short; }
$('bLayers').onclick = openLayers;
$('bBase').onclick = () => { const ks = Object.keys(BASES); cfg.base = ks[(ks.indexOf(cfg.base) + 1) % ks.length]; saveCfg(); updBaseBtn(); requestRender(true); scheduleVec(10); toast(BASES[cfg.base].name); };
function openAbout() {
  openSheet(`<h3>Giới thiệu</h3>
  <p>Ứng dụng bản đồ thực địa: định vị GPS, xem ảnh vệ tinh, đối chiếu lớp quy hoạch <b>(Bản đồ QHSDĐ TX. Hoàng Mai – Nghệ An đến 2030)</b> và phóng to xem ranh giới chi tiết.</p>
  <h4>Lưu ý quan trọng</h4>
  <div class="card small">• Dữ liệu là <b>bản đồ quy hoạch</b> được số hóa từ file PDF, <b>không phải</b> cơ sở dữ liệu địa chính (không có số tờ/số thửa/chủ sử dụng).<br>
  • Vị trí lớp quy hoạch có thể lệch vài mét đến vài chục mét so với thực tế – dùng mục “Hiệu chỉnh lệch” để khớp.<br>
  • GPS điện thoại thường sai số 3–15 m. Không dùng để xác lập ranh pháp lý; cần đo đạc GNSS/địa chính chính thức.<br>
  • Ảnh Esri/Maxar ghép nhiều nguồn, ngày chụp khác nhau; kiểm tra điều khoản sử dụng của nhà cung cấp ảnh trước khi dùng cho mục đích thương mại.</div>
  <h4>Hoạt động ngoại tuyến</h4>
  <div class="small">Dữ liệu quy hoạch được lưu sẵn trong máy sau lần mở đầu tiên. Ảnh nền chỉ xem được ngoại tuyến ở vùng đã từng xem khi có mạng.</div>
  <div class="small mut" style="margin-top:10px">Phiên bản 3.0</div>`);
}

/* ---------- đo đạc ---------- */
function updateMeasure() {
  const p = measure.pts; let len = 0; for (let i = 1; i < p.length; i++) len += haversine(p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]);
  let area = 0; if (p.length > 2) { const l0 = p[0][1] * PI / 180, kx = 111320 * Math.cos(l0), ky = 110574; const q = p.map(a => [(a[0] - p[0][0]) * kx, (a[1] - p[0][1]) * ky]); for (let i = 0; i < q.length; i++) { const j = (i + 1) % q.length; area += q[i][0] * q[j][1] - q[j][0] * q[i][1]; } area = Math.abs(area) / 2; }
  const closed = p.length > 2 ? haversine(p[p.length - 1][0], p[p.length - 1][1], p[0][0], p[0][1]) : 0;
  $('measureHud').innerHTML = `<div><b>Đo:</b> ${p.length} điểm · dài ${len.toFixed(1)} m${p.length > 2 ? ` · chu vi ${(len + closed).toFixed(1)} m · diện tích ${fmtArea(area)}` : ''}</div>
  <button id="mUndo">↶ Hoàn tác</button><button id="mClr">Xóa</button><button id="mEnd">Xong</button>`;
  $('mUndo').onclick = () => { measure.pts.pop(); updateMeasure(); requestRender(); }; $('mClr').onclick = () => { measure.pts = []; updateMeasure(); requestRender(); }; $('mEnd').onclick = () => setMeasure(false);
}
function setMeasure(on) {
  measure.on = on; $('bMeasure').classList.toggle('on', on); $('measureHud').classList.toggle('hidden', !on);
  if (on) { closeSheet(); measure.pts = []; updateMeasure(); toast('Chạm lên bản đồ để thêm điểm đo'); } else { measure.pts = []; requestRender(); }
}
$('bMeasure').onclick = () => setMeasure(!measure.on);

/* ---------- ghi nhận thực địa (IndexedDB) ---------- */
let idb = null;
function dbOpen() {
  return new Promise(res => {
    try { const r = indexedDB.open('qm_field', 1); r.onupgradeneeded = () => r.result.createObjectStore('pts', { keyPath: 'id' }); r.onsuccess = () => { idb = r.result; res(); }; r.onerror = () => res(); } catch (e) { res(); }
  });
}
const dbTx = (m) => idb.transaction('pts', m).objectStore('pts');
function dbAll() { return new Promise(res => { if (!idb) return res(points); const q = dbTx('readonly').getAll(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); }); }
function dbPut(p) { return new Promise(res => { if (!idb) return res(); const q = dbTx('readwrite').put(p); q.onsuccess = q.onerror = () => res(); }); }
function dbDel(id) { return new Promise(res => { if (!idb) return res(); const q = dbTx('readwrite').delete(id); q.onsuccess = q.onerror = () => res(); }); }
async function loadPoints() { points = (await dbAll()).sort((a, b) => a.t - b.t); $('ptCount').textContent = points.length; requestRender(); }
async function shrink(file) {
  try {
    const bm = await createImageBitmap(file, { imageOrientation: 'from-image' }); const k = Math.min(1, 1600 / Math.max(bm.width, bm.height));
    const c = document.createElement('canvas'); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  } catch (e) { return file; }
}
function openAdd(o) {
  let src = o.src, lon = o.lon, lat = o.lat, acc = o.acc;
  if (lon == null) {
    if (gps.pos) { lon = gps.pos.lon; lat = gps.pos.lat; acc = gps.pos.acc; src = 'gps'; }
    else { const [nx, ny] = toNorm(W / 2, H / 2); lon = unX(nx); lat = unY(ny); src = 'tâm bản đồ'; }
  }
  const h = hitsAt(lon, lat, 0.5), z = h.zones[0], zt = z ? `Vùng ${z.code}${z.cell ? ' · ' + z.cell : ''}` : (h.outl[0] ? 'Ranh/ô ' + h.outl[0].cell : '');
  let photo = null;
  openSheet(`<h3>Ghi điểm thực địa</h3>
  <div class="kv"><span>Vị trí (${esc(src)})</span><span>${fmt(lat)}, ${fmt(lon)}</span></div>
  ${acc != null ? `<div class="kv"><span>Sai số GPS</span><span>± ${acc.toFixed(1)} m</span></div>` : ''}
  <div class="kv"><span>Quy hoạch tại điểm</span><span>${esc(zt || '—')}</span></div>
  <label class="mut small">Tham chiếu thửa / tên</label><input class="inp" id="fRef" placeholder="Số thửa, tờ bản đồ, tên chủ…">
  <label class="mut small">Trạng thái</label><select id="fSt"><option>Đã kiểm tra</option><option>Cần kiểm tra lại</option><option>Khác với bản đồ</option><option>Tranh chấp / vướng mắc</option></select>
  <label class="mut small">Ghi chú</label><textarea id="fNote" rows="3" placeholder="Hiện trạng, nhà/cây/đường, ranh…"></textarea>
  <div class="row"><label class="btn">📷 Chụp / chọn ảnh<input type="file" id="fPhoto" accept="image/*" capture="environment" style="display:none"></label><img id="fThumb" class="thumb hidden"></div>
  <div class="row" style="margin-top:8px"><button class="btn pri" id="fSave">Lưu điểm</button><button class="btn" id="fCancel">Hủy</button></div>`, () => {
    $('fPhoto').onchange = async e => { const f = e.target.files[0]; if (!f) return; photo = await shrink(f); const t = $('fThumb'); t.src = URL.createObjectURL(photo); t.classList.remove('hidden'); };
    $('fCancel').onclick = closeSheet;
    $('fSave').onclick = async () => {
      const p = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), t: Date.now(), lon, lat, acc, src, zone: zt, ref: $('fRef').value.trim(), status: $('fSt').value, note: $('fNote').value.trim(), photo };
      await dbPut(p); if (!idb) points.push(p); await loadPoints(); toast('Đã lưu điểm'); closeSheet();
    };
  });
}
$('bAdd').onclick = () => openAdd({});
function openPoints() {
  const rows = points.slice().reverse().map(p => `<div class="card" data-id="${p.id}"><div class="row" style="justify-content:space-between"><b>${esc(p.ref || 'Điểm ' + new Date(p.t).toLocaleTimeString('vi-VN'))}</b><span class="mut small">${new Date(p.t).toLocaleString('vi-VN')}</span></div>
  <div class="small">${esc(p.status)} · ${fmt(p.lat, 6)}, ${fmt(p.lon, 6)}${p.acc != null ? ' · ±' + p.acc.toFixed(0) + ' m' : ''}${p.zone ? '<br>' + esc(p.zone) : ''}${p.note ? '<br>' + esc(p.note) : ''}</div>
  <div class="row">${p.photo ? `<img class="thumb" src="${URL.createObjectURL(p.photo)}">` : ''}<button class="btn sm go">Đến</button><button class="btn sm dng del">Xóa</button></div></div>`).join('');
  openSheet(`<h3>Điểm đã ghi (${points.length})</h3>${rows || '<p class="mut">Chưa có điểm nào. Dùng “＋ Ghi điểm”.</p>'}
  <div class="row"><button class="btn pri" id="xZip" ${points.length ? '' : 'disabled'}>Xuất / chia sẻ (ZIP)</button><button class="btn" id="xGeo" ${points.length ? '' : 'disabled'}>Chỉ GeoJSON</button></div>
  <div class="mut small">Dữ liệu lưu trong máy (Safari). Hãy xuất sau mỗi buổi thực địa. GeoJSON mở được trong QGIS/QField.</div>`, () => {
    document.querySelectorAll('#sheetBody .card').forEach(c => {
      const p = points.find(x => x.id === c.dataset.id);
      c.querySelector('.go').onclick = () => { closeSheet(); setFollow(false); flyTo(p.lon, p.lat, 19); };
      c.querySelector('.del').onclick = async () => { if (confirm('Xóa điểm này?')) { await dbDel(p.id); if (!idb) points = points.filter(x => x !== p); await loadPoints(); openPoints(); } };
    });
    $('xZip').onclick = exportZip; $('xGeo').onclick = () => saveBlob(new Blob([geojson(false)], { type: 'application/geo+json' }), 'QM_ghi_nhan_' + stamp() + '.geojson');
  });
}
$('bPts').onclick = openPoints;
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
function geojson(withPhoto) {
  return JSON.stringify({
    type: 'FeatureCollection', name: 'QM_ghi_nhan', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } },
    features: points.map((p, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+p.lon.toFixed(8), +p.lat.toFixed(8)] }, properties: { id: p.id, thoi_diem: new Date(p.t).toISOString(), tham_chieu: p.ref, trang_thai: p.status, ghi_chu: p.note, quy_hoach: p.zone, sai_so_gps_m: p.acc, nguon_vi_tri: p.src, anh: p.photo ? 'photos/' + p.id + '.jpg' : '' } }))
  }, null, 1);
}
function saveBlob(blob, name) {
  const f = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { navigator.share({ files: [f], title: name }).catch(() => { }); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 4000);
}
const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function makeZip(files) { // lưu không nén
  const enc = new TextEncoder(), parts = [], cd = []; let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), data = f.data, crc = crc32(data), h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    parts.push(h.buffer, nm, data);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    cd.push(c.buffer, nm); off += 30 + nm.length + data.length;
  }
  const cds = cd.reduce((a, b) => a + b.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cds, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cd, e.buffer], { type: 'application/zip' });
}
async function exportZip() {
  const enc = new TextEncoder(), files = [{ name: 'ghi_nhan.geojson', data: enc.encode(geojson(true)) }];
  for (const p of points) if (p.photo) files.push({ name: 'photos/' + p.id + '.jpg', data: new Uint8Array(await p.photo.arrayBuffer()) });
  saveBlob(await makeZip(files), 'QM_thuc_dia_' + stamp() + '.zip');
}

/* ---------- khởi động ---------- */
async function init() {
  updBaseBtn(); applyOpacity(); resize();
  navigator.storage && navigator.storage.persist && navigator.storage.persist().catch(() => { });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  await dbOpen(); await loadPoints();
  requestRender(true);
  try { await loadData(); } catch (e) { $('loadTxt').textContent = 'Lỗi nạp dữ liệu: ' + e.message; console.error(e); return; }
  $('loading').classList.add('done'); setTimeout(() => $('loading').remove(), 400);
  requestRender(true); drawVec();
  window.__qm = { view, cfg, get D() { return D; }, get C() { return C; }, hitsCad, cadInfo, identifyAt, hitsAt, flyTo, gps, onPos };
}
init();
