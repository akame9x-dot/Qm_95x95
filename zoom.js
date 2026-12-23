'use strict';
/* QM LAND v19 – ảnh nền, nhãn thửa ẩn/hiện, tự ẩn chữ quy hoạch khi zoom sâu */
const QM_VER = 'v19';
if (cfg.nmax === undefined) cfg.nmax = 0;            // 0 = tự động
if (!cfg.lblMode) cfg.lblMode = 'off';               // off | num | full
BASES.esri.probe = true;
const tstat = {}, zinfo = { nat: 0, nocors: false };

/* ================= ẢNH NỀN ================= */
function regionKey() { return Math.floor(view.cx * 2048) + ',' + Math.floor(view.cy * 2048); }
function noteTile(t, ok) {
  const k = t.tpl + '@' + t.rg, s = tstat[k] || (tstat[k] = {}), a = s[t.z] || (s[t.z] = { ok: 0, fail: 0 });
  if (ok) a.ok++; else a.fail++;
}
function nativeMax(base) {
  let m = base.max; const pin = base !== LABELS && cfg.nmax > 0;
  if (pin) return Math.min(m, cfg.nmax);
  if (base.probe && zinfo.nocors) m = Math.min(m, 18);
  const s = tstat[base.url + '@' + regionKey()];
  if (s) while (m > 10) { const a = s[m]; if (a && a.fail >= 6 && a.ok <= a.fail * 0.1) m--; else break; }
  return m;
}
function isPlaceholder(im) {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 16;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data; let n = 0, sum = 0, sq = 0, gray = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2], m = (r + gg + b) / 3;
      sum += m; sq += m * m; n++; if (Math.max(r, gg, b) - Math.min(r, gg, b) <= 6) gray++;
    }
    const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
    return gray / n > 0.97 && sd < 14 && mean > 150 && mean < 240;
  } catch (e) { return null; }
}
function tileLoad(t, u) {
  t.tries++; t.fail = false;
  const im = new Image(); t.img = im;
  const cors = t.probe && t.tries === 1 && !t.nocors;
  if (cors) im.crossOrigin = 'anonymous';
  im.onload = () => {
    const bad = cors ? isPlaceholder(im) : null;
    if (cors && bad === null) zinfo.nocors = true;
    if (bad) t.bad = true; else t.ok = true;
    if (!t.counted) { t.counted = true; noteTile(t, !bad); }
    requestRender();
  };
  im.onerror = () => {
    if (cors) { t.nocors = true; zinfo.nocors = true; t.tries--; tileLoad(t, u); return; }
    const wait = t.tries < 2 ? 3000 : 30000;
    t.fail = true; t.retryAt = Date.now() + wait;
    if (!t.counted) { t.counted = true; noteTile(t, false); }
    setTimeout(requestRender, wait + 50);
  };
  im.decoding = 'async'; im.src = u;
}
function getTile(tpl, z, x, y, load = true) {
  const n = 1 << z; if (y < 0 || y >= n) return null; x = ((x % n) + n) % n;
  const u = tileUrl(tpl, z, x, y); let t = tileCache.get(u);
  if (t) {
    t.used = frameNo;
    if (t.fail && load && t.tries < 3 && Date.now() > t.retryAt) tileLoad(t, u);
    return t;
  }
  if (!load) return null;
  t = { ok: false, bad: false, fail: false, used: frameNo, z, tpl, tries: 0, retryAt: 0, img: null,
    probe: Object.values(BASES).some(b => b.url === tpl && b.probe), rg: Math.floor(x / n * 2048) + ',' + Math.floor(y / n * 2048) };
  tileLoad(t, u); tileCache.set(u, t);
  if (tileCache.size > 900) {
    const arr = [...tileCache.entries()].sort((a, b) => a[1].used - b[1].used).slice(0, 250);
    for (const [k] of arr) tileCache.delete(k);
  }
  return t;
}
function drawTiles(g, base, alpha) {
  const z = view.z, s = S(), nm = nativeMax(base);
  const tz = Math.max(0, Math.min(nm, Math.round(z + 0.3)));
  const k = s / (TS * Math.pow(2, tz)), n = 1 << tz;
  const [x0, y0] = toNorm(0, 0), [x1, y1] = toNorm(W, H);
  const ix0 = Math.floor(x0 * n), ix1 = Math.floor(x1 * n), iy0 = Math.floor(y0 * n), iy1 = Math.floor(y1 * n);
  if ((ix1 - ix0 + 1) * (iy1 - iy0 + 1) > 600) return;
  if (base !== LABELS) zinfo.nat = tz;
  g.globalAlpha = alpha; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  for (let ty = iy0; ty <= iy1; ty++) for (let tx = ix0; tx <= ix1; tx++) {
    const sx = (tx / n - view.cx) * s + W / 2, sy = (ty / n - view.cy) * s + H / 2, sz = TS * k;
    const t = getTile(base.url, tz, tx, ty);
    if (t && t.ok) { g.drawImage(t.img, sx, sy, sz + 0.5, sz + 0.5); continue; }
    for (let d = 1; d <= 8 && tz - d >= 0; d++) {
      const pz = tz - d, f = 1 << d, p = getTile(base.url, pz, Math.floor(tx / f), Math.floor(ty / f), d <= 3);
      if (p && p.ok) {
        const sub = TS / f, ox = (((tx % f) + f) % f) * sub, oy = (((ty % f) + f) % f) * sub;
        g.drawImage(p.img, ox, oy, sub, sub, sx, sy, sz + 0.5, sz + 0.5); break;
      }
    }
  }
  g.globalAlpha = 1;
}
function drawScale() {
  if (!W) return;
  const lat = unY(view.cy), mpp = mPerPx(lat), steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  let best = steps[0]; for (const v of steps) if (v / mpp <= 110) best = v;
  $('scaleBar').style.width = (best / mpp) + 'px';
  $('scaleTxt').textContent = best >= 1000 ? (best / 1000) + ' km' : best + ' m';
  const nv = typeof NAP_VER !== 'undefined' ? NAP_VER : '?';
  $('zoomTxt').textContent = QM_VER + ' · nạp ' + nv + ' · z' + view.z.toFixed(1) + ' · ảnh gốc z' + zinfo.nat + ' · ' + BASES[cfg.base].attr.split(',')[0];
}

/* ================= CHỮ NHÃN QUY HOẠCH: TỰ ẨN KHI ZOOM SÂU ================= */
const baseDrawPlan = drawPlan;
drawPlan = function () {
  const keep = cfg.glyphs;
  if (cfg.glyphAuto !== false && view.z >= 17) cfg.glyphs = false;
  try { baseDrawPlan(); } finally { cfg.glyphs = keep; }
};

/* ================= NHÃN THỬA: ẨN, BẤM MỚI HIỆN ================= */
const LBL_FONT = '700 14px -apple-system,sans-serif';
function clip(t, n) { t = String(t); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
function textLines(g, lines, X, Y) {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.font = LBL_FONT;
  const lh = 18, y0 = Y - (lines.length - 1) * lh / 2;
  lines.forEach((t, i) => {
    g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.88)'; g.strokeText(t, X, y0 + i * lh);
    g.fillStyle = '#fff'; g.fillText(t, X, y0 + i * lh);
  });
}
const baseDrawCad = drawCad;
drawCad = function () {
  const keep = cfg.cadLabels; cfg.cadLabels = cfg.lblMode === 'full';
  try { baseDrawCad(); } finally { cfg.cadLabels = keep; }
  if (cfg.lblMode !== 'num' || !C || !cfg.cadShow || view.z < 17) return;
  const g = gC, s = S(), [ox, oy] = offN('cad'), [nx0, ny0] = toNorm(-20, -20), [nx1, ny1] = toNorm(W + 20, H + 20);
  const { P } = query(C, nx0 - ox, ny0 - oy, nx1 - ox, ny1 - oy), L = C.poly;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.font = '600 13px -apple-system,sans-serif';
  const sat = BASES[cfg.base].sat; let cnt = 0;
  for (const f of P) {
    const t = C.props[f] && C.props[f]['Số thửa']; if (!t || cnt > 1500) continue;
    const w = (L.bb[4 * f + 2] - L.bb[4 * f]) * s, h = (L.bb[4 * f + 3] - L.bb[4 * f + 1]) * s; if (Math.max(w, h) < 24) continue;
    const X = ((L.bb[4 * f] + L.bb[4 * f + 2]) / 2 + ox - view.cx) * s + W / 2, Y = ((L.bb[4 * f + 1] + L.bb[4 * f + 3]) / 2 + oy - view.cy) * s + H / 2;
    g.lineWidth = 3; g.strokeStyle = sat ? 'rgba(0,0,0,.85)' : 'rgba(255,255,255,.9)'; g.strokeText(t, X, Y);
    g.fillStyle = sat ? '#fff' : '#000'; g.fillText(t, X, Y); cnt++;
  }
};
const baseDrawTop = drawTop;
drawTop = function () {
  baseDrawTop();
  if (!selected || selected.layer !== 'cad' || !C) return;
  const f = selected.f, L = C.poly, p = C.props[f] || {}, [ox, oy] = offN('cad'), s = S();
  const lines = [];
  if (p['Số thửa']) lines.push('Thửa ' + p['Số thửa'] + (p['Số tờ'] ? ' · Tờ ' + p['Số tờ'] : ''));
  if (p['Chủ sử dụng']) lines.push(clip(p['Chủ sử dụng'], 30));
  const l3 = [p['Loại đất'], fmtArea(L.area[f])].filter(Boolean).join(' · '); if (l3) lines.push(l3);
  if (!lines.length) return;
  const X = ((L.bb[4 * f] + L.bb[4 * f + 2]) / 2 + ox - view.cx) * s + W / 2, Y = ((L.bb[4 * f + 1] + L.bb[4 * f + 3]) / 2 + oy - view.cy) * s + H / 2;
  if (X < -100 || Y < -50 || X > W + 100 || Y > H + 50) return;
  textLines(gT, lines, X, Y);
};
cadCard = function (c, main) {
  const p = c.props || {}, used = new Set(), rows = [];
  for (const k of ['Số tờ', 'Số thửa', 'Chủ sử dụng', 'Địa chỉ', 'Loại đất', 'Mục đích', 'Diện tích']) if (p[k]) { rows.push([k, p[k]]); used.add(k); }
  for (const k in p) if (!used.has(k) && k !== 'Tệp' && k !== 'Khu vực') rows.push([CAD_KEYS[k.toLowerCase()] || k, p[k]]);
  rows.push(['Diện tích hình học', fmtArea(c.area)]);
  const skip = [p['Số thửa'], p['Loại đất'], p['Chủ sử dụng'], p['Địa chỉ']].filter(Boolean);
  const notes = [...new Set(c.labels || [])].filter(t => !/^\d+[.,]\d+$/.test(t) && !/^\d{1,2}$/.test(t) && !skip.some(v => v === t || String(p['Chủ sử dụng'] || '').includes(t)));
  if (notes.length) rows.push(['Ghi chú trên bản vẽ', notes.join(' · ')]);
  if (p['Khu vực']) rows.push(['Khu vực', p['Khu vực']]);
  if (p['Tệp']) rows.push(['Tệp', p['Tệp']]);
  const title = p['Số thửa'] ? 'Tờ ' + (p['Số tờ'] || '?') + ' · Thửa ' + p['Số thửa'] : (c.title || 'Thửa đất');
  return `<div class="card ${main ? 'main' : ''}"><div class="row"><span class="sw" style="background:#00e5ff"></span><b>${esc(title)}</b></div>`
    + rows.map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('') + '</div>';
};

/* ================= NỀN ẢNH TÙY CHỌN ================= */
function applyCustom() {
  const u = (cfg.customUrl || '').trim();
  if (/\{z\}/.test(u) && /\{x\}/.test(u) && /\{y\}/.test(u))
    BASES.custom = { name: 'Ảnh nền tùy chọn', short: '🛰 Tùy chọn', max: cfg.customMax || 19, url: u, attr: 'Nguồn tùy chọn', sat: true };
  else { delete BASES.custom; if (cfg.base === 'custom') cfg.base = 'esri'; }
}
applyCustom();

/* ================= BẢNG LỚP BẢN ĐỒ ================= */
const zoomOpenLayers = openLayers;
openLayers = function () {
  zoomOpenLayers();
  const rm = $('lcl'); if (rm && rm.closest('label')) rm.closest('label').remove();
  const h = $('sheetBody').querySelector('h3'); if (!h) return;
  h.insertAdjacentHTML('afterend', `<h4>Nhãn thửa trên bản đồ</h4>
  <select id="zLbl" class="inp">
    <option value="off">Ẩn (bấm vào thửa mới hiện thông tin)</option>
    <option value="num">Chỉ số thửa</option>
    <option value="full">Đầy đủ (dễ rối khi zoom xa)</option></select>
  <label class="opt"><input type="checkbox" id="zGly"><span>Tự ẩn chữ nhãn quy hoạch (ODT, SKC…) khi zoom ≥ 17</span></label>
  <h4>Độ nét khi phóng to</h4>
  <div class="mut small">Ảnh vệ tinh hết dữ liệu ở mức zoom sâu sẽ được phóng lớn từ ảnh mức thấp hơn (mờ hơn nhưng không biến mất). Nếu vẫn thấy ô xám, chọn mức thấp hơn.</div>
  <select id="zNm" class="inp"><option value="0">Tự động (khuyên dùng)</option>${[15, 16, 17, 18, 19].map(v => `<option value="${v}">Ảnh gốc tối đa z${v}</option>`).join('')}</select>
  <div class="mut small">Ảnh nền tùy chọn: địa chỉ ô ảnh có {z} {x} {y} (cần nguồn ảnh hợp lệ của bạn)</div>
  <input id="zUrl" class="inp" placeholder="https://.../{z}/{x}/{y}.jpg" value="${esc(cfg.customUrl || '')}">
  <div class="row"><input id="zMax" class="inp" style="width:90px;margin:0" inputmode="numeric" value="${cfg.customMax || 19}"><span class="mut small">zoom gốc tối đa</span>
  <button class="btn sm" id="zSave">Dùng nền này</button></div>`);
  $('zLbl').value = cfg.lblMode;
  $('zLbl').onchange = e => { cfg.lblMode = e.target.value; saveCfg(); requestRender(true); scheduleVec(10); };
  $('zGly').checked = cfg.glyphAuto !== false;
  $('zGly').onchange = e => { cfg.glyphAuto = e.target.checked; saveCfg(); requestRender(true); scheduleVec(10); };
  $('zNm').value = String(cfg.nmax);
  $('zNm').onchange = e => { cfg.nmax = +e.target.value; saveCfg(); requestRender(true); };
  $('zSave').onclick = () => {
    cfg.customUrl = $('zUrl').value.trim(); cfg.customMax = +$('zMax').value || 19; applyCustom();
    if (BASES.custom) cfg.base = 'custom';
    saveCfg(); updBaseBtn(); requestRender(true); scheduleVec(10);
    toast(BASES.custom ? 'Đã dùng ảnh nền tùy chọn' : 'Địa chỉ chưa đúng mẫu {z}/{x}/{y}'); openLayers();
  };
};
$('bLayers').onclick = openLayers;
requestRender(true); scheduleVec(10);
