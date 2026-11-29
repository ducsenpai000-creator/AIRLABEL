'use strict';
/* Phiên bản AirLabel: tăng số này mỗi lần phát hành (1.0 -> 1.1 -> ...). Hiện cạnh tên và ghi vào meta của gói xuất. */
const APP_VERSION = '1.3.5';
const IN_APP = !!window.AIRLABEL_APP;                   // đang chạy trong app desktop (máy chủ app_server.py)
/* ============================== Tiện ích ============================== */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const nf0 = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 0});
const nf1 = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 1});
const nowISO = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const tick = () => new Promise(r => setTimeout(r, 0));
function toast(msg, kind = '', ms = 4000){
  const d = document.createElement('div');
  if (kind) d.className = kind;
  d.textContent = msg;
  $('#toast').appendChild(d);
  setTimeout(() => d.remove(), ms);
}
function toastAction(msg, label, fn, ms = 10000){        // thông báo kèm một nút (vd Hoàn tác)
  const d = document.createElement('div'); d.className = 'act';
  const t = document.createElement('span'); t.textContent = msg;
  const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
  b.addEventListener('click', () => { d.remove(); fn(); }, {once: true});
  d.append(t, b); $('#toast').appendChild(d);
  setTimeout(() => d.remove(), ms);
}
function busy(title, frac = 0, sub = ''){
  if (title == null) { $('#busy').hidden = true; return; }
  $('#busy').hidden = false;
  $('#busyT').textContent = title;
  $('#busyM').style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
  $('#busyS').textContent = sub;
}
/* Cài đặt nhỏ (cấu hình lớp, màu, tùy chọn). App desktop: lưu xuống ổ đĩa (DuLieu\giao_dien.json), máy chủ nạp sẵn vào trang
   nên đọc vẫn đồng bộ; trình duyệt: localStorage. */
const store = window.AIRLABEL_APP ? (() => {
  const m = Object.assign({}, window.AIRLABEL_APP.giao_dien || {});
  const send = (k, v) => fetch('/api/app/giao_dien/' + encodeURIComponent(k), {method: v == null ? 'DELETE' : 'PUT',
    headers: {'X-Ban-Gan-Nhan': '1', 'Content-Type': 'text/plain;charset=utf-8'}, body: v == null ? undefined : v, keepalive: v != null && v.length < 60000}).catch(() => {});
  return {
    get: k => Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null,
    set(k, v){ v = String(v); if (m[k] === v) return; m[k] = v; send(k, v); },
    del(k){ delete m[k]; send(k, null); },
  };
})() : {
  get(k){ try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v){ try { localStorage.setItem(k, v); } catch {} },
  del(k){ try { localStorage.removeItem(k); } catch {} },
};
/* IndexedDB: ảnh (blob) và nhãn của từng ảnh, để mở lại sau khi tải lại trang. Lỗi thì bỏ qua (trang vẫn chạy). */
/* App desktop: ảnh và nhãn lưu thẳng xuống ổ đĩa (DuLieu\kho) qua máy chủ của app, cùng giao diện put/get/del/keys/clear. */
const DISK = window.AIRLABEL_APP ? (() => {
  const H = {'X-Ban-Gan-Nhan': '1'}, url = (st, k) => `/api/app/kho/${st}${k != null ? '/' + encodeURIComponent(k) : ''}`;
  return {
    put: (st, k, v) => fetch(url(st, k), {method: 'PUT', headers: {...H, 'Content-Type': st === 'lab' ? 'application/json' : (v?.type || 'application/octet-stream')},
      body: st === 'lab' ? JSON.stringify(v) : v}).then(r => r.ok, () => false),
    get: (st, k) => fetch(url(st, k), {cache: 'no-store'}).then(r => !r.ok ? undefined : st === 'lab' ? r.json() : r.blob()).catch(() => undefined),
    del: (st, k) => fetch(url(st, k), {method: 'DELETE', headers: H}).then(r => r.ok, () => false),
    keys: st => fetch(url(st), {cache: 'no-store'}).then(r => r.ok ? r.json() : []).catch(() => []),
    clear: st => fetch(url(st), {method: 'DELETE', headers: H}).then(r => r.ok, () => false),
  };
})() : null;
const IDB = DISK || (() => {
  let dbp = null;
  function open(){
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      let r;
      try { r = indexedDB.open('airlabel', 1); } catch (e) { rej(e); return; }
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('blob')) db.createObjectStore('blob'); if (!db.objectStoreNames.contains('lab')) db.createObjectStore('lab'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    dbp.catch(() => {});
    return dbp;
  }
  async function run(st, mode, fn){
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(st, mode), req = fn(t.objectStore(st));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
  return {
    put: (st, k, v) => run(st, 'readwrite', s => s.put(v, k)).then(() => true, () => false),
    get: (st, k) => run(st, 'readonly', s => s.get(k)).catch(() => undefined),
    del: (st, k) => run(st, 'readwrite', s => s.delete(k)).catch(() => false),
    keys: st => run(st, 'readonly', s => s.getAllKeys()).catch(() => []),
    clear: st => run(st, 'readwrite', s => s.clear()).catch(() => false),
  };
})();

/* ============================== Bộ lớp nhãn ============================== */
const EV_NAME = {khong: 'Không', neu_co: 'Nếu có', bat_buoc: 'Bắt buộc'};
const TIER_NAME = {1: 'Lớp phủ', 2: 'Bề mặt', 3: 'Công trình', 4: 'Đối tượng', 9: 'Đặc biệt'};
const TIER_ORD = {1: '10–14', 2: '20–24', 3: '30–35', 4: '40–49', 9: ''};     // dải draw_order mỗi tầng (Quy trình V2, Hình 1)
const Cl = (num, code, name, group, geom, ev, tier, color, air, min, ord) => ({num, code, name, group, geom, ev, tier, color, air: !!air, min, ...(ord != null ? {ord} : {})});
const PRESETS = {
  v2: {name: 'Sân bay V2 – 26 đối tượng', ver: 5, zone: true, ignore: 27, nen: 28, classes: [
    // Màu theo ô STT trong Hướng dẫn nhanh cho người gán nhãn V2 (trùng màu lớp trong QGIS và ảnh xem trước)
    Cl(1, 'DuongBang', 'Đường băng', 'A', 'polygon', 'khong', 2, '#e41a1c', 1, 60, 24),
    Cl(2, 'DuongLan', 'Đường lăn', 'A', 'polygon', 'khong', 2, '#4daf4a', 1, 30, 23),
    Cl(3, 'DuongGiaoThong', 'Đường giao thông', 'A', 'polygon', 'khong', 2, '#377eb8', 0, 20, 20),
    Cl(4, 'BaiDoMayBay', 'Bãi đỗ máy bay', 'A', 'polygon', 'khong', 2, '#ff7f00', 1, 60, 22),
    Cl(5, 'NhaChuaMayBay', 'Nhà chứa máy bay có mái che', 'A', 'polygon', 'khong', 3, '#984ea3', 1, 30, 35),
    Cl(6, 'NhaKhoXuong', 'Nhà kho, xưởng', 'A', 'polygon', 'neu_co', 3, '#a65628', 0, 20, 31),
    Cl(7, 'NhaKhac', 'Nhà khác', 'A', 'polygon', 'khong', 3, '#f781bf', 0, 12, 30),
    Cl(8, 'KhuCayRam', 'Khu cây rậm', 'A', 'polygon', 'khong', 1, '#006d2c', 0, 80, 10),
    Cl(9, 'KhuThamCo', 'Khu thảm cỏ', 'A', 'polygon', 'khong', 1, '#a1d99b', 0, 80, 11),
    Cl(10, 'DatTrong', 'Đất trống', 'A', 'polygon', 'khong', 1, '#d9b38c', 0, 80, 12),
    Cl(11, 'BaiDoXe', 'Bãi đỗ xe', 'B', 'polygon', 'khong', 2, '#999999', 0, 30, 21),
    Cl(12, 'NhaOCaoTang', 'Nhà ở cao tầng', 'B', 'polygon', 'bat_buoc', 3, '#6a3d9a', 0, 20, 32),
    Cl(13, 'KhoVuKhi', 'Kho vũ khí', 'B', 'polygon', 'bat_buoc', 3, '#b15928', 1, 20, 34),
    Cl(14, 'KhoNhienLieu', 'Kho nhiên liệu', 'B', 'polygon', 'bat_buoc', 3, '#fb9a99', 1, 20, 33),
    Cl(15, 'MatNuoc', 'Mặt nước', 'B', 'polygon', 'khong', 1, '#1f78b4', 0, 40, 13),
    Cl(16, 'KhuDangXayDung', 'Khu vực đang xây dựng', 'B', 'polygon', 'khong', 1, '#fdbf6f', 0, 60, 14),
    Cl(17, 'MayBayVanTai', 'Máy bay vận tải', 'B', 'bbox', 'bat_buoc', 4, '#00ffff', 1, 9, 47),
    Cl(18, 'MayBayNemBom', 'Máy bay ném bom', 'B', 'bbox', 'bat_buoc', 4, '#ff00ff', 1, 9, 48),
    Cl(19, 'MayBayChienDau', 'Máy bay chiến đấu', 'B', 'bbox', 'neu_co', 4, '#ffff00', 1, 9, 49),
    Cl(20, 'MayBayTrucThang', 'Máy bay trực thăng', 'B', 'bbox', 'khong', 4, '#00ff7f', 1, 9, 46),
    Cl(21, 'UAV', 'UAV', 'B', 'bbox', 'bat_buoc', 4, '#ff6347', 1, 4, 45),
    Cl(22, 'XeCon', 'Xe con', 'B', 'bbox', 'khong', 4, '#ffffff', 0, 4, 40),
    Cl(23, 'XeTai', 'Xe tải', 'B', 'bbox', 'khong', 4, '#c0c0c0', 0, 4, 41),
    Cl(24, 'XeKhac', 'Xe khác', 'B', 'bbox', 'neu_co', 4, '#8dd3c7', 0, 4, 42),
    Cl(25, 'XeTenLua', 'Xe tên lửa', 'C', 'bbox', 'bat_buoc', 4, '#d62728', 1, 4, 44),
    Cl(26, 'XeTang', 'Xe tăng', 'C', 'bbox', 'khong', 4, '#7f7f00', 1, 4, 43),
    Cl(27, 'normal', 'Normal', 'Đặc biệt', 'polygon', 'khong', 9, '#000000', 0, 0, 99),
  ]},
  custom: {name: 'Tự tạo', zone: false, ignore: null, nen: null, classes: [
    Cl(1, 'Lop1', 'Lớp 1', 'A', 'polygon', 'khong', 2, '#0d9488', 0, 20),
  ]},
};
const ZONE_CLS = -1;                                   // mã nội bộ của polygon ranh giới sân bay (lớp SanBay)
let cfg = (() => {
  try {
    const c = JSON.parse(store.get('airlabel.cfg') || 'null');
    if (c && c.preset === 'v2' && c.ver !== PRESETS.v2.ver) return {preset: 'v2', ...structuredClone(PRESETS.v2), zone: c.zone ?? true};
    if (c && (c.preset === 'old5' || c.base === 'old5')) return {preset: 'v2', ...structuredClone(PRESETS.v2)};   // bộ 5 lớp cũ đã bỏ (1.2)
    if (c && Array.isArray(c.classes)) return c;
  } catch {}
  return {preset: 'v2', ...structuredClone(PRESETS.v2)};
})();
const saveCfg = () => store.set('airlabel.cfg', JSON.stringify(cfg));
const clsByNum = n => cfg.classes.find(c => c.num === n) || null;
const nenNum = () => cfg.nen ?? (Math.max(0, ...cfg.classes.map(c => c.num)) + 1);
const burnRank = c => c.tier * 1000 + (c.ord != null ? c.ord : 1000 - c.num);  // tầng cao vẽ sau; cùng tầng: số nhỏ ưu tiên (đường băng đè đường lăn)
const aiForbidden = c => c.ev === 'bat_buoc';

/* ============================== Tùy chọn ============================== */
const prefs = Object.assign({nodes: true, snap: 4, fill: 0.35, theme: 'auto', anim: true, coord: 'fake', tab: 'obj', nv: '', lo: '',
  scope: 'final', dest: 'zip'},
  (() => { try { return JSON.parse(store.get('airlabel.prefs') || '{}'); } catch { return {}; } })());
const savePrefs = () => store.set('airlabel.prefs', JSON.stringify(prefs));
if (prefs.coord !== 'fake') prefs.coord = 'fake';      // tọa độ pixel kiểu mẫu AIR_0042 (quy trình cũ) đã bỏ ở 1.2

/* ============================== Trạng thái ảnh ============================== */
const images = new Map();          // id -> img
let cur = null;                    // ảnh đang mở
let curPixels = null;              // {canvas, w, h} của ảnh đang mở
const feats = new Map();           // fid -> {fid, cls, layer, xacminh, note, src}
const selected = new Set();
let activeCls = cfg.classes[0]?.num ?? 0;
const hiddenCls = new Set();
let tool = 'select';
let editingId = null, editPrev = null;
const undoStack = [];
let dirty = false, saveTimer = null;
let server = null;                 // thông tin máy chủ khi chạy qua Mo-AirLabel.bat

const safeId = s => (String(s).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '') || 'anh');
function newImageRecord(id, name, kind){
  return {id, name, kind, w: 0, h: 0, geo: null, status: 'Dang_gan', nguoi_sua: false, zone: null, reviewed: [], feats: [], nextFid: 1,
    minutes: 0, created: nowISO(), finalized: null, history: [{t: nowISO(), su_kien: 'khoi_tao'}], qc: null, prelabel: null, added: Date.now()};
}
const persistState = img => {
  const {blob, url, prelabelMap, srvKey, ...rest} = img;
  return IDB.put('lab', img.id, rest);
};

/* ============================== Đọc ảnh ============================== */
async function decodeImage(blob, name){
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'tif' || ext === 'tiff') {
    const tiff = await GeoTIFF.fromBlob(blob);
    const im = await tiff.getImage();
    const w = im.getWidth(), h = im.getHeight(), spp = im.getSamplesPerPixel();
    const bands = await im.readRasters({interleave: false});
    const pick = spp >= 3 ? [0, 1, 2] : [0, 0, 0];
    const rgba = new Uint8ClampedArray(w * h * 4);
    const is8 = bands[0] instanceof Uint8Array || bands[0] instanceof Uint8ClampedArray;
    const scale = pick.map(b => {
      if (is8) return [0, 1];
      const a = bands[b]; let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < a.length; i += 7) { const v = a[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      return [lo, hi > lo ? 255 / (hi - lo) : 1];
    });
    for (let k = 0; k < 3; k++) {
      const a = bands[pick[k]], [lo, s] = scale[k];
      for (let i = 0, j = k; i < w * h; i++, j += 4) rgba[j] = (a[i] - lo) * s;
    }
    for (let j = 3; j < rgba.length; j += 4) rgba[j] = 255;
    if (spp === 4 && is8) { const a = bands[3]; for (let i = 0, j = 3; i < w * h; i++, j += 4) rgba[j] = a[i] || 255; }
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    canvas.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
    let geo = null;
    try {
      const fd = im.fileDirectory;
      if (fd.ModelTiepoint || fd.ModelTransformation) {
        // mã EPSG chuẩn, hoặc hệ tự định nghĩa trong file (đọc tham số, giữ khóa GeoKey gốc để mask xuất cùng hệ)
        const he = heTuGeoTiff(fd), epsg = he.epsg ?? null, them = {...(he.tuy ? {tuy: he.tuy} : {}), ...(he.gk_raw ? {gk_raw: he.gk_raw} : {})};
        if (fd.ModelTransformation) {                    // ảnh có xoay: đọc thẳng ma trận 4×4
          const m = fd.ModelTransformation;
          geo = {epsg, ox: m[3], oy: m[7], rx: m[0], ry: m[5], gt: [m[3], m[0], m[1], m[7], m[4], m[5]], src: 'tif', ...them};
        } else {
          const [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution();
          geo = {epsg, ox, oy, rx, ry, src: 'tif', ...them};
        }
      }
    } catch { geo = null; }
    return {canvas, w, h, geo, kind: 'tif'};
  }
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement('canvas'); canvas.width = bmp.width; canvas.height = bmp.height;
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close?.();
  return {canvas, w: canvas.width, h: canvas.height, geo: null, kind: 'img'};
}
const canvasBlob = (canvas, type = 'image/png', q) => new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('Không tạo được ảnh')), type, q));

/* Tọa độ xuất: GeoTIFF giữ nguyên; PNG/JPG gán theo tùy chọn (V2: UTM 48N giả, duy nhất theo mã ảnh). */
function exportGeo(img){
  if (img.geo && img.geo.epsg) {
    // Đổi hệ tọa độ khi xuất (Cài đặt → Hệ tọa độ xuất): giữ lưới pixel, chỉ tính lại geotransform trong hệ mới.
    const to = +prefs.outCrs || 0, from = img.geo.epsg;
    if (to && String(to) !== String(from) && heDoiDuoc(from) && heDoiDuoc(to)) {
      const r = reprojectGT(gtOf(img.geo), img.w, img.h, from, to);
      if (r) return {epsg: to, gt: r.gt, src: 'reproj', from, srcKind: img.geo.src, maxErrM: r.maxErrM};
    }
    return img.geo;
  }
  if (img.geo && !img.geo.epsg) return {...img.geo, epsg: null};
  const digits = (img.id.match(/\d+/g) || []).join('');
  let n = digits ? parseInt(digits.slice(-6), 10) : 0;
  if (!digits) for (const ch of img.id) n = (n * 31 + ch.charCodeAt(0)) % 90000;
  const ps = 0.5;
  const ox = 200000 + (n % 300) * 2000, oy = 1000000 + Math.floor(n / 300) % 1000 * 2000 + img.h * ps;
  return {epsg: 32648, ox, oy, rx: ps, ry: -ps, src: 'fake'};
}

/* ============================== Bản đồ (hệ pixel) ============================== */
const LIBS = {pm: !!(window.L && L.PM), clip: !!window.polygonClipping, tiff: !!window.GeoTIFF, zip: !!window.JSZip, ort: !!window.ort, contour: !!(window.d3 && d3.contours)};
const map = L.map('map', {crs: L.CRS.Simple, minZoom: -6, maxZoom: 7, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
  attributionControl: false, zoomControl: false, preferCanvas: true, renderer: L.canvas({tolerance: 6, padding: 0.5}), doubleClickZoom: false, boxZoom: false});
/* Nhãn luôn hiện khi kéo/phóng to: canvas vẽ dư nửa màn hình mỗi phía (padding 0.5); khi đang kéo thì vẽ lại
   tối đa ~12 lần/giây để phần mới lộ ra có nhãn ngay, không chờ thả chuột. Lúc phóng to/thu nhỏ Leaflet co giãn canvas sẵn có. */
let panRaf = 0, panLast = 0;
map.on('move', () => {
  if (panRaf || map._animatingZoom) return;
  panRaf = requestAnimationFrame(t => {
    panRaf = 0;
    if (t - panLast < 80 || map._animatingZoom) return;
    panLast = t;
    for (const id in map._layers) {                     // mọi renderer canvas/SVG đang có trên bản đồ
      const l = map._layers[id];
      if (l instanceof L.Renderer && l._map) l._update();
    }
  });
});
L.control.zoom({position: 'bottomright', zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ'}).addTo(map);
map.setView([0, 0], 0);
const group = L.featureGroup().addTo(map);
let overlay = null;
const toLL = p => L.latLng(-p[1], p[0]);
const mapPt = c => typeof c[0] === 'number' ? [Math.round(c[0] * 100) / 100, Math.round(-c[1] * 100) / 100] : c.map(mapPt);
function pixGeom(layer){
  const g = layer.toGeoJSON().geometry;
  return {type: g.type, coordinates: mapPt(g.coordinates)};
}
function layerFromPix(geom){
  if (!geom || !/Polygon$/.test(geom.type)) return null;
  try {
    const l = L.GeoJSON.geometryToLayer({type: 'Feature', geometry: geom, properties: {}}, {coordsToLatLng: c => L.latLng(-c[1], c[0])});
    return l instanceof L.Polygon ? l : null;
  } catch { return null; }
}
if (LIBS.pm) {
  map.pm.setLang('al', {
    tooltips: {placeMarker: 'Bấm để đặt', firstVertex: 'Bấm để đặt đỉnh đầu', continueLine: 'Bấm để đặt đỉnh tiếp',
      finishLine: 'Bấm đỉnh cuối hoặc Enter', finishPoly: 'Bấm đỉnh đầu hoặc Enter để khép vùng', finishRect: 'Bấm để đặt góc đối diện'},
    actions: {finish: 'Xong', cancel: 'Hủy', removeLastVertex: 'Xóa đỉnh cuối'},
  }, 'en');
  map.pm.setGlobalOptions({layerGroup: group, snappable: prefs.snap > 0, snapDistance: prefs.snap || 1, allowSelfIntersection: false, tooltips: false});
}
/* Tự dính nút nhanh hơn: Geoman mỗi lần rê chuột tính điểm gần nhất trên MỌI đỉnh của MỌI lớp trên bản đồ
   (đổi tọa độ từng đỉnh, sinh rất nhiều đối tượng tạm -> trình duyệt dọn rác, khựng ~100 ms). Lọc trước theo khung bao:
   chỉ đưa cho Geoman các lớp có khung bao nằm trong tầm dính quanh con trỏ. */
if (LIBS.pm) {
  const seen = new Set(), protos = [];
  const walk = ns => Object.values(ns || {}).forEach(C => { if (typeof C === 'function' && C.prototype && !seen.has(C.prototype)) { seen.add(C.prototype); protos.push(C.prototype); } });
  walk(L.PM.Draw); walk(L.PM.Edit); [L.PM.Draw, L.PM.Edit].forEach(C => C?.prototype && protos.push(C.prototype));
  protos.forEach(P => {
    if (!Object.prototype.hasOwnProperty.call(P, '_calcClosestLayer') || P._calcClosestLayer._al) return;
    const many = P._calcClosestLayers;
    P._calcClosestLayer = function(latlng, layers){
      const m = this._map; if (!m || !layers?.length) return {};
      const p = m.latLngToLayerPoint(latlng), pad = (this.options?.snapDistance || 20) + 2;
      const near = layers.filter(l => {
        if (l._latlng) return m.latLngToLayerPoint(l._latlng).distanceTo(p) <= pad;
        const b = l._bounds || (l.getBounds && l.getBounds()); if (!b || !b.isValid?.()) return true;
        const a = m.latLngToLayerPoint(b.getNorthWest()), c = m.latLngToLayerPoint(b.getSouthEast());
        return p.x >= Math.min(a.x, c.x) - pad && p.x <= Math.max(a.x, c.x) + pad && p.y >= Math.min(a.y, c.y) - pad && p.y <= Math.max(a.y, c.y) + pad;
      });
      return near.length ? (many.call(this, latlng, near, 1)[0] || {}) : {};
    };
    P._calcClosestLayer._al = true;
  });
}
/* Dính nút khi VẼ: tự làm, thay cho Geoman. Mạng đường phủ gần cả ảnh nên lọc theo khung bao vẫn phải dò hàng trăm đỉnh
   mỗi lần rê chuột. Ở đây dựng một lưới chỉ mục (ô 32 px ảnh) một lần cho mỗi lượt vẽ; mỗi lần rê chỉ xét vài đoạn trong
   các ô quanh con trỏ. Ưu tiên dính vào đỉnh, rồi tới cạnh. Đỉnh mới được Geoman đặt đúng vào chỗ dot đã dính. */
const SNAP_CELL = 32;
let snapIdx = null;
const snapInvalidate = () => { snapIdx = null; };
function buildSnapIndex(){
  const cells = new Map(), segs = [];
  const add = (k, i) => { let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i); };
  feats.forEach(r => {
    if (hiddenCls.has(r.cls)) return;
    polysOf(pixGeom(r.layer)).forEach(poly => poly.forEach(ring => {
      for (let k = 1; k < ring.length; k++) {
        const [x1, y1] = ring[k - 1], [x2, y2] = ring[k], i = segs.length;
        segs.push([x1, y1, x2, y2]);
        const cx0 = Math.floor(Math.min(x1, x2) / SNAP_CELL), cx1 = Math.floor(Math.max(x1, x2) / SNAP_CELL);
        const cy0 = Math.floor(Math.min(y1, y2) / SNAP_CELL), cy1 = Math.floor(Math.max(y1, y2) / SNAP_CELL);
        for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) add(cx + ',' + cy, i);
      }
    }));
  });
  return {cells, segs};
}
function snapPoint(p, tol){
  if (!snapIdx) snapIdx = buildSnapIndex();
  const {cells, segs} = snapIdx, seen = new Set();
  let bv = null, bvd = tol, be = null, bed = tol;
  const cx0 = Math.floor((p[0] - tol) / SNAP_CELL), cx1 = Math.floor((p[0] + tol) / SNAP_CELL);
  const cy0 = Math.floor((p[1] - tol) / SNAP_CELL), cy1 = Math.floor((p[1] + tol) / SNAP_CELL);
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
    const a = cells.get(cx + ',' + cy); if (!a) continue;
    for (const i of a) {
      if (seen.has(i)) continue; seen.add(i);
      const [x1, y1, x2, y2] = segs[i];
      for (const [vx, vy] of [[x1, y1], [x2, y2]]) { const d = Math.hypot(vx - p[0], vy - p[1]); if (d <= bvd) { bvd = d; bv = [vx, vy]; } }
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy; if (!L2) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - x1) * dx + (p[1] - y1) * dy) / L2)), qx = x1 + t * dx, qy = y1 + t * dy;
      const d = Math.hypot(qx - p[0], qy - p[1]); if (d <= bed) { bed = d; be = [qx, qy]; }
    }
  }
  return bv || be;                                       // đỉnh trước, cạnh sau
}
if (LIBS.pm) {
  [L.PM.Draw.Polygon, L.PM.Draw.Line, L.PM.Draw.Rectangle].forEach(C => {
    if (!C?.prototype) return;
    C.prototype._handleSnapping = function(e){
      const mk = e.target, m = this._map; if (!mk || !m) return false;
      const ll = mk.getLatLng(), tol = (this.options.snapDistance || 4) / Math.pow(2, m.getZoom());
      const s = e?.originalEvent?.altKey ? null : snapPoint([ll.lng, -ll.lat], tol);
      if (!s) { mk._snapped = false; return false; }
      mk.setLatLng(L.latLng(-s[1], s[0])); mk._snapped = true;
      return true;
    };
  });
  map.on('pm:drawstart', snapInvalidate);
}
/* Rê chuột trên canvas nhãn: Leaflet không đưa sự kiện thẳng cho bản đồ mà để canvas dò "con trỏ trên vùng nào" rồi mới
   chuyển tiếp, và chỉ làm vậy tối đa mỗi 32 ms (~30 lần/giây) -> dot theo chuột khựng. Khi đang dùng công cụ vẽ: chuyển
   tiếp NGAY mỗi lần rê, bỏ bước dò vùng (không cần đổi kiểu con trỏ khi vẽ). Công cụ chọn giữ nguyên như cũ. */
(() => {
  const R = map.options.renderer;
  if (!R || typeof R._handleMouseHover !== 'function') return;
  const orig = R._handleMouseHover;
  R._handleMouseHover = function(e, point){
    if (tool === 'select' && !this._mouseHoverThrottled) return orig.call(this, e, point);   // dò vùng dưới con trỏ ~30 lần/giây
    this._map._fireDOMEvent(e, e.type || 'mousemove');           // còn lại: chuyển ngay cho bản đồ (dot, kéo khung, chổi xóa)
  };
})();
/* Lớp vẽ riêng (SVG) cho hình tạm khi đang vẽ: đường nối tới con trỏ cập nhật mỗi lần rê chuột chỉ vẽ lại chính nó,
   không bắt canvas chứa toàn bộ nhãn vẽ lại mọi polygon (nguyên nhân giật, fps thấp). */
const drawRenderer = window.L ? L.svg({padding: 0.5}) : null;

/* ============================== Đối tượng ============================== */
/* Màu tương phản với màu lớp: lớp sáng -> đen, lớp tối -> trắng. Dùng cho nét đứt khi chọn và nút sửa, để không trùng màu nhãn. */
function contrastFor(col){
  const s = String(col || '#94a3b8').replace('#', ''), n = parseInt(s.length === 3 ? s.replace(/./g, '$&$&') : s, 16);
  const lum = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#0b0f14' : '#ffffff';
}
function setNodeColors(col){
  const c = contrastFor(col), m = document.getElementById('map');
  m.style.setProperty('--node-fill', c);
  m.style.setProperty('--node-line', c === '#ffffff' ? '#0b0f14' : '#ffffff');
}
function styleOf(r){
  const sel = selected.has(r.fid);
  if (r.cls === ZONE_CLS) return {color: sel ? '#ffffff' : '#f97316', weight: sel ? 1.5 : 2, dashArray: sel ? '5 4' : '8 6', fillColor: '#f97316', fillOpacity: 0.04};
  const c = clsByNum(r.cls), col = c ? c.color : '#94a3b8';
  // vùng đang chọn: nét đứt mảnh, màu tương phản với màu lớp (không trùng màu nhãn, kể cả lớp trắng Xe con)
  return {color: sel ? contrastFor(col) : col, weight: sel ? 1.5 : 1.6, opacity: 1, dashArray: sel ? '5 4' : c ? null : '4 4',
    fillColor: col, fillOpacity: c ? prefs.fill : 0.15};
}
function restyle(r){
  r.layer.setStyle(styleOf(r));
  if (selected.has(r.fid) && r.layer.bringToFront) r.layer.bringToFront();
}
const restyleAll = () => feats.forEach(restyle);
/* ===== Khóa ranh giới sân bay: khóa thì ranh giới vẫn hiện nhưng không bắt chuột (không chọn, không sửa nút, không che nhãn bên dưới)
   và nằm dưới cùng; mở khóa thì nổi lên trên để chọn và sửa. Mặc định khóa. ===== */
const zoneKhoa = () => prefs.zoneLock !== false;
function ganKhoaZone(r){
  if (!r || r.cls !== ZONE_CLS) return;
  r.layer.options.interactive = !zoneKhoa();
  try { if (r.layer._map) zoneKhoa() ? r.layer.bringToBack() : r.layer.bringToFront(); } catch {}
}
function datKhoaZone(on, im){
  prefs.zoneLock = !!on; savePrefs();
  if (on) {
    if (editingId != null && feats.get(editingId)?.cls === ZONE_CLS) stopEdit();
    if ([...selected].some(id => feats.get(id)?.cls === ZONE_CLS)) select([...selected].filter(id => feats.get(id)?.cls !== ZONE_CLS));
  }
  feats.forEach(ganKhoaZone);
  if (typeof renderLayers === 'function') renderLayers();
  if (typeof renderMode === 'function') renderMode();
  renderObj();
  if (!im) toast(on ? 'Đã khóa ranh giới sân bay: vẫn hiện để làm mốc, không còn chắn khi chọn hoặc vẽ nhãn khác.' : 'Đã mở khóa ranh giới sân bay: bấm lên ranh giới để chọn và sửa nút.', 'ok');
}
/* Nút khóa trên thanh công cụ / phím Z. Khóa -> mở khóa: chọn luôn ranh giới (nếu chỉ có một) và hiện nút để kéo chỉnh. */
function doiKhoaZone(){
  if (!cur || !cfg.zone) return;
  if (!zoneKhoa()) { datKhoaZone(true); return; }
  const zs = [...feats.values()].filter(r => r.cls === ZONE_CLS);
  if (!zs.length) { toast('Ảnh chưa có ranh giới sân bay. Bấm S để vẽ.', 'warn'); return; }
  if (tool !== 'select') setTool('select');
  if (hiddenCls.has(ZONE_CLS)) setClsVisible(ZONE_CLS, true);
  datKhoaZone(false, true);
  if (zs.length === 1) {
    select([zs[0].fid]); startEdit(zs[0].fid);
    toast('Đã mở khóa ranh giới sân bay: kéo nút để chỉnh, Alt + bấm cạnh để thêm nút. Bấm Z hoặc nút khóa để khóa lại.', 'ok', 7000);
  } else toast('Đã mở khóa: bấm lên ranh giới muốn chỉnh để chọn. Bấm Z để khóa lại.', 'ok', 6000);
}
function register(rec){
  const layer = layerFromPix(rec.geom);
  if (!layer) return null;
  const r = {fid: rec.fid, cls: rec.cls ?? 0, layer, xacminh: rec.xacminh || '', note: rec.note || '', src: rec.src || 'tay', shape: rec.shape || null};
  layer._fid = r.fid;
  layer.on('click', onLayerClick);
  feats.set(r.fid, r);
  if (!hiddenCls.has(r.cls)) group.addLayer(layer);
  restyle(r);
  ganKhoaZone(r);
  if (cur && r.fid >= cur.nextFid) cur.nextFid = r.fid + 1;
  return r;
}
function removeRec(fid){
  const r = feats.get(fid); if (!r) return;
  if (editingId === fid) stopEdit();
  group.removeLayer(r.layer);
  feats.delete(fid); selected.delete(fid);
}
// shape: 'box' = khung chữ nhật (vẽ bằng R/B, hoặc lớp bbox): luôn giữ hình chữ nhật, chỉ đổi cỡ/di chuyển/xoay
const serialize = r => ({fid: r.fid, cls: r.cls, geom: pixGeom(r.layer), xacminh: r.xacminh, note: r.note, src: r.src, ...(r.shape ? {shape: r.shape} : {})});
function replaceGeom(r, geom){
  const layer = layerFromPix(geom); if (!layer) return false;
  const editing = editingId === r.fid;
  if (editing) stopEdit();
  group.removeLayer(r.layer);
  r.layer = layer; layer._fid = r.fid; layer.on('click', onLayerClick);
  if (!hiddenCls.has(r.cls)) group.addLayer(layer);
  restyle(r);
  ganKhoaZone(r);
  return true;
}
const nextFid = () => cur.nextFid++;
function createFeature(geom, cls, extra = {}){
  const fid = nextFid();
  return register({fid, cls, geom, ...extra});
}

/* ============================== Hoàn tác ============================== */
// Mỗi bước lưu ảnh chụp các đối tượng bị ảnh hưởng trước khi đổi (null = trước đó chưa có).
function snap(fids){ return fids.map(fid => { const r = feats.get(fid); return {fid, rec: r ? serialize(r) : null}; }); }
// Làm lại (redo): mỗi lần hoàn tác, chụp trạng thái hiện tại của đúng các đối tượng đó để có thể trả về. Thao tác mới thì xóa ngăn làm lại.
const redoStack = [];
function pushUndo(label, before){ if (!before.length) return; undoStack.push({label, before}); if (undoStack.length > 300) undoStack.shift(); redoStack.length = 0; updateUndoButtons(); }
/* Nút Hoàn tác / Làm lại chỉ bấm được khi có bước tương ứng (kể cả đang vẽ dở: hoàn tác = bỏ điểm vừa đặt). */
function updateUndoButtons(){
  const u = document.querySelector('[data-act="undo"]'), r = document.querySelector('[data-act="redo"]'); if (!u || !r) return;
  const drawing = !!(rbox.pts.length || drawInProgress());
  u.disabled = !cur || !(undoStack.length || drawing);
  r.disabled = !cur || drawing || !redoStack.length;
  u.title = drawing ? 'Bỏ điểm vừa đặt (Ctrl+Z)' : undoStack.length ? `Hoàn tác: ${undoStack.at(-1).label} (Ctrl+Z)` : 'Chưa có thao tác để hoàn tác';
  r.title = redoStack.length && !drawing ? `Làm lại: ${redoStack.at(-1).label} (Ctrl+Y)` : 'Chưa có thao tác để làm lại';
}
let capKhongUndo = false;
function applySnap(snaps){
  const ids = [];
  snaps.forEach(({fid, rec}) => {
    removeRec(fid);
    if (rec) { register(rec); ids.push(fid); }
  });
  select(ids.filter(id => feats.has(id)));
  capKhongUndo = true; try { changed(); } finally { capKhongUndo = false; }
}
function undo(){
  if (rbox.pts.length) { rbox.pts.pop(); drawRbox(); updateUndoButtons(); return; }
  const d = drawInProgress(); if (d && d._removeLastVertex) { d._removeLastVertex(); setTimeout(updateUndoButtons, 0); return; }
  const u = undoStack.pop();
  if (!u) { toast('Không còn thao tác nào để hoàn tác.'); return; }
  stopEdit();
  redoStack.push({label: u.label, after: snap(u.before.map(b => b.fid))});
  applySnap(u.before);
  updateUndoButtons();
  toast(`Đã hoàn tác: ${u.label}. Ctrl+Y để làm lại.`);
}
function redo(){
  if (drawInProgress() || rbox.pts.length) { toast('Đang vẽ dở: xong hoặc Esc trước khi làm lại.'); return; }
  const r = redoStack.pop();
  if (!r) { toast('Không còn thao tác nào để làm lại.'); return; }
  stopEdit();
  undoStack.push({label: r.label, before: snap(r.after.map(a => a.fid))});   // không xóa ngăn làm lại ở đây
  applySnap(r.after);
  updateUndoButtons();
  toast(`Đã làm lại: ${r.label}.`);
}
const clearHistory = () => { undoStack.length = 0; redoStack.length = 0; updateUndoButtons(); };
function drawInProgress(){
  if (!LIBS.pm) return null;
  const d = map.pm.Draw.Polygon;
  try { return map.pm.Draw.Polygon.enabled() && d._layer?.getLatLngs?.().length ? d : null; } catch { return null; }
}

/* ============================== Chọn và sửa nút ============================== */
function onLayerClick(e){
  if (tool !== 'select' || erase) return;
  L.DomEvent.stopPropagation(e);
  const fid = e.target._fid;
  if (feats.get(fid)?.cls === ZONE_CLS && zoneKhoa()) return;                // ranh giới đang khóa: bỏ qua
  if (e.originalEvent.shiftKey) {
    if (selected.has(fid)) selected.delete(fid); else selected.add(fid);
    select([...selected]);
    if (selected.size > 1 && prefs.tab !== 'obj') showTab('obj');   // chọn nhiều để gộp/tách: tự về tab Đối tượng
  } else select([fid]);
}
function select(ids){
  if (zoneKhoa() && ids.some(i => feats.get(i)?.cls === ZONE_CLS)) {         // ranh giới khóa thì không chọn được
    const con = ids.filter(i => feats.get(i)?.cls !== ZONE_CLS);
    if (!con.length) toastAction('Ranh giới sân bay đang khóa nên không chọn được.', 'Mở khóa', () => { datKhoaZone(false, true); toast('Đã mở khóa ranh giới sân bay.', 'ok'); }, 6000);
    ids = con;
  }
  const prev = [...selected];
  selected.clear(); ids.forEach(i => { if (feats.has(i)) selected.add(i); });
  prev.forEach(i => { const r = feats.get(i); if (r) restyle(r); });
  selected.forEach(i => restyle(feats.get(i)));
  if (editingId != null && !(selected.size === 1 && selected.has(editingId))) stopEdit();
  if (selected.size === 1 && prefs.nodes && tool === 'select') startEdit([...selected][0]);
  mhFocus = null;
  renderObj(); renderMode(); scheduleList(); scheduleMergeHints(); if (typeof capNhatToaDo === 'function') capNhatToaDo();
}
function pmOptions(r){
  const n = nodeCount(r);
  return {allowSelfIntersection: LIBS.clip, snappable: prefs.snap > 0, snapDistance: prefs.snap || 1, draggable: false,
    removeVertexOn: 'none-airlabel', hideMiddleMarkers: n > 120};
}
function startEdit(fid){
  const r = feats.get(fid);
  if (r && isBox(r)) { startBoxEdit(fid); return; }   // lớp bbox: chỉ đổi cỡ/di chuyển/xoay, không sửa nút
  if (!r || !LIBS.pm || !r.layer.pm || editingId === fid || hiddenCls.has(r.cls)) return;
  if (editingId != null) stopEdit();
  try {
    editPrev = serialize(r); editingId = fid;
    setNodeColors(r.cls === ZONE_CLS ? '#f97316' : clsByNum(r.cls)?.color);
    liftLayer(r, true);
    r.layer.pm.enable(pmOptions(r));
    r.layer.on('pm:edit', onEditLive);
  } catch (err) {
    try { r.layer.pm.disable(); } catch {}
    r.layer.off('pm:edit', onEditLive);
    editingId = null;
    toast(`Không hiện được nút cho vùng #${fid}: ${err.message || err}`, 'warn');
  }
}
function stopEdit(){
  if (editingId == null) return;
  if (boxEd && boxEd.fid === editingId) { stopBoxEdit(); editingId = null; return; }
  const r = feats.get(editingId);
  editingId = null;
  if (r) { try { r.layer.pm.disable(); } catch {} r.layer.off('pm:edit', onEditLive); liftLayer(r, false); }
}
function onEditLive(){
  const r = feats.get(editingId); if (!r) return;
  pushUndo('sửa nút', [{fid: r.fid, rec: editPrev}]);
  if (selfJoin(r)) return;
  editPrev = serialize(r);
  changed();
}
/* ===== Khung bbox (các lớp hình khung, ví dụ máy bay, xe): luôn là hình chữ nhật/vuông.
   Kéo góc hoặc cạnh để đổi cỡ (Shift + góc: hình vuông), kéo thân để di chuyển, kéo núm tròn phía trên để xoay (Shift: nấc 15°). ===== */
const isBox = r => !!r && (r.shape === 'box' || r.shape === 'rbox' || clsByNum(r.cls)?.geom === 'bbox');
/* Vùng đang sửa chuyển sang lớp vẽ SVG riêng: kéo nút/khung chỉ vẽ lại đúng vùng đó, không bắt canvas vẽ lại mọi nhãn mỗi lần rê chuột. */
function liftLayer(r, on){
  if (!r || !drawRenderer) return;
  const want = on ? drawRenderer : map.options.renderer;
  if (r.layer.options.renderer === want) return;
  const vis = group.hasLayer(r.layer);
  if (vis) group.removeLayer(r.layer);
  r.layer.options.renderer = want;
  if (vis) group.addLayer(r.layer);
  restyle(r);
}
let boxEd = null;
/* shape 'box' = bbox thường (vẽ bằng R): luôn thẳng hàng, không xoay. 'rbox' (vẽ bằng B, lớp khung V2, SAM) = bbox xoay.
   Khung 'box' cũ mà đang bị nghiêng thì coi như bbox xoay để không méo hình. */
function boxRotatable(r){
  if (r.shape === 'rbox' || (!r.shape && isBox(r))) return true;
  const b = boxOf(serialize(r).geom);
  return !!b && Math.abs(b.a) > 0.005;
}
function boxOf(geom, upright){
  const pts = polysOf(geom).flatMap(p => p[0]);
  if (upright) {                                        // bbox thường: hình chữ nhật thẳng theo khung ảnh
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return x1 > x0 && y1 > y0 ? {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, a: 0} : null;
  }
  const m = minAreaRect(pts); if (!m) return null;
  const [c0, c1, c2, c3] = m.corners;
  let w = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), h = Math.hypot(c3[0] - c0[0], c3[1] - c0[1]), a = Math.atan2(c1[1] - c0[1], c1[0] - c0[0]);
  while (a > Math.PI / 4) { a -= Math.PI / 2; [w, h] = [h, w]; }          // giữ góc trong ±45° để núm xoay luôn ở cạnh "trên"
  while (a < -Math.PI / 4) { a += Math.PI / 2; [w, h] = [h, w]; }
  return {cx: (c0[0] + c2[0]) / 2, cy: (c0[1] + c2[1]) / 2, w, h, a};
}
const boxAxes = b => ({u: [Math.cos(b.a), Math.sin(b.a)], v: [-Math.sin(b.a), Math.cos(b.a)]});
function boxPt(b, s, t){ const {u, v} = boxAxes(b); return [b.cx + s * u[0] + t * v[0], b.cy + s * u[1] + t * v[1]]; }
const boxCorners = b => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => boxPt(b, s * b.w / 2, t * b.h / 2).map(x => Math.round(x * 100) / 100));
const boxGeom = b => { const c = boxCorners(b); return {type: 'Polygon', coordinates: [[...c, c[0]]]}; };
function boxLocal(b, p){ const {u, v} = boxAxes(b), dx = p[0] - b.cx, dy = p[1] - b.cy; return [dx * u[0] + dy * u[1], dx * v[0] + dy * v[1]]; }
const BOX_HANDLES = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];
function startBoxEdit(fid){
  const r = feats.get(fid);
  if (!r || hiddenCls.has(r.cls) || (boxEd && boxEd.fid === fid)) return;
  if (editingId != null) stopEdit();
  const rot = boxRotatable(r);
  const b = boxOf(serialize(r).geom, !rot); if (!b) return;
  editingId = fid;
  const col = clsByNum(r.cls)?.color; setNodeColors(col);
  liftLayer(r, true);
  boxEd = {fid, b, rot, prev: serialize(r), hs: [], move: null, drag: null, rotLine: null};
  const mk = (cls, h) => {
    const m = L.marker([0, 0], {snapIgnore: true, pmIgnore: true, icon: L.divIcon({className: 'marker-icon ' + cls, iconSize: [11, 11]}), draggable: true, keyboard: false, zIndexOffset: 1000}).addTo(map);
    m._h = h;
    m.on('dragstart', () => { boxEd.drag = {b0: {...boxEd.b}}; }).on('drag', onBoxDrag).on('dragend', () => { boxEd.drag = null; commitBox(); });
    boxEd.hs.push(m);
  };
  BOX_HANDLES.forEach(([s, t]) => mk(s && t ? 'bh-c' : 'bh-e', {s, t}));
  if (rot) {                                             // chỉ bbox xoay mới có núm xoay
    mk('bh-rot', {rot: true});
    boxEd.rotLine = L.polyline([[0, 0], [0, 0]], {snapIgnore: true, pmIgnore: true, color: contrastFor(col), weight: 1.2, interactive: false, ...(drawRenderer ? {renderer: drawRenderer} : {})}).addTo(map);
  }
  map.on('zoomend', placeBoxHandles);
  placeBoxHandles();
}
function stopBoxEdit(){
  if (!boxEd) return;
  boxEd.hs.forEach(m => map.removeLayer(m)); if (boxEd.rotLine) map.removeLayer(boxEd.rotLine);
  map.off('zoomend', placeBoxHandles);
  if (boxEd.move) map.dragging.enable();
  map.getContainer().classList.remove('box-move');
  liftLayer(feats.get(boxEd.fid), false);
  boxEd = null;
}
function placeBoxHandles(skip){
  if (!boxEd) return;
  const b = boxEd.b, off = 24 / Math.pow(2, map.getZoom());   // núm xoay cách cạnh trên 24 px màn hình
  boxEd.hs.forEach(m => {
    if (m === skip) return;
    const h = m._h, p = h.rot ? boxPt(b, 0, -b.h / 2 - off) : boxPt(b, h.s * b.w / 2, h.t * b.h / 2);
    m.setLatLng(toLL(p));
  });
  boxEd.rotLine?.setLatLngs([toLL(boxPt(b, 0, -b.h / 2)), toLL(boxPt(b, 0, -b.h / 2 - off))]);
}
function setBoxLive(nb, skip){
  const r = feats.get(boxEd.fid); if (!r) return;
  boxEd.b = nb;
  r.layer.setLatLngs(boxCorners(nb).map(toLL));
  placeBoxHandles(skip);
}
function onBoxDrag(e){
  if (!boxEd) return;
  const h = e.target._h, p = llPix(e.target.getLatLng()), shift = !!e.originalEvent?.shiftKey;
  // Mọi phép tính lấy theo khung lúc BẮT ĐẦU kéo: góc/cạnh đối diện cố định suốt lần kéo, nên kéo vượt qua
  // cạnh đối diện thì khung lật ngược đúng kích thước (trước đây điểm neo trôi theo khung mới nên khung bị dẹt).
  const b = boxEd.drag?.b0 || boxEd.b;
  let nb;
  if (h.rot) {
    if (!boxEd.rot) return;
    let a = Math.atan2(p[0] - b.cx, -(p[1] - b.cy));                 // núm nằm theo hướng -v của khung
    if (shift) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
    nb = {...b, a};
  } else {
    const [s, t] = boxLocal(b, p), s0 = -h.s * b.w / 2, t0 = -h.t * b.h / 2;   // cạnh/góc đối diện đứng yên
    let w = b.w, hh = b.h, cs = 0, ct = 0;
    if (h.s) { w = Math.max(1, Math.abs(s - s0)); cs = (s + s0) / 2; }
    if (h.t) { hh = Math.max(1, Math.abs(t - t0)); ct = (t + t0) / 2; }
    if (shift && h.s && h.t) { const m = Math.max(w, hh); w = hh = m; cs = s0 + Math.sign(s - s0 || 1) * m / 2; ct = t0 + Math.sign(t - t0 || 1) * m / 2; }
    const c = boxPt(b, cs, ct);
    nb = {cx: c[0], cy: c[1], w, h: hh, a: b.a};
  }
  setBoxLive(nb, e.target);
}
function commitBox(){
  if (!boxEd) return;
  const r = feats.get(boxEd.fid); if (!r) return;
  const now = serialize(r);
  if (JSON.stringify(now.geom) === JSON.stringify(boxEd.prev.geom)) { placeBoxHandles(); return; }
  pushUndo('sửa khung', [{fid: r.fid, rec: boxEd.prev}]);
  boxEd.prev = now;
  placeBoxHandles();
  changed(); renderObj();
}
// kéo thân khung để di chuyển
map.on('mousedown', e => {
  if (!boxEd || tool !== 'select' || e.originalEvent.button !== 0 || e.originalEvent.shiftKey) return;
  if (e.originalEvent.target?.closest?.('.leaflet-marker-icon')) return;   // đang bấm vào núm góc/cạnh/xoay: không phải kéo thân
  const [s, t] = boxLocal(boxEd.b, llPix(e.latlng));
  if (Math.abs(s) > boxEd.b.w / 2 || Math.abs(t) > boxEd.b.h / 2) return;
  boxEd.move = {p0: llPix(e.latlng), b0: {...boxEd.b}, moved: false};
  map.dragging.disable();
});
map.on('mousemove', e => {
  if (!boxEd) return;
  const p = llPix(e.latlng);
  if (boxEd.move) {
    const {p0, b0} = boxEd.move, dx = p[0] - p0[0], dy = p[1] - p0[1];
    if (Math.hypot(dx, dy) > 0) boxEd.move.moved = true;
    setBoxLive({...b0, cx: b0.cx + dx, cy: b0.cy + dy});
    return;
  }
  const [s, t] = boxLocal(boxEd.b, p);
  map.getContainer().classList.toggle('box-move', tool === 'select' && Math.abs(s) <= boxEd.b.w / 2 && Math.abs(t) <= boxEd.b.h / 2);
});
document.addEventListener('mouseup', ev => {
  if (!boxEd?.move) return;
  const {p0, b0} = boxEd.move, p = llPix(map.mouseEventToLatLng(ev));   // lấy đúng vị trí lúc thả chuột
  if (p[0] !== p0[0] || p[1] !== p0[1]) { boxEd.move.moved = true; setBoxLive({...b0, cx: b0.cx + p[0] - p0[0], cy: b0.cy + p[1] - p0[1]}); }
  const moved = boxEd.move.moved;
  boxEd.move = null; map.dragging.enable();
  if (moved) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 0); commitBox(); }
});
function nodeCount(r){
  const cnt = a => L.LineUtil.isFlat(a) ? a.length : a.reduce((s, x) => s + cnt(x), 0);
  return cnt(r.layer.getLatLngs());
}
/* Vùng tự cắt (kéo hai đầu đè nhau): hợp lại thành vùng hợp lệ, khoảng bị bao thành lỗ. */
function selfJoin(r){
  if (!LIBS.clip) return false;
  let kinks = false;
  try { kinks = r.layer.pm.hasSelfIntersection ? r.layer.pm.hasSelfIntersection() : false; } catch {}
  if (!kinks) return false;
  let res;
  try { res = polygonClipping.union(pixGeom(r.layer).coordinates); }
  catch (err) { toast('Không nối được chỗ tự chồng: ' + (err.message || err), 'warn'); return false; }
  if (!res || !res.length) return false;
  const fid = r.fid;
  replaceGeom(r, res.length === 1 ? {type: 'Polygon', coordinates: res[0]} : {type: 'MultiPolygon', coordinates: res});
  editPrev = serialize(feats.get(fid));
  changed();
  if (selected.has(fid) && prefs.nodes) startEdit(fid);
  toast('Đã nối liền phần tự chồng. Ctrl+Z để quay lại.', 'ok');
  return true;
}

/* Thêm nút: Alt + bấm lên cạnh vùng đang hiện nút. */
const INSERT_R = 12;
let swallowClick = false;
map.getContainer().addEventListener('mousedown', e => {
  if (!e.altKey || e.button !== 0 || editingId == null) return;
  const r = feats.get(editingId); if (!r) return;
  e.preventDefault(); e.stopPropagation(); swallowClick = true;
  const pt = map.mouseEventToContainerPoint(e), ll = r.layer.getLatLngs();
  let best = {d: Infinity};
  const visit = ring => { for (let i = 0; i < ring.length; i++) {
    const a = map.latLngToContainerPoint(ring[i]), b = map.latLngToContainerPoint(ring[(i + 1) % ring.length]);
    const d = L.LineUtil.pointToSegmentDistance(pt, a, b); if (d < best.d) best = {d, ring, i, a, b}; } };
  const walk = a => L.LineUtil.isFlat(a) ? visit(a) : a.forEach(walk);
  walk(ll);
  if (best.d > INSERT_R) { toast('Bấm gần cạnh hơn (trong khoảng 12 px) để thêm nút.'); return; }
  const prev = serialize(r);
  best.ring.splice(best.i + 1, 0, map.containerPointToLatLng(L.LineUtil.closestPointOnSegment(pt, best.a, best.b)));
  r.layer.setLatLngs(ll);
  try { r.layer.pm.disable(); r.layer.pm.enable(pmOptions(r)); } catch {}
  pushUndo('thêm nút', [{fid: r.fid, rec: prev}]); editPrev = serialize(r); changed();
}, true);
map.getContainer().addEventListener('click', e => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); } }, true);

/* Chổi xóa nút: giữ chuột phải rê qua các nút của vùng đang sửa. */
const ERASE_R = 10;
let erase = null;
const eraseRing = document.createElement('div');
eraseRing.className = 'erase-ring'; eraseRing.hidden = true;
map.getContainer().appendChild(eraseRing);
/* Dot con trỏ: khi đang dùng công cụ vẽ hoặc thao tác (khung xoay B, SAM, xóa nút), một dot giống nút nằm đúng tọa độ chuột
   thay cho con trỏ. Các công cụ của Geoman (polygon, chữ nhật, ranh giới, khoét lỗ) dùng dot riêng của Geoman cùng kiểu,
   dot đó còn nhảy tới điểm dính nút khi bật tự dính. */
const cursorDot = document.createElement('div');
cursorDot.className = 'cursor-dot'; cursorDot.hidden = true;
map.getContainer().appendChild(cursorDot);
const ownDotTool = () => tool === 'rbox' || tool === 'sam' || !!erase;
function updateCursorMode(){ map.getContainer().classList.toggle('dot-cursor', !!cur && (tool !== 'select' || !!erase)); if (!ownDotTool()) cursorDot.hidden = true; }
function moveCursorDot(cp){
  if (!cur || !ownDotTool() || !cp) { cursorDot.hidden = true; return; }
  cursorDot.hidden = false;
  cursorDot.style.transform = `translate(${cp.x}px, ${cp.y}px)`;
}
map.on('mouseout', () => { cursorDot.hidden = true; });
/* Đang phóng to/thu nhỏ: Leaflet chạy hiệu ứng zoom, tọa độ bản đồ của chuột chưa ổn định nên dot của công cụ vẽ đứng yên
   tới khi hết zoom (lăn chuột liên tục thì đứng suốt). Trong lúc zoom, dot riêng bám thẳng theo tọa độ màn hình của chuột;
   zoom xong thì trả lại dot của công cụ vẽ và phát lại vị trí chuột cuối để đường vẽ tạm / điểm dính cập nhật ngay. */
(() => {
  const mc = map.getContainer();
  let zooming = false, last = null, raf = 0;
  const place = () => { raf = 0; if (zooming && last) { cursorDot.hidden = false; cursorDot.style.transform = `translate(${last.x}px, ${last.y}px)`; } };
  mc.addEventListener('mousemove', e => {
    const r = mc.getBoundingClientRect();
    last = {x: e.clientX - r.left, y: e.clientY - r.top, ev: e};
    if (zooming && !raf) raf = requestAnimationFrame(place);
  }, {passive: true});
  mc.addEventListener('mouseleave', () => { last = null; if (zooming) cursorDot.hidden = true; });
  map.on('zoomstart', () => {
    if (!cur || tool === 'select' && !erase) return;
    zooming = true; mc.classList.add('al-zooming'); place();
  });
  map.on('zoomend', () => {
    if (!zooming) return;
    zooming = false; mc.classList.remove('al-zooming');
    if (!ownDotTool()) cursorDot.hidden = true;
    if (!last) return;
    const cp = L.point(last.x, last.y);
    map.fire('mousemove', {containerPoint: cp, layerPoint: map.containerPointToLayerPoint(cp), latlng: map.containerPointToLatLng(cp), originalEvent: last.ev});
  });
})();
function eraseAt(pt){
  const r = feats.get(erase.id); if (!r) return 0;
  let removed = 0, blocked = false;
  const far = ll => map.latLngToContainerPoint(ll).distanceTo(pt) > ERASE_R;
  const prunePoly = rings => {
    const out = [];
    rings.forEach((ring, i) => {
      const keep = ring.filter(far);
      if (keep.length === ring.length) { out.push(ring); return; }
      if (keep.length >= 3) { removed += ring.length - keep.length; out.push(keep); return; }
      if (i > 0) { removed += ring.length; return; }
      blocked = true; out.push(ring);
    });
    return out;
  };
  const ll0 = r.layer.getLatLngs();
  const next = L.LineUtil.isFlat(ll0[0]) ? prunePoly(ll0) : ll0.map(prunePoly);
  if (removed) { r.layer.setLatLngs(next); try { r.layer.pm.disable(); r.layer.pm.enable(pmOptions(r)); } catch {} }
  if (blocked && !erase.warned) { erase.warned = true; toast('Vùng cần giữ ít nhất 3 nút. Muốn bỏ cả vùng thì bấm Delete.'); }
  return removed;
}
const moveRing = pt => { eraseRing.style.left = pt.x + 'px'; eraseRing.style.top = pt.y + 'px'; };
map.getContainer().addEventListener('mousedown', e => {
  if (e.button !== 2 || editingId == null) return;
  const r = feats.get(editingId); if (!r) return;
  if (boxEd || isBox(r)) { e.preventDefault(); e.stopPropagation(); toast('Khung chữ nhật không xóa nút được; kéo góc/cạnh để đổi cỡ.'); return; }
  e.preventDefault(); e.stopPropagation();
  const pt = map.mouseEventToContainerPoint(e);
  erase = {id: editingId, prev: serialize(r), removed: 0, pt: null, raf: 0, warned: false};
  map.getContainer().classList.add('erasing'); updateCursorMode();
  eraseRing.style.width = eraseRing.style.height = ERASE_R * 2 + 'px';
  eraseRing.hidden = false; moveRing(pt);
  erase.removed += eraseAt(pt);
}, true);
document.addEventListener('mousemove', e => {
  if (!erase) return;
  e.preventDefault();
  erase.pt = map.mouseEventToContainerPoint(e); moveRing(erase.pt);
  if (erase.raf) return;
  erase.raf = requestAnimationFrame(() => { if (!erase) return; erase.raf = 0; if (erase.pt) erase.removed += eraseAt(erase.pt); });
}, true);
document.addEventListener('mouseup', e => {
  if (!erase) return;
  e.preventDefault(); e.stopPropagation();
  if (erase.raf) cancelAnimationFrame(erase.raf);
  const r = feats.get(erase.id), n = erase.removed;
  if (r && n) {
    pushUndo('xóa nút', [{fid: r.fid, rec: erase.prev}]);
    if (!selfJoin(r)) { editPrev = serialize(r); changed(); toast(`Đã xóa ${n} nút. Ctrl+Z để lấy lại.`); }
  }
  erase = null; eraseRing.hidden = true; map.getContainer().classList.remove('erasing'); updateCursorMode();
}, true);
map.getContainer().addEventListener('contextmenu', e => { if (editingId != null || erase) { e.preventDefault(); e.stopPropagation(); } }, true);

/* ============================== Công cụ vẽ ============================== */
const TOOL_TEXT = {
  select: 'Chọn: bấm vùng để chọn và sửa nút, Shift + bấm để chọn nhiều',
  poly: 'Vẽ vùng: bấm từng đỉnh, bấm đỉnh đầu hoặc Enter để khép, Esc để thoát',
  rect: 'Hình chữ nhật: bấm góc đầu rồi góc đối diện',
  rbox: 'Khung xoay: bấm 2 điểm theo một cạnh dài, rê chuột lấy bề rộng, bấm lần 3 để xong',
  sanbay: 'Ranh giới sân bay: vẽ polygon theo hàng rào, đường vành đai',
  hole: 'Khoét lỗ: vẽ phần cần bỏ khỏi vùng đang chọn',
  sam: 'SAM: kéo khung quanh đối tượng hoặc bấm một điểm lên đối tượng',
};
let holeTarget = null;
function setTool(t, opt = {}){
  if (!cur && t !== 'select') { toast('Thêm và mở một ảnh trước.'); return; }
  if (t !== 'select' && t !== 'rbox' && t !== 'sam' && !LIBS.pm) { toast('Thư viện vẽ chưa tải được (cần Internet khi mở trang).', 'bad'); return; }
  if (t === 'hole') {
    const ids = [...selected].filter(id => feats.get(id)?.cls !== undefined);
    if (ids.length !== 1) { toast('Chọn đúng một vùng rồi bấm K để khoét lỗ.'); return; }
    if (isBox(feats.get(ids[0]))) { toast('Khung bbox luôn là hình chữ nhật, không khoét lỗ được.', 'warn'); return; }
    if (!LIBS.clip) { toast('Thiếu thư viện cắt vùng.', 'bad'); return; }
    holeTarget = ids[0];
  } else holeTarget = null;
  if (t === 'sam' && !samLocalOk() && !server?.models?.length) { toast(IN_APP ? 'SAM chưa sẵn sàng: model đang tải hoặc chưa có (xem tab Model).' : 'Cần mở trang qua máy chủ và có model SAM (.pt).', 'warn'); return; }
  if (tool === 'sam' && t !== 'sam') samClear(false);
  stopEdit();
  if (LIBS.pm) map.pm.disableDraw();
  rboxReset(); samReset();
  tool = t;
  const col = t === 'sanbay' ? '#f97316' : t === 'hole' ? '#e5484d' : (clsByNum(activeCls)?.color || '#94a3b8');
  const R = drawRenderer ? {renderer: drawRenderer} : {};
  const style = {color: col, fillColor: col, fillOpacity: 0.15, weight: 1.5, ...R};
  const line = contrastFor(col);                       // đường nối giữa các nút khi đang vẽ: mảnh, khác màu lớp
  setNodeColors(col);
  if (t === 'poly' || t === 'sanbay' || t === 'hole')
    map.pm.enableDraw('Polygon', {continueDrawing: t === 'poly', snappable: prefs.snap > 0, snapDistance: prefs.snap || 1, tooltips: false, cursorMarker: true,
      pathOptions: style, templineStyle: {color: line, weight: 1.2, ...R}, hintlineStyle: {color: line, dashArray: [4, 4], weight: 1.2, ...R}});
  if (t === 'rect') map.pm.enableDraw('Rectangle', {continueDrawing: true, tooltips: false, cursorMarker: true, pathOptions: style});
  map.dragging[t === 'sam' && !samLocalOk() ? 'disable' : 'enable']();
  map.boxZoom[t === 'sam' ? 'disable' : 'enable']();
  if (t === 'select' && selected.size === 1 && prefs.nodes) startEdit([...selected][0]);
  updateCursorMode();
  renderMode(); if (t === 'sam') samHint(); scheduleMergeHints();
}
map.on('pm:create', e => {
  const layer = e.layer;
  group.removeLayer(layer);
  let geom = pixGeom(layer);
  if (tool === 'hole') { applyHoleCut(geom); return; }
  const fid = nextFid();
  pushUndo(tool === 'sanbay' ? 'vẽ ranh giới sân bay' : 'vẽ vùng', [{fid, rec: null}]);
  if (tool === 'sanbay') {
    register({fid, cls: ZONE_CLS, geom, src: 'tay'});
    if (cfg.zone && cur.zone !== 'polygon') { cur.zone = 'polygon'; toast('Đã khai báo ảnh có ranh giới sân bay.'); }
    datKhoaZone(true, true);                           // vẽ xong thì khóa: công cụ S thoát, vẽ nhãn khác ngay được
    toast('Đã vẽ ranh giới sân bay và khóa lại. Chọn lớp rồi vẽ nhãn trong vùng; mở khóa ở bảng Lớp hiển thị khi cần sửa ranh giới.', 'ok', 6000);
  } else {
    const c = clsByNum(activeCls);
    // vẽ bằng R: bbox thường (thẳng, không xoay); polygon của lớp khung: đổi thành bbox xoay ôm sát
    const shape = e.shape === 'Rectangle' ? 'box' : c && c.geom === 'bbox' ? 'rbox' : null;
    const b = shape ? boxOf(geom, shape === 'box') : null;
    register({fid, cls: c ? c.num : 0, geom: b ? boxGeom(b) : geom, src: 'tay', ...(b ? {shape} : {})});
    if (b && e.shape === 'Polygon') toast(`${c.name} là lớp khung: đã đổi vùng vừa vẽ thành khung chữ nhật ôm sát. Lần sau dùng R (thẳng) hoặc B (xoay).`);
  }
  changed(); renderObj();
  mhFocus = fid;                                        // vừa vẽ xong: hiện nút Gộp với vùng cùng lớp chạm hoặc đè lên
  scheduleMergeHints();
});
map.on('pm:drawend', () => setTimeout(() => {
  if (['poly', 'rect', 'sanbay', 'hole'].includes(tool) && LIBS.pm && !map.pm.globalDrawModeEnabled()) setTool('select');
}, 0));

/* Enter: kết thúc polygon đang vẽ */
document.addEventListener('keydown', e => {                // Enter: kết thúc đường/polygon đang vẽ
  if (e.key !== 'Enter' || !LIBS.pm || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  for (const s of ['Polygon']) {
    const d = map.pm.Draw[s];
    try { if (d.enabled() && d._layer?.getLatLngs().length >= (s === 'Line' ? 2 : 3)) { e.preventDefault(); d._finishShape(); return; } } catch {}
  }
});

/* Khung xoay (bbox): điểm 1, điểm 2 là một cạnh; điểm 3 lấy bề rộng. */
const rbox = {pts: [], line: null, poly: null, mouse: null};
function rboxReset(){
  rbox.pts = []; rbox.mouse = null;
  if (rbox.line) { map.removeLayer(rbox.line); rbox.line = null; } if (rbox.poly) { map.removeLayer(rbox.poly); rbox.poly = null; }
  (rbox.dots || []).forEach(m => map.removeLayer(m)); rbox.dots = [];
}
function rboxCorners(p1, p2, p3){
  const ux = p2[0] - p1[0], uy = p2[1] - p1[1], L2 = Math.hypot(ux, uy) || 1;
  const nx = -uy / L2, ny = ux / L2, d = (p3[0] - p1[0]) * nx + (p3[1] - p1[1]) * ny;
  return [p1, p2, [p2[0] + nx * d, p2[1] + ny * d], [p1[0] + nx * d, p1[1] + ny * d]];
}
function drawRbox(){
  setTimeout(updateUndoButtons, 0);
  const col = clsByNum(activeCls)?.color || '#94a3b8';
  if (rbox.line) { map.removeLayer(rbox.line); rbox.line = null; }
  if (rbox.poly) { map.removeLayer(rbox.poly); rbox.poly = null; }
  const pts = rbox.mouse ? [...rbox.pts, rbox.mouse] : rbox.pts;
  // các điểm đã đặt của khung xoay hiện dot giống nút của polygon
  rbox.dots = rbox.dots || [];
  while (rbox.dots.length > rbox.pts.length) map.removeLayer(rbox.dots.pop());
  rbox.pts.forEach((p, i) => {
    if (!rbox.dots[i]) rbox.dots[i] = L.marker(toLL(p), {snapIgnore: true, pmIgnore: true, icon: L.divIcon({className: 'marker-icon', iconSize: [11, 11]}), interactive: false, keyboard: false}).addTo(map);
    else rbox.dots[i].setLatLng(toLL(p));
  });
  const R = drawRenderer ? {renderer: drawRenderer} : {};
  if (pts.length === 2) rbox.line = L.polyline(pts.map(toLL), {snapIgnore: true, pmIgnore: true, color: contrastFor(col), weight: 1.2, dashArray: '4 4', interactive: false, ...R}).addTo(map);
  if (pts.length === 3) rbox.poly = L.polygon(rboxCorners(...pts).map(toLL), {snapIgnore: true, pmIgnore: true, color: contrastFor(col), weight: 1.2, dashArray: '4 4', fillColor: col, fillOpacity: 0.15, interactive: false, ...R}).addTo(map);
}
const llPix = ll => [ll.lng, -ll.lat];
map.on('click', e => {
  if (tool === 'select' && !e.originalEvent.shiftKey && !swallowClick) { if (selected.size) select([]); return; }
  if (tool !== 'rbox') return;
  rbox.pts.push(llPix(e.latlng)); rbox.mouse = null;
  if (rbox.pts.length === 3) {
    const corners = rboxCorners(...rbox.pts).map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);
    rboxReset();
    const c = clsByNum(activeCls), fid = nextFid();
    pushUndo('vẽ khung xoay', [{fid, rec: null}]);
    register({fid, cls: c ? c.num : 0, geom: {type: 'Polygon', coordinates: [[...corners, corners[0]]]}, src: 'tay', shape: 'rbox'});
    changed(); renderObj();
  } else drawRbox();
});
// Rê chuột: gom về tối đa một lần cập nhật mỗi khung hình (requestAnimationFrame) thay vì mỗi sự kiện chuột.
let mmLast = null, mmCp = null, mmQueued = false;
map.on('mousemove', e => {
  mmLast = e.latlng; mmCp = e.containerPoint;
  if (mmQueued) return;
  mmQueued = true;
  requestAnimationFrame(() => {
    mmQueued = false;
    moveCursorDot(mmCp);
    const p = llPix(mmLast);
    if (cur) { const el = $('#cursorPos'); el.hidden = false; el.textContent = `x ${Math.floor(p[0])} · y ${Math.floor(p[1])}${cursorGeoText(p)}`; }
    if (tool === 'rbox' && rbox.pts.length) { rbox.mouse = p; drawRbox(); }
  });
});

/* ============================== Khoét lỗ, gộp, tách, lấp ============================== */
function polysOf(geom){ return geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : []; }
function geomFromPolys(res){ return res.length === 1 ? {type: 'Polygon', coordinates: res[0]} : {type: 'MultiPolygon', coordinates: res}; }
function applyHoleCut(cutGeom){
  const fid = holeTarget, r = feats.get(fid);
  holeTarget = null; setTool('select');
  if (!r) return;
  const prev = serialize(r);
  let res;
  try { res = polygonClipping.difference(polysOf(prev.geom), polysOf(cutGeom)); }
  catch (err) { toast('Không khoét được: ' + (err.message || err), 'warn'); return; }
  if (!res.length) { toast('Hình khoét phủ kín cả vùng nên không áp dụng. Muốn bỏ cả vùng thì bấm Delete.', 'warn'); select([fid]); return; }
  res.sort((a, b) => polyArea(b) - polyArea(a));
  const before = [{fid, rec: prev}];
  replaceGeom(r, {type: 'Polygon', coordinates: res[0]});
  const created = res.slice(1).map(p => { const nf = nextFid(); before.push({fid: nf, rec: null}); return register({fid: nf, cls: r.cls, geom: {type: 'Polygon', coordinates: p}, xacminh: r.xacminh, note: r.note, src: r.src})?.fid; }).filter(Boolean);
  pushUndo('khoét lỗ', before);
  select([fid]); changed();
  toast(created.length ? `Khoét đứt vùng: đã tách thành ${created.length + 1} vùng riêng. Bấm phần muốn bỏ rồi Delete.` : 'Đã khoét lỗ. Ctrl+Z để quay lại.', 'ok');
}
function mergeSelected(ids = [...selected]){
  if (ids.length < 2) { toast('Chọn ít nhất 2 vùng (Shift + bấm) để gộp.'); return; }
  if (ids.some(id => isBox(feats.get(id)))) { toast('Khung bbox (máy bay, xe…) mỗi khung là một đối tượng, không gộp được.', 'warn'); return; }
  if (!LIBS.clip) { toast('Thiếu thư viện gộp vùng.', 'bad'); return; }
  const recs = ids.map(id => serialize(feats.get(id)));
  let res;
  try { res = polygonClipping.union(...recs.map(r => polysOf(r.geom))); }
  catch (err) { toast('Không gộp được: ' + (err.message || err), 'warn'); return; }
  if (!res.length) return;
  const main = recs.reduce((a, b) => geomArea(b.geom) > geomArea(a.geom) ? b : a);
  stopEdit();
  ids.forEach(removeRec);
  const fid = nextFid();
  register({fid, cls: main.cls, geom: geomFromPolys(res), xacminh: [...new Set(recs.map(r => r.xacminh).filter(Boolean))].join('; '),
    note: [...new Set(recs.map(r => r.note).filter(Boolean))].join('; '), src: 'tay'});
  pushUndo('gộp vùng', [...recs.map(r => ({fid: r.fid, rec: r})), {fid, rec: null}]);
  select([fid]); changed();
  const classes = new Set(recs.map(r => r.cls));
  toast(`Đã gộp ${recs.length} vùng.${classes.size > 1 ? ' Các vùng khác lớp, đã lấy lớp của vùng lớn nhất.' : ''}${res.length > 1 ? ` Kết quả có ${res.length} phần rời (T để tách).` : ''}`, classes.size > 1 ? 'warn' : 'ok');
}
function splitSelected(){
  const before = [], out = [];
  [...selected].forEach(fid => {
    const r = feats.get(fid); const s = serialize(r);
    if (s.geom.type !== 'MultiPolygon' || s.geom.coordinates.length < 2) return;
    const parts = [...s.geom.coordinates].sort((a, b) => polyArea(b) - polyArea(a));
    before.push({fid, rec: s});
    replaceGeom(r, {type: 'Polygon', coordinates: parts[0]}); out.push(fid);
    parts.slice(1).forEach(p => { const nf = nextFid(); before.push({fid: nf, rec: null}); register({fid: nf, cls: r.cls, geom: {type: 'Polygon', coordinates: p}, xacminh: r.xacminh, note: r.note, src: r.src}); out.push(nf); });
  });
  if (!before.length) { toast('Vùng đang chọn chỉ có một phần liền, không có gì để tách.'); return; }
  pushUndo('tách vùng', before);
  select(out); changed();
  toast(`Đã tách thành ${out.length} vùng riêng.`, 'ok');
}
function fillHoles(){
  const before = []; let n = 0;
  [...selected].forEach(fid => {
    const r = feats.get(fid), s = serialize(r);
    const polys = polysOf(s.geom); const holes = polys.reduce((a, p) => a + p.length - 1, 0);
    if (!holes) return;
    before.push({fid, rec: s}); n += holes;
    replaceGeom(r, geomFromPolys(polys.map(p => [p[0]])));
  });
  if (!n) { toast('Vùng đang chọn không có lỗ nào.'); return; }
  pushUndo('lấp lỗ', before); changed(); renderObj();
  toast(`Đã lấp ${n} lỗ. Ctrl+Z để quay lại.`, 'ok');
}
function toRotatedBox(){
  const before = [];
  [...selected].forEach(fid => {
    const r = feats.get(fid), s = serialize(r);
    const pts = polysOf(s.geom).flatMap(p => p[0]);
    const m = minAreaRect(pts); if (!m) return;
    before.push({fid, rec: s});
    replaceGeom(r, {type: 'Polygon', coordinates: [[...m.corners, m.corners[0]]]}); r.shape = 'rbox';
  });
  if (!before.length) return;
  pushUndo('ép khung xoay', before); changed(); renderObj();
  toast('Đã đổi thành khung xoay nhỏ nhất ôm vùng.', 'ok');
}
function deleteSelected(){
  if (!selected.size) { toast('Chưa chọn vùng nào để xóa.'); return; }
  const before = snap([...selected]);
  [...selected].forEach(removeRec);
  pushUndo('xóa vùng', before);
  changed(); renderObj();
  toast(`Đã xóa ${before.length} vùng. Ctrl+Z để lấy lại.`);
}
function assignClass(num){
  const c = clsByNum(num); if (!c) return;
  activeCls = num;
  if (selected.size) {
    const ids = [...selected].filter(id => feats.get(id).cls !== ZONE_CLS && feats.get(id).cls !== num);
    if (ids.length) {
      pushUndo('đổi lớp', snap(ids));
      stopEdit();
      let boxed = 0;
      ids.forEach(id => {
        const r = feats.get(id); r.cls = num;
        if (c.geom === 'bbox') {                         // lớp khung: đổi vùng thành hình chữ nhật nhỏ nhất ôm nó
          if (r.shape !== 'box') r.shape = 'rbox';      // bbox thường giữ thẳng; vùng khác thành bbox xoay ôm sát
          const g = serialize(r).geom, b = boxOf(g, r.shape === 'box');
          if (b && JSON.stringify(boxGeom(b)) !== JSON.stringify(g)) { replaceGeom(r, boxGeom(b)); boxed++; }
        }
        restyle(r);
      });
      changed();
      if (selected.size === 1 && prefs.nodes && tool === 'select') startEdit([...selected][0]);
      toast(`Đã gán “${c.name}” cho ${ids.length} vùng.${boxed ? ` ${boxed} vùng đã chuyển thành khung chữ nhật.` : ''}`);
    }
  }
  renderClasses(); renderObj(); renderMode();
}

/* ============================== Thay đổi và tự lưu ============================== */
/* Trạng thái hiển thị "AI gán": ảnh chỉ có vùng AI vẽ sẵn, người chưa sửa gì. Mọi thay đổi khác (vẽ, sửa nút, đổi lớp, xóa, hoàn tác…)
   đều tính là người sửa: cur.nguoi_sua = true, ảnh về "Đang gán". Các chỗ AI vẽ sẵn gọi changedByAI() thay cho changed(). */
let aiDangVe = false;
function changedByAI(){ aiDangVe = true; try { changed(); } finally { aiDangVe = false; } }
/* ===== Vùng normal (lớp 27) không được chồng lên ranh giới sân bay =====
   Có ranh giới sân bay trong ảnh thì mọi vùng normal tự bị khoét phần nằm trong ranh giới (có thể thành vùng có lỗ hoặc nhiều mảnh; nằm trọn bên trong thì bỏ).
   Chạy mỗi khi nhãn đổi; gộp chung vào bước hoàn tác của thao tác vừa làm. Khi xuất gói, capNormalRecs (2_geom.js) làm lại một lần nữa cho chắc. */
let capSig = '';
function capNormal(khongUndo){
  if (!cur || !LIBS.clip || cfg.ignore == null) return false;
  const zr = [], nr = [];
  feats.forEach(r => { if (r.cls === ZONE_CLS) zr.push(r); else if (r.cls === cfg.ignore) nr.push(r); });
  if (!zr.length || !nr.length) { capSig = ''; return false; }
  const sigOf = () => [...zr, ...nr].filter(r => feats.has(r.fid)).map(r => r.fid + ':' + JSON.stringify(pixGeom(r.layer).coordinates)).join('|');
  const sig = sigOf(); if (sig === capSig) return false;
  const zones = zr.flatMap(r => polysOf(serialize(r).geom)), snaps = []; let bo = 0;
  nr.forEach(r => {
    const s0 = serialize(r); let res;
    try { res = polygonClipping.difference(polysOf(s0.geom), zones); } catch { return; }
    const dien = res.reduce((a, p) => a + polyArea(p), 0);
    if (s0 && geomArea(s0.geom) - dien < 0.5) return;                       // không có phần nào nằm trong ranh giới
    snaps.push({fid: r.fid, rec: s0});
    if (!res.length) { removeRec(r.fid); bo++; } else replaceGeom(r, geomFromPolys(res));
  });
  capSig = sigOf();
  if (!snaps.length) return false;
  if (!khongUndo) {
    const last = undoStack.at(-1), co = new Set((last?.before || []).map(b => b.fid)), them = snaps.filter(x => !co.has(x.fid));
    if (last) last.before.push(...them); else pushUndo('khoét vùng normal', snaps);
  }
  select([...selected].filter(id => feats.has(id)));
  toast(bo ? `Vùng normal nằm trọn trong ranh giới sân bay nên đã bỏ (${bo}); các vùng còn lại được khoét phần chồng lên ranh giới.` : 'Vùng normal không chồng lên ranh giới sân bay: đã tự khoét phần nằm trong ranh giới (Ctrl+Z để quay lại).', 'ok', 5000);
  return true;
}
function changed(){
  if (!cur) return;
  capNormal(capKhongUndo);
  dirty = true;
  if (!aiDangVe) cur.nguoi_sua = true;
  else if (cur.nguoi_sua == null) cur.nguoi_sua = [...feats.values()].some(r => r.src !== 'ai');   // ảnh tạo từ bản cũ: có vùng người vẽ thì coi là đã sửa
  if (cur.status !== 'Dang_gan') {
    cur.history.push({t: nowISO(), su_kien: 'sua_sau_chot', truoc: cur.status});
    cur.status = 'Dang_gan'; cur.qc = null;
    toast('Ảnh đã chốt vừa bị sửa: trạng thái về Đang gán, cần chốt lại.', 'warn');
  }
  cur.qc = cur.qc ? {...cur.qc, cu: true} : null;
  markDirty();
  renderClasses(); renderImages(); renderHeader(); renderQCBadge(); scheduleMask(); scheduleList(); snapInvalidate(); scheduleNames(); scheduleMergeHints(); if (typeof capNhatToaDo === 'function') capNhatToaDo();
}
/* ===== Lưu: tự lưu theo chu kỳ (mặc định 60 giây, người dùng chọn) hoặc lưu thủ công (Ctrl+S / nút Lưu).
   Chuyển ảnh, chốt ảnh, xuất gói luôn lưu trước. Đóng trang khi còn thay đổi chưa lưu thì trình duyệt hỏi lại. ===== */
let dirtySince = 0;
const saveMode = () => prefs.saveMode === 'manual' ? 'manual' : 'auto';
const saveEveryMs = () => Math.min(3600, Math.max(5, +prefs.saveEvery || 60)) * 1000;
const fmtDur = s => s >= 60 ? `${Math.floor(s / 60)} phút${s % 60 ? ` ${s % 60} giây` : ''}` : `${s} giây`;
function armAutoSave(){
  clearTimeout(saveTimer); saveTimer = null;
  if (!dirty || saveMode() !== 'auto') return;
  saveTimer = setTimeout(() => saveCurrent('tu_dong'), Math.max(0, dirtySince + saveEveryMs() - Date.now()));
}
function markDirty(){
  dirty = true;
  if (!dirtySince) { dirtySince = Date.now(); armAutoSave(); }
  renderSaveChip();
}
function renderSaveChip(){
  const chip = $('#saveChip'), btn = $('#btnSave');
  if (btn) btn.disabled = !cur || !dirty;
  if (!dirty) return;
  if (saveMode() === 'auto') {
    const left = Math.max(0, Math.ceil((dirtySince + saveEveryMs() - Date.now()) / 1000));
    chip.textContent = `Chưa lưu · tự lưu sau ${fmtDur(left)}`;
  } else chip.textContent = 'Chưa lưu · bấm Lưu hoặc Ctrl+S';
  chip.className = 'chip warn';
}
setInterval(() => { if (dirty) renderSaveChip(); }, 1000);
async function saveCurrent(how){
  clearTimeout(saveTimer); saveTimer = null;
  if (!cur) return;
  cur.feats = [...feats.values()].map(serialize);
  const ok = await persistState(cur);
  if (ok) { dirty = false; dirtySince = 0; }
  const chip = $('#saveChip'), t = new Date().toLocaleTimeString('vi-VN', {hour: '2-digit', minute: '2-digit', second: '2-digit'});
  chip.textContent = ok ? `${how === 'tu_dong' ? 'Đã tự lưu' : 'Đã lưu'} ${t}` : 'Không lưu được vào trình duyệt';
  chip.className = 'chip ' + (ok ? 'ok' : 'bad');
  if (!ok) { dirty = true; armAutoSave(); }
  renderSaveChip();
  return ok;
}
async function manualSave(){
  if (!cur) { toast('Chưa mở ảnh nào.'); return; }
  if (!dirty) { toast('Không có thay đổi mới cần lưu.'); return; }
  const ok = await saveCurrent('tay');
  toast(ok ? `Đã lưu ${cur.id}.` : 'Không lưu được vào trình duyệt (bộ nhớ đầy hoặc chế độ ẩn danh?).', ok ? 'ok' : 'bad');
}
// Ctrl+S ở mọi nơi trên trang (kể cả khi đang gõ trong ô nhập): lưu nhãn thay vì lưu trang web
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); manualSave(); }
}, true);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && dirty && saveMode() === 'auto') saveCurrent('tu_dong'); });
/* Phút gán: cộng dồn khi trang đang hiện và có thao tác trong 90 giây gần nhất. */
let lastAct = Date.now();
['mousedown', 'keydown', 'wheel'].forEach(ev => document.addEventListener(ev, () => { lastAct = Date.now(); }, {passive: true, capture: true}));
setInterval(() => {
  if (cur && document.visibilityState === 'visible' && Date.now() - lastAct < 90000) { cur.minutes = Math.round((cur.minutes + 0.25) * 100) / 100; if (!dirty) persistState(cur); }
}, 15000);
window.addEventListener('beforeunload', e => {
  if (!dirty) return;
  if (saveMode() === 'auto') saveCurrent('tu_dong');   // cố lưu; vẫn hỏi lại vì trình duyệt có thể đóng trước khi lưu xong
  if (window.AIRLABEL_APP) return;                     // app desktop: cửa sổ app tự hỏi lưu trước khi thoát (window.__alDong)
  e.preventDefault(); e.returnValue = '';
});
