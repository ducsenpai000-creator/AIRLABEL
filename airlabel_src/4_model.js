/* ============================== Model ONNX trong trình duyệt ============================== */
const onnx = {session: null, name: '', inName: '', outName: '', channels: 0, outKind: '', map: []};
if (LIBS.ort) {
  try {
    ort.env.wasm.wasmPaths = new URL('vendor/', location.href).href;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.simd = true;
  } catch {}
}
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
function tileTensor(canvas, x0, y0, S, norm){
  const t = document.createElement('canvas'); t.width = S; t.height = S;
  const g = t.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.drawImage(canvas, x0, y0, S, S, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data, out = new Float32Array(3 * S * S), N = S * S;
  for (let i = 0, j = 0; i < N; i++, j += 4) for (let k = 0; k < 3; k++) {
    const v = d[j + k];
    out[k * N + i] = norm === 'imagenet' ? (v / 255 - MEAN[k]) / STD[k] : norm === '01' ? v / 255 : v;
  }
  return new ort.Tensor('float32', out, [1, 3, S, S]);
}
/* Đọc đầu ra: [1,C,h,w] (xác suất/logit từng lớp) hoặc [1,h,w], [1,1,h,w] (mã lớp sẵn). Trả mảng mã kênh theo lưới h×w. */
function readOutput(t){
  const dims = t.dims, data = t.data;
  if (dims.length === 4 && dims[1] > 1) {
    const C = dims[1], h = dims[2], w = dims[3], N = h * w, out = new Uint16Array(N);
    for (let i = 0; i < N; i++) { let best = 0, bv = -Infinity; for (let c = 0; c < C; c++) { const v = data[c * N + i]; if (v > bv) { bv = v; best = c; } } out[i] = best; }
    return {C, h, w, ids: out};
  }
  const h = dims[dims.length - 2], w = dims[dims.length - 1], N = h * w, out = new Uint16Array(N);
  let mx = 0;
  for (let i = 0; i < N; i++) { const v = Math.max(0, Math.round(Number(data[i]))); out[i] = v; if (v > mx) mx = v; }
  return {C: mx + 1, h, w, ids: out};
}
async function loadOnnx(file){
  if (!LIBS.ort) { toast('Thư viện ONNX chưa tải được (cần Internet khi mở trang).', 'bad'); return; }
  busy('Đang nạp model ONNX', 0.2, file.name);
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    onnx.session = await ort.InferenceSession.create(buf, {executionProviders: ['wasm'], graphOptimizationLevel: 'all'});
    onnx.name = file.name; onnx.inName = onnx.session.inputNames[0]; onnx.outName = onnx.session.outputNames[0];
    busy('Đang chạy thử để đọc số lớp đầu ra', 0.6);
    const S = +$('#onnxSize').value || 512;
    const r = await onnx.session.run({[onnx.inName]: new ort.Tensor('float32', new Float32Array(3 * S * S), [1, 3, S, S])});
    const t = r[onnx.outName];
    onnx.channels = t.dims.length === 4 && t.dims[1] > 1 ? t.dims[1] : 0;
    onnx.outKind = onnx.channels ? `xác suất ${onnx.channels} kênh` : 'mã lớp trực tiếp';
    const n = onnx.channels || Math.max(2, cfg.classes.length + 1);
    onnx.map = Array.from({length: n}, (_, c) => { const k = clsByNum(c); return k && !aiForbidden(k) && k.tier !== 4 ? k.num : 0; });
    busy(null);
    renderModel();
    toast(`Đã nạp ${file.name}.`, 'ok');
  } catch (err) {
    busy(null); onnx.session = null;
    const m = String(err.message || err);
    toast(/wasm|WebAssembly|CompileError|unsafe-eval/i.test(m) ? 'Trình duyệt này chặn WebAssembly nên không chạy được ONNX. Thử mở qua máy chủ trên máy (Mo-AirLabel.bat).' : 'Không nạp được model: ' + m, 'bad', 9000);
  }
}
async function runOnnx(){
  if (!onnx.session || !cur || !curPixels) return;
  const S = +$('#onnxSize').value || 512, norm = $('#onnxNorm').value, W = cur.w, H = cur.h;
  const cmap = new Uint8Array(W * H);
  const tiles = []; for (let y = 0; y < H; y += S) for (let x = 0; x < W; x += S) tiles.push([x, y]);
  try {
    for (let k = 0; k < tiles.length; k++) {
      busy('Đang chạy model', k / tiles.length, `ô ${k + 1}/${tiles.length}`); await tick();
      const [x0, y0] = tiles[k];
      const r = await onnx.session.run({[onnx.inName]: tileTensor(curPixels.canvas, x0, y0, S, norm)});
      const o = readOutput(r[onnx.outName]);
      const sx = o.w / S, sy = o.h / S;
      for (let y = 0; y < S && y0 + y < H; y++) for (let x = 0; x < S && x0 + x < W; x++) {
        const ch = o.ids[Math.min(o.h - 1, Math.floor(y * sy)) * o.w + Math.min(o.w - 1, Math.floor(x * sx))];
        cmap[(y0 + y) * W + x0 + x] = onnx.map[ch] || 0;
      }
    }
    busy('Đang đổi thành polygon', 0.95); await tick();
    const made = polygonizeInto(cmap, W, H, 'ai', `[AI ${onnx.name}]`);
    cur.prelabelMap = cmap;
    cur.prelabel = {model: onnx.name, luc: nowISO(), lop: [...new Set(onnx.map.filter(Boolean))].map(n => clsByNum(n)?.code)};
    cur.history.push({t: nowISO(), su_kien: 'ai_ve_san', model: onnx.name, so_vung: made});
    busy(null); changed();
    toast(made ? `AI đã vẽ sẵn ${made} vùng. Rà lại từng vùng trước khi chốt.` : 'Model không tìm thấy vùng nào thuộc các lớp đã bật.', made ? 'ok' : 'warn', 6000);
  } catch (err) { busy(null); toast('Chạy model lỗi: ' + (err.message || err), 'bad', 8000); }
}
/* Bản đồ mã lớp → polygon từng lớp (d3-contour), giảm nút, bỏ mảnh nhỏ. */
function polygonizeInto(cmap, W, H, src, note){
  if (!LIBS.contour) { toast('Thiếu thư viện tách đường viền.', 'bad'); return 0; }
  const nums = [...new Set(cmap)].filter(v => v && clsByNum(v));
  const before = [], vals = new Float32Array(W * H);
  let made = 0;
  nums.forEach(num => {
    const c = clsByNum(num);
    for (let i = 0; i < vals.length; i++) vals[i] = cmap[i] === num ? 1 : 0;
    const mp = d3.contours().size([W, H]).smooth(false).thresholds([0.5])(vals)[0];
    (mp?.coordinates || []).forEach(poly => {
      const rings = poly.map(r => { const s = L.LineUtil.simplify(r.map(([x, y]) => L.point(x, y)), 1.0).map(p => [p.x, p.y]); return closeRing(s); }).filter(r => r.length >= 4);
      if (!rings.length || polyArea(rings) < Math.max(c.min || 0, 6)) return;
      const fid = nextFid(); before.push({fid, rec: null});
      register({fid, cls: num, geom: {type: 'Polygon', coordinates: rings}, src, note});
      made++;
    });
  });
  if (before.length) pushUndo('AI vẽ sẵn', before);
  return made;
}

/* ============================== Máy chủ trên máy: SAM, YOLO (.pt) ============================== */
async function detectServer(){
  if (!/^https?:$/.test(location.protocol) || /claude\.ai|claudeusercontent|anthropic/i.test(location.hostname)) return null;
  try {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('/api/al/info', {signal: ctl.signal, cache: 'no-store'});
    const j = await r.json();
    return j && j.airlabel ? j : null;
  } catch { return null; }
}
async function srvJSON(path, body){
  const r = await fetch(path, {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1', 'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.loi || `máy chủ trả lỗi ${r.status}`);
  return j;
}
async function ensureServerImage(){
  if (cur.srvKey) return cur.srvKey;
  busy('Đang gửi ảnh cho máy chủ', 0.3, cur.id);
  const png = await canvasBlob(curPixels.canvas);
  const r = await fetch('/api/al/anh?id=' + encodeURIComponent(cur.id), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}, body: png});
  const j = await r.json().catch(() => ({}));
  busy(null);
  if (!r.ok) throw new Error(j.loi || 'không gửi được ảnh');
  cur.srvKey = j.key;
  return j.key;
}
async function samPrompt(box, point){
  const model = $('#ptSel').value;
  if (!model) { toast('Chọn model SAM trên máy chủ.', 'warn'); return; }
  try {
    const key = await ensureServerImage();
    busy('SAM đang tách đối tượng', 0.5);
    const j = await srvJSON('/api/al/sam', {key, model, box, point});
    busy(null);
    if (!j.polygons?.length) { toast('SAM không tách được vùng nào ở đây.', 'warn'); return; }
    const c = clsByNum(activeCls), before = [], ids = [];
    j.polygons.forEach(rings => {
      let geom = {type: 'Polygon', coordinates: rings.map(closeRing)};
      let shape = null;
      if (c && c.geom === 'bbox') { const m = minAreaRect(rings[0]); if (m) { geom = {type: 'Polygon', coordinates: [[...m.corners, m.corners[0]]]}; shape = 'rbox'; } }
      const fid = nextFid(); before.push({fid, rec: null});
      register({fid, cls: c ? c.num : 0, geom, src: 'sam', note: `[SAM ${model}]`, ...(shape ? {shape} : {})}); ids.push(fid);
    });
    pushUndo('SAM', before); select(ids); changed();
  } catch (err) { busy(null); toast('SAM lỗi: ' + (err.message || err), 'bad', 8000); }
}
async function runYolo(){
  const model = $('#ptSel').value;
  if (!model || !cur) return;
  try {
    const key = await ensureServerImage();
    busy('YOLO đang chạy trên cả ảnh', 0.5, model);
    const j = await srvJSON('/api/al/yolo', {key, model, conf: 0.25});
    busy(null);
    const before = []; let n = 0, unmatched = 0;
    (j.objects || []).forEach(o => {
      const c = cfg.classes.find(k => k.code.toLowerCase() === String(o.name).toLowerCase()) || null;
      if (c && aiForbidden(c)) return;
      if (!c) unmatched++;
      const fid = nextFid(); before.push({fid, rec: null});
      register({fid, cls: c ? c.num : 0, geom: {type: 'Polygon', coordinates: o.polygon.map(closeRing)}, src: 'ai', note: `[YOLO ${model}] ${o.name} ${nf1.format(o.conf * 100)}%`}); n++;
    });
    if (before.length) pushUndo('YOLO', before);
    cur.prelabel = {model, luc: nowISO()}; changed();
    toast(n ? `YOLO thêm ${n} vùng${unmatched ? `, ${unmatched} vùng có tên lớp không khớp bộ lớp nên để “chưa gán”` : ''}.` : 'YOLO không tìm thấy đối tượng nào.', n ? 'ok' : 'warn', 7000);
  } catch (err) { busy(null); toast('YOLO lỗi: ' + (err.message || err), 'bad', 8000); }
}
/* AI vẽ sẵn cả ảnh: U-Net (.pth) trên máy chủ, có thể kèm SAM chỉnh mép (gói AI, ai_prelabel.py). */
async function runAiPrelabel(){
  const model = $('#aiSel').value;
  if (!model) { toast('Chưa có model U-Net (.pth) trên máy chủ. Tải lên ở mục Model .pt / .pth.', 'warn'); return; }
  const sam = $('#aiSam').checked && !$('#aiSam').disabled ? (server.models || []).find(m => /sam/i.test(m) && /\.pt$/i.test(m)) || '' : '';
  try {
    const key = await ensureServerImage();
    busy(`AI đang vẽ sẵn (U-Net${sam ? ' + SAM chỉnh mép' : ''})`, 0.4, 'có thể mất 10–60 giây');
    const j = await srvJSON('/api/al/unet', {key, model, sam});
    busy(null);
    const before = []; let n = 0, skipped = 0;
    (j.objects || []).forEach(o => {
      const c = cfg.classes.find(k => k.code === o.code) || null;
      if (!c || aiForbidden(c)) { skipped++; return; }
      const fid = nextFid(); before.push({fid, rec: null});
      register({fid, cls: c.num, geom: {type: 'Polygon', coordinates: o.polygons.map(closeRing)}, src: 'ai', note: `[AI ${model}${sam ? ' + SAM' : ''}] cần rà`}); n++;
    });
    if (before.length) pushUndo('AI vẽ sẵn', before);
    cur.prelabel = {model, sam: sam || null, luc: nowISO(), lop: [...new Set((j.objects || []).map(o => o.code))]};
    cur.history.push({t: nowISO(), su_kien: 'ai_ve_san', model, sam: sam || null, so_vung: n});
    changed();
    toast(n ? `AI vẽ sẵn ${n} vùng trong ${nf1.format(j.giay || 0)} giây${j.thiet_bi ? ` (${j.thiet_bi})` : ''}${sam ? `, SAM chỉnh mép ${j.sam_sua} mảnh` : ''}. Rà lại từng vùng.${skipped ? ` Bỏ ${skipped} vùng không khớp bộ lớp.` : ''}` : 'AI không tìm thấy vùng nào.', n ? 'ok' : 'warn', 9000);
  } catch (err) { busy(null); toast('AI vẽ sẵn lỗi: ' + (err.message || err), 'bad', 9000); }
}
/* ===== Học lại từ ảnh đã chốt: ảnh chốt (QC đạt) được gửi vào kho học lại của máy chủ; sửa sau khi chốt thì rút ra.
   Bấm "Học lại" để train U-Net trên cả kho; model mới (unet_hoclai_*.pth) dùng ngay cho AI vẽ sẵn. ===== */
async function hocPack(img){
  const canvas = img === cur && curPixels ? curPixels.canvas : await pixelsOf(img);
  const recs = img === cur ? [...feats.values()].map(serialize) : (img.feats || []);
  const {mask} = buildMasks(img, recs), W = img.w, H = img.h;
  const mc = document.createElement('canvas'); mc.width = W; mc.height = H;
  const id = new ImageData(W, H), d = id.data;
  for (let i = 0, j = 0; i < mask.length; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = mask[i]; d[j + 3] = 255; }
  mc.getContext('2d').putImageData(id, 0, 0);
  const codes = {}; cfg.classes.forEach(c => { codes[c.num] = c.code; }); codes[nenNum()] = 'VungNen';
  const meta = {id: img.id, bo_lop: cfg.preset, codes, nen: nenNum(), ignore: cfg.ignore ?? null,
    bbox: cfg.classes.filter(c => c.geom === 'bbox').map(c => c.code), chot_luc: img.finalized, nguoi_gan: prefs.nv || null};
  const z = new JSZip();
  z.file('anh.png', await canvasBlob(canvas)); z.file('mask.png', await canvasBlob(mc)); z.file('meta.json', JSON.stringify(meta));
  return z.generateAsync({type: 'blob'});
}
async function hocSend(img, quiet){
  if (!server || !img || img.status !== 'Cho_KD1') return false;
  try {
    const r = await fetch('/api/al/hoc/anh?id=' + encodeURIComponent(img.id), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}, body: await hocPack(img)});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.loi || 'máy chủ từ chối');
    hocLast = j; renderHoc();
    if (!quiet) toast(`Đã đưa ${img.id} vào kho học lại (${j.so_anh} ảnh đã chốt).`, 'ok');
    return true;
  } catch (err) { if (!quiet) toast('Không gửi được ảnh vào kho học lại: ' + (err.message || err), 'warn', 7000); return false; }
}
function hocRemove(id){
  if (!server) return;
  fetch('/api/al/hoc/xoa?id=' + encodeURIComponent(id), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}})
    .then(r => r.json()).then(j => { hocLast = j; renderHoc(); }).catch(() => {});
}
let hocLast = null, hocTimer = null;
async function hocPoll(){
  clearTimeout(hocTimer);
  if (!server) return;
  try { hocLast = await (await fetch('/api/al/hoc', {cache: 'no-store'})).json(); } catch { return; }
  renderHoc();
  if (hocLast.dang_chay) hocTimer = setTimeout(hocPoll, 3000);
  else if (hocLast.ket_qua && hocLast.ket_qua.model && !hocLast._bao) {
    hocLast._bao = true;
    server.models = hocLast.models || server.models; renderModel();
    $('#aiSel').value = hocLast.ket_qua.model;
    toast(`Học lại xong: ${hocLast.ket_qua.model} (${hocLast.ket_qua.so_anh} ảnh, lớp ${hocLast.ket_qua.lop.join(', ')}). Đã chọn sẵn cho AI vẽ sẵn.`, 'ok', 10000);
  }
}
function renderHoc(){
  const box = $('#hocBox'); if (!box) return;
  box.hidden = !server || !server.sam_ok;
  if (box.hidden) return;
  const h = hocLast || {};
  const local = [...images.values()].filter(i => i.status === 'Cho_KD1').length;
  let t = `Kho học lại: ${h.so_anh ?? '?'} ảnh đã chốt (trình duyệt này có ${local} ảnh đã chốt).`;
  if (h.dang_chay) t += ` Đang học: bước ${h.buoc || 0}/${h.tong_buoc || '?'}${h.du_lieu ? ' · ' + h.du_lieu : ''}.`;
  else if (h.loi) t += ` Lần học vừa rồi lỗi: ${h.loi}`;
  else if (h.ket_qua || h.lan_truoc) { const k = h.ket_qua || h.lan_truoc; t += ` Lần gần nhất: ${k.model}, ${k.so_anh} ảnh, ${Math.round(k.giay / 60)} phút, IoU ${Object.entries(k.iou_tren_anh_train || {}).map(([c, v]) => c + ' ' + v).join(', ')}.`; }
  $('#hocInfo').textContent = t;
  $('#hocBar').hidden = !h.dang_chay; $('#hocBar').value = h.tong_buoc ? (h.buoc || 0) / h.tong_buoc : 0;
  $('#btnHoc').disabled = !!h.dang_chay || !h.so_anh; $('#btnHocDung').hidden = !h.dang_chay;
}
async function hocStart(){
  try {
    const r = await fetch('/api/al/hoc/train?buoc=' + $('#hocBuoc').value, {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.loi || 'máy chủ từ chối');
    hocLast = j; renderHoc(); toast('Bắt đầu học lại trên GPU của máy chủ. Vẫn gán nhãn bình thường trong lúc chờ.', 'ok', 7000);
    hocTimer = setTimeout(hocPoll, 2000);
  } catch (err) { toast('Không học lại được: ' + (err.message || err), 'bad', 8000); }
}
async function uploadPt(file){
  if (!/\.pth?$/i.test(file.name)) { toast('Chỉ nhận file .pt hoặc .pth.', 'warn'); return; }
  busy('Đang tải model lên máy chủ', 0.3, file.name);
  try {
    const r = await fetch('/api/al/model?ten=' + encodeURIComponent(file.name), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}, body: file});
    const j = await r.json().catch(() => ({}));
    busy(null);
    if (!r.ok) throw new Error(j.loi || 'máy chủ từ chối');
    server.models = j.models; renderModel();
    $('#ptSel').value = j.ten;
    toast(`Đã thêm model ${j.ten} vào máy chủ.`, 'ok');
  } catch (err) { busy(null); toast('Không tải được model: ' + (err.message || err), 'bad', 8000); }
}
/* Công cụ SAM: kéo khung (hoặc bấm một điểm) trên bản đồ. */
const samDraw = {start: null, rect: null};
function samReset(){ samDraw.start = null; if (samDraw.rect) { map.removeLayer(samDraw.rect); samDraw.rect = null; } }
map.on('mousedown', e => { if (tool !== 'sam' || e.originalEvent.button !== 0) return; samDraw.start = llPix(e.latlng); });
map.on('mousemove', e => {
  if (tool !== 'sam' || !samDraw.start) return;
  const p = llPix(e.latlng), a = samDraw.start;
  const b = [[-Math.min(a[1], p[1]), Math.min(a[0], p[0])], [-Math.max(a[1], p[1]), Math.max(a[0], p[0])]];
  if (samDraw.rect) samDraw.rect.setBounds(b); else samDraw.rect = L.rectangle(b, {snapIgnore: true, pmIgnore: true, color: '#f97316', weight: 1.5, dashArray: '5 4', fillOpacity: 0.08, interactive: false, ...(drawRenderer ? {renderer: drawRenderer} : {})}).addTo(map);
});
map.on('mouseup', e => {
  if (tool !== 'sam' || !samDraw.start) return;
  const a = samDraw.start, p = llPix(e.latlng);
  samReset();
  const small = Math.abs(a[0] - p[0]) < 4 && Math.abs(a[1] - p[1]) < 4;
  if (small) samPrompt(null, [Math.round(p[0]), Math.round(p[1])]);
  else samPrompt([Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[0], p[0]), Math.max(a[1], p[1])].map(Math.round), null);
});
