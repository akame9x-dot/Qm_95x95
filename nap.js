'use strict';
/* QM LAND v19 – nạp địa chính từ ZIP: DGN V7/V8, SHP, DXF, GeoJSON, CSV thuộc tính */
const NAP_VER = 'v19';

/* ---------- lưu trữ trong máy ---------- */
const napDB = () => new Promise((ok, no) => {
  const q = indexedDB.open('qm_nap', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('f', { keyPath: 'id' });
  q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
});
async function napTx(mode, fn) {
  const d = await napDB();
  return new Promise((ok, no) => {
    const t = d.transaction('f', mode), r = fn(t.objectStore('f'));
    t.oncomplete = () => { d.close(); ok(r && r.result); };
    t.onerror = t.onabort = () => { d.close(); no(t.error); };
  });
}

/* ---------- giải nén (deflate) và ZIP ---------- */
function inflateRaw(src, size) {
  let out = new Uint8Array(size || 1 << 16);
  let pos = 0, buf = 0, cnt = 0, o = 0, last = 0;
  const bad = () => new Error('File ZIP/DGN bị hỏng');
  const need = n => { if (o + n > out.length) { const t = new Uint8Array(Math.max(out.length * 2, o + n)); t.set(out); out = t; } };
  const bits = n => {
    while (cnt < n) { if (pos >= src.length) throw bad(); buf |= src[pos++] << cnt; cnt += 8; }
    const v = buf & ((1 << n) - 1); buf >>>= n; cnt -= n; return v;
  };
  const build = lens => {
    const count = new Uint16Array(16), offs = new Uint16Array(16), sym = new Uint16Array(lens.length);
    for (let i = 0; i < lens.length; i++) count[lens[i]]++;
    count[0] = 0;
    for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
    for (let s = 0; s < lens.length; s++) if (lens[s]) sym[offs[lens[s]]++] = s;
    return { count, sym };
  };
  const decode = h => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1); const c = h.count[len];
      if (code - first < c) return h.sym[index + code - first];
      index += c; first = (first + c) << 1; code <<= 1;
    }
    throw bad();
  };
  const LB = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  const LX = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const DB = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  const DX = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  const ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
  while (!last) {
    last = bits(1); const type = bits(2);
    if (type === 0) {
      buf = 0; cnt = 0;
      const len = src[pos] | (src[pos + 1] << 8); pos += 4;
      need(len); out.set(src.subarray(pos, pos + len), o); pos += len; o += len; continue;
    }
    if (type === 3) throw bad();
    let ll, dl;
    if (type === 1) {
      ll = new Uint8Array(288).fill(8); ll.fill(9, 144, 256); ll.fill(7, 256, 280);
      dl = new Uint8Array(30).fill(5);
    } else {
      const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, cl = new Uint8Array(19);
      for (let i = 0; i < nc; i++) cl[ORDER[i]] = bits(3);
      const ch = build(cl), all = [];
      while (all.length < nl + nd) {
        const s = decode(ch);
        if (s < 16) { all.push(s); continue; }
        const v = s === 16 ? all[all.length - 1] : 0;
        let r = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
        while (r--) all.push(v);
      }
      ll = all.slice(0, nl); dl = all.slice(nl);
    }
    const lit = build(ll), dist = build(dl);
    for (;;) {
      let s = decode(lit);
      if (s === 256) break;
      if (s < 256) { need(1); out[o++] = s; continue; }
      s -= 257; let len = LB[s] + bits(LX[s]);
      const d = decode(dist), back = DB[d] + bits(DX[d]);
      need(len); for (; len--; o++) out[o] = out[o - back];
    }
  }
  if (size && o !== size) throw bad();
  return size ? out : out.slice(0, o);
}
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), out = new Map();
  let e = buf.byteLength - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Không phải file ZIP (RAR/7z chưa hỗ trợ)');
  let p = dv.getUint32(e + 16, true);
  for (let i = 0, n = dv.getUint16(e + 10, true); i < n; i++) {
    const flag = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true), full = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)).normalize('NFC');
    p += 46 + nl + xl + cl;
    if (name.endsWith('/') || name.startsWith('__MACOSX')) continue;
    if (flag & 1) throw new Error('ZIP có mật khẩu – hãy nén lại không đặt mật khẩu');
    const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    let data = u8.slice(start, start + size);
    if (method === 8) data = inflateRaw(data, full);
    else if (method !== 0) throw new Error('Kiểu nén không hỗ trợ: ' + name);
    if (/\.zip$/i.test(name)) for (const [k, v] of await unzip(data.buffer)) out.set(name + '/' + k, v);
    else out.set(name, data);
  }
  return out;
}

/* ---------- mã hóa chữ (tự nhận UTF-8 / TCVN3 / Windows-1258) ---------- */
const TC_FROM = 'µ¸¶·¹¨»¾¼½Æ©ÇÊÈÉË®ÌÐÎÏÑªÒÕÓÔÖ×ÝØÜÞßãáâä«åèæçé¬êíëìîïóñòô\u00adõøö÷ùúýûüþ¡¢§£¤¥¦';
const TC_TO   = 'àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵĂÂĐÊÔƠƯ';
const tcvn = s => Array.from(s, c => { const i = TC_FROM.indexOf(c); return i < 0 ? c : TC_TO[i]; }).join('');
const VN_LOW = 'àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ';
const VN_SET = new Set((VN_LOW + VN_LOW.toUpperCase()).split(''));
const vscore = s => { let n = 0; for (const c of s) { if (VN_SET.has(c)) n++; else if (c < ' ' || (c > '~' && c !== '\u00a0')) n -= 3; } return n; };
function decodeText(u8, o) {
  let hi = false;
  for (let i = 0; i < u8.length; i++) if (u8[i] > 127) { hi = true; break; }
  if (!hi) return new TextDecoder().decode(u8);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch (e) { }
  const l1 = new TextDecoder('windows-1252').decode(u8), w = new TextDecoder('windows-1258').decode(u8).normalize('NFC'), t = tcvn(l1);
  if (o.enc === 'tcvn') return t;
  if (o.enc === 'latin') return w;
  const a = vscore(t), b = vscore(w), c = vscore(l1);
  return a >= b && a >= c ? t : b >= c ? w : l1;
}
/* font chữ hoa của bản vẽ lưu dấu như chữ thường: "QUỳNH" -> "QUỲNH", "CáC" -> "CÁC" */
function fixCaps(s) {
  return s.replace(/[\p{L}\p{M}]+/gu, w => {
    const up = (w.match(/[A-Z]/g) || []).length;
    return up >= 2 && !/[a-z]/.test(w) ? w.toUpperCase() : w;
  });
}

/* ---------- VN-2000 -> WGS84 ---------- */
const WA = 6378137, WF = 1 / 298.257223563, E2 = WF * (2 - WF);
function tmInverse(x, y, lon0, k0, fe) {
  const ep = E2 / (1 - E2), mu = y / k0 / (WA * (1 - E2 / 4 - 3 * E2 ** 2 / 64 - 5 * E2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(p), c = Math.cos(p), C1 = ep * c * c, T = Math.tan(p) ** 2;
  const N = WA / Math.sqrt(1 - E2 * s * s), R = WA * (1 - E2) / (1 - E2 * s * s) ** 1.5, D = (x - fe) / (N * k0);
  const lat = p - (N * Math.tan(p) / R) * (D * D / 2 - (5 + 3 * T + 10 * C1 - 4 * C1 * C1 - 9 * ep) * D ** 4 / 24
    + (61 + 90 * T + 298 * C1 + 45 * T * T - 252 * ep - 3 * C1 * C1) * D ** 6 / 720);
  const lon = (D - (1 + 2 * T + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T - 3 * C1 * C1 + 8 * ep + 24 * T * T) * D ** 5 / 120) / c;
  return [lon0 + lon * 180 / PI, lat * 180 / PI];
}
function vnToWgs(lon, lat) {
  const r = PI / 180, sec = r / 3600, la = lat * r, lo = lon * r, N = WA / Math.sqrt(1 - E2 * Math.sin(la) ** 2);
  const X = N * Math.cos(la) * Math.cos(lo), Y = N * Math.cos(la) * Math.sin(lo), Z = N * (1 - E2) * Math.sin(la);
  const rx = -0.00928836 * sec, ry = 0.01975479 * sec, rz = -0.00427372 * sec, m = 1 + 0.252906278e-6;
  const x = -191.90441429 + m * (X - rz * Y + ry * Z);
  const y = -39.30318279 + m * (rz * X + Y - rx * Z);
  const z = -111.45032835 + m * (-ry * X + rx * Y + Z);
  const q = Math.hypot(x, y); let f = Math.atan2(z, q * (1 - E2));
  for (let i = 0; i < 5; i++) f = Math.atan2(z + E2 * WA / Math.sqrt(1 - E2 * Math.sin(f) ** 2) * Math.sin(f), q);
  return [Math.atan2(y, x) / r, f / r];
}
function makeConv(sample, prj, o) {
  const [x, y] = sample;
  const vn = !prj || /DATUM\["[^"]*(VN|Viet)/i.test(prj);
  if (Math.abs(x) <= 180 && Math.abs(y) <= 90) return { geo: true, f: (a, b) => prj && vn ? vnToWgs(a, b) : [a, b] };
  const swap = x > 1e6 && y < 1e6, E = swap ? y : x, N = swap ? x : y;
  if (E < 1e5 || E > 9e5 || N < 1e6 || N > 2.7e6) throw new Error('tọa độ không phải VN-2000 (có thể là tọa độ giả định)');
  const num = (re, d) => { const m = prj && re.exec(prj); return m ? +m[1] : d; };
  const lon0 = num(/Central_Meridian",\s*([\d.]+)/i, o.lon0), k0 = num(/Scale_Factor",\s*([\d.]+)/i, 0.9999), fe = num(/False_Easting",\s*([\d.]+)/i, 500000);
  return { geo: false, f: (a, b) => { const g = tmInverse(swap ? b : a, swap ? a : b, lon0, k0, fe); return vn ? vnToWgs(g[0], g[1]) : g; } };
}

/* ---------- hình học ---------- */
const ringArea = r => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[0][0]) * (r[i][1] - r[0][1]) - (r[i][0] - r[0][0]) * (r[j][1] - r[0][1]); return s / 2; };
function inRings(rings, x, y) {
  let c = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}
function inner(rings) {
  const ys = rings[0].map(p => p[1]), y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-9, xs = [];
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > y) !== (r[j][1] > y)) xs.push((r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]);
  xs.sort((a, b) => a - b); let best = rings[0][0], w = -1;
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > w) { w = xs[i + 1] - xs[i]; best = [(xs[i] + xs[i + 1]) / 2, y]; }
  return best;
}
function polygonize(paths, tol) {
  const ids = new Map(), pts = [], adj = [];
  const node = p => {
    const k = Math.round(p[0] / tol) + ',' + Math.round(p[1] / tol);
    if (!ids.has(k)) { ids.set(k, pts.length); pts.push(p); adj.push(new Set()); }
    return ids.get(k);
  };
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const a = node(path[i - 1]), b = node(path[i]);
    if (a !== b) { adj[a].add(b); adj[b].add(a); }
  }
  const dangling = [], stack = adj.map((s, i) => i).filter(i => adj[i].size === 1);
  while (stack.length) {
    const a = stack.pop(); if (adj[a].size !== 1) continue;
    const b = adj[a].values().next().value; dangling.push([pts[a], pts[b]]);
    adj[a].delete(b); adj[b].delete(a); if (adj[b].size === 1) stack.push(b);
  }
  const nb = adj.map((s, i) => [...s].sort((a, b) => Math.atan2(pts[a][1] - pts[i][1], pts[a][0] - pts[i][0]) - Math.atan2(pts[b][1] - pts[i][1], pts[b][0] - pts[i][0])));
  const pos = nb.map(l => new Map(l.map((v, i) => [v, i]))), seen = new Set(), faces = [];
  for (let s = 0; s < nb.length; s++) for (const t of nb[s]) {
    let u = s, v = t; const ring = [];
    while (!seen.has(u + '>' + v)) {
      seen.add(u + '>' + v); ring.push(pts[u]);
      const w = nb[v][(pos[v].get(u) - 1 + nb[v].length) % nb[v].length]; u = v; v = w;
    }
    if (ring.length > 2 && ringArea(ring) > tol * tol * 100) faces.push(ring);
  }
  return { faces, dangling };
}
/* chỉ mục lưới để tìm thửa chứa một điểm rất nhanh */
function cellIndex(polys) {
  let a = 1e300, b = 1e300, c = -1e300, e = -1e300;
  for (const q of polys) { a = Math.min(a, q.bb[0]); b = Math.min(b, q.bb[1]); c = Math.max(c, q.bb[2]); e = Math.max(e, q.bb[3]); }
  const N = 96, dx = (c - a) / N || 1, dy = (e - b) / N || 1, cells = new Map(), big = [];
  for (const q of polys) {
    const i0 = Math.floor((q.bb[0] - a) / dx), i1 = Math.min(N - 1, Math.floor((q.bb[2] - a) / dx));
    const j0 = Math.floor((q.bb[1] - b) / dy), j1 = Math.min(N - 1, Math.floor((q.bb[3] - b) / dy));
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 300) { big.push(q); continue; }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * N + i; let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(q); }
  }
  return (x, y) => {
    if (x < a || x > c || y < b || y > e) return big;
    const i = Math.min(N - 1, Math.floor((x - a) / dx)), j = Math.min(N - 1, Math.floor((y - b) / dy));
    const l = cells.get(j * N + i); return l ? l.concat(big) : big;
  };
}

/* ---------- đọc định dạng ---------- */
const FIELD = { shbando: 'Số tờ', soto: 'Số tờ', sohieutobando: 'Số tờ', tobando: 'Số tờ', shthua: 'Số thửa', sothua: 'Số thửa', sohieuthua: 'Số thửa',
  dientich: 'Diện tích', khloaidat: 'Loại đất', loaidat: 'Loại đất', mucdich: 'Mục đích', tenchu: 'Chủ sử dụng', chusd: 'Chủ sử dụng', chusudung: 'Chủ sử dụng', diachi: 'Địa chỉ' };
function cleanProps(p) {
  const r = {};
  for (const [k, v] of Object.entries(p || {})) {
    if (v == null || String(v).trim() === '') continue;
    r[FIELD[norm(k).replace(/[^a-z0-9]/g, '')] || k] = String(v).trim();
  }
  return r;
}
function readDbf(u8, o) {
  if (!u8) return [];
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true), F = [], rows = [];
  for (let p = 32, off = 1; p < hl - 1 && u8[p] !== 13; p += 32) {
    F.push({ name: String.fromCharCode(...u8.subarray(p, p + 11)).split('\0')[0], off, len: u8[p + 16] }); off += u8[p + 16];
  }
  for (let i = 0; i < n; i++) {
    const s = hl + i * rl, row = {};
    for (const f of F) row[f.name] = decodeText(u8.subarray(s + f.off, s + f.off + f.len), o).replace(/\0/g, '').trim();
    rows.push(row);
  }
  return rows;
}
function readShp(u8, dbf, o) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), rows = readDbf(dbf, o), out = { polys: [], paths: [], texts: [] };
  for (let p = 100, i = 0; p + 12 <= u8.length; i++) {
    const len = dv.getInt32(p + 4) * 2, c = p + 8, type = dv.getInt32(c, true); p = c + len;
    const poly = [5, 15, 25].includes(type);
    if (!poly && ![3, 13, 23].includes(type)) continue;
    const np = dv.getInt32(c + 36, true), nv = dv.getInt32(c + 40, true), v0 = c + 44 + np * 4, rings = [];
    for (let k = 0; k < np; k++) {
      const a = dv.getInt32(c + 44 + k * 4, true), b = k + 1 < np ? dv.getInt32(c + 48 + k * 4, true) : nv, r = [];
      for (let v = a; v < b; v++) r.push([dv.getFloat64(v0 + v * 16, true), dv.getFloat64(v0 + v * 16 + 8, true)]);
      rings.push(r);
    }
    if (poly) out.polys.push({ rings, p: cleanProps(rows[i]) }); else out.paths.push(...rings);
  }
  return out;
}

/* ---------- đọc DGN V7 ---------- */
function readDgn(u8, o) {
  if (u8[0] === 0xD0 && u8[1] === 0xCF) return readDgn8(u8, o);
  if (u8.length < 1264 || (u8[1] & 0x7f) !== 9) throw new Error('không phải DGN V7');
  const u16 = p => u8[p] | (u8[p + 1] << 8);
  const i32 = p => u8[p + 2] | (u8[p + 3] << 8) | (u8[p] << 16) | (u8[p + 1] << 24);
  const vax = p => {
    const w = u16(p), e = (w >> 7) & 255; if (!e) return 0;
    const frac = (w & 127) * 2 ** 48 + u16(p + 2) * 2 ** 32 + u16(p + 4) * 2 ** 16 + u16(p + 6);
    return (w & 0x8000 ? -1 : 1) * (0.5 + frac / 2 ** 56) * 2 ** (e - 128);
  };
  const div = i32(1112) * i32(1116), k = div ? 1 / div : 1, is3d = (u8[1214] & 0x40) !== 0;
  const ox = vax(1240) * k, oy = vax(1248) * k, step = is3d ? 12 : 8;
  const pt = p => [i32(p) * k - ox, i32(p + 4) * k - oy];
  const out = { polys: [], paths: [], texts: [], layers: new Set(), skipped: {} };
  const want = o.layers.split(',').map(s => s.trim()).filter(Boolean);
  const skip = n => { out.skipped[n] = (out.skipped[n] || 0) + 1; };
  for (let p = 0; p + 4 <= u8.length && u16(p) !== 0xFFFF;) {
    const level = String(u8[p] & 63), type = u8[p + 1] & 127, del = u8[p + 1] & 128, end = p + 4 + u16(p + 2) * 2;
    if (end > u8.length) break;
    if (!del && [3, 4, 6, 11, 17].includes(type)) {
      out.layers.add(level);
      const line = !want.length || want.includes(level);
      if (type === 3) { if (line) out.paths.push([pt(p + 36), pt(p + 36 + step)]); }
      else if (type === 11) skip('đường cong');
      else if (type !== 17) {
        if (line) {
          const n = u16(p + 36), pts = [];
          for (let i = 0; i < n && p + 38 + i * step + 8 <= end; i++) pts.push(pt(p + 38 + i * step));
          if (pts.length > 1) out.paths.push(pts);
        }
      } else {
        const at = p + (is3d ? 62 : 50), nc = p + (is3d ? 74 : 58), n = u8[nc];
        const t = decodeText(u8.subarray(nc + 2, Math.min(end, nc + 2 + n)), o).replace(/\0/g, '').trim();
        if (t) {
          const w = i32(p + 38) * k * 6 / 1000 * n / 2, h = i32(p + 42) * k * 6 / 1000 / 2;
          const a = is3d ? 0 : i32(p + 46) / 360000 * PI / 180, xy = pt(at);
          out.texts.push([xy[0] + w * Math.cos(a) - h * Math.sin(a), xy[1] + w * Math.sin(a) + h * Math.cos(a), t]);
        }
      }
    } else if (!del && type === 16) skip('cung tròn');
    p = end;
  }
  return out;
}

/* ---------- đọc DGN V8 (OLE compound file) ---------- */
function cfbOpen(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const ss = 1 << dv.getUint16(0x1E, true), mss = 1 << dv.getUint16(0x20, true), cutoff = dv.getUint32(0x38, true);
  const sec = id => (id + 1) * ss, SP = 0xFFFFFFFA, fatIds = [];
  for (let i = 0; i < 109; i++) { const v = dv.getUint32(0x4C + i * 4, true); if (v < SP) fatIds.push(v); }
  for (let d = dv.getUint32(0x44, true), n = dv.getUint32(0x48, true); n-- > 0 && d < SP;) {
    const b = sec(d);
    for (let i = 0; i < ss / 4 - 1; i++) { const v = dv.getUint32(b + i * 4, true); if (v < SP) fatIds.push(v); }
    d = dv.getUint32(b + ss - 4, true);
  }
  const fat = [];
  for (const id of fatIds) { const b = sec(id); for (let i = 0; i < ss / 4; i++) fat.push(dv.getUint32(b + i * 4, true)); }
  const chain = (start, tbl) => { const r = []; for (let id = start, g = 0; id < SP && g < 4e6; g++) { r.push(id); id = tbl[id]; if (id === undefined) break; } return r; };
  const readBig = (start, size) => {
    const ids = chain(start, fat), out = new Uint8Array(ids.length * ss);
    ids.forEach((id, i) => out.set(u8.subarray(sec(id), sec(id) + ss), i * ss));
    return size == null ? out : out.subarray(0, size);
  };
  const dirB = readBig(dv.getUint32(0x30, true)), dd = new DataView(dirB.buffer, dirB.byteOffset, dirB.byteLength), ent = [];
  for (let i = 0; i * 128 + 128 <= dirB.length; i++) {
    const p = i * 128, nl = dd.getUint16(p + 64, true);
    ent.push({ name: new TextDecoder('utf-16le').decode(dirB.subarray(p, p + Math.max(0, nl - 2))), type: dirB[p + 66],
      left: dd.getUint32(p + 68, true), right: dd.getUint32(p + 72, true), child: dd.getUint32(p + 76, true),
      start: dd.getUint32(p + 116, true), size: dd.getUint32(p + 120, true) });
  }
  const mfStart = dv.getUint32(0x3C, true), mfB = mfStart < SP ? readBig(mfStart) : new Uint8Array(0), mf = [];
  const mfd = new DataView(mfB.buffer, mfB.byteOffset, mfB.byteLength);
  for (let i = 0; i + 4 <= mfB.length; i += 4) mf.push(mfd.getUint32(i, true));
  const mini = ent[0] ? readBig(ent[0].start, ent[0].size) : new Uint8Array(0);
  const read = e => {
    if (e.size >= cutoff) return readBig(e.start, e.size);
    const ids = chain(e.start, mf), out = new Uint8Array(ids.length * mss);
    ids.forEach((id, i) => out.set(mini.subarray(id * mss, id * mss + mss), i * mss));
    return out.subarray(0, e.size);
  };
  const paths = new Map();
  const walk = (i, pre, depth) => {
    if (i >= ent.length || depth > 200) return;
    const e = ent[i]; walk(e.left, pre, depth + 1);
    const full = pre + e.name; paths.set(full, e);
    if (e.type === 1) walk(e.child, full + '/', depth + 1);
    walk(e.right, pre, depth + 1);
  };
  if (ent[0]) walk(ent[0].child, '', 0);
  return { paths, read };
}
function dgn8Mh(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let off = 0; off + 16 <= b.length; off += 4) {
    if (dv.getUint32(off, true) !== 0 || dv.getUint16(off + 4, true) !== 66) continue;
    const words = dv.getUint32(off + 8, true), st = off + 4;
    if (words < 16 || st + words * 2 !== b.length || st + 0xe8 > b.length) continue;
    const num = dv.getFloat64(st + 0x50, true), den = dv.getFloat64(st + 0x58, true), upm = dv.getFloat64(st + 0xe0, true);
    if (!(upm > 0)) continue;
    return { upm, mm: num > 0 && den > 0 ? den / num : 1, origin: [dv.getFloat64(st + 0x70, true), dv.getFloat64(st + 0x78, true)] };
  }
  return null;
}
function dgn8LinkStr(e, want) {
  const n = e.byteLength; let off = e.getUint32(8, true) * 2;
  while (off + 12 <= n) {
    const sz = (e.getUint8(off) + 1) * 2;
    if (e.getUint8(off + 1) === 0x10 && e.getUint8(off + 2) === 0xd2 && e.getUint8(off + 3) === 0x56 && e.getUint32(off + 4, true) === want) {
      const len = Math.min(e.getUint32(off + 8, true), n - off - 12), b = new Uint8Array(e.buffer, e.byteOffset + off + 12, len);
      return (b[0] === 0xff && b[1] === 0xfd ? new TextDecoder('utf-16le').decode(b.subarray(2)) : new TextDecoder('latin1').decode(b)).replace(/\0[\s\S]*$/, '').trim();
    }
    if (sz < 4) break; off += sz;
  }
  return '';
}
/* chữ trong DGN V8: UTF-16LE (có dấu FF FE / FF FD, độ dài có thể lẻ) hoặc 8 bit (TCVN3...) */
function dgn8Text(s, o) {
  const u16 = b => new TextDecoder('utf-16le').decode(b.subarray(0, b.length & ~1)).replace(/\0[\s\S]*$/, '').trim();
  const clean = t => !!t && !/[\u0000-\u0008\u000e-\u001f\ufffd]/.test(t);
  if ((s[0] === 0xff && s[1] === 0xfe) || (s[0] === 0xff && s[1] === 0xfd)) {
    const t = u16(s.subarray(2)); if (clean(t)) return t.normalize('NFC');
  } else if (s.length >= 4) {
    let z = 0, n = 0; for (let i = 1; i < s.length; i += 2) { n++; if (s[i] <= 0x1f) z++; }
    if (n && z / n >= 0.95) { const t = u16(s); if (clean(t)) return t.normalize('NFC'); }
  }
  if (s[0] === 0xff && (s[1] === 0xfe || s[1] === 0xfd)) {
    for (const k of [2, 3, 4]) { const t = decodeText(s.subarray(k), o).replace(/\0/g, '').trim(); if (clean(t)) return t.normalize('NFC'); }
    return '';
  }
  return decodeText(s, o).replace(/\0/g, '').trim().normalize('NFC');
}
const SKIP_LAYER = /khung|luoi|grid|frame/;        // lớp khung/lưới tờ bản đồ: không phải ranh thửa
function readDgn8(u8, o) {
  const cf = cfbOpen(u8), P = cf.paths;
  if (!P.has('Dgn~H')) throw new Error('không phải file DGN V8');
  const unz = b => inflateRaw(b.subarray(2));
  const pagesOf = prefix => [...P.keys()].filter(k => k.startsWith(prefix) && /\/\$\d+$/.test(k)).sort((a, b) => +a.split('$').pop() - +b.split('$').pop());
  const elements = key => {
    const raw = cf.read(P.get(key)), res = [];
    if (raw.length <= 16) return res;
    const d = unz(raw.subarray(16)), dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    for (let off = 0; off + 16 <= d.length;) {
      const len = dv.getUint32(off + 8, true) * 2, st = off + 4;
      if (len < 12 || st + len > d.length) break;
      res.push(new DataView(d.buffer, d.byteOffset + st, len)); off = st + len;
    }
    return res;
  };
  const names = new Map();
  try {
    for (const k of pagesOf('Dgn^Nm/')) for (const e of elements(k))
      if ((e.getUint32(0, true) & 0xffff) === 95 && e.getUint32(12, true) === 1) { const nm = dgn8LinkStr(e, 1); if (nm) names.set(e.getUint32(0x20, true), nm); }
  } catch (err) { }
  let model = null;
  for (const k of [...P.keys()].filter(k => /^Dgn-Md\/#\d+\/Dgn~Mh$/.test(k)).sort()) {
    const pages = pagesOf(k.replace(/Dgn~Mh$/, '') + 'Dgn^G/');
    if (pages.length) { model = { mh: k, pages }; break; }
  }
  if (!model) throw new Error('DGN V8 không có đối tượng đồ họa');
  const info = dgn8Mh(unz(cf.read(P.get(model.mh))));
  if (!info) throw new Error('không đọc được đơn vị/gốc tọa độ của DGN V8');
  const want = o.layers.split(',').map(s => norm(s)).filter(Boolean);
  const out = { polys: [], paths: [], texts: [], layers: new Set(), skipped: {}, skippedLayers: new Set() }, raw = { paths: [], texts: [] };
  for (const k of model.pages) for (const e of elements(k)) {
    const type = e.getUint32(0, true) & 0xffff;
    if (type === 15 || type === 16) { out.skipped['cung tròn'] = (out.skipped['cung tròn'] || 0) + 1; continue; }
    if (![3, 4, 6, 11, 17].includes(type) || e.byteLength < 0x78) continue;
    const lv = e.getUint32(0x0c, true), nm = names.get(lv), label = nm ? lv + ' (' + nm + ')' : String(lv);
    out.layers.add(label);
    const d3 = (e.getUint32(0x28, true) & 0x800) !== 0, step = d3 ? 24 : 16;
    if (type === 17) {
      const len = e.getUint16(0x6e, true), toff = d3 ? 0xca : 0xaa, oo = d3 ? 0xb0 : 0x98;
      if (toff + len > e.byteLength || oo + 16 > e.byteLength) continue;
      const t = dgn8Text(new Uint8Array(e.buffer, e.byteOffset + toff, len), o); if (!t) continue;
      const stored = e.getFloat64(0x80, true), w = (stored > 0 ? stored : e.getFloat64(0x70, true) * 0.006 * t.length) / 2, h = e.getFloat64(0x78, true) * 0.006 / 2;
      const a = d3 ? 2 * Math.atan2(e.getFloat64(0x90 + 24, true), e.getFloat64(0x90, true)) : e.getFloat64(0x90, true);
      raw.texts.push([e.getFloat64(oo, true) + w * Math.cos(a) - h * Math.sin(a), e.getFloat64(oo + 8, true) + w * Math.sin(a) + h * Math.cos(a), t]);
      continue;
    }
    if (want.length && !want.includes(String(lv)) && !(nm && want.includes(norm(nm)))) continue;
    if (!want.length && nm && SKIP_LAYER.test(norm(nm))) { out.skippedLayers.add(label); continue; }
    const pts = [];
    if (type === 3) { for (const off of [0x68, 0x68 + step]) if (off + 16 <= e.byteLength) pts.push([e.getFloat64(off, true), e.getFloat64(off + 8, true)]); }
    else { const n = e.getUint32(0x68, true); for (let i = 0; i < n && 0x70 + i * step + 16 <= e.byteLength; i++) pts.push([e.getFloat64(0x70 + i * step, true), e.getFloat64(0x78 + i * step, true)]); }
    if (pts.length > 1) raw.paths.push(pts);
  }
  const ok = p => (Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90) || (p[0] > 1e5 && p[0] < 9e5 && p[1] > 1e6 && p[1] < 2.7e6) || (p[1] > 1e5 && p[1] < 9e5 && p[0] > 1e6 && p[0] < 2.7e6);
  const f1 = p => [(p[0] - info.origin[0]) / info.upm * info.mm, (p[1] - info.origin[1]) / info.upm * info.mm], f2 = p => [p[0] / info.upm * info.mm, p[1] / info.upm * info.mm];
  const sample = (raw.paths[0] || [])[0] || [0, 0], f = ok(f1(sample)) ? f1 : ok(f2(sample)) ? f2 : f1;
  out.paths = raw.paths.map(a => a.map(f)); out.texts = raw.texts.map(t => [...f(t), t[2]]);
  const s = out.paths[0] && out.paths[0][0];
  out.info = `DGN V8: ${out.paths.length} đường, ${out.texts.length} chữ; 1 đơn vị chính = ${info.mm} m; điểm mẫu ${s ? s[0].toFixed(1) + ', ' + s[1].toFixed(1) : '—'}`;
  return out;
}

/* ---------- đọc DXF, GeoJSON, CSV ---------- */
function readDxf(u8, o) {
  if (String.fromCharCode(...u8.subarray(0, 18)) === 'AutoCAD Binary DXF') throw new Error('DXF nhị phân – hãy lưu DXF ASCII');
  const L = decodeText(u8, o).split(/\r\n|\r|\n/), ents = [], out = { polys: [], paths: [], texts: [], layers: new Set(), skipped: {} };
  let on = false, cur = null, pl = null;
  for (let i = 0; i + 1 < L.length; i += 2) {
    const code = +L[i], v = L[i + 1];
    if (code === 2 && v.trim() === 'ENTITIES') { on = true; cur = null; continue; }
    if (!on) continue;
    if (code === 0) { if (v.trim() === 'ENDSEC') break; cur = { type: v.trim(), g: [] }; ents.push(cur); }
    else if (cur) cur.g.push([code, v]);
  }
  const want = o.layers.split(',').map(s => norm(s)).filter(Boolean);
  const push = (pts, closed) => { if (pts.length > 1) out.paths.push(closed ? [...pts, pts[0]] : pts); };
  for (const e of ents) {
    const get = c => { const a = e.g.find(q => q[0] === c); return a ? a[1] : null; };
    const layer = (get(8) || '0').trim(), line = !want.length || want.includes(norm(layer));
    if (e.type === 'VERTEX') { if (pl) pl.pts.push([+get(10), +get(20)]); continue; }
    if (e.type === 'SEQEND') { if (pl && pl.line) push(pl.pts, pl.closed); pl = null; continue; }
    out.layers.add(layer);
    if (e.type === 'LINE') { if (line) push([[+get(10), +get(20)], [+get(11), +get(21)]]); }
    else if (e.type === 'LWPOLYLINE') {
      if (!line) continue; const pts = [];
      for (const [c, v] of e.g) { if (c === 10) pts.push([+v, 0]); else if (c === 20 && pts.length) pts[pts.length - 1][1] = +v; }
      push(pts, +get(70) & 1);
    } else if (e.type === 'POLYLINE') pl = { pts: [], closed: +get(70) & 1, line };
    else if (e.type === 'TEXT' || e.type === 'MTEXT') {
      let t = e.g.filter(q => q[0] === 3 || q[0] === 1).map(q => q[1]).join('');
      t = t.replace(/\\U\+([0-9A-F]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
      if (e.type === 'MTEXT') t = t.replace(/\\P/g, ' ').replace(/\\[A-OQ-Za-z][^;\\{}]*;/g, '').replace(/[{}]/g, '');
      const al = e.type === 'TEXT' && (+get(72) || +get(73)) && get(11) != null;
      if (t.trim()) out.texts.push([+get(al ? 11 : 10), +get(al ? 21 : 20), t.trim()]);
    } else out.skipped[e.type] = (out.skipped[e.type] || 0) + 1;
  }
  return out;
}
function readGeoJSON(u8) {
  const j = JSON.parse(decodeText(u8, {})), out = { polys: [], paths: [], texts: [] };
  const add = (g, p) => {
    if (!g) return; const c = g.coordinates, xy = r => r.map(a => [a[0], a[1]]);
    if (g.type === 'Polygon') out.polys.push({ rings: c.map(xy), p: cleanProps(p) });
    else if (g.type === 'MultiPolygon') c.forEach(q => out.polys.push({ rings: q.map(xy), p: cleanProps(p) }));
    else if (g.type === 'LineString') out.paths.push(xy(c));
    else if (g.type === 'MultiLineString') c.forEach(l => out.paths.push(xy(l)));
  };
  (j.features || [j]).forEach(f => add(f.geometry || f, f.properties));
  return out;
}
function readCsv(u8, o) {
  const s = decodeText(u8, o).replace(/^\uFEFF/, ''), head = s.split(/\r?\n/)[0];
  const sep = [';', '\t', ','].find(c => head.includes(c)) || ',', rows = [];
  let row = [], v = '', q = false;
  for (let i = 0; i <= s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { v += '"'; i++; } else if (c === '"') q = false; else if (c !== undefined) v += c; else q = false, i--; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(v); v = ''; }
    else if (c === '\n' || c === undefined) { row.push(v.replace(/\r$/, '')); v = ''; if (row.some(x => x)) rows.push(row); row = []; }
    else v += c;
  }
  const h = rows.shift() || [];
  const list = rows.map(r => cleanProps(Object.fromEntries(h.map((k, i) => [k.trim(), r[i]])))).filter(p => p['Số tờ'] && p['Số thửa']);
  if (!list.length) throw new Error('CSV cần có cột "Số tờ" và "Số thửa"');
  return list;
}

/* ---------- chuyển một file thành bản ghi ---------- */
const NUM_DEC = /^\d+[.,]\d+$/, LAND = /^[A-ZĐ]{2,4}(\+[A-ZĐ]{2,4})*$/, WORDS = /^[\p{L}][\p{L}\p{M}\s.'\-]*$/u;
const ADDR = /^(khối|xóm|thôn|khu phố|tiểu khu|tổ dân phố|ngõ|ngách|hẻm|xã|phường|thị trấn)(?![\p{L}])/iu;
const ORGN = /^(công an|ubnd|ủy ban|uỷ ban|công ty|trường|hợp tác xã|htx|ngân hàng|nhà thờ|chùa|đình|đại học|bệnh viện|trung tâm|chi nhánh|nhà máy|xí nghiệp|doanh nghiệp|tổng công ty|đảng ủy|viện)(?![\p{L}])/iu;
const CAPW = w => /^\p{Lu}/u.test(w);
const med = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
function centerOf(rec) {
  const src = rec.polys.length ? rec.polys.map(q => q.r[0]) : rec.lines;
  if (!src.length) return null;
  return [med(src.map(r => r[0])), med(src.map(r => r[1]))];
}
function toRecord(id, base, d, prj, o) {
  const sample = (d.polys[0] && d.polys[0].rings[0][0]) || (d.paths[0] && d.paths[0][0]);
  if (!sample) throw new Error('không có đường ranh (kiểm tra ô lớp ranh thửa)');
  const cv = makeConv(sample, prj, o);
  for (const t of d.texts) t[2] = fixCaps(String(t[2]).normalize('NFC'));
  let polys = d.polys, lines = d.paths, dropped = 0;
  const polygonized = !polys.length;
  if (polygonized) {
    const r = polygonize(d.paths, cv.geo ? 2e-7 : 0.02);
    polys = r.faces.map(f => ({ rings: [f], p: {} })); lines = r.dangling;
  }
  const m = /(?:tờ|to|tbd|dc|sheet)[ _.\-]*(\d+)/i.exec(base) || /^(\d+)\.\w+$/.exec(base), sheet = m ? String(+m[1]) : '';
  for (const q of polys) {
    let a = Math.abs(q.rings.reduce((s, r) => s + ringArea(r), 0));
    if (cv.geo) a *= 111320 * Math.cos(sample[1] * PI / 180) * 110574;
    q.a = a; q.in = []; const xs = q.rings[0].map(v => v[0]), ys = q.rings[0].map(v => v[1]);
    q.bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  if (polygonized) {                                        // loại vùng lớn bao nhiều thửa (khung tờ, ranh phường...)
    for (const q of polys) q.ip = inner(q.rings);
    const drop = new Set();
    for (const q of polys) {
      if (q.a < 30000) continue;
      let n = 0;
      for (const r of polys) {
        if (r === q || r.a >= q.a) continue;
        const x = r.ip[0], y = r.ip[1];
        if (x < q.bb[0] || x > q.bb[2] || y < q.bb[1] || y > q.bb[3]) continue;
        if (inRings(q.rings, x, y) && ++n >= 6) { drop.add(q); break; }
      }
    }
    if (drop.size) { polys = polys.filter(q => !drop.has(q)); dropped = drop.size; }
  }
  const at = polys.length ? cellIndex(polys) : () => [];
  for (const t of d.texts) {                                // gán chữ vào thửa nhỏ nhất chứa nó
    let best = null;
    for (const q of at(t[0], t[1])) {
      if (best && q.a >= best.a) continue;
      if (t[0] >= q.bb[0] && t[0] <= q.bb[2] && t[1] >= q.bb[1] && t[1] <= q.bb[3] && inRings(q.rings, t[0], t[1])) best = q;
    }
    if (best) best.in.push(t);
  }
  const labs = d.texts.filter(t => !NUM_DEC.test(t[2])).map(t => [...cv.f(t[0], t[1]), t[2]]);
  for (const q of polys) {
    const p = q.p, cx = (q.bb[0] + q.bb[2]) / 2, cy = (q.bb[1] + q.bb[3]) / 2, txt = q.in.map(t => t[2]);
    const nums = q.in.filter(t => /^\d{1,4}$/.test(t[2])).sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    if (nums[0] && !p['Số thửa']) p['Số thửa'] = nums[0][2];
    const lt = txt.find(t => LAND.test(t)); if (lt && !p['Loại đất']) p['Loại đất'] = lt;
    const owners = [];
    for (const t of txt) {
      if (!WORDS.test(t)) continue;
      const ws = t.split(/\s+/);
      if (ADDR.test(t)) { if (!p['Địa chỉ']) p['Địa chỉ'] = t; continue; }
      if (ORGN.test(t) || (ws.length >= 2 && ws.length <= 5 && ws.every(CAPW))) { if (!owners.includes(t)) owners.push(t); }
    }
    if (owners.length && !p['Chủ sử dụng']) p['Chủ sử dụng'] = owners.slice(0, 2).join(' · ');
    if (sheet && !p['Số tờ']) p['Số tờ'] = sheet;
    p['Khu vực'] = o.area; p['Tệp'] = base;
    if (!q.in.length) {
      const t = [p['Số thửa'], p['Loại đất']].filter(Boolean).join(' · ');
      if (t) labs.push([...cv.f(...inner(q.rings)), t]);
    }
  }
  const flat = r => r.flatMap(v => cv.f(v[0], v[1]));
  return { id, polys: polys.map(q => ({ r: q.rings.map(flat), a: q.a, p: q.p })), lines: lines.map(flat), labs, dropped };
}

/* ---------- ghép vào bản đồ ---------- */
let napBase;
function napSection(items) {
  const n = items.length, ringStart = new Uint32Array(n + 1), vs = [0], xs = [], bb = new Float64Array(n * 4);
  items.forEach((it, f) => {
    let a = 9, b = 9, c = -9, e = -9;
    for (const r of it.r) {
      for (let i = 0; i < r.length; i += 2) {
        const x = mercX(r[i]), y = mercY(r[i + 1]); xs.push(x, y);
        a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); e = Math.max(e, y);
      }
      vs.push(xs.length / 2);
    }
    ringStart[f + 1] = vs.length - 1; bb.set([a, b, c, e], f * 4);
  });
  return { n, ringStart, vertStart: Uint32Array.from(vs), xy: Float64Array.from(xs), bb, style: new Uint8Array(n), cls: new Uint8Array(n), fol: new Uint8Array(n), area: items.map(i => i.a || 0) };
}
const napKey = p => [norm(p['Khu vực']), stripZ(p['Số tờ'] || ''), stripZ(p['Số thửa'] || '')].join('|');
let napMatched = 0;
async function napApply() {
  const recs = await napTx('readonly', s => s.getAll());
  if (napBase === undefined) napBase = C;
  selected = null; sIdx = null; napMatched = 0;
  const maps = recs.filter(r => r.polys.length || r.lines.length);
  if (!maps.length) C = napBase;
  else {
    const attrs = new Map();
    for (const r of recs) for (const a of r.attrs || []) { const k = napKey({ ...a, 'Khu vực': r.area }); attrs.set(k, { ...attrs.get(k), ...a }); }
    const P = maps.flatMap(r => r.polys), Ln = maps.flatMap(r => r.lines.map(l => ({ r: [l] }))), T = maps.flatMap(r => r.labs);
    for (const q of P) { const a = attrs.get(napKey(q.p)); if (a) { q.p = { ...q.p, ...a, 'Khu vực': q.p['Khu vực'] }; napMatched++; } }
    const ds = { poly: napSection(P), line: napSection(Ln), styles: [{}], classes: [''], folders: [''], props: P.map(p => p.p), plab: P.map(p => p.p['Số thửa'] || ''),
      lab: { n: T.length, x: T.map(t => mercX(t[0])), y: T.map(t => mercY(t[1])), t: T.map(t => t[2]) } };
    buildGrid(ds); C = ds;
  }
  $('rowCad').classList.toggle('hidden', !C);
  requestRender(true); scheduleVec(10);
  return recs;
}

/* ---------- nhập file ---------- */
async function napImport(file, o, log) {
  log('Đang giải nén…');
  const files = await unzip(await file.arrayBuffer());
  const low = new Map([...files.keys()].map(k => [k.toLowerCase(), k]));
  const side = (name, ext) => files.get(low.get(name.replace(/\.[^.]+$/, ext).toLowerCase()));
  const count = {};
  for (const k of files.keys()) { const x = k.split('.').pop().toLowerCase(); count[x] = (count[x] || 0) + 1; }
  log('Trong ZIP: ' + Object.entries(count).map(([k, v]) => v + ' .' + k).join(', '));
  let ok = 0, csv = 0, first = null;
  for (const [name, data] of files) {
    const ext = name.split('.').pop().toLowerCase(), base = name.split('/').pop(), id = o.area + ' | ' + base;
    if (ext === 'gtp') { log(`ℹ️ ${base}: file thuộc tính gCadas dạng nén/mã hóa, chưa đọc được trực tiếp (dùng CSV để có đủ tên chủ).`); continue; }
    if (!['shp', 'dgn', 'dxf', 'geojson', 'json', 'csv'].includes(ext)) continue;
    if ((ext === 'dgn' || ext === 'dxf') && side(name, '.shp')) continue;
    log('Đang đọc ' + base + '…'); await new Promise(r => setTimeout(r, 30));
    try {
      if (ext === 'csv') {
        const attrs = readCsv(data, o);
        await napTx('readwrite', s => s.put({ id, area: o.area, attrs, polys: [], lines: [], labs: [] }));
        csv++; log(`✅ ${base}: ${attrs.length} dòng thuộc tính`); continue;
      }
      const prj = side(name, '.prj');
      const d = ext === 'shp' ? readShp(data, side(name, '.dbf'), o) : ext === 'dgn' ? readDgn(data, o) : ext === 'dxf' ? readDxf(data, o) : readGeoJSON(data);
      const rec = toRecord(id, base, d, prj ? new TextDecoder().decode(prj) : '', o);
      await napTx('readwrite', s => s.put(rec)); ok++;
      const c = centerOf(rec); first = first || c;
      const nOwner = rec.polys.filter(q => q.p['Chủ sử dụng']).length;
      log(`✅ ${base}: ${rec.polys.length} thửa, ${nOwner} thửa có tên chủ, ${rec.labs.length} nhãn`);
      if (rec.dropped) log(`   Đã loại ${rec.dropped} vùng lớn bao nhiều thửa (khung tờ/ranh bao).`);
      if (d.skippedLayers && d.skippedLayers.size) log('   Đã bỏ lớp khung: ' + [...d.skippedLayers].join(', '));
      if (d.layers) log('Các lớp có trong file: ' + [...d.layers].join(', '));
      if (d.info) log(d.info);
      const smp = (d.texts || []).map(t => t[2]).filter(t => /[^\x00-\x7f]/.test(t)).slice(0, 6);
      if (smp.length) log('Mẫu chữ có dấu: ' + smp.join(' | '));
      if (d.skipped && Object.keys(d.skipped).length) log('Bỏ qua: ' + Object.entries(d.skipped).map(([k, v]) => k + ' ×' + v).join(', '));
      if (c && (c[0] < 103 || c[0] > 106.5 || c[1] < 18 || c[1] > 20.5)) log('⚠️ Vị trí ngoài Nghệ An – kiểm tra kinh tuyến trục.');
    } catch (e) { log('❌ ' + base + ': ' + e.message); }
  }
  if (!ok && !csv) { log('Không nạp được file nào.'); return; }
  await napApply();
  if (csv) log('Số thửa được gắn thông tin từ CSV: ' + napMatched);
  if (first) { setFollow(false); flyTo(first[0], first[1], 17); }
  log('Hoàn tất. Đã lưu trong máy.');
}

/* ---------- giao diện ---------- */
async function napOpen() {
  const recs = await napTx('readonly', s => s.getAll());
  openSheet(`<h3>📂 Nạp dữ liệu địa chính · ${NAP_VER}</h3>
  <label class="mut small">Tên xã/phường của dữ liệu (bắt buộc)</label><input class="inp" id="nArea" value="${esc(store.get('napArea', ''))}">
  <label class="mut small">Kinh tuyến trục (Nghệ An = 104.75)</label><input class="inp" id="nLon" inputmode="decimal" value="104.75">
  <label class="mut small">Lớp ranh thửa DGN/DXF (cách nhau dấu phẩy, trống = tất cả, tự bỏ lớp khung)</label><input class="inp" id="nLay" placeholder="vd 10">
  <label class="mut small">Font chữ tiếng Việt trong file</label>
  <select id="nEnc" class="inp"><option value="auto">Tự động (khuyên dùng)</option><option value="tcvn">TCVN3 (.VnTime)</option><option value="latin">Windows-1258 / khác</option></select>
  <label class="btn pri">Chọn file ZIP<input type="file" id="nFile" accept=".zip,application/zip" style="display:none"></label>
  <div id="nLog" class="small"></div><h4>Đã nạp (${recs.length})</h4>
  ${recs.map((r, i) => `<div class="card"><b>${esc(r.id)}</b><div class="mut small">${r.attrs ? r.attrs.length + ' dòng thuộc tính' : r.polys.length + ' thửa'}</div><button class="btn sm dng nDel" data-i="${i}">Xóa</button></div>`).join('')}
  ${recs.length ? '<button class="btn dng" id="nAll">Xóa tất cả</button>' : ''}`, () => {
    const log = t => { const d = document.createElement('div'); d.textContent = t; const box = $('nLog'); if (box) box.appendChild(d); };
    $('nFile').onchange = async e => {
      const f = e.target.files[0]; if (!f) return; $('nLog').textContent = '';
      const o = { area: $('nArea').value.trim(), lon0: parseFloat($('nLon').value.replace(',', '.')) || 104.75, layers: $('nLay').value, enc: $('nEnc').value };
      e.target.value = '';
      if (!o.area) { log('❌ Hãy nhập tên xã/phường trước.'); return; }
      store.set('napArea', o.area);
      try { await napImport(f, o, log); } catch (err) { log('❌ ' + err.message); }
    };
    document.querySelectorAll('.nDel').forEach(b => b.onclick = async () => {
      if (!confirm('Xóa dữ liệu này?')) return;
      await napTx('readwrite', s => s.delete(recs[+b.dataset.i].id)); await napApply(); napOpen();
    });
    if ($('nAll')) $('nAll').onclick = async () => {
      if (!confirm('Xóa toàn bộ dữ liệu đã nạp?')) return;
      await napTx('readwrite', s => s.clear()); await napApply(); napOpen();
    };
  });
}

/* ---------- khởi động sau khi app đã mở khóa ---------- */
const napWait = setInterval(async () => {
  if (!window.__qm) return;
  clearInterval(napWait);
  const b = document.createElement('button');
  b.className = 'fab'; b.textContent = '📂'; b.setAttribute('aria-label', 'Nạp dữ liệu'); b.onclick = napOpen;
  $('fabs').appendChild(b);
  try { await napApply(); } catch (e) { toast('Lỗi đọc dữ liệu đã nạp: ' + e.message, 6000); }
}, 300);
