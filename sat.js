'use strict';
/* QM LAND v21 – ảnh vệ tinh bổ sung (Wayback/Mapbox/MapTiler) + ẩn đường phụ màu cam */
const SAT_VER = 'v21';
const WB_CFG = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';
let wbList = null;

/* ---------- lọc đường kẻ địa chính: ẩn đường phụ, tùy chọn chỉ thửa có số ---------- */
if (cfg.cadLines === undefined) cfg.cadLines = false;     // đường phụ màu cam: mặc định ẩn
if (cfg.cadOnlyNum === undefined) cfg.cadOnlyNum = false; // chỉ hiện ranh thửa có số thửa
const satBaseQuery = query;
query = function (ds, x0, y0, x1, y1) {
  const r = satBaseQuery(ds, x0, y0, x1, y1);
  if (ds && ds === C) {
    if (!cfg.cadLines) r.Ln = [];
    if (cfg.cadOnlyNum) r.P = r.P.filter(f => { const p = C.props[f]; return p && p['Số thửa']; });
  }
  return r;
};

/* ---------- khai báo các nền ảnh bổ sung ---------- */
function applySat() {
  delete BASES.wayback; delete BASES.mapbox; delete BASES.maptiler;
  if (cfg.wbUrl && /\{z\}/.test(cfg.wbUrl))
    BASES.wayback = { name: 'Esri Wayback ' + (cfg.wbDate || ''), short: '🛰 ' + (cfg.wbDate ? cfg.wbDate.slice(0, 7) : 'Wayback'), max: 19, url: cfg.wbUrl, attr: 'Esri World Imagery Wayback ' + (cfg.wbDate || ''), sat: true, probe: true };
  if (cfg.mbKey)
    BASES.mapbox = { name: 'Mapbox Satellite', short: '🛰 Mapbox', max: 20, url: 'https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/256/{z}/{x}/{y}@2x?access_token=' + encodeURIComponent(cfg.mbKey), attr: '© Mapbox © Maxar', sat: true };
  if (cfg.mtKey)
    BASES.maptiler = { name: 'MapTiler Satellite', short: '🛰 MapTiler', max: 20, url: 'https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=' + encodeURIComponent(cfg.mtKey), attr: '© MapTiler © OpenStreetMap contributors', sat: true };
}
applySat();
{ const saved = store.get('cfg', {}).base; if (saved && BASES[saved]) cfg.base = saved; }
updBaseBtn();

function nativeMax(base) {
  let m = base.max; const pin = base !== LABELS && cfg.nmax > 0;
  if (pin) return Math.min(m, cfg.nmax);
  if (base === BASES.esri && zinfo.nocors) m = Math.min(m, 18);
  const s = tstat[base.url + '@' + regionKey()];
  if (s) while (m > 10) { const a = s[m]; if (a && a.fail >= 6 && a.ok <= a.fail * 0.1) m--; else break; }
  return m;
}
function drawScale() {
  if (!W) return;
  const lat = unY(view.cy), mpp = mPerPx(lat), steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  let best = steps[0]; for (const v of steps) if (v / mpp <= 110) best = v;
  $('scaleBar').style.width = (best / mpp) + 'px';
  $('scaleTxt').textContent = best >= 1000 ? (best / 1000) + ' km' : best + ' m';
  const nv = typeof NAP_VER !== 'undefined' ? NAP_VER : '?';
  $('zoomTxt').textContent = SAT_VER + ' · nạp ' + nv + ' · z' + view.z.toFixed(1) + ' · ảnh gốc z' + zinfo.nat + ' · ' + BASES[cfg.base].attr.split(',')[0];
}

/* ---------- danh sách bản ảnh Wayback ---------- */
async function wbLoad() {
  if (wbList) return wbList;
  const r = await fetch(WB_CFG);
  if (!r.ok) throw new Error('Không tải được danh sách Wayback (mã ' + r.status + ')');
  const j = await r.json();
  wbList = Object.entries(j).map(([k, v]) => {
    const m = /(\d{4}-\d{2}-\d{2})/.exec(v.itemTitle || '');
    return { n: +k, date: m ? m[1] : '', url: String(v.itemURL).replace('{level}', '{z}').replace('{row}', '{y}').replace('{col}', '{x}') };
  }).filter(x => x.date).sort((a, b) => b.date.localeCompare(a.date));
  return wbList;
}
function probeImg(url) {
  return new Promise(res => {
    const im = new Image(); let done = false, tm = 0;
    const fin = r => { if (!done) { done = true; clearTimeout(tm); res(r); } };
    tm = setTimeout(() => fin({ s: 'err' }), 12000);
    im.crossOrigin = 'anonymous';
    im.onerror = () => fin({ s: 'err' });
    im.onload = () => {
      try {
        const big = document.createElement('canvas'); big.width = big.height = 256;
        const g = big.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 256, 256);
        const d = g.getImageData(0, 0, 256, 256).data, lum = i => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
        let sum = 0, sq = 0, gray = 0, grad = 0, n = 0;
        for (let y = 0; y < 255; y++) for (let x = 0; x < 255; x++) {
          const i = (y * 256 + x) * 4, a = lum(i);
          grad += Math.abs(a - lum(i + 4)) + Math.abs(a - lum(i + 1024));
          sum += a; sq += a * a; n++;
          if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) <= 6) gray++;
        }
        const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
        const bad = sd < 3 || (gray / n > 0.97 && sd < 14 && mean > 150 && mean < 240);
        let h = '';
        for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) h += Math.floor(lum(((by * 32 + 16) * 256 + bx * 32 + 16) * 4) / 32).toString(8);
        fin({ s: bad ? 'bad' : 'ok', sharp: grad / n / 2, h });
      } catch (e) { fin({ s: 'unk' }); }
    };
    im.src = url;
  });
}
async function wbScan(progress) {
  const list = (await wbLoad()).slice(0, 60), res = [];
  let idx = 0, done = 0, unk = 0, err = 0;
  const at = z => { const n = 1 << z; return [Math.floor(view.cx * n), Math.floor(view.cy * n)]; };
  const worker = async () => {
    while (idx < list.length) {
      const rel = list[idx++]; let found = null;
      for (const z of [19, 18]) {
        const [x, y] = at(z), r = await probeImg(tileUrl(rel.url, z, x, y));
        if (r.s === 'ok') { found = { rel, z, sharp: r.sharp, h: r.h }; break; }
        if (r.s === 'unk') { unk++; break; }
        if (r.s === 'err') err++;
      }
      if (found) res.push(found);
      progress(++done, list.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker()]);
  return { res, unk, err, list };
}
function useWb(rel) {
  cfg.wbUrl = rel.url; cfg.wbDate = rel.date; applySat(); cfg.base = 'wayback'; cfg.nmax = 0;
  saveCfg(); updBaseBtn(); requestRender(true); scheduleVec(10); toast('Đang dùng ảnh Esri ngày ' + rel.date);
}

/* ---------- giao diện trong bảng Lớp bản đồ ---------- */
const satOpenLayers = openLayers;
openLayers = function () {
  satOpenLayers();
  const h = $('sheetBody').querySelector('h3'); if (!h) return;
  const opts = Object.entries(BASES).map(([k, b]) => `<option value="${k}">${esc(b.name)}</option>`).join('');
  h.insertAdjacentHTML('afterend', `<h4>Đường kẻ địa chính trên bản đồ</h4>
  <label class="opt"><input type="checkbox" id="sNum"><span>Chỉ hiện ranh các thửa đã có số thửa</span></label>
  <label class="opt"><input type="checkbox" id="sLn"><span>Hiện đường phụ màu cam (lưới, dấu +, đường chưa khép kín)</span></label>
  <h4>Ảnh vệ tinh sắc nét hơn</h4>
  <label class="mut small">Nền ảnh đang dùng</label><select id="sSel" class="inp">${opts}</select>
  <button class="btn pri" id="sScan">🔎 Tìm bản ảnh nét nhất tại màn hình này (Esri Wayback)</button>
  <div class="mut small">Quét khoảng 60 bản ảnh theo ngày, tại đúng khu vực đang xem (tốn vài MB dữ liệu). Nên phóng to vào khu cần xem trước khi quét.</div>
  <div id="sOut" class="small"></div>
  <div class="mut small" style="margin-top:10px">Nguồn khác (cần khóa của bạn; khóa chỉ lưu trong điện thoại, không đưa lên GitHub):</div>
  <input id="sMb" class="inp" placeholder="Khóa Mapbox (pk.…)" value="${esc(cfg.mbKey || '')}">
  <input id="sMt" class="inp" placeholder="Khóa MapTiler" value="${esc(cfg.mtKey || '')}">
  <div class="row"><button class="btn sm" id="sKeys">Lưu khóa</button><button class="btn sm" id="sEsri">Về Esri mặc định</button></div>
  <div class="mut small">Ảnh có thể cũ hoặc khác ngày chụp. Hãy kiểm tra điều khoản của từng nhà cung cấp trước khi dùng cho mục đích thương mại.</div>`);
  const redraw = () => { saveCfg(); requestRender(true); scheduleVec(10); };
  $('sLn').checked = !!cfg.cadLines;
  $('sLn').onchange = e => { cfg.cadLines = e.target.checked; redraw(); };
  $('sNum').checked = !!cfg.cadOnlyNum;
  $('sNum').onchange = e => { cfg.cadOnlyNum = e.target.checked; redraw(); };
  $('sSel').value = cfg.base;
  $('sSel').onchange = e => { cfg.base = e.target.value; saveCfg(); updBaseBtn(); requestRender(true); scheduleVec(10); };
  $('sKeys').onclick = () => {
    cfg.mbKey = $('sMb').value.trim(); cfg.mtKey = $('sMt').value.trim(); applySat(); saveCfg();
    if (!BASES[cfg.base]) cfg.base = 'esri';
    updBaseBtn(); requestRender(true); toast('Đã lưu khóa'); openLayers();
  };
  $('sEsri').onclick = () => { cfg.base = 'esri'; cfg.nmax = 0; saveCfg(); updBaseBtn(); requestRender(true); scheduleVec(10); openLayers(); };
  $('sScan').onclick = async () => {
    const out = $('sOut'); $('sScan').disabled = true; out.textContent = 'Đang tải danh sách bản ảnh…';
    try {
      const { res, unk, err, list } = await wbScan((d, n) => { out.textContent = `Đang kiểm tra ${d}/${n} bản ảnh…`; });
      res.sort((a, b) => b.z - a.z || b.sharp - a.sharp || b.rel.date.localeCompare(a.rel.date));
      const seen = new Set(), uniq = res.filter(r => { const k = r.z + r.h; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);
      if (uniq.length) {
        out.innerHTML = '<div class="mut small">Xếp theo mức ảnh gốc cao nhất, rồi độ nét (số càng lớn càng nét). Bấm “Dùng” rồi quay lại bản đồ so sánh.</div>'
          + uniq.map((r, i) => `<div class="card"><b>${r.rel.date}</b> · ảnh gốc tới z${r.z} · độ nét ${r.sharp.toFixed(1)}<div><button class="btn sm pri sUse" data-i="${i}">Dùng bản này</button></div></div>`).join('');
        out.querySelectorAll('.sUse').forEach(b => b.onclick = () => { useWb(uniq[+b.dataset.i].rel); $('sSel').innerHTML = Object.entries(BASES).map(([k, x]) => `<option value="${k}">${esc(x.name)}</option>`).join(''); $('sSel').value = cfg.base; });
      } else {
        const manual = list.slice(0, 12);
        out.innerHTML = `<div class="card"><b>Không kiểm tra tự động được</b><div class="mut small">${unk ? 'Máy chủ không cho đọc ảnh để kiểm tra.' : 'Không tải được ảnh (mất mạng hoặc khu vực chưa có dữ liệu).'} Bạn có thể chọn thủ công các bản mới nhất bên dưới và xem thử trên bản đồ.</div></div>`
          + manual.map((r, i) => `<div class="card"><b>${r.date}</b><div><button class="btn sm sUse" data-i="${i}">Thử bản này</button></div></div>`).join('');
        out.querySelectorAll('.sUse').forEach(b => b.onclick = () => useWb(manual[+b.dataset.i]));
      }
    } catch (e) { out.textContent = '❌ ' + e.message; }
    $('sScan').disabled = false;
  };
};
$('bLayers').onclick = openLayers;
requestRender(true); scheduleVec(10);
