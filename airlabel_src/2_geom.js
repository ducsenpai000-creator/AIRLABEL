/* ============================== Hình học (tọa độ pixel, y hướng xuống) ============================== */
function ringArea(r){
  let s = 0;
  for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
const polyArea = p => p.length ? Math.abs(ringArea(p[0])) - p.slice(1).reduce((s, h) => s + Math.abs(ringArea(h)), 0) : 0;
const geomArea = g => polysOf(g).reduce((s, p) => s + polyArea(p), 0);
function geomBBox(g){
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  polysOf(g).forEach(p => p[0].forEach(([x, y]) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }));
  return [x0, y0, x1, y1];
}
const bboxHit = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
function convexHull(pts){
  const p = [...new Map(pts.map(q => [q[0] + ',' + q[1], q])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
/* Hình chữ nhật xoay có diện tích nhỏ nhất ôm các điểm (dò theo từng cạnh của bao lồi). */
function minAreaRect(pts){
  const h = convexHull(pts);
  if (h.length < 3) return null;
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!len) continue;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of h) { const u = q[0] * ux + q[1] * uy, v = -q[0] * uy + q[1] * ux; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = {area, ux, uy, u0, u1, v0, v1};
  }
  const {ux, uy, u0, u1, v0, v1} = best;
  const P = (u, v) => [Math.round((u * ux - v * uy) * 100) / 100, Math.round((u * uy + v * ux) * 100) / 100];
  return {area: best.area, corners: [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)]};
}
function bboxRatio(g){
  const pts = polysOf(g).flatMap(p => p[0]);
  const m = minAreaRect(pts);
  return m && m.area > 0 ? geomArea(g) / m.area : 0;
}
const clipSafe = (fn, ...a) => { try { return polygonClipping[fn](...a); } catch { return null; } };

/* Tô polygon vào lưới pixel theo tâm pixel, quy tắc chẵn-lẻ (lỗ được chừa ra). */
function fillPolys(buf, W, H, polys, val){
  for (const poly of polys) {
    const edges = []; let minY = Infinity, maxY = -Infinity;
    for (const ring of poly) {
      for (let i = 0, n = ring.length; i < n; i++) {
        const a = ring[i], b = ring[(i + 1) % n];
        if (a[1] < minY) minY = a[1]; if (a[1] > maxY) maxY = a[1];
        if (a[1] === b[1]) continue;
        edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1]] : [b[0], b[1], a[0], a[1]]);
      }
    }
    const y0 = Math.max(0, Math.floor(minY - 0.5)), y1 = Math.min(H - 1, Math.ceil(maxY));
    const xs = [];
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5; xs.length = 0;
      for (const e of edges) if (yc >= e[1] && yc < e[3]) xs.push(e[0] + (yc - e[1]) * (e[2] - e[0]) / (e[3] - e[1]));
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        let xa = Math.ceil(xs[k] - 0.5), xb = Math.ceil(xs[k + 1] - 0.5) - 1;
        if (xa < 0) xa = 0; if (xb > W - 1) xb = W - 1;
        for (let x = xa, o = y * W + xa; x <= xb; x++, o++) buf[o] = val;
      }
    }
  }
}

/* ============================== Vùng sân bay (ZONE) ============================== */
const zoneRecs = recs => recs.filter(r => r.cls === ZONE_CLS);
const classRecs = recs => recs.filter(r => r.cls !== ZONE_CLS);
function zoneFor(img, geom, zp){
  if (!cfg.zone) return '';
  if (img.zone === 'all_inside') return 'TRONG';
  if (img.zone === 'all_outside') return 'NGOAI';
  if (!zp.length) return '';
  const a = geomArea(geom); if (!a) return 'NGOAI';
  const inter = clipSafe('intersection', polysOf(geom), zp);
  const f = inter ? inter.reduce((s, p) => s + polyArea(p), 0) / a : 0;
  return f >= 0.95 ? 'TRONG' : f <= 0.05 ? 'NGOAI' : 'BIEN';
}
const zonePolysOf = recs => zoneRecs(recs).flatMap(r => polysOf(r.geom));

/* ============================== Mask và vùng nền ============================== */
function buildMasks(img, recs){
  const W = img.w, H = img.h, nen = nenNum();
  const mask = new Uint8Array(W * H).fill(nen);
  const order = classRecs(recs).map(r => ({r, c: clsByNum(r.cls)})).filter(x => x.c).sort((a, b) => burnRank(a.c) - burnRank(b.c));
  order.forEach(({r, c}) => fillPolys(mask, W, H, polysOf(r.geom), c.num));
  let zone = null;
  if (cfg.zone) {
    zone = new Uint8Array(W * H).fill(img.zone === 'all_inside' ? 1 : 2);
    if (img.zone === 'polygon') fillPolys(zone, W, H, zonePolysOf(recs), 1);
  }
  return {mask, zone};
}
function backgroundPolys(img, recs){
  const frame = [[[0, 0], [img.w, 0], [img.w, img.h], [0, img.h], [0, 0]]];
  const all = classRecs(recs).filter(r => clsByNum(r.cls)).map(r => polysOf(r.geom));
  if (!all.length) return [frame];
  return clipSafe('difference', frame, ...all);
}

/* ============================== QC khi chốt ảnh (Quy trình V2, Bảng 16) ============================== */
function runQC(img, recs){
  const errors = [], warnings = [];
  const E = (m, fid) => errors.push({m, fid}), Wn = (m, fid) => warnings.push({m, fid});
  const cls = classRecs(recs);
  if (cfg.zone) {
    if (!img.zone) E('Chưa khai báo vùng sân bay: chọn Có ranh giới, Toàn trong hoặc Toàn ngoài.');
    else if (img.zone === 'polygon' && !zoneRecs(recs).length) E('Đã chọn “Có ranh giới” nhưng chưa vẽ ranh giới sân bay (công cụ S).');
    zoneRecs(recs).forEach(r => {                     // ranh giới sân bay (AOI) tối đa 20 nút: nhiều nút làm kéo chỉnh nặng máy
      const n = polysOf(r.geom).reduce((s, p) => s + p.reduce((t, ring) => t + Math.max(0, ring.length - 1), 0), 0);
      if (n > 20) Wn(`Ranh giới sân bay có ${n} nút, quy định tối đa 20 nút: chọn ranh giới rồi giữ chuột phải rê qua các nút thừa để xóa.`, r.fid);
    });
  }
  if (!img.geo) E('Ảnh chưa có tọa độ: Quy trình V2 dùng ảnh TIF có tọa độ. Mở file TIF có tọa độ, hoặc bấm Định vị ảnh trên bản đồ nền (tab Đối tượng).');
  else if (img.geo && !img.geo.epsg) E('GeoTIFF không ghi hệ tọa độ nên không tạo được file .prj đúng hệ tọa độ ảnh.');
  else if (img.geo?.epsg && !prjFor(exportGeo(img).epsg)) E(`App chưa có định nghĩa ${nhanHe(img.geo.epsg)} nên gói xuất sẽ thiếu file .prj (Quy trình V2 mục 8.4). Báo người phụ trách để bổ sung hệ này.`);
  // Diện tích tối thiểu của lớp đặt theo ảnh dự án (file ghi 0,665 m/px): ảnh có tọa độ thật khác độ phân giải thì quy đổi để giữ đúng diện tích mặt đất
  const ts = realGeo(img.geo) ? geoThongSo(img.geo, img.w, img.h) : null, GSD_CHUAN = 0.665;
  const heSoMin = ts ? Math.min(20, Math.max(0.05, (GSD_CHUAN * GSD_CHUAN) / (ts.mx * ts.my))) : 1;
  const present = new Set(cls.map(r => r.cls));
  const notRev = cfg.classes.filter(c => !present.has(c.num) && !img.reviewed.includes(c.num));
  if (notRev.length) E(`Chưa xác nhận đã rà ${notRev.length} lớp: ${notRev.slice(0, 6).map(c => c.code).join(', ')}${notRev.length > 6 ? '…' : ''} (tab Lớp).`);
  const zp = zonePolysOf(recs);
  const info = [];
  cls.forEach(r => {
    const c = clsByNum(r.cls);
    if (!c) { E(`Vùng #${r.fid} chưa gán lớp.`, r.fid); return; }
    const polys = polysOf(r.geom);
    const bad = !polys.length || polys.some(p => !p[0] || new Set(p[0].map(q => q.join(','))).size < 3);
    const area = geomArea(r.geom);
    if (bad || area <= 0) { E(`Vùng #${r.fid} (${c.code}) không phải polygon hợp lệ.`, r.fid); return; }
    if (c.geom === 'bbox') { const q = bboxRatio(r.geom); if (q < 0.85) E(`#${r.fid} ${c.code}: khung không phải hình chữ nhật xoay (tỷ lệ ${nf1.format(q)} < 0,85). Dùng nút “Ép khung xoay”.`, r.fid); }
    if (c.ev === 'bat_buoc' && !String(r.xacminh || '').trim()) E(`#${r.fid} ${c.code}: lớp bắt buộc bằng chứng nhưng XACMINH đang trống.`, r.fid);
    const minPx = c.min * heSoMin;
    if (c.min && area < minPx) Wn(Math.abs(heSoMin - 1) > 0.05
      ? `#${r.fid} ${c.code}: mảnh nhỏ ${nf0.format(area)} px² (≈ ${nf1.format(area * ts.mx * ts.my)} m²) < tối thiểu ${nf0.format(minPx)} px² (≈ ${nf1.format(c.min * GSD_CHUAN * GSD_CHUAN)} m², quy theo độ phân giải ảnh).`
      : `#${r.fid} ${c.code}: mảnh nhỏ ${nf0.format(area)} px² < ${c.min} px² tối thiểu.`, r.fid);
    const bb = geomBBox(r.geom);
    if (bb[0] < -0.5 || bb[1] < -0.5 || bb[2] > img.w + 0.5 || bb[3] > img.h + 0.5) Wn(`#${r.fid} ${c.code}: có phần nằm ngoài khung ảnh.`, r.fid);
    const z = zoneFor(img, r.geom, zp);
    if (c.air && z === 'NGOAI') Wn(`#${r.fid} ${c.code}: lớp chỉ thuộc sân bay nhưng nằm ngoài vùng sân bay.`, r.fid);
    if (z === 'BIEN') Wn(`#${r.fid} ${c.code}: nằm vắt qua ranh giới sân bay (ZONE = BIEN), KD1 xem lại.`, r.fid);
    info.push({r, c, area, bb});
  });
  for (let i = 0; i < info.length; i++) for (let j = i + 1; j < info.length; j++) {
    const a = info[i], b = info[j];
    if (a.c.tier !== b.c.tier || a.c.tier === 9 || !bboxHit(a.bb, b.bb)) continue;
    const inter = clipSafe('intersection', polysOf(a.r.geom), polysOf(b.r.geom));
    const ia = inter ? inter.reduce((s, p) => s + polyArea(p), 0) : 0;
    if (ia > 0.05 * Math.min(a.area, b.area)) Wn(`#${a.r.fid} ${a.c.code} và #${b.r.fid} ${b.c.code} cùng tầng chồng nhau ${nf0.format(ia / Math.min(a.area, b.area) * 100)}%.`, a.r.fid);
  }
  return {at: nowISO(), errors, warnings, ok: !errors.length};
}

/* Bản "đã khoét" của danh sách nhãn (không đổi dữ liệu gốc): vùng normal bớt đi phần nằm trong ranh giới sân bay; dùng khi xuất gói. */
function capNormalRecs(recs){
  if (cfg.ignore == null || !window.polygonClipping) return recs;
  const zones = zoneRecs(recs).flatMap(r => polysOf(r.geom));
  if (!zones.length) return recs;
  const out = [];
  for (const r of recs) {
    if (r.cls !== cfg.ignore) { out.push(r); continue; }
    let res; try { res = polygonClipping.difference(polysOf(r.geom), zones); } catch { out.push(r); continue; }
    if (geomArea(r.geom) - res.reduce((a, p) => a + polyArea(p), 0) < 0.5) { out.push(r); continue; }
    if (res.length) out.push({...r, geom: geomFromPolys(res)});
  }
  return out;
}
