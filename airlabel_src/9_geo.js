/* ============================== Hệ tọa độ: WGS 84, VN-2000, UTM, Web Mercator (không cần thư viện ngoài) ============================== */
// Ellipsoid WGS 84 (VN-2000 cũng dùng ellipsoid này, chỉ khác gốc datum -> dịch bằng 7 tham số).
const GEO_A = 6378137, GEO_F = 1 / 298.257223563, GEO_E2 = GEO_F * (2 - GEO_F), GEO_EP2 = GEO_E2 / (1 - GEO_E2);
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
// EPSG:4756 -> WGS 84, quy ước position vector (như +towgs84 của PROJ): dx, dy, dz (m), rx, ry, rz (giây), ds (ppm)
const VN2000_TOWGS84 = [-191.90441429, -39.30318279, -111.45032835, 0.00928836, -0.01975479, 0.00427372, 0.252906278];
const GCS_VN2000 = 'GEOGCS["GCS_VN_2000",DATUM["D_Vietnam_2000",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
const tmWkt = (name, gcs, cm, k0, fn) => `PROJCS["${name}",${gcs},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",${fn.toFixed(1)}],PARAMETER["Central_Meridian",${cm.toFixed(1)}],PARAMETER["Scale_Factor",${k0}],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;
/* Các hệ hỗ trợ đổi qua lại. Trả null nếu chưa hỗ trợ. */
function crsDef(epsg){
  epsg = +epsg;
  if (epsg === 4326) return {name: 'WGS 84 (độ)', geog: true, datum: 'wgs84'};
  if (epsg === 4756) return {name: 'VN-2000 (độ)', geog: true, datum: 'vn2000', wkt: GCS_VN2000};
  if (epsg === 3857) return {name: 'WGS 84 / Web Mercator', merc: true, datum: 'wgs84'};
  let m = /^32([67])(\d{2})$/.exec(String(epsg));
  if (m && +m[2] >= 1 && +m[2] <= 60) {
    const z = +m[2], north = m[1] === '6';
    return {name: `WGS 84 / UTM ${z}${north ? 'N' : 'S'}`, datum: 'wgs84', tm: {cm: -183 + 6 * z, k0: 0.9996, fe: 500000, fn: north ? 0 : 10000000}};
  }
  const VN = {3405: 48, 3406: 49};
  if (VN[epsg]) {
    const z = VN[epsg], cm = -183 + 6 * z;
    return {name: `VN-2000 / UTM ${z}N`, datum: 'vn2000', tm: {cm, k0: 0.9996, fe: 500000, fn: 0}, wkt: tmWkt(`VN_2000_UTM_Zone_${z}N`, GCS_VN2000, cm, 0.9996, 0)};
  }
  return null;
}
const OUT_CRS = [4326, 32648, 32649, 3405, 3406, 4756, 3857];
/* Transverse Mercator theo công thức Snyder (USGS PP 1395), sai số cỡ mm trong múi chiếu. */
function tmFwd(lat, lon, p){
  const e2 = GEO_E2, e4 = e2 * e2, e6 = e4 * e2, ph = lat * D2R;
  const s = Math.sin(ph), c = Math.cos(ph), t = Math.tan(ph);
  const N = GEO_A / Math.sqrt(1 - e2 * s * s), T = t * t, C = GEO_EP2 * c * c, A = (lon - p.cm) * D2R * c;
  const M = GEO_A * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * ph - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * ph)
    + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * ph) - (35 * e6 / 3072) * Math.sin(6 * ph));
  const x = p.fe + p.k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * GEO_EP2) * A ** 5 / 120);
  const y = p.fn + p.k0 * (M + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * GEO_EP2) * A ** 6 / 720));
  return [x, y];
}
function tmInv(x, y, p){
  const e2 = GEO_E2, e4 = e2 * e2, e6 = e4 * e2;
  const M = (y - p.fn) / p.k0, mu = M / (GEO_A * (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1);
  const C1 = GEO_EP2 * c * c, T1 = t * t, N1 = GEO_A / Math.sqrt(1 - e2 * s * s), R1 = GEO_A * (1 - e2) / (1 - e2 * s * s) ** 1.5;
  const D = (x - p.fe) / (N1 * p.k0);
  const lat = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * GEO_EP2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * GEO_EP2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = p.cm * D2R + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * GEO_EP2 + 24 * T1 * T1) * D ** 5 / 120) / c;
  return [lat * R2D, lon * R2D];
}
/* Dịch datum 7 tham số qua tọa độ địa tâm (độ cao lấy 0). */
function helmert([lon, lat], prm, inverse){
  const ph = lat * D2R, la = lon * D2R, s = Math.sin(ph);
  const N = GEO_A / Math.sqrt(1 - GEO_E2 * s * s);
  const X = N * Math.cos(ph) * Math.cos(la), Y = N * Math.cos(ph) * Math.sin(la), Z = N * (1 - GEO_E2) * s;
  const k = inverse ? -1 : 1, AS = Math.PI / 648000;
  const [tx, ty, tz] = prm.slice(0, 3).map(v => v * k), [rx, ry, rz] = prm.slice(3, 6).map(v => v * AS * k), sc = 1 + prm[6] * 1e-6 * k;
  const X2 = tx + sc * (X - rz * Y + ry * Z), Y2 = ty + sc * (rz * X + Y - rx * Z), Z2 = tz + sc * (-ry * X + rx * Y + Z);
  const pp = Math.hypot(X2, Y2), lon2 = Math.atan2(Y2, X2);
  let lat2 = Math.atan2(Z2, pp * (1 - GEO_E2));
  for (let i = 0; i < 6; i++) {
    const n = GEO_A / Math.sqrt(1 - GEO_E2 * Math.sin(lat2) ** 2), h = pp / Math.cos(lat2) - n;
    lat2 = Math.atan2(Z2, pp * (1 - GEO_E2 * n / (n + h)));
  }
  return [lon2 * R2D, lat2 * R2D];
}
/* [x, y] trong hệ epsg -> [kinh độ, vĩ độ] WGS 84, và ngược lại. */
function toWgs(epsg, [x, y]){
  const d = crsDef(epsg); if (!d) return null;
  let ll;
  if (d.geog) ll = [x, y];
  else if (d.merc) ll = [x / GEO_A * R2D, (2 * Math.atan(Math.exp(y / GEO_A)) - Math.PI / 2) * R2D];
  else { const [la, lo] = tmInv(x, y, d.tm); ll = [lo, la]; }
  return d.datum === 'vn2000' ? helmert(ll, VN2000_TOWGS84, false) : ll;
}
function fromWgs(epsg, ll){
  const d = crsDef(epsg); if (!d) return null;
  const [lon, lat] = d.datum === 'vn2000' ? helmert(ll, VN2000_TOWGS84, true) : ll;
  if (d.geog) return [lon, lat];
  if (d.merc) return [lon * D2R * GEO_A, Math.log(Math.tan(Math.PI / 4 + lat * D2R / 2)) * GEO_A];
  return tmFwd(lat, lon, d.tm);
}
const utmFor = (lon, lat) => (lat >= 0 ? 32600 : 32700) + Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));

/* ============================== Biến đổi pixel -> tọa độ (geotransform kiểu GDAL) ============================== */
const gtOf = geo => geo.gt || [geo.ox, geo.rx, 0, geo.oy, 0, geo.ry];
const gtApply = (g, [c, r]) => [g[0] + c * g[1] + r * g[2], g[3] + c * g[4] + r * g[5]];
const gtPixSize = g => Math.sqrt(Math.abs(g[1] * g[5] - g[2] * g[4]));
function solveN(A, b){                                  // khử Gauss có chọn trụ; null nếu suy biến
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = i + 1; k < n; k++) { const f = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return x;
}
function lsq(rows, vals){                               // bình phương tối thiểu: rows·x ≈ vals
  const n = rows[0].length, A = Array.from({length: n}, () => new Array(n).fill(0)), b = new Array(n).fill(0);
  rows.forEach((r, k) => { for (let i = 0; i < n; i++) { b[i] += r[i] * vals[k]; for (let j = 0; j < n; j++) A[i][j] += r[i] * r[j]; } });
  return solveN(A, b);
}
/* Khớp pixel [cột, hàng] -> [X, Y]. mode 'north': ảnh thẳng hướng bắc (dịch + tỷ lệ, ≥2 điểm); 'affine': có xoay, nghiêng (≥3 điểm). */
function fitAffine(pairs, mode){
  if (pairs.length < (mode === 'affine' ? 3 : 2)) return null;
  // trừ trọng tâm để hệ phương trình ổn định với tọa độ lớn (UTM cỡ 10^6)
  const n = pairs.length, mc = pairs.reduce((s, p) => s + p.px[0], 0) / n, mr = pairs.reduce((s, p) => s + p.px[1], 0) / n;
  const mx = pairs.reduce((s, p) => s + p.q[0], 0) / n, my = pairs.reduce((s, p) => s + p.q[1], 0) / n;
  let g;
  if (mode === 'affine') {
    const rows = pairs.map(p => [1, p.px[0] - mc, p.px[1] - mr]);
    const ax = lsq(rows, pairs.map(p => p.q[0] - mx)), ay = lsq(rows, pairs.map(p => p.q[1] - my));
    if (!ax || !ay) return null;
    g = [mx + ax[0] - ax[1] * mc - ax[2] * mr, ax[1], ax[2], my + ay[0] - ay[1] * mc - ay[2] * mr, ay[1], ay[2]];
  } else {
    const ax = lsq(pairs.map(p => [1, p.px[0] - mc]), pairs.map(p => p.q[0] - mx)), ay = lsq(pairs.map(p => [1, p.px[1] - mr]), pairs.map(p => p.q[1] - my));
    if (!ax || !ay) return null;
    g = [mx + ax[0] - ax[1] * mc, ax[1], 0, my + ay[0] - ay[1] * mr, 0, ay[1]];
  }
  const res = pairs.map(p => { const [x, y] = gtApply(g, p.px); return Math.hypot(x - p.q[0], y - p.q[1]); });
  return {gt: g, res, rmse: Math.sqrt(res.reduce((s, v) => s + v * v, 0) / n)};
}
/* Đổi geotransform sang hệ khác: chiếu lưới 7×7 điểm rồi khớp affine; trả sai số lớn nhất (m). Ảnh và mask giữ nguyên lưới pixel. */
function reprojectGT(g, w, h, from, to){
  if (!crsDef(from) || !crsDef(to)) return null;
  const pairs = [];
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
    const px = [w * i / 6, h * j / 6], q = fromWgs(to, toWgs(from, gtApply(g, px)));
    if (!q || !q.every(Number.isFinite)) return null;
    pairs.push({px, q});
  }
  const f = fitAffine(pairs, 'affine'); if (!f) return null;
  const toM = crsDef(to).geog ? 111320 : 1;
  return {gt: f.gt, maxErrM: Math.max(...f.res) * toM};
}
const realGeo = geo => !!(geo && geo.epsg && crsDef(geo.epsg) && (geo.src === 'tif' || geo.src === 'georef'));
const fmtLL = ([lon, lat]) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
function parseLL(s){
  const n = String(s || '').replace(/[°NEne]/g, ' ').match(/-?\d+(?:[.,]\d+)?/g);
  if (!n || n.length < 2) return null;
  let [a, b] = n.slice(0, 2).map(v => +v.replace(',', '.'));
  if (Math.abs(a) > 90 && Math.abs(b) <= 90) [a, b] = [b, a];           // người dùng gõ "kinh độ, vĩ độ"
  return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [a, b] : null;       // [vĩ độ, kinh độ]
}

/* ============================== Hộp thoại định vị ảnh (Georeferencer) ============================== */
const BASEMAPS = {
  esri: {name: 'Ảnh vệ tinh (Esri World Imagery)', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attr: 'Ảnh: Esri, Maxar, Earthstar Geographics'},
  osm: {name: 'Bản đồ OpenStreetMap', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© OpenStreetMap'},
  none: {name: 'Không dùng bản đồ nền', url: null},
};
const gx = {imgMap: null, baseMap: null, tiles: null, img: null, pts: [], fit: null, epsg: null, prev: null, prevLab: null, url: null, own: false, tileOk: 0, tileBad: 0};
const AffineImg = window.L ? L.Layer.extend({
  initialize(url, w, h, toLL, opacity){ Object.assign(this, {url, w, h, toLL, opacity}); },
  onAdd(map){
    const el = this.el = L.DomUtil.create('img', 'geo-prev');
    el.src = this.url; el.style.cssText = `position:absolute;left:0;top:0;width:${this.w}px;height:${this.h}px;transform-origin:0 0;pointer-events:none;opacity:${this.opacity}`;
    map.getPane('geoPrevPane').appendChild(el);
    map.on('zoomend moveend viewreset resize', this.update, this);
    this.update();
  },
  onRemove(map){ this.el.remove(); map.off('zoomend moveend viewreset resize', this.update, this); },
  setOpacity(o){ this.opacity = o; if (this.el) this.el.style.opacity = o; },
  update(){
    const m = this._map; if (!m) return;
    const [p0, p1, p2] = [[0, 0], [this.w, 0], [0, this.h]].map(p => m.latLngToLayerPoint(this.toLL(p)));
    this.el.style.transform = `matrix(${(p1.x - p0.x) / this.w},${(p1.y - p0.y) / this.w},${(p2.x - p0.x) / this.h},${(p2.y - p0.y) / this.h},${p0.x},${p0.y})`;
  },
}) : null;
const gcpIcon = (n, done) => L.divIcon({className: 'gcp' + (done ? ' ok' : ''), html: `<span>${n}</span>`, iconSize: [22, 22], iconAnchor: [11, 11]});

function openGeoref(){
  if (!cur || !cur.w) { toast('Mở một ảnh trước đã.', 'warn'); return; }
  const dlg = $('#dlgGeo'); dlg.showModal();
  $('#geoTitle').textContent = `Định vị ảnh ${cur.id}`;
  if (!gx.baseMap) {
    gx.imgMap = L.map('geoImg', {crs: L.CRS.Simple, minZoom: -6, maxZoom: 6, zoomSnap: 0.25, attributionControl: false, doubleClickZoom: false});
    gx.baseMap = L.map('geoBase', {zoomAnimation: false, maxZoom: 21, doubleClickZoom: false});
    gx.baseMap.createPane('geoPrevPane').style.zIndex = 350;
    gx.baseMap.attributionControl.setPrefix(false);
    gx.imgMap.on('click', e => addGcp('px', [Math.round(e.latlng.lng * 10) / 10, Math.round(-e.latlng.lat * 10) / 10]));
    gx.baseMap.on('click', e => addGcp('ll', [e.latlng.lat, e.latlng.lng]));
    setBasemap(prefs.basemap || 'esri');
  }
  // nạp ảnh đang mở
  if (gx.img !== cur) {
    gx.imgMap.eachLayer(l => gx.imgMap.removeLayer(l)); gx.imgMap._imgLayer = null;
    clearGcpMarkers(); if (gx.prev) { gx.baseMap.removeLayer(gx.prev); gx.prev = null; } if (gx.prevLab) { gx.baseMap.removeLayer(gx.prevLab); gx.prevLab = null; }
    if (gx.own && gx.url) URL.revokeObjectURL(gx.url);
    gx.img = cur; gx.url = null; gx.own = false;
    gx.pts = (cur.geo?.src === 'georef' && cur.geo.gcp ? cur.geo.gcp : []).map(p => ({px: p.px, ll: p.ll}));
    $('#geoMode').value = cur.geo?.src === 'georef' ? cur.geo.kieu || 'north' : 'north';
    $('#geoCrs').value = cur.geo?.src === 'georef' && cur.geo.chon_he !== 'auto' ? String(cur.geo.epsg) : 'auto';
  }
  if (!gx.own) gx.url = overlay?._baseUrl || overlay?._url || null;          // ảnh trên bản đồ chính (URL đổi mỗi lần mở lại ảnh)
  setTimeout(async () => {
    gx.imgMap.invalidateSize(); gx.baseMap.invalidateSize();
    if (!gx.url) { gx.url = URL.createObjectURL(await canvasBlob(curPixels.canvas)); gx.own = true; }
    if (!gx.imgMap._imgLayer || gx.imgMap._imgLayer._url !== gx.url) {
      gx.imgMap._imgLayer = L.imageOverlay(gx.url, [[-cur.h, 0], [0, cur.w]], {interactive: false}).addTo(gx.imgMap);
      gx.imgMap._imgLayer._url = gx.url;
    }
    gx.imgMap.fitBounds([[-cur.h, 0], [0, cur.w]]);
    if (realGeo(cur.geo)) {
      const g = gtOf(cur.geo), cs = [[0, 0], [cur.w, 0], [cur.w, cur.h], [0, cur.h]].map(p => toWgs(cur.geo.epsg, gtApply(g, p)));
      gx.baseMap.fitBounds(cs.map(([lo, la]) => [la, lo]), {padding: [30, 30]});
    } else if (!gx.baseMap._loaded) gx.baseMap.setView([16.2, 106.5], 6);
    refreshGeo();
  }, 30);
}
function setBasemap(k){
  prefs.basemap = k; savePrefs();
  if (gx.tiles) { gx.baseMap.removeLayer(gx.tiles); gx.tiles = null; }
  gx.tileOk = gx.tileBad = 0; $('#geoTileWarn').hidden = true;
  const b = BASEMAPS[k];
  if (b?.url) {
    gx.tiles = L.tileLayer(b.url, {maxZoom: 21, maxNativeZoom: 19, attribution: b.attr, crossOrigin: false}).addTo(gx.baseMap);
    gx.tiles.on('tileload', () => { gx.tileOk++; $('#geoTileWarn').hidden = true; });
    gx.tiles.on('tileerror', () => { gx.tileBad++; if (gx.tileBad >= 6 && !gx.tileOk) $('#geoTileWarn').hidden = false; });
  }
  $('#geoBasemap').value = k;
}
function addGcp(side, v){
  const other = side === 'px' ? 'll' : 'px';
  let p = gx.pts.find(q => !q[side] && q[other]);
  if (!p) { p = {px: null, ll: null}; gx.pts.push(p); }
  p[side] = v;
  refreshGeo();
}
function clearGcpMarkers(){ gx.pts.forEach(p => { p.mi?.remove(); p.mb?.remove(); p.mi = p.mb = null; }); }
function targetEpsg(){
  const v = $('#geoCrs').value;
  if (v !== 'auto') return +v;
  const ll = gx.pts.filter(p => p.ll);
  if (!ll.length) return 32648;
  const lat = ll.reduce((s, p) => s + p.ll[0], 0) / ll.length, lon = ll.reduce((s, p) => s + p.ll[1], 0) / ll.length;
  return utmFor(lon, lat);
}
function refreshGeo(){
  if (!gx.baseMap) return;
  clearGcpMarkers();
  const mode = $('#geoMode').value, epsg = gx.epsg = targetEpsg();
  const done = gx.pts.filter(p => p.px && p.ll);
  gx.fit = fitAffine(done.map(p => ({px: p.px, q: fromWgs(epsg, [p.ll[1], p.ll[0]])})), mode);
  gx.pts.forEach((p, i) => {
    const ok = !!(p.px && p.ll);
    if (p.px) {
      p.mi = L.marker([-p.px[1], p.px[0]], {icon: gcpIcon(i + 1, ok), draggable: true}).addTo(gx.imgMap);
      p.mi.on('dragend', e => { const ll = e.target.getLatLng(); p.px = [Math.round(ll.lng * 10) / 10, Math.round(-ll.lat * 10) / 10]; refreshGeo(); });
    }
    if (p.ll) {
      p.mb = L.marker(p.ll, {icon: gcpIcon(i + 1, ok), draggable: true}).addTo(gx.baseMap);
      p.mb.on('dragend', e => { const ll = e.target.getLatLng(); p.ll = [ll.lat, ll.lng]; refreshGeo(); });
    }
  });
  const unitM = crsDef(epsg)?.geog ? 111320 : 1;
  let k = 0;
  $('#geoPts').innerHTML = gx.pts.length ? gx.pts.map((p, i) => {
    const r = p.px && p.ll && gx.fit ? gx.fit.res[k++] * unitM : null;
    return `<tr><td class="mono">${i + 1}</td><td class="mono">${p.px ? `${p.px[0]}, ${p.px[1]}` : '<span class="hint">bấm ảnh</span>'}</td>
      <td><input class="mono" data-ll="${i}" value="${p.ll ? `${p.ll[0].toFixed(6)}, ${p.ll[1].toFixed(6)}` : ''}" placeholder="vĩ độ, kinh độ" aria-label="Tọa độ điểm ${i + 1}"></td>
      <td class="mono ${r != null && gx.fit && r > 3 * Math.max(gx.fit.rmse * unitM, 0.5) ? 'bad' : ''}">${r != null ? nf1.format(r) + ' m' : ''}</td>
      <td><button class="btn ghost icon-btn" type="button" data-delpt="${i}" aria-label="Xóa điểm ${i + 1}">✕</button></td></tr>`;
  }).join('') : '<tr><td colspan="5" class="hint">Chưa có điểm. Bấm một điểm dễ nhận trên ảnh (bên trái), rồi bấm đúng điểm đó trên bản đồ nền (bên phải), hoặc gõ tọa độ vào ô.</td></tr>';
  const need = mode === 'affine' ? 3 : 2;
  if (gx.fit) {
    const ps = gtPixSize(gx.fit.gt) * unitM;
    $('#geoFit').innerHTML = `<b>${done.length} điểm</b> · sai số trung bình (RMSE) <b>${nf1.format(gx.fit.rmse * unitM)} m</b> ≈ ${nf1.format(gx.fit.rmse * unitM / ps)} pixel · 1 pixel ≈ ${ps.toFixed(2)} m · ${esc(crsDef(epsg).name)}`
      + (done.length === need ? '<br><span class="hint">Mới đủ số điểm tối thiểu nên sai số luôn ≈ 0. Thêm 2–4 điểm nữa ở các góc ảnh để kiểm tra.</span>' : '');
  } else $('#geoFit').innerHTML = `<span class="hint">Cần ít nhất ${need} cặp điểm (${mode === 'affine' ? 'có xoay' : 'thẳng hướng bắc'}). Đang có ${done.length}.</span>`;
  $('#geoApply').disabled = !gx.fit;
  $('#geoReset').hidden = !(cur && cur.geo?.src === 'georef');
  drawGeoPreview();
}
function drawGeoPreview(){
  if (gx.prev) { gx.baseMap.removeLayer(gx.prev); gx.prev = null; }
  if (gx.prevLab) { gx.baseMap.removeLayer(gx.prevLab); gx.prevLab = null; }
  let g = null, epsg = null;
  if (gx.fit) { g = gx.fit.gt; epsg = gx.epsg; }
  else if (gx.img && realGeo(gx.img.geo)) { g = gtOf(gx.img.geo); epsg = gx.img.geo.epsg; }
  if (!g || !gx.url || !gx.img) return;
  const toLL = p => { const [lo, la] = toWgs(epsg, gtApply(g, p)); return L.latLng(la, lo); };
  gx.prev = new AffineImg(gx.url, gx.img.w, gx.img.h, toLL, +$('#geoOp').value).addTo(gx.baseMap);
  if ($('#geoLab').checked && gx.img === cur) {
    const lines = [];
    feats.forEach(r => {
      const c = clsByNum(r.cls), col = r.cls === ZONE_CLS ? '#f97316' : c ? c.color : '#94a3b8';
      polysOf(serialize(r).geom).forEach(poly => poly.forEach(ring => lines.push(L.polyline(ring.map(toLL), {color: col, weight: 1.6, interactive: false}))));
    });
    gx.prevLab = L.layerGroup(lines).addTo(gx.baseMap);
  }
}
function applyGeoref(){
  if (!gx.fit || !cur || gx.img !== cur) return;
  const done = gx.pts.filter(p => p.px && p.ll), unitM = crsDef(gx.epsg).geog ? 111320 : 1;
  if (!('geoGoc' in cur)) cur.geoGoc = cur.geo || null;
  cur.geo = {epsg: gx.epsg, gt: gx.fit.gt, src: 'georef', kieu: $('#geoMode').value, chon_he: $('#geoCrs').value,
    gcp: done.map(p => ({px: p.px, ll: p.ll})), rmse_m: Math.round(gx.fit.rmse * unitM * 100) / 100};
  cur.history.push({t: nowISO(), su_kien: 'dinh_vi_anh', he: `EPSG:${gx.epsg}`, so_diem: done.length, rmse_m: cur.geo.rmse_m});
  persistState(cur); renderAll();
  toast(`Đã định vị ${cur.id}: EPSG:${gx.epsg}, ${done.length} điểm, sai số ${nf1.format(cur.geo.rmse_m)} m. Khi xuất, ảnh, nhãn và mask mang tọa độ này.`, 'ok', 8000);
}
function resetGeoref(){
  if (!cur || cur.geo?.src !== 'georef') return;
  cur.geo = cur.geoGoc ?? null; delete cur.geoGoc;
  cur.history.push({t: nowISO(), su_kien: 'bo_dinh_vi'});
  gx.pts = []; persistState(cur); renderAll(); refreshGeo();
  toast(`Đã bỏ định vị, ${cur.id} quay về tọa độ gốc của file.`);
}
function cursorGeoText(p){
  if (!cur || !realGeo(cur.geo)) return '';
  const ll = toWgs(cur.geo.epsg, gtApply(gtOf(cur.geo), p));
  return ll ? ' · ' + fmtLL(ll) : '';
}
/* Sự kiện của hộp thoại (gắn một lần). */
(function wireGeo(){
  const dlg = document.getElementById('dlgGeo'); if (!dlg) return;
  $('#geoBasemap').innerHTML = Object.entries(BASEMAPS).map(([k, b]) => `<option value="${k}">${esc(b.name)}</option>`).join('');
  $('#geoCrs').innerHTML = '<option value="auto">Tự chọn UTM WGS 84 theo vị trí</option>' + OUT_CRS.filter(e => e !== 3857 && e !== 4756).map(e => `<option value="${e}">EPSG:${e} · ${esc(crsDef(e).name)}</option>`).join('');
  $('#geoBasemap').addEventListener('change', e => setBasemap(e.target.value));
  $('#geoMode').addEventListener('change', refreshGeo);
  $('#geoCrs').addEventListener('change', refreshGeo);
  $('#geoOp').addEventListener('input', e => gx.prev?.setOpacity(+e.target.value));
  $('#geoLab').addEventListener('change', drawGeoPreview);
  $('#geoGo').addEventListener('click', () => {
    const ll = parseLL($('#geoSearch').value);
    if (!ll) { toast('Gõ tọa độ dạng “vĩ độ, kinh độ”, ví dụ 21.2187, 105.8042', 'warn'); return; }
    gx.baseMap.setView(ll, Math.max(gx.baseMap.getZoom(), 15));
  });
  $('#geoSearch').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#geoGo').click(); } });
  $('#geoPts').addEventListener('change', e => {
    const i = e.target.dataset.ll; if (i == null) return;
    const v = e.target.value.trim(), ll = v ? parseLL(v) : null;
    if (v && !ll) { toast('Không đọc được tọa độ. Dạng đúng: 21.2187, 105.8042', 'warn'); return; }
    gx.pts[+i].ll = ll; refreshGeo();
    if (ll) gx.baseMap.panTo(ll);
  });
  $('#geoPts').addEventListener('click', e => {
    const b = e.target.closest('[data-delpt]'); if (!b) return;
    clearGcpMarkers(); gx.pts.splice(+b.dataset.delpt, 1); refreshGeo();
  });
  $('#geoClear').addEventListener('click', () => { clearGcpMarkers(); gx.pts = []; refreshGeo(); });
  $('#geoApply').addEventListener('click', applyGeoref);
  $('#geoReset').addEventListener('click', resetGeoref);
})();
