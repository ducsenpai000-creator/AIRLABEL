/* ============================== Băm SHA-256 (dùng được cả khi không có crypto.subtle, ví dụ mở qua LAN bằng http) ============================== */
const SHA_K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
function sha256js(bytes){
  const n = bytes.length, total = ((n + 9 + 63) >> 6) << 6, m = new Uint8Array(total);
  m.set(bytes); m[n] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 8, Math.floor(n / 0x20000000), false); dv.setUint32(total - 4, (n << 3) >>> 0, false);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x, k) => (x >>> k) | (x << (32 - k));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map(x => x.toString(16).padStart(8, '0')).join('');
}
async function sha256Hex(data){
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data);
  if (window.crypto?.subtle) {
    try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join(''); } catch {}
  }
  return sha256js(bytes);
}

/* ============================== Hệ tọa độ (.prj dạng ESRI WKT) ============================== */
const GCS_WGS84 = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
function prjFor(epsg){
  if (epsg === 4326) return GCS_WGS84;
  if (epsg === 3857) return `PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",${GCS_WGS84},PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",0.0],PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],UNIT["Meter",1.0]]`;
  const m = /^32([67])(\d{2})$/.exec(String(epsg));
  if (m) {
    const z = +m[2], north = m[1] === '6';
    return `PROJCS["WGS_1984_UTM_Zone_${z}${north ? 'N' : 'S'}",${GCS_WGS84},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",${north ? '0.0' : '10000000.0'}],PARAMETER["Central_Meridian",${-183 + 6 * z}.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;
  }
  return crsDef(epsg)?.wkt || null;                    // VN-2000 (4756, 3405, 3406)
}
const isGeographic = epsg => { const d = crsDef(epsg); return d ? !!d.geog : (+epsg === 4326 || (+epsg >= 4000 && +epsg < 5000)); };

/* ============================== Shapefile (polygon) ============================== */
const closeRing = r => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) ? [...r, r[0]] : r;
// Quy ước shapefile: vòng ngoài theo chiều kim đồng hồ, lỗ ngược chiều (trục y hướng lên).
function shpRings(polys){
  const out = [];
  polys.forEach(p => p.forEach((ring, i) => {
    let rr = closeRing(ring);
    const a = ringArea(rr);
    if ((i === 0 && a > 0) || (i > 0 && a < 0)) rr = rr.slice().reverse();
    out.push(rr);
  }));
  return out;
}
function writeShapefile(records, fields){
  // records: [{polys (tọa độ bản đồ), attrs}]
  const rings = records.map(r => shpRings(r.polys));
  const contentLen = rs => 44 + 4 * rs.length + 16 * rs.reduce((s, r) => s + r.length, 0);
  const shpLen = 100 + rings.reduce((s, rs) => s + 8 + contentLen(rs), 0);
  const shp = new DataView(new ArrayBuffer(shpLen)), shx = new DataView(new ArrayBuffer(100 + 8 * rings.length));
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  const bb = rs => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; rs.forEach(r => r.forEach(([x, y]) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; })); return [x0, y0, x1, y1]; };
  const boxes = rings.map(bb);
  boxes.forEach(b => { if (b[0] < X0) X0 = b[0]; if (b[1] < Y0) Y0 = b[1]; if (b[2] > X1) X1 = b[2]; if (b[3] > Y1) Y1 = b[3]; });
  if (!rings.length) X0 = Y0 = X1 = Y1 = 0;
  const header = (dv, len) => {
    dv.setInt32(0, 9994, false); dv.setInt32(24, len / 2, false); dv.setInt32(28, 1000, true); dv.setInt32(32, 5, true);
    [X0, Y0, X1, Y1].forEach((v, i) => dv.setFloat64(36 + i * 8, v, true));
  };
  header(shp, shpLen); header(shx, 100 + 8 * rings.length);
  let o = 100;
  rings.forEach((rs, i) => {
    const cl = contentLen(rs);
    shx.setInt32(100 + i * 8, o / 2, false); shx.setInt32(104 + i * 8, cl / 2, false);
    shp.setInt32(o, i + 1, false); shp.setInt32(o + 4, cl / 2, false); o += 8;
    shp.setInt32(o, 5, true); boxes[i].forEach((v, k) => shp.setFloat64(o + 4 + k * 8, v, true));
    const np = rs.reduce((s, r) => s + r.length, 0);
    shp.setInt32(o + 36, rs.length, true); shp.setInt32(o + 40, np, true);
    let p = o + 44, start = 0;
    rs.forEach(r => { shp.setInt32(p, start, true); p += 4; start += r.length; });
    rs.forEach(r => r.forEach(([x, y]) => { shp.setFloat64(p, x, true); shp.setFloat64(p + 8, y, true); p += 16; }));
    o += cl;
  });
  return {shp: new Uint8Array(shp.buffer), shx: new Uint8Array(shx.buffer), dbf: writeDbf(records.map(r => r.attrs), fields)};
}
const enc = new TextEncoder();
function fitBytes(s, len){
  let b = enc.encode(String(s ?? ''));
  if (b.length <= len) return b;
  let str = String(s);
  while (enc.encode(str).length > len) str = str.slice(0, -1);
  return enc.encode(str);
}
function writeDbf(rows, fields){
  const hl = 32 + 32 * fields.length + 1, rl = 1 + fields.reduce((s, f) => s + f.len, 0);
  const buf = new Uint8Array(hl + rl * rows.length + 1), dv = new DataView(buf.buffer), d = new Date();
  buf[0] = 3; buf[1] = d.getFullYear() - 1900; buf[2] = d.getMonth() + 1; buf[3] = d.getDate();
  dv.setUint32(4, rows.length, true); dv.setUint16(8, hl, true); dv.setUint16(10, rl, true);
  fields.forEach((f, i) => {
    const o = 32 + 32 * i;
    buf.set(enc.encode(f.name.slice(0, 10)), o);
    buf[o + 11] = f.type.charCodeAt(0); buf[o + 16] = f.len; buf[o + 17] = f.dec || 0;
  });
  buf[hl - 1] = 0x0d;
  rows.forEach((row, r) => {
    let o = hl + r * rl;
    buf[o++] = 0x20;
    fields.forEach(f => {
      buf.fill(0x20, o, o + f.len);
      const v = row[f.name];
      if (f.type === 'N') { const s = v == null || v === '' ? '' : String(Math.round(+v)); const b = enc.encode(s.slice(-f.len)); buf.set(b, o + f.len - b.length); }
      else buf.set(fitBytes(v, f.len), o);
      o += f.len;
    });
  });
  buf[buf.length - 1] = 0x1a;
  return buf;
}

/* ============================== GeoTIFF (uint8, không nén) ============================== */
function writeGeoTiff({w, h, spp, data, geo, nodata}){
  const tags = [];
  const T = (tag, type, vals) => tags.push({tag, type, vals});
  const epsg = geo?.epsg || null;
  T(256, 4, [w]); T(257, 4, [h]); T(258, 3, Array(spp).fill(8)); T(259, 3, [1]); T(262, 3, [spp >= 3 ? 2 : 1]);
  T(273, 4, [0]); T(277, 3, [spp]); T(278, 4, [h]); T(279, 4, [w * h * spp]); T(284, 3, [1]); T(339, 3, Array(spp).fill(1));
  if (geo) {
    const g = gtOf(geo);
    if (g[2] || g[4]) T(34264, 12, [g[1], g[2], 0, g[0], g[4], g[5], 0, g[3], 0, 0, 0, 0, 0, 0, 0, 1]);   // có xoay: ModelTransformation
    else { T(33550, 12, [g[1], -g[5], 0]); T(33922, 12, [0, 0, 0, g[0], g[3], 0]); }
    if (geo.gk_raw) {                                  // ảnh gốc tự định nghĩa hệ: chép nguyên khóa GeoKey để mask cùng hệ y hệt ảnh
      T(34735, 3, geo.gk_raw.dir);
      if (geo.gk_raw.dbl?.length) T(34736, 12, geo.gk_raw.dbl);
      if (geo.gk_raw.asc) T(34737, 2, [...enc.encode(geo.gk_raw.asc), 0]);
    } else {
      const keys = [[1024, 0, 1, epsg && isGeographic(epsg) ? 2 : 1], [1025, 0, 1, 1]];
      if (epsg && laMaEpsg(epsg)) keys.push([isGeographic(epsg) ? 2048 : 3072, 0, 1, +epsg]);
      T(34735, 3, [1, 1, 0, keys.length, ...keys.flat()]);
    }
  }
  if (nodata != null) T(42113, 2, [...enc.encode(String(nodata)), 0]);
  tags.sort((a, b) => a.tag - b.tag);
  const SZ = {2: 1, 3: 2, 4: 4, 12: 8};
  const ifdLen = 2 + tags.length * 12 + 4;
  let extra = 8 + ifdLen;
  const extOff = tags.map(t => { const n = t.vals.length * SZ[t.type]; if (n <= 4) return 0; const off = extra; extra += n + (n & 1); return off; });
  const dataOff = extra, total = dataOff + data.length;
  const buf = new ArrayBuffer(total), dv = new DataView(buf), u8 = new Uint8Array(buf);
  dv.setUint16(0, 0x4949, true); dv.setUint16(2, 42, true); dv.setUint32(4, 8, true);
  dv.setUint16(8, tags.length, true);
  const put = (off, type, v) => { if (type === 3) dv.setUint16(off, v, true); else if (type === 4) dv.setUint32(off, v, true); else if (type === 12) dv.setFloat64(off, v, true); else dv.setUint8(off, v); };
  tags.forEach((t, i) => {
    const o = 10 + i * 12, vals = t.tag === 273 ? [dataOff] : t.vals;
    dv.setUint16(o, t.tag, true); dv.setUint16(o + 2, t.type, true); dv.setUint32(o + 4, vals.length, true);
    const base = extOff[i] || o + 8;
    if (extOff[i]) dv.setUint32(o + 8, extOff[i], true);
    vals.forEach((v, k) => put(base + k * SZ[t.type], t.type, v));
  });
  dv.setUint32(10 + tags.length * 12, 0, true);
  u8.set(data, dataOff);
  return u8;
}
function canvasRGB(canvas){
  const {width: w, height: h} = canvas, src = canvas.getContext('2d').getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < src.length; i += 4, j += 3) { out[j] = src[i]; out[j + 1] = src[i + 1]; out[j + 2] = src[i + 2]; }
  return out;
}

/* ============================== Ảnh xem trước (ảnh gốc chồng nhãn + chú giải) ============================== */
const hexRgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
async function overlayPng(img, recs, canvas, mask){
  const W = img.w, H = img.h, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.drawImage(canvas, 0, 0);
  const id = g.getImageData(0, 0, W, H), d = id.data, nen = nenNum();
  const lut = new Map(cfg.classes.map(k => [k.num, hexRgb(k.color)]));
  for (let i = 0, j = 0; i < mask.length; i++, j += 4) {
    const v = mask[i]; if (v === nen || v === 0) continue;
    const col = lut.get(v); if (!col) continue;
    const a = v === cfg.ignore ? 0.65 : 0.55;
    d[j] = d[j] * (1 - a) + col[0] * a; d[j + 1] = d[j + 1] * (1 - a) + col[1] * a; d[j + 2] = d[j + 2] * (1 - a) + col[2] * a;
  }
  g.putImageData(id, 0, 0);
  g.lineWidth = Math.max(2, W / 500); g.setLineDash([12, 8]); g.strokeStyle = '#f97316';
  // Vòng chuẩn (cùng chiều, bắt đầu ở đỉnh nhỏ nhất) để nét đứt luôn trùng nhịp: cùng ranh giới thì cùng ảnh xem trước trên mọi máy.
  const vongChuan = ring => {
    let r = ring.slice(0, ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? -1 : undefined);
    if (ringArea(r) < 0) r = r.reverse();
    const k = r.reduce((b, q, i) => q[0] < r[b][0] || (q[0] === r[b][0] && q[1] < r[b][1]) ? i : b, 0);
    return r.slice(k).concat(r.slice(0, k));
  };
  zoneRecs(recs).forEach(r => polysOf(r.geom).forEach(p => { g.beginPath(); vongChuan(p[0]).forEach(([x, y], k) => k ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.stroke(); }));
  g.setLineDash([]);
  const present = cfg.classes.filter(k => mask.includes(k.num));
  if (present.length) {
    const fs = Math.max(12, Math.round(W / 95)), pad = fs * 0.6, lh = fs * 1.45;
    g.font = `${fs}px sans-serif`;
    const tw = Math.max(...present.map(k => g.measureText(`${k.num} ${k.code}`).width));
    g.fillStyle = 'rgba(12,20,18,.78)'; g.fillRect(pad, pad, tw + fs * 2.6, present.length * lh + pad);
    present.forEach((k, i) => {
      const y = pad + pad / 2 + i * lh;
      g.fillStyle = k.color; g.fillRect(pad * 2, y + lh * 0.18, fs, fs);
      g.fillStyle = '#fff'; g.fillText(`${k.num} ${k.code}`, pad * 2 + fs * 1.5, y + fs);
    });
  }
  return new Uint8Array(await (await canvasBlob(c)).arrayBuffer());
}

/* ============================== Dự án QGIS (qgis/<ID>.qgz) ==============================
   Gọn hơn file PyQGIS tạo nhưng QGIS mở được: ảnh, nhãn tô màu theo CLASS_NAME, các lớp có đối tượng, ranh giới sân bay,
   mask và khung ảnh (tắt sẵn). Đường dẫn tương đối "../" tính từ thư mục qgis/ nên chép cả gói đi đâu cũng mở được. */
const NGAY_CO_DINH = new Date(Date.UTC(2026, 0, 1));
const xmlEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'}[c]));
function qgsSrs(epsg){
  if (!epsg) return '<spatialrefsys><wkt></wkt><authid></authid></spatialrefsys>';
  // QGIS chỉ nhận hệ tọa độ dự án khi có WKT (authid một mình không đủ): dùng đúng WKT của file .prj
  const wkt = prjFor(epsg);
  const ma = laMaEpsg(epsg);
  return `<spatialrefsys nativeFormat="Wkt"><wkt>${xmlEsc(wkt || '')}</wkt><authid>${ma ? 'EPSG:' + epsg : ''}</authid><srid>${ma ? epsg : ''}</srid><description>${xmlEsc(crsDef(epsg)?.name || nhanHe(epsg))}</description><geographicflag>${isGeographic(epsg) ? 'true' : 'false'}</geographicflag></spatialrefsys>`;
}
function qgsFill(rgb, fillA, line){
  const opt = (n, v) => `<Option type="QString" name="${n}" value="${v}"/>`;
  return `<symbol type="fill" name="NAME" alpha="1" clip_to_extent="1" force_rhr="0"><layer class="SimpleFill" pass="0" enabled="1" locked="0"><Option type="Map">`
    + opt('color', `${rgb.join(',')},${fillA}`) + opt('outline_color', `${rgb.join(',')},255`) + opt('outline_width', line) + opt('outline_width_unit', 'MM')
    + opt('style', fillA ? 'solid' : 'no') + opt('outline_style', 'solid') + opt('joinstyle', 'bevel') + `</Option></layer></symbol>`;
}
async function qgzFor(id, epsg, present, hasZone){
  const srs = `<srs>${qgsSrs(epsg)}</srs>`, layers = [];   // [id, tên, nguồn, loại, bật, renderer]
  const rgbOf = hex => hexRgb(hex || '#94a3b8');
  const cats = cfg.classes.filter(c => present.has(c.code));
  const catR = `<renderer-v2 type="categorizedSymbol" attr="CLASS_NAME" symbollevels="0" enableorderby="0" forceraster="0" referencescale="-1"><categories>`
    + cats.map((c, i) => `<category symbol="${i}" value="${xmlEsc(c.code)}" label="${c.num} · ${xmlEsc(c.name)}" render="true"/>`).join('')
    + `</categories><symbols>` + cats.map((c, i) => qgsFill(rgbOf(c.color), 110, '0.3').replace('name="NAME"', `name="${i}"`)).join('') + `</symbols></renderer-v2>`;
  const single = (hex, fillA, w) => `<renderer-v2 type="singleSymbol" symbollevels="0" enableorderby="0" forceraster="0" referencescale="-1"><symbols>${qgsFill(rgbOf(hex), fillA, w).replace('name="NAME"', 'name="0"')}</symbols></renderer-v2>`;
  layers.push(['nhan', `${id}_label`, `../label/${id}_label.shp`, 'vector', true, catR]);
  if (hasZone) layers.push(['sanbay', 'SanBay', '../layers/SanBay.shp', 'vector', true, single('#f97316', 0, '0.6')]);
  cats.forEach(c => layers.push(['lop_' + c.code, `${c.num} ${c.code}`, `../layers/${c.code}.shp`, 'vector', false, single(c.color, 90, '0.3')]));
  layers.push(['box', 'BOX', '../layers/BOX.shp', 'vector', false, single('#000000', 0, '0.4')]);
  layers.push(['mask', `${id}_mask`, `../mask/${id}_mask.tif`, 'raster', false, '']);
  layers.push(['anh', id, `../image/${id}.tif`, 'raster', true, '']);
  const tree = layers.map(([lid, nm, src, type, on]) => `<layer-tree-layer id="${lid}" name="${xmlEsc(nm)}" source="${xmlEsc(src)}" providerKey="${type === 'raster' ? 'gdal' : 'ogr'}" checked="${on ? 'Qt::Checked' : 'Qt::Unchecked'}" expanded="0"><customproperties/></layer-tree-layer>`).join('');
  const maps = layers.map(([lid, nm, src, type, , rend]) => type === 'raster'
    ? `<maplayer type="raster"><id>${lid}</id><datasource>${xmlEsc(src)}</datasource><layername>${xmlEsc(nm)}</layername>${srs}<provider>gdal</provider></maplayer>`
    : `<maplayer type="vector" geometry="Polygon" wkbType="MultiPolygon"><id>${lid}</id><datasource>${xmlEsc(src)}</datasource><layername>${xmlEsc(nm)}</layername>${srs}<provider encoding="UTF-8">ogr</provider>${rend}</maplayer>`).join('');
  const qgs = `<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>\n<qgis projectname="${xmlEsc(id)}" version="3.34.0-Prizren">`
    + `<homePath path=""/><title>${xmlEsc(id)}</title><projectCrs>${qgsSrs(epsg)}</projectCrs>`
    + `<layer-tree-group><customproperties/>${tree}</layer-tree-group><projectlayers>${maps}</projectlayers>`
    + `<properties><Paths><Absolute type="bool">false</Absolute></Paths>`
    + (epsg ? `<SpatialRefSys><ProjectionsEnabled type="int">1</ProjectionsEnabled></SpatialRefSys>` : '')   // thiếu cờ này QGIS bỏ qua projectCrs
    + `</properties></qgis>\n`;
  const z = new JSZip(); z.file(`${id}.qgs`, qgs, {date: NGAY_CO_DINH});   // ngày cố định: cùng nội dung thì cùng mã băm trên mọi máy
  return z.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
}

/* Bản AI vẽ sẵn (mỗi pixel một mã lớp) lưu kèm ảnh trong kho, để gói xuất lúc nào cũng có meta/<ID>_prelabel.tif
   (Quy trình V2, Hình 6) chứ không chỉ khi xuất ngay trong lần mở app có chạy AI. Nén zip cho nhẹ. */
const preKey = id => id + '__prelabel';
async function luuPrelabel(img){
  if (!img.prelabelMap || !LIBS.zip) return;
  try {
    const z = new JSZip(); z.file('m', img.prelabelMap, {date: NGAY_CO_DINH});
    await IDB.put('blob', preKey(img.id), await z.generateAsync({type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE'}));
  } catch {}
}
async function docPrelabel(img){
  try {
    const b = await IDB.get('blob', preKey(img.id)); if (!b || !LIBS.zip) return null;
    const u = await (await JSZip.loadAsync(b)).file('m')?.async('uint8array');
    return u && u.length === img.w * img.h ? u : null;
  } catch { return null; }
}

/* ============================== Gói một ảnh theo Quy trình V2 (mục 8.1) ============================== */
async function buildImagePackage(img, recs, canvas, who){
  recs = capNormalRecs(recs);                          // vùng normal không chồng lên ranh giới sân bay
  const id = img.id, geo = exportGeo(img), prj = prjFor(geo.epsg);
  const G = gtOf(geo), T = p => gtApply(G, p);
  const tf = polys => polys.map(p => p.map(r => r.map(T)));
  const files = {};
  const addShp = (base, records, fields) => {
    const s = writeShapefile(records, fields);
    files[base + '.shp'] = s.shp; files[base + '.shx'] = s.shx; files[base + '.dbf'] = s.dbf; files[base + '.cpg'] = enc.encode('UTF-8');
    if (prj) files[base + '.prj'] = enc.encode(prj);
  };
  // 1) ảnh gốc
  if (img.kind === 'tif' && geo.src === 'tif' && geo.epsg && img.blob) files[`image/${id}.tif`] = img.blob;   // file gốc, tọa độ không đổi
  else files[`image/${id}.tif`] = writeGeoTiff({w: img.w, h: img.h, spp: 3, data: canvasRGB(canvas), geo});
  // 2) các lớp vẽ
  const zp = zonePolysOf(recs);
  const F_LAYER = [{name: 'id', type: 'N', len: 10}, {name: 'id_image', type: 'C', len: 80}, {name: 'class_num', type: 'N', len: 10},
    {name: 'class_name', type: 'C', len: 40}, {name: 'xacminh', type: 'C', len: 254}];
  if (cfg.zone) addShp('layers/SanBay', zoneRecs(recs).map((r, i) => ({polys: tf(polysOf(r.geom)), attrs: {id: i + 1, id_image: id}})),
    [{name: 'id', type: 'N', len: 10}, {name: 'id_image', type: 'C', len: 80}]);
  addShp('layers/BOX', [{polys: tf([[[[0, 0], [img.w, 0], [img.w, img.h], [0, img.h], [0, 0]]]]), attrs: {id: 1, id_image: id, class_num: 0, class_name: 'BOX'}}], F_LAYER.slice(0, 4));
  const cls = classRecs(recs).filter(r => clsByNum(r.cls));
  cfg.classes.forEach(c => {
    const mine = cls.filter(r => r.cls === c.num);
    addShp('layers/' + c.code, mine.map((r, i) => ({polys: tf(polysOf(r.geom)), attrs: {id: i + 1, id_image: id, class_num: c.num, class_name: c.code, xacminh: r.xacminh}})), F_LAYER);
  });
  const bg = backgroundPolys(img, recs) || [];
  addShp('layers/VungNen', bg.map((p, i) => ({polys: tf([p]), attrs: {id: i + 1}})), [{name: 'id', type: 'N', len: 10}]);
  // 3) nhãn gộp
  const F_LABEL = [{name: 'ID', type: 'N', len: 10}, {name: 'ID_IMAGE', type: 'C', len: 80}, {name: 'CLASS_NUM', type: 'N', len: 10},
    {name: 'CLASS_NAME', type: 'C', len: 40}, {name: 'ZONE', type: 'C', len: 6}, {name: 'XACMINH', type: 'C', len: 254}];
  const rows = cls.map(r => ({r, c: clsByNum(r.cls)})).sort((a, b) => a.c.num - b.c.num || a.r.fid - b.r.fid);
  const nen = nenNum(), label = rows.map(({r, c}, i) => ({polys: tf(polysOf(r.geom)),
    attrs: {ID: i + 1, ID_IMAGE: id, CLASS_NUM: c.num, CLASS_NAME: c.code, ZONE: zoneFor(img, r.geom, zp), XACMINH: r.xacminh}}));
  bg.forEach(p => label.push({polys: tf([p]), attrs: {ID: label.length + 1, ID_IMAGE: id, CLASS_NUM: nen, CLASS_NAME: 'VungNen', ZONE: zoneFor(img, {type: 'Polygon', coordinates: p}, zp), XACMINH: ''}}));
  addShp(`label/${id}_label`, label, F_LABEL);
  // 4) mask
  const {mask, zone} = buildMasks(img, recs);
  files[`mask/${id}_mask.tif`] = writeGeoTiff({w: img.w, h: img.h, spp: 1, data: mask, geo, nodata: 0});
  if (zone) files[`mask/${id}_zone.tif`] = writeGeoTiff({w: img.w, h: img.h, spp: 1, data: zone, geo, nodata: 0});
  // 5) siêu dữ liệu và QC
  const qc = img.qc && !img.qc.cu ? img.qc : runQC(img, recs);
  const counts = {}; cls.forEach(r => { const c = clsByNum(r.cls); counts[c.code] = (counts[c.code] || 0) + 1; });
  const canon = JSON.stringify(classRecs(recs).concat(zoneRecs(recs)).map(r => [r.cls, r.geom.coordinates, r.xacminh || '']).sort((a, b) => a[0] - b[0] || JSON.stringify(a[1]).localeCompare(JSON.stringify(b[1]))));
  // content_sha256 tính từ chính file nhãn trong gói (label.shp, label.dbf, SanBay) nên cùng nhãn thì cùng mã trên mọi máy,
  // kể cả sau khi nhập gói sang máy khác. Bỏ 3 byte ngày ghi trong đầu file .dbf. Cách cũ (shaCu) chỉ để so với lần nộp trước 1.3.3.
  const boNgay = b => { const c = b.slice(); c[1] = c[2] = c[3] = 0; return c; };
  const phan = [files[`label/${id}_label.shp`], boNgay(files[`label/${id}_label.dbf`])];
  if (files['layers/SanBay.shp']) phan.push(files['layers/SanBay.shp'], boNgay(files['layers/SanBay.dbf']));
  phan.push(enc.encode('vung=' + (cfg.zone ? img.zone || '' : '')));
  const gop = new Uint8Array(phan.reduce((s, b) => s + b.length, 0)); phan.reduce((o, b) => (gop.set(b, o), o + b.length), 0);
  const meta = {id_image: id, file_goc: img.name, trang_thai: img.status, nguoi_gan: who.nv || null, lo: who.lo || null,
    vung: cfg.zone ? img.zone : null, bo_lop: cfg.preset, kich_thuoc: [img.w, img.h],
    he_toa_do: geo.epsg ? (laMaEpsg(geo.epsg) ? `EPSG:${geo.epsg}` : `Tự định nghĩa: ${crsDef(geo.epsg)?.name || ''}`) : null,
    he_toa_do_wkt: prj || null,
    toa_do: {fake: 'gia_theo_ma_anh', georef: 'dinh_vi_tay', reproj: 'doi_he'}[geo.src] || 'goc',
    dinh_vi: img.geo?.src === 'georef' ? {he: `EPSG:${img.geo.epsg}`, kieu: img.geo.kieu, so_diem: img.geo.gcp.length, rmse_m: img.geo.rmse_m, diem: img.geo.gcp} : null,
    doi_he_toa_do: geo.src === 'reproj' ? {tu: `EPSG:${geo.from}`, sang: `EPSG:${geo.epsg}`, sai_so_toi_da_m: Math.round(geo.maxErrM * 1000) / 1000} : null,
    phut_gan: img.minutes, so_doi_tuong: counts, lop_da_ra: [...new Set([...img.reviewed, ...cls.map(r => r.cls)])].sort((a, b) => a - b),
    ai_ve_san: img.prelabel || null, content_sha256: await sha256Hex(gop),
    tao_luc: img.created, chot_luc: img.finalized, lich_su: img.history, cong_cu: `AirLabel ${APP_VERSION}`, phien_ban_cong_cu: APP_VERSION};
  files[`meta/${id}.json`] = enc.encode(JSON.stringify(meta, null, 2));
  // Số đối tượng trong QC của app (#fid) đổi sang cột ID của label/<ID>_label.shp (ranh giới: id trong layers/SanBay) để KD1 tra được trong QGIS
  // và để máy nào xuất cũng ra cùng nội dung.
  const idOf = new Map(rows.map(({r}, i) => [r.fid, i + 1])), sbOf = new Map(zoneRecs(recs).map((r, i) => [r.fid, i + 1]));
  const doiSo = m => m.replace(/#(\d+)/g, (s, n) => idOf.has(+n) ? `ID ${idOf.get(+n)}` : sbOf.has(+n) ? `SanBay id ${sbOf.get(+n)}` : s);
  const xep = list => list.map(e => ({m: doiSo(e.m), k: idOf.get(e.fid) ?? (sbOf.has(e.fid) ? 0 : -1)})).sort((a, b) => a.k - b.k || a.m.localeCompare(b.m)).map(e => e.m);
  files[`meta/${id}_qc.json`] = enc.encode(JSON.stringify({id_image: id, kiem_luc: qc.at, loi: xep(qc.errors), canh_bao: xep(qc.warnings),
    ghi_chu: `Số sau "ID" là cột ID trong label/${id}_label.shp`}, null, 2));
  // 6) ảnh xem trước
  files[`preview/${id}_overlay.png`] = await overlayPng(img, recs, canvas, mask);
  // 7) dự án QGIS mở sẵn ảnh và các lớp (Hình 8, thư mục qgis/)
  files[`qgis/${id}.qgz`] = await qgzFor(id, geo.epsg, new Set(cls.map(r => clsByNum(r.cls).code)), cfg.zone && zoneRecs(recs).length > 0);
  return {files, qc, meta, shaCu: await sha256Hex(enc.encode(canon))};
}
async function manifestFor(files){
  const list = [];
  for (const [p, data] of Object.entries(files).sort()) {
    const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
    list.push({path: p, size: bytes.length, sha256: await sha256Hex(bytes)});
  }
  return enc.encode(JSON.stringify({tao_luc: nowISO(), so_file: list.length, files: list}, null, 2));
}

/* ============================== Lưu file cho người dùng ============================== */
const downloadsP = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function offerFile(name, blob){
  const dl = await downloadsP;
  if (dl) {
    try { await dl.save({filename: name, data: blob}); return 'saved'; }
    catch (e) { if (e?.code === 'declined') return 'declined'; throw new Error(e?.message || e?.code || 'không lưu được'); }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return 'saved';
}

/* ============================== Xuất ============================== */
function snapshotCur(){ if (cur) cur.feats = [...feats.values()].map(serialize); }
async function pixelsOf(img){
  if (img === cur && curPixels) return curPixels.canvas;
  if (!img.blob) img.blob = await IDB.get('blob', img.id);
  if (!img.blob) throw new Error(`Không còn ảnh gốc của ${img.id} trong trình duyệt, hãy thêm lại ảnh.`);
  return (await decodeImage(img.blob, img.name)).canvas;
}
/* Gói V2 và gói nộp phải giống nhau trên mọi máy: so cấu hình lớp đang dùng với chuẩn Quy trình V2 (PRESETS.v2).
   Trả về {chan: [...] những điểm làm sai cấu trúc gói/mask/QC, luu_y: [...] chỉ khác màu hoặc tên hiển thị}. */
function lechChuanV2(){
  const P = PRESETS.v2, chan = [], luu_y = [];
  if (!cfg.zone) chan.push('đang tắt ranh giới sân bay (gói sẽ thiếu SanBay và mask vùng)');
  if (cfg.ignore !== P.ignore || nenNum() !== P.nen) chan.push(`mã Ignore/VungNen là ${cfg.ignore}/${nenNum()}, chuẩn là ${P.ignore}/${P.nen}`);
  const k = c => [c.num, c.code, c.geom, c.ev, c.tier, c.ord, !!c.air, c.min].join('|');
  const mine = new Map(cfg.classes.map(c => [c.num, c])), std = new Set(P.classes.map(c => c.num));
  P.classes.forEach(c => {
    const m = mine.get(c.num);
    if (!m) chan.push(`thiếu lớp ${c.num} ${c.code}`);
    else if (k(m) !== k(c)) chan.push(m.code !== c.code ? `lớp ${c.num} đổi mã ${c.code} → ${m.code}` : `lớp ${c.num} ${c.code} đổi thuộc tính (hình học, bằng chứng, tầng vẽ hoặc diện tích tối thiểu)`);
    else if (m.color.toLowerCase() !== c.color.toLowerCase() || m.name !== c.name) luu_y.push(`${c.num} ${c.code}`);
  });
  cfg.classes.forEach(c => { if (!std.has(c.num)) chan.push(`thêm lớp ${c.num} ${c.code}`); });
  return {chan, luu_y};
}
/* Xuất: chỉ một dạng duy nhất, gói nộp kiểm duyệt theo Quy trình V2 mục 8.3 (Hình 8, Bảng 14):
   1_NopBai/<mã người gán>/<lô>/<mã ảnh>/ gồm manifest.json, image/, layers/, label/, mask/, meta/, preview/, qgis/. Chỉ ảnh đã chốt. */
async function doExport(){
  if (!LIBS.zip) { toast('Thiếu thư viện nén zip (cần Internet khi mở trang).', 'bad'); return; }
  const nv = $('#outNV').value.trim(), lo = $('#outLo').value.trim(), scope = $('#outScope').value;
  if (!/^[A-Za-z0-9]+$/.test(nv)) { toast('Mã người gán: chữ và số, không dấu, không khoảng trắng, ví dụ NV01.', 'warn'); $('#outNV').focus(); return; }
  if (!/^[A-Za-z]{1,3}\d{2,3}(_v\d{2})?$/.test(lo)) { toast('Lô theo dạng B01, B02; nộp lại sau khi sửa dùng B01_v02 (Quy trình V2 mục 8.4).', 'warn'); $('#outLo').focus(); return; }
  const lech = lechChuanV2();
  if (lech.chan.length) {
    const el = $('#outLog'); el.hidden = false;
    el.textContent = 'Không xuất gói nộp: bộ lớp trên máy này khác chuẩn Quy trình V2, gói sẽ không giống máy khác.\n- ' + lech.chan.join('\n- ')
      + '\nCách sửa: Danh mục lớp → chọn bộ "Sân bay V2 – 26 đối tượng" (trả cả bộ lớp và ranh giới sân bay về chuẩn), hoặc Cài đặt → bật "Dùng ranh giới sân bay và cột ZONE" nếu chỉ tắt mục đó. Rồi xuất lại.';
    toast('Bộ lớp khác chuẩn Quy trình V2 nên không xuất gói nộp. Xem chi tiết ở khung kết quả.', 'bad', 9000); return;
  }
  snapshotCur(); if (cur) await saveCurrent();
  let list = [...images.values()].filter(i => i.status === 'Cho_KD1');
  if (scope === 'cur') list = cur && cur.status === 'Cho_KD1' ? [cur] : [];
  if (!list.length) { toast(scope === 'cur' ? 'Ảnh đang mở chưa chốt. Chốt ảnh (tab Chốt ảnh) rồi mới nộp được.' : 'Chưa có ảnh nào đã chốt để nộp.', 'warn'); return; }
  const zip = new JSZip(), log = [], who = {nv, lo};
  if (lech.luu_y.length) log.push(`Lưu ý: màu hoặc tên hiển thị của ${lech.luu_y.length} lớp khác chuẩn V2 (${lech.luu_y.slice(0, 4).join(', ')}${lech.luu_y.length > 4 ? '…' : ''}): dữ liệu nhãn và mask vẫn đúng chuẩn, chỉ ảnh xem trước và màu trong QGIS khác.`);
  if (+prefs.outCrs) log.push(`Lưu ý: đang bật đổi hệ tọa độ khi xuất sang EPSG:${prefs.outCrs} (Cài đặt). Mọi người trong nhóm cần cùng cài đặt này thì gói mới giống nhau.`);
  let nop = 0;
  try {
    for (let k = 0; k < list.length; k++) {
      const img = list[k];
      busy(`Đang đóng gói ${img.id}`, k / list.length, `${k + 1}/${list.length}`); await tick();
      const recs = img.feats || [];
      const canvas = await pixelsOf(img);
      const pkg = await buildImagePackage(img, recs, canvas, who);
      // Quy tắc 10: đã nộp ở lô này mà nội dung nhãn đổi thì phải nộp bằng nhãn lô mới
      const sha = pkg.meta.content_sha256, prevSub = (img.nop || []).find(s => s.lo === lo);
      if (prevSub && prevSub.sha === pkg.shaCu) prevSub.sha = sha;            // lần nộp ghi bằng mã cũ (trước 1.3.3): đổi sang mã mới
      if (prevSub && prevSub.sha !== sha) {
        log.push(`${img.id}: đã nộp ở lô ${lo} và nhãn đã sửa sau đó, cần nộp với nhãn lô mới (ví dụ ${lo.replace(/_v\d+$/, '')}_v02).`);
        continue;
      }
      const base = `1_NopBai/${nv}/${lo}/${img.id}/`;
      Object.entries(pkg.files).forEach(([p, d]) => zip.file(base + p, d, {date: NGAY_CO_DINH}));
      zip.file(base + 'manifest.json', await manifestFor(pkg.files), {date: NGAY_CO_DINH});
      if (!prevSub) { (img.nop ||= []).push({lo, nv, sha, t: nowISO()}); img.history.push({t: nowISO(), su_kien: 'nop', lo, nguoi_gan: nv}); persistState(img); }
      nop++;
      log.push(`${img.id}: ${classRecs(recs).length} đối tượng, QC ${pkg.qc.errors.length} lỗi, ${pkg.qc.warnings.length} cảnh báo.`);
    }
    if (!nop) { busy(null); log.push('Không có ảnh nào để đóng gói.'); const el0 = $('#outLog'); el0.hidden = false; el0.textContent = log.join('\n'); toast('Không có ảnh nào nộp được. Xem khung kết quả.', 'warn', 7000); return; }
    const blob = await zip.generateAsync({type: 'blob', compression: 'DEFLATE', compressionOptions: {level: 6}},
      m => busy('Đang nén', m.percent / 100, m.currentFile || ''));
    busy(null);
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1_');
    const name = `AirLabel_NopBai_${nv}_${lo}_${stamp}.zip`;
    if (server && $('#outDest').value === 'server') {
      const r = await fetch('/api/al/luu?ten=' + encodeURIComponent(name), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}, body: blob});
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.loi || 'máy chủ từ chối');
      log.push(`Đã lưu vào ${j.thu_muc}`);
      toast((IN_APP ? 'Đã lưu gói vào máy: ' : 'Đã lưu gói vào máy chủ: ') + j.thu_muc, 'ok', 7000);
      if (IN_APP) { lastOutDir = j.thu_muc; $('#openOutRow').hidden = false; }
    } else {
      const st = await offerFile(name, blob);
      log.push(st === 'declined' ? 'Đã hủy lưu file.' : `Đã tải về ${name} (${nf1.format(blob.size / 1048576)} MB).`);
      if (st !== 'declined') toast(`Đã tạo ${name}.`, 'ok');
    }
  } catch (err) {
    busy(null);
    log.push('Lỗi: ' + (err.message || err));
    toast('Xuất không thành công: ' + (err.message || err), 'bad', 8000);
  }
  const el = $('#outLog'); el.hidden = false; el.textContent = log.join('\n');
}
