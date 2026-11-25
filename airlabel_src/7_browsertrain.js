/* ============================== Train trong trình duyệt bằng GPU của máy đang mở trang ==============================
   TensorFlow.js tự chọn WebGPU → WebGL → CPU. Model: U-Net nhỏ phân đoạn theo pixel (kênh 0 = nền).
   Thư viện chỉ tải khi cần (khoảng 1,5 MB); chạy qua máy chủ thì lấy bản trong vendor/. */
const TFJS_URL = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
const TFWG_URL = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-webgpu@4.22.0/dist/tf-backend-webgpu.min.js';
const BT_KEY = 'airlabel.btmodels';
const BT = {tf: null, backend: '', info: null, gflops: null, run: null,
  models: (() => { try { return JSON.parse(store.get(BT_KEY) || '[]'); } catch { return []; } })()};
const saveBtModels = () => store.set(BT_KEY, JSON.stringify(BT.models));

function loadScript(cdn, local){
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = server ? local : cdn;
    s.onload = () => res(); s.onerror = () => rej(new Error('Không tải được ' + s.src));
    document.head.appendChild(s);
  });
}
async function ensureTF(){
  if (BT.tf) return BT.tf;
  busy('Đang tải TensorFlow.js', 0.3, 'khoảng 1,5 MB, chỉ tải lần đầu');
  try {
    if (!window.tf) await loadScript(TFJS_URL, 'vendor/tf.min.js');
    if (navigator.gpu && !window.tf.findBackendFactory('webgpu')) { try { await loadScript(TFWG_URL, 'vendor/tf-backend-webgpu.min.js'); } catch {} }
    const tf = window.tf;
    for (const b of ['webgpu', 'webgl', 'cpu']) {
      try { if (tf.findBackendFactory(b) && await tf.setBackend(b)) { await tf.ready(); const t = tf.add(tf.scalar(1), tf.scalar(1)); const v = (await t.data())[0]; t.dispose(); if (v === 2) { BT.backend = b; break; } } } catch {}
    }
    BT.tf = tf;
  } finally { busy(null); }
  renderMachine();
  return BT.tf;
}

/* ---------- Đọc thông số máy qua trình duyệt (nhiều đường dự phòng vì mỗi trình duyệt cho đọc khác nhau) ---------- */
const GENERIC_GPU = /^(webkit webgl|mozilla|apple gpu|generic renderer|angle|google swiftshader|google inc\.?|webkit|brave|disabled|unknown|)$/i;
// Rút tên GPU từ chuỗi renderer: ANGLE trên Windows/Mac, OpenGL trên Linux, Mesa, Adreno/Mali trên điện thoại.
function cleanGpu(r){
  if (!r) return '';
  let s = String(r).trim();
  const ang = /^ANGLE \((.*)\)$/i.exec(s);
  if (ang) { const parts = ang[1].split(/,\s*/); s = parts.length >= 2 ? parts[1] : parts[0]; }
  s = s.replace(/ANGLE (Metal|Vulkan|OpenGL) Renderer:\s*/i, '').replace(/\(0x[0-9a-f]+\)/ig, '')
    .replace(/\s*(Direct3D|D3D)\d+.*$/i, '').replace(/\s*(vs|ps)_\d_\d.*$/i, '').replace(/\/PCIe\/SSE2|\/SSE2|\/PCIe/ig, '')
    .replace(/^Mesa\s+(DRI\s+)?/i, '').replace(/\((TM|R)\)|®|™/ig, '').replace(/,?\s*Unspecified Version/i, '')
    .replace(/\s+(OpenGL|Vulkan|OpenGL ES)\b.*$/i, '').replace(/\s*\((KBL|CFL|TGL|ADL|RPL|CML|WHL|GLK|SKL|ICL|RKL|JSL)\s*GT\d*\)/i, '')
    .replace(/\s{2,}/g, ' ').trim();
  return s;
}
const ARCH_NAME = {ampere: 'Ampere (RTX 30)', ada: 'Ada (RTX 40)', 'ada-lovelace': 'Ada (RTX 40)', turing: 'Turing (RTX 20/GTX 16)', pascal: 'Pascal (GTX 10)',
  blackwell: 'Blackwell (RTX 50)', rdna: 'RDNA', 'rdna-2': 'RDNA 2', 'rdna-3': 'RDNA 3', 'gen-12lp': 'Xe (Gen 12)', 'gen-11': 'Gen 11', 'gen-9': 'Gen 9', 'xe-lpg': 'Xe-LPG', 'xe-hpg': 'Arc (Xe-HPG)', 'metal-3': 'Apple Metal 3', common: ''};
function gpuKind(i){
  const s = [i.gpuName, i.renderer, i.webgpu?.vendor, i.webgpu?.arch, i.webgpu?.desc].join(' ').toLowerCase();
  if (i.webgpu?.fallback || /swiftshader|llvmpipe|softpipe|basic render|microsoft basic|software rasterizer/.test(s)) return 'none';
  if (!i.webgl && !i.webgpu) return 'none';
  if (/nvidia|geforce|rtx|gtx|quadro|tesla|radeon rx|radeon pro|radeon r9|\barc (a|b)\d|xe-hpg|ampere|turing|pascal|ada|blackwell/.test(s)) return 'discrete';
  if (/apple m\d|apple|metal/.test(s)) return 'apple';
  if (/adreno|mali|powervr|immortalis|xclipse/.test(s)) return 'mobile';
  if (i.gpuHidden) return i.webgpu?.vendor === 'intel' ? 'integrated' : 'unknown';   // không có tên thật thì không đoán, chờ đo tốc độ
  return 'integrated';
}
// Khi trình duyệt giấu tên GPU, xếp loại theo tốc độ đo được.
function speedKind(g){
  if (g >= 600) return ['ok', 'Mạnh, ngang GPU rời (theo tốc độ đo)'];
  if (g >= 150) return ['acc', 'Tầm trung (theo tốc độ đo)'];
  if (g >= 30) return ['warn', 'Yếu, giống GPU tích hợp (theo tốc độ đo)'];
  return ['warn', 'Rất chậm, gần như chạy bằng CPU (theo tốc độ đo)'];
}
async function systemInfo(){
  const ua = navigator.userAgent, uad = navigator.userAgentData;
  let hv = {};
  try { if (uad?.getHighEntropyValues) hv = await uad.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'model', 'fullVersionList']); } catch {}
  let os = uad?.platform || '', m;
  if (os === 'Windows' && hv.platformVersion) os = parseInt(hv.platformVersion, 10) >= 13 ? 'Windows 11' : 'Windows 10';
  else if (os === 'macOS' && hv.platformVersion) os = 'macOS ' + hv.platformVersion.split('.').slice(0, 2).join('.');
  else if (os === 'Android' && hv.platformVersion) os = 'Android ' + hv.platformVersion.split('.')[0];
  if (!os) {
    if (/Windows NT 10/.test(ua)) os = 'Windows 10/11';
    else if ((m = /Windows NT ([\d.]+)/.exec(ua))) os = {'6.3': 'Windows 8.1', '6.2': 'Windows 8', '6.1': 'Windows 7'}[m[1]] || 'Windows';
    else if ((m = /Android ([\d.]+)/.exec(ua))) os = 'Android ' + m[1];
    else if ((m = /(?:iPhone|CPU) OS ([\d_]+)/.exec(ua))) os = 'iOS ' + m[1].replace(/_/g, '.');
    else if ((m = /Mac OS X ([\d_]+)/.exec(ua))) os = 'macOS ' + m[1].replace(/_/g, '.');
    else if (/CrOS/.test(ua)) os = 'ChromeOS';
    else if (/Linux/.test(ua)) os = 'Linux';
    else os = navigator.platform || '';
  }
  if (hv.architecture) os += ` · ${hv.architecture}${hv.bitness ? ' ' + hv.bitness + '-bit' : ''}`;
  if (hv.model) os += ` · ${hv.model}`;
  let browser = '';
  const list = (hv.fullVersionList || uad?.brands || []).filter(b => !/not.?a.?brand/i.test(b.brand));
  const pick = list.find(b => !/^chromium$/i.test(b.brand)) || list[0];
  if (pick) browser = `${pick.brand} ${String(pick.version).split('.')[0]}`;
  if (navigator.brave) browser = 'Brave' + (pick ? ' ' + String(pick.version).split('.')[0] : '');
  if (!browser) {
    if ((m = /Edg\/([\d]+)/.exec(ua))) browser = 'Edge ' + m[1];
    else if ((m = /OPR\/([\d]+)/.exec(ua))) browser = 'Opera ' + m[1];
    else if ((m = /Firefox\/([\d]+)/.exec(ua))) browser = 'Firefox ' + m[1];
    else if ((m = /Chrome\/([\d]+)/.exec(ua))) browser = 'Chrome ' + m[1];
    else if ((m = /Version\/([\d.]+).*Safari/.exec(ua))) browser = 'Safari ' + m[1];
  }
  return {os, browser, mobile: uad?.mobile ?? /Mobi|Android|iPhone|iPad/.test(ua), firefoxOrSafari: /Firefox|Version\/[\d.]+.*Safari/.test(ua) && !/Chrome/.test(ua)};
}
function webglInfo(){
  for (const kind of ['webgl2', 'webgl', 'experimental-webgl']) {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext(kind, {powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false});
      if (!gl) continue;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const out = {webgl: kind === 'webgl2' ? 'WebGL 2' : 'WebGL 1',
        renderer: (ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '',
        glVendor: (ext && gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) || gl.getParameter(gl.VENDOR) || '',
        maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE), masked: !ext};
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return out;
    } catch {}
  }
  return {};
}
async function webgpuInfo(){
  if (!navigator.gpu) return null;
  for (const pp of ['high-performance', undefined]) {
    try {
      const ad = await navigator.gpu.requestAdapter(pp ? {powerPreference: pp} : undefined);
      if (!ad) continue;
      let inf = ad.info;
      if (!inf && ad.requestAdapterInfo) { try { inf = await ad.requestAdapterInfo(); } catch {} }
      inf = inf || {};
      return {vendor: inf.vendor || '', arch: inf.architecture || '', desc: inf.description || inf.device || '',
        fallback: !!(ad.isFallbackAdapter || inf.isFallbackAdapter), maxBuf: ad.limits?.maxBufferSize || null,
        maxStorage: ad.limits?.maxStorageBufferBindingSize || null, f16: !!ad.features?.has?.('shader-f16')};
    } catch {}
  }
  return null;
}
async function readMachine(){
  const [sys, gpu] = await Promise.all([systemInfo(), webgpuInfo()]);
  const gl = webglInfo();
  const i = {...sys, ...gl, webgpu: gpu, cpu: navigator.hardwareConcurrency || null, ram: navigator.deviceMemory || null,
    heap: performance.memory?.jsHeapSizeLimit || null};
  try { const e = await navigator.storage?.estimate?.(); if (e) { i.quota = e.quota; i.usage = e.usage; } } catch {}
  let name = cleanGpu(gl.renderer);
  if (GENERIC_GPU.test(name) || name.length < 3) name = '';
  if (!name && gpu?.desc) name = cleanGpu(gpu.desc);
  if (!name && gpu?.vendor) name = gpu.vendor.toUpperCase() + (gpu.arch ? ` · ${ARCH_NAME[gpu.arch] ?? gpu.arch}` : '');
  i.gpuName = name || null;
  i.gpuHidden = !name || (gl.masked && GENERIC_GPU.test(cleanGpu(gl.renderer)));
  // Brave (Shields chống theo dõi) trả tên GPU giả "Brave" và làm nhiễu số luồng CPU, RAM
  i.brave = !!navigator.brave;
  i.farbled = i.brave && (/^brave$/i.test(String(gl.renderer).trim()) || i.gpuHidden);
  i.kind = gpuKind(i);
  BT.info = i;
  renderMachine();
  return i;
}
const fmtGB = b => !b ? '—' : b >= 1073741824 ? nf1.format(b / 1073741824) + ' GB' : nf0.format(Math.max(1, b / 1048576)) + ' MB';
// Khai báo GPU thật của người dùng (khi trình duyệt giấu tên): {name, vram}
const gpuManual = () => (BT.info?.gpuHidden && prefs.gpuManual?.name) ? prefs.gpuManual : null;
const KIND_TXT = {discrete: ['ok', 'GPU rời · train tốt'], apple: ['ok', 'GPU Apple · train khá'], integrated: ['acc', 'GPU tích hợp · train được, chậm hơn'],
  mobile: ['warn', 'GPU điện thoại/máy tính bảng · chỉ nên thử nhỏ'], none: ['warn', 'Không dùng được GPU · train bằng CPU, rất chậm'],
  unknown: ['acc', 'Chưa rõ vì trình duyệt giấu tên GPU · bấm “Đo tốc độ”']};
function kindOf(i){
  const man = gpuManual();
  if (man) return KIND_TXT[gpuKind({gpuName: man.name, webgl: i.webgl || 'có', webgpu: null})];
  if (i.gpuHidden && BT.gflops) return speedKind(BT.gflops);
  return KIND_TXT[i.kind] || KIND_TXT.unknown;
}
function machineRows(){
  const i = BT.info; if (!i) return [];
  const be = {webgpu: 'WebGPU (nhanh nhất)', webgl: 'WebGL', cpu: 'CPU (chậm)'}[BT.backend];
  const man = gpuManual();
  const gpuTxt = man ? `${man.name} (người dùng khai báo)` : i.gpuName || (i.farbled ? 'Brave đang giấu tên GPU' : 'trình duyệt giấu tên GPU');
  const noise = i.farbled ? ' (Brave có thể làm nhiễu số này)' : '';
  const ramTxt = i.ram ? (i.ram >= 8 ? 'từ 8 GB trở lên (trình duyệt chỉ báo tới mức 8 GB)' : `khoảng ${i.ram} GB${noise}`)
    : i.heap ? `không báo; trang được dùng tối đa ${fmtGB(i.heap)}` : 'trình duyệt không cho đọc (thường gặp ở Firefox, Safari)';
  return [
    ['GPU', gpuTxt + (i.webgpu?.arch && i.gpuName && !i.gpuName.includes('·') ? ` · ${ARCH_NAME[i.webgpu.arch] ?? i.webgpu.arch}` : '')],
    ['Loại', kindOf(i)[1]],
    ['VRAM', man?.vram ? `${man.vram} GB (người dùng khai báo)` : 'trình duyệt không cho đọc'],
    ['WebGPU', i.webgpu ? `có${i.webgpu.f16 ? ' · fp16' : ''}${i.webgpu.maxBuf ? ' · bộ đệm tối đa ' + fmtGB(i.webgpu.maxBuf) : ''}` : (navigator.gpu ? 'trình duyệt có nhưng không lấy được card' : 'trình duyệt chưa hỗ trợ (dùng WebGL)')],
    ['WebGL', i.webgl ? `${i.webgl}${i.maxTex ? ` · ảnh tối đa ${i.maxTex}px` : ''}` : 'không có'],
    ['CPU', i.cpu ? `${i.cpu} luồng${i.farbled || (i.cpu % 2 && i.cpu > 1) ? ' (có thể bị trình duyệt làm nhiễu)' : ''}` : 'không đọc được'],
    ['RAM', ramTxt],
    ['Hệ điều hành', i.os || 'không đọc được'],
    ['Trình duyệt', i.browser || 'không đọc được'],
    ...(i.quota ? [['Bộ nhớ trang', `đã dùng ${fmtGB(i.usage)} / ${fmtGB(i.quota)}`]] : []),
    ...(server?.gpu ? [['GPU máy chủ', server.gpu]] : []),
    ...(be ? [['Đang chạy bằng', be]] : []),
    ...(BT.gflops ? [['Tốc độ đo', `${nf0.format(BT.gflops)} GFLOPS`]] : []),
  ];
}
function renderMachine(){
  const i = BT.info; if (!i) return;
  const cls = kindOf(i)[0];
  $('#mcInfo').innerHTML = machineRows().map(([k, v]) => `<dt>${esc(k)}</dt><dd>${k === 'Loại' ? `<span class="chip ${cls}">${esc(v)}</span>` : esc(v)}</dd>`).join('');
  const tips = [];
  const box = $('#mcManualBox');
  box.hidden = !i.gpuHidden;
  if (i.gpuHidden && !prefs.gpuManual?.name && !box.dataset.opened) { box.open = true; box.dataset.opened = '1'; }
  if (prefs.gpuManual) { $('#mcGpuName').value = prefs.gpuManual.name || ''; $('#mcVram').value = prefs.gpuManual.vram ? String(prefs.gpuManual.vram) : ''; }
  if (i.farbled) tips.push(`Brave đang chặn vân tay (Shields) nên giấu tên GPU, VRAM và làm nhiễu số luồng CPU; trang web không có cách nào khác để đọc. Việc train không bị ảnh hưởng.
Muốn trang tự đọc tên thật: bấm biểu tượng sư tử bên phải thanh địa chỉ → mục “Chặn vân tay” (Block fingerprinting) chọn tắt hoặc “Cho phép tất cả”, rồi tải lại trang. Hoặc khai báo GPU thật ở ô bên trên.`);
  else if (i.gpuHidden) tips.push(i.firefoxOrSafari ? 'Firefox/Safari giấu tên GPU để chống theo dõi; thông số vẫn đủ để train, bấm “Đo tốc độ” để biết máy mạnh cỡ nào.' : 'Trình duyệt không cho đọc tên GPU; bấm “Đo tốc độ” để biết máy mạnh cỡ nào.');
  if (i.kind === 'integrated' && !i.mobile) tips.push('Laptop có card rời (NVIDIA/AMD) mà vẫn hiện GPU tích hợp: vào Cài đặt Windows → Hệ thống → Màn hình → Đồ họa, chọn trình duyệt, đặt “Hiệu năng cao”, rồi mở lại trình duyệt.');
  if (i.kind === 'none') tips.push('Trình duyệt đang không dùng GPU. Kiểm tra mục “Sử dụng tăng tốc phần cứng” trong cài đặt trình duyệt rồi mở lại.');
  if (!tips.length) tips.push('Trình duyệt không cho đọc dung lượng VRAM. Bấm “Đo tốc độ” để biết máy train nhanh cỡ nào và nhận cấu hình gợi ý.');
  $('#mcHint').textContent = tips.join(' ');
}
async function copyMachine(){
  const text = machineRows().map(([k, v]) => `${k}: ${v}`).join('\n') + (BT.info?.renderer ? `\nRenderer: ${BT.info.renderer}` : '');
  try { await navigator.clipboard.writeText(text); toast('Đã chép thông số máy.', 'ok'); }
  catch {
    const pre = document.createElement('textarea'); pre.value = text; document.body.appendChild(pre); pre.select();
    try { document.execCommand('copy'); toast('Đã chép thông số máy.', 'ok'); } catch { toast('Không chép được, hãy chụp màn hình phần này.', 'warn'); }
    pre.remove();
  }
}
function suggest(g){
  const vram = +(gpuManual()?.vram || 0);              // VRAM khai báo (nếu có) cho phép ô và batch lớn hơn
  if (g >= 800 && vram >= 12) return {tile: 384, batch: 8, steps: 1500};
  if (g >= 800 && vram && vram <= 4) return {tile: 256, batch: 4, steps: 1200};
  if (g >= 800) return {tile: 256, batch: 8, steps: 1500};
  if (g >= 150) return {tile: 256, batch: 4, steps: 800};
  if (g >= 30) return {tile: 128, batch: 4, steps: 600};
  return {tile: 128, batch: 2, steps: 300};
}
async function benchMachine(){
  const tf = await ensureTF();
  busy('Đang đo tốc độ máy', 0.5, BT.backend);
  try {
    const n = BT.backend === 'cpu' ? 256 : 1024, reps = BT.backend === 'cpu' ? 3 : 10;
    const a = tf.randomNormal([n, n]), b = tf.randomNormal([n, n]);
    let c = tf.matMul(a, b); await c.data(); c.dispose();
    const t0 = performance.now();
    for (let k = 0; k < reps; k++) { c = tf.matMul(a, b); if (k < reps - 1) c.dispose(); }
    await c.data();
    const dt = (performance.now() - t0) / 1000;
    c.dispose(); a.dispose(); b.dispose();
    BT.gflops = reps * 2 * n ** 3 / dt / 1e9;
  } catch (err) { busy(null); toast('Không đo được: ' + (err.message || err), 'bad'); return; }
  busy(null);
  const s = suggest(BT.gflops);
  $('#btTile').value = String(s.tile); $('#btBatch').value = String(s.batch); $('#btSteps').value = s.steps;
  renderMachine();
  toast(`Máy đạt khoảng ${nf0.format(BT.gflops)} GFLOPS. Đã điền cấu hình gợi ý: ô ${s.tile}px, batch ${s.batch}, ${s.steps} bước.`, 'ok', 7000);
}

/* ---------- Dữ liệu ---------- */
function btImages(){
  snapshotCur();
  const scope = $('#btScope').value;
  return [...images.values()].filter(i => (scope === 'all' || i.status === 'Cho_KD1') && classRecs(i.feats || []).some(r => clsByNum(r.cls) && r.cls !== cfg.ignore));
}
function renderBtData(){
  const list = btImages();
  $('#btData').textContent = list.length ? `${list.length} ảnh sẵn sàng (${list.reduce((s, i) => s + i.w * i.h, 0) / 1e6 | 0} triệu pixel).` : 'Chưa có ảnh nào phù hợp. Chốt ảnh hoặc chọn “Mọi ảnh có nhãn”.';
  $('#btStart').disabled = !list.length || !!(BT.run && !BT.run.done);
}
async function btDataset(list){
  const nen = nenNum(), ign = cfg.ignore;
  const classes = [...new Set(list.flatMap(i => classRecs(i.feats || []).map(r => r.cls)))].filter(n => n !== ign && clsByNum(n)).sort((a, b) => a - b);
  const lut = new Int16Array(256);
  classes.forEach((n, k) => { lut[n] = k + 1; });
  if (ign != null) lut[ign] = -1;
  lut[nen] = 0;
  const items = [];
  for (let k = 0; k < list.length; k++) {
    const img = list[k];
    busy('Đang chuẩn bị dữ liệu train', k / list.length, img.id); await tick();
    const canvas = await pixelsOf(img);
    const rgba = canvas.getContext('2d').getImageData(0, 0, img.w, img.h).data;
    const {mask} = buildMasks(img, img.feats || []);
    const lab = new Int8Array(mask.length), cnt = new Float64Array(classes.length + 1), fg = [];
    for (let p = 0; p < mask.length; p++) { const v = lut[mask[p]]; lab[p] = v; if (v >= 0) cnt[v]++; if (v > 0 && p % 5 === 0) fg.push(p); }
    items.push({id: img.id, w: img.w, h: img.h, rgba, lab, cnt, fg: Int32Array.from(fg)});
  }
  // ~20% ảnh để đánh giá, chọn cố định theo mã ảnh; ít hơn 5 ảnh thì đánh giá luôn trên ảnh train
  const hash = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  let val = items.length >= 5 ? items.filter(it => hash(it.id) % 5 === 0) : [];
  if (items.length >= 5 && !val.length) val = [items[items.length - 1]];
  const train = items.filter(it => !val.includes(it));
  const tot = new Float64Array(classes.length + 1);
  train.forEach(it => it.cnt.forEach((v, k) => { tot[k] += v; }));
  const sum = tot.reduce((a, b) => a + b, 0) || 1;
  const w = Array.from(tot, v => v ? 1 / Math.sqrt(v / sum) : 0);
  const nz = w.filter(Boolean), mean = nz.reduce((a, b) => a + b, 0) / (nz.length || 1);
  return {classes, train, val: val.length ? val : train, valIsTrain: !val.length, weights: Float32Array.from(w, v => Math.min(10, Math.max(0.2, v / mean)) * (v ? 1 : 0))};
}
function tileArrays(it, x0, y0, S, flip){
  const X = new Float32Array(S * S * 3), Y = new Int32Array(S * S), V = new Int8Array(S * S);
  for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) {
    let sx = flip?.fx ? S - 1 - xx : xx, sy = flip?.fy ? S - 1 - yy : yy;
    if (flip?.tr) { const t = sx; sx = sy; sy = t; }
    const gx = x0 + sx, gy = y0 + sy, o = yy * S + xx;
    if (gx >= it.w || gy >= it.h) continue;
    const p = gy * it.w + gx, q = p * 4, v = it.lab[p];
    X[o * 3] = it.rgba[q] / 255; X[o * 3 + 1] = it.rgba[q + 1] / 255; X[o * 3 + 2] = it.rgba[q + 2] / 255;
    if (v >= 0) { Y[o] = v; V[o] = 1; }
  }
  return {X, Y, V};
}
function makeBatch(tf, ds, S, B, C){
  const X = new Float32Array(B * S * S * 3), Y = new Int32Array(B * S * S), Wt = new Float32Array(B * S * S), R = Math.random;
  for (let b = 0; b < B; b++) {
    const it = ds.train[Math.floor(R() * ds.train.length)];
    let x0, y0;
    if (it.fg.length && R() < 0.6) { const p = it.fg[Math.floor(R() * it.fg.length)]; x0 = p % it.w - Math.floor(R() * S); y0 = Math.floor(p / it.w) - Math.floor(R() * S); }
    else { x0 = Math.floor(R() * (it.w - S + 1)); y0 = Math.floor(R() * (it.h - S + 1)); }
    x0 = Math.max(0, Math.min(Math.max(0, it.w - S), x0)); y0 = Math.max(0, Math.min(Math.max(0, it.h - S), y0));
    const t = tileArrays(it, x0, y0, S, {fx: R() < 0.5, fy: R() < 0.5, tr: R() < 0.5});
    X.set(t.X, b * S * S * 3); Y.set(t.Y, b * S * S);
    for (let i = 0; i < S * S; i++) Wt[b * S * S + i] = t.V[i] ? ds.weights[t.Y[i]] : 0;
  }
  return tf.tidy(() => ({x: tf.tensor4d(X, [B, S, S, 3]), y: tf.cast(tf.oneHot(tf.tensor1d(Y, 'int32'), C).reshape([B, S, S, C]), 'float32'), w: tf.tensor3d(Wt, [B, S, S])}));
}
function valTiles(tf, ds, S){
  const out = [];
  for (const it of ds.val) {
    const xs = [0, Math.max(0, it.w - S)], ys = [0, Math.max(0, it.h - S)];
    const cx = Math.max(0, Math.floor((it.w - S) / 2)), cy = Math.max(0, Math.floor((it.h - S) / 2));
    for (const [x0, y0] of [[cx, cy], [xs[0], ys[0]], [xs[1], ys[1]]]) {
      if (out.length >= 12) break;
      const t = tileArrays(it, x0, y0, S, null);
      out.push({x: tf.tensor4d(t.X, [1, S, S, 3]), y: t.Y, v: t.V});
    }
  }
  return out;
}
async function btEval(tf, model, tiles, C){
  const inter = new Float64Array(C), uni = new Float64Array(C);
  let ok = 0, tot = 0;
  for (const t of tiles) {
    const pr = tf.tidy(() => model.predict(t.x).argMax(-1));
    const p = await pr.data(); pr.dispose();
    for (let i = 0; i < p.length; i++) {
      if (!t.v[i]) continue;
      const g = t.y[i], q = p[i]; tot++;
      if (g === q) { ok++; inter[g]++; uni[g]++; } else { uni[g]++; uni[q]++; }
    }
  }
  const ious = []; for (let k = 1; k < C; k++) if (uni[k]) ious.push(inter[k] / uni[k]);
  return {acc: tot ? ok / tot : 0, miou: ious.length ? ious.reduce((a, b) => a + b, 0) / ious.length : 0};
}

/* ---------- Model U-Net nhỏ ---------- */
function buildUNet(tf, S, C){
  const L_ = tf.layers;
  const conv = (x, f) => L_.reLU().apply(L_.batchNormalization().apply(L_.conv2d({filters: f, kernelSize: 3, padding: 'same', useBias: false, kernelInitializer: 'heNormal'}).apply(x)));
  const block = (x, f) => conv(conv(x, f), f);
  const pool = x => L_.maxPooling2d({poolSize: 2}).apply(x);
  const up = (x, skip, f) => block(L_.concatenate().apply([L_.conv2dTranspose({filters: f, kernelSize: 2, strides: 2, padding: 'same'}).apply(x), skip]), f);
  const inp = tf.input({shape: [S, S, 3]});
  const e1 = block(inp, 16), e2 = block(pool(e1), 32), e3 = block(pool(e2), 64), b = block(pool(e3), 128);
  const out = L_.conv2d({filters: C, kernelSize: 1, padding: 'same'}).apply(up(up(up(b, e3, 64), e2, 32), e1, 16));
  return tf.model({inputs: inp, outputs: out});
}

/* ---------- Train ---------- */
async function btTrain(){
  if (BT.run && !BT.run.done) return;
  const list = btImages();
  if (!list.length) { toast('Chưa có ảnh phù hợp để train.', 'warn'); return; }
  const name = $('#btName').value.trim();
  if (!/^[A-Za-z0-9_\-]{1,40}$/.test(name)) { toast('Tên model chỉ gồm chữ không dấu, số, _ và -.', 'warn'); $('#btName').focus(); return; }
  const from = $('#btFrom').value;
  if (BT.models.some(m => m.name === name) && from !== name) { toast(`Đã có model ${name}; đặt tên khác hoặc chọn “Học tiếp từ ${name}”.`, 'warn'); return; }
  const tf = await ensureTF();
  let ds;
  try { ds = await btDataset(list); } catch (err) { busy(null); toast('Không chuẩn bị được dữ liệu: ' + (err.message || err), 'bad'); return; }
  busy(null);
  if (!ds.classes.length) { toast('Các ảnh chọn chưa có đối tượng thuộc lớp nào.', 'warn'); return; }
  const C = ds.classes.length + 1, B = +$('#btBatch').value, steps = +$('#btSteps').value || 800, lr = +$('#btLr').value;
  let S = +$('#btTile').value, model;
  try {
    if (from) {
      const m = BT.models.find(x => x.name === from);
      if (!m || m.classes.join(',') !== ds.classes.join(',')) { toast('Model cũ có bộ lớp khác với dữ liệu lần này; chọn “Model mới”.', 'warn'); return; }
      model = await tf.loadLayersModel('indexeddb://al-' + from); S = m.S;
    } else model = buildUNet(tf, S, C);
  } catch (err) { toast('Không tạo được model: ' + (err.message || err), 'bad'); return; }
  const opt = tf.train.adam(lr), vt = valTiles(tf, ds, S);
  const run = BT.run = {name, steps, step: 0, loss: null, t0: performance.now(), stop: false, done: false, metrics: null, backend: BT.backend, S, B, n: ds.train.length, nval: ds.valIsTrain ? 0 : ds.val.length};
  renderBtRun(); renderBtData();
  const evalEvery = Math.max(50, Math.round(steps / 10));
  try {
    for (let s = 1; s <= steps && !run.stop; s++) {
      const {x, y, w} = makeBatch(tf, ds, S, B, C);
      const l = tf.tidy(() => opt.minimize(() => tf.losses.softmaxCrossEntropy(y, model.apply(x, {training: true}), w), true));
      const lv = (await l.data())[0];
      l.dispose(); x.dispose(); y.dispose(); w.dispose();
      if (!Number.isFinite(lv)) throw new Error('loss không xác định (NaN). Thử giảm tốc độ học.');
      run.loss = run.loss == null ? lv : run.loss * 0.95 + lv * 0.05;
      run.step = s;
      if (s % evalEvery === 0 || s === steps) run.metrics = await btEval(tf, model, vt, C);
      if (s % 5 === 0 || s === steps) { renderBtRun(); await tf.nextFrame(); }
    }
    if (!run.metrics || run.stop) run.metrics = await btEval(tf, model, vt, C);
    await model.save('indexeddb://al-' + name);
    const meta = {name, S, classes: ds.classes, codes: ds.classes.map(n => clsByNum(n)?.code || 'lop' + n), C, steps: run.step, backend: run.backend,
      miou: run.metrics.miou, acc: run.metrics.acc, anh: list.length, bo_lop: cfg.preset, luc: nowISO(), may: BT.info?.gpuName || null};
    BT.models = BT.models.filter(m => m.name !== name).concat(meta); saveBtModels();
    run.saved = true;
    toast(`Đã lưu model ${name} (mIoU ${nf1.format(meta.miou * 100)}%). Dùng ở mục “Model đã train trong trình duyệt”.`, 'ok', 8000);
  } catch (err) {
    run.error = String(err.message || err);
    toast('Train dừng do lỗi: ' + run.error, 'bad', 9000);
  } finally {
    run.done = true; opt.dispose(); vt.forEach(t => t.x.dispose()); model.dispose?.();
    renderBtRun(); renderBtModels(); renderBtData();
    if (run.saved) $('#btModels').value = name;
  }
}
function renderBtRun(){
  const r = BT.run; $('#btRun').hidden = !r; if (!r) return;
  const el = (performance.now() - r.t0) / 1000, eta = r.step && !r.done ? el / r.step * (r.steps - r.step) : 0;
  const mm = s => `${Math.floor(s / 60)} phút ${Math.round(s % 60)} giây`;
  $('#btState').textContent = r.error ? 'Lỗi' : r.done ? (r.stop ? 'Đã dừng, đã lưu' : 'Xong') : 'Đang train';
  $('#btState').className = 'chip ' + (r.error ? 'bad' : r.done ? 'ok' : 'acc');
  $('#btMeter').style.width = (r.step / r.steps * 100) + '%';
  $('#btKv').innerHTML = `<dt>Model</dt><dd>${esc(r.name)}</dd><dt>Bước</dt><dd>${r.step}/${r.steps}</dd>
    <dt>Dữ liệu</dt><dd>${r.n} ảnh train${r.nval ? ` · ${r.nval} ảnh đánh giá` : ' · đánh giá trên ảnh train'}</dd>
    <dt>Chạy bằng</dt><dd>${esc(r.backend)} · ô ${r.S}px · batch ${r.B}</dd>
    ${r.loss != null ? `<dt>Loss</dt><dd>${r.loss.toFixed(4)}</dd>` : ''}
    ${r.metrics ? `<dt>Độ đúng pixel</dt><dd>${nf1.format(r.metrics.acc * 100)}%</dd><dt>mIoU các lớp</dt><dd>${nf1.format(r.metrics.miou * 100)}%</dd>` : ''}
    <dt>Đã chạy</dt><dd>${mm(el)}</dd>${eta ? `<dt>Còn khoảng</dt><dd>${mm(eta)}</dd>` : ''}
    ${r.error ? `<dt>Lỗi</dt><dd>${esc(r.error)}</dd>` : ''}`;
  $('#btStop').hidden = r.done;
}
function renderBtModels(){
  const sel = $('#btModels'), v = sel.value;
  sel.innerHTML = BT.models.length ? BT.models.map(m => `<option value="${esc(m.name)}">${esc(m.name)}</option>`).join('') : '<option value="">(chưa có model)</option>';
  if (v && BT.models.some(m => m.name === v)) sel.value = v;
  const from = $('#btFrom'), fv = from.value;
  from.innerHTML = '<option value="">Model mới</option>' + BT.models.map(m => `<option value="${esc(m.name)}">${esc(m.name)}</option>`).join('');
  if (fv) from.value = fv;
  const m = BT.models.find(x => x.name === sel.value);
  $('#btModelInfo').innerHTML = m ? `<dt>Lớp</dt><dd>${esc(m.codes.join(', '))}</dd><dt>mIoU</dt><dd>${nf1.format(m.miou * 100)}%</dd>
    <dt>Train</dt><dd>${m.anh} ảnh · ${m.steps} bước · ô ${m.S}px · ${esc(m.backend)}</dd><dt>Lúc</dt><dd>${new Date(m.luc).toLocaleString('vi-VN')}</dd>` : '';
  ['#btPredict', '#btExport', '#btDel'].forEach(id => { $(id).disabled = !m; });
}

/* ---------- Dùng model: vẽ sẵn, tải về, nhập, xóa ---------- */
async function btPredict(){
  const m = BT.models.find(x => x.name === $('#btModels').value);
  if (!m || !cur || !curPixels) { toast('Mở một ảnh và chọn model trước.'); return; }
  const tf = await ensureTF();
  let model;
  try { model = await tf.loadLayersModel('indexeddb://al-' + m.name); } catch (err) { toast('Không mở được model: ' + (err.message || err), 'bad'); return; }
  const S = m.S, W = cur.w, H = cur.h, rgba = curPixels.canvas.getContext('2d').getImageData(0, 0, W, H).data;
  const it = {w: W, h: H, rgba, lab: new Int8Array(W * H)};
  const cmap = new Uint8Array(W * H), skip = new Set(m.classes.filter(n => { const c = clsByNum(n); return !c || aiForbidden(c); }));
  const tiles = []; for (let y = 0; y < H; y += S) for (let x = 0; x < W; x += S) tiles.push([x, y]);
  try {
    for (let k = 0; k < tiles.length; k++) {
      busy('Model đang vẽ sẵn', k / tiles.length, `ô ${k + 1}/${tiles.length} · ${BT.backend}`);
      const [x0, y0] = tiles[k], t = tileArrays(it, x0, y0, S, null);
      const pr = tf.tidy(() => model.predict(tf.tensor4d(t.X, [1, S, S, 3])).argMax(-1));
      const p = await pr.data(); pr.dispose();
      for (let yy = 0; yy < S && y0 + yy < H; yy++) for (let xx = 0; xx < S && x0 + xx < W; xx++) {
        const ch = p[yy * S + xx], num = ch ? m.classes[ch - 1] : 0;
        cmap[(y0 + yy) * W + x0 + xx] = num && !skip.has(num) ? num : 0;
      }
      if (k % 4 === 3) await tf.nextFrame();
    }
  } catch (err) { busy(null); model.dispose(); toast('Vẽ sẵn lỗi: ' + (err.message || err), 'bad'); return; }
  model.dispose();
  busy('Đang đổi thành polygon', 0.95); await tick();
  const made = polygonizeInto(cmap, W, H, 'ai', `[AI ${m.name}]`);
  busy(null);
  cur.prelabelMap = cmap;
  cur.prelabel = {model: m.name, kieu: 'unet_trinh_duyet', luc: nowISO(), lop: m.codes};
  cur.history.push({t: nowISO(), su_kien: 'ai_ve_san', model: m.name, so_vung: made});
  changed();
  toast(made ? `Model ${m.name} đã vẽ sẵn ${made} vùng. Rà và sửa lại trước khi chốt.${skip.size ? ' Lớp cần bằng chứng không được AI vẽ.' : ''}` : 'Model không tìm thấy vùng nào.', made ? 'ok' : 'warn', 7000);
}
async function btExportModel(){
  const m = BT.models.find(x => x.name === $('#btModels').value); if (!m) return;
  const tf = await ensureTF();
  try {
    const model = await tf.loadLayersModel('indexeddb://al-' + m.name);
    let art;
    await model.save(tf.io.withSaveHandler(async a => { art = a; return {modelArtifactsInfo: {dateSaved: new Date(), modelTopologyType: 'JSON'}}; }));
    model.dispose();
    const wd = Array.isArray(art.weightData) ? tf.io.concatenateArrayBuffers(art.weightData) : art.weightData;
    const json = {format: 'layers-model', generatedBy: 'AirLabel', convertedBy: null, modelTopology: art.modelTopology,
      weightsManifest: [{paths: ['weights.bin'], weights: art.weightSpecs}], userDefinedMetadata: {airlabel: m}};
    const zip = new JSZip();
    zip.file(`${m.name}/model.json`, JSON.stringify(json)); zip.file(`${m.name}/weights.bin`, new Uint8Array(wd));
    const st = await offerFile(`AirLabel_model_${m.name}.zip`, await zip.generateAsync({type: 'blob', compression: 'DEFLATE'}));
    if (st !== 'declined') toast(`Đã tải model ${m.name}. Người khác dùng nút “Nhập model” để dùng model này.`, 'ok');
  } catch (err) { toast('Không tải được model: ' + (err.message || err), 'bad'); }
}
async function btImportModel(file){
  try {
    const zip = await JSZip.loadAsync(file);
    const files = Object.values(zip.files);
    const jf = files.find(f => /model\.json$/.test(f.name)), bf = files.find(f => /weights\.bin$/.test(f.name));
    if (!jf || !bf) throw new Error('trong zip phải có model.json và weights.bin');
    const json = JSON.parse(await jf.async('string')), meta = json.userDefinedMetadata?.airlabel;
    if (!meta?.classes) throw new Error('không phải model do AirLabel train');
    const tf = await ensureTF();
    const model = await tf.loadLayersModel(tf.io.fromMemory({modelTopology: json.modelTopology, weightSpecs: json.weightsManifest[0].weights, weightData: await bf.async('arraybuffer')}));
    let name = meta.name, k = 2; while (BT.models.some(x => x.name === name)) name = `${meta.name}_${k++}`;
    await model.save('indexeddb://al-' + name); model.dispose();
    BT.models.push({...meta, name}); saveBtModels(); renderBtModels(); $('#btModels').value = name; renderBtModels();
    const miss = meta.classes.filter(n => !clsByNum(n));
    toast(`Đã nhập model ${name}.${miss.length ? ` ${miss.length} lớp của model không có trong bộ lớp đang dùng nên sẽ bỏ qua.` : ''}`, miss.length ? 'warn' : 'ok', 7000);
  } catch (err) { toast('Không nhập được model: ' + (err.message || err), 'bad', 7000); }
}
let btDelArmed = false;
$('#btDel').addEventListener('click', async () => {
  const name = $('#btModels').value; if (!name) return;
  if (!btDelArmed) { btDelArmed = true; $('#btDel').textContent = 'Bấm lần nữa để xóa'; setTimeout(() => { btDelArmed = false; $('#btDel').textContent = 'Xóa'; }, 4000); return; }
  btDelArmed = false; $('#btDel').textContent = 'Xóa';
  try { const tf = await ensureTF(); await tf.io.removeModel('indexeddb://al-' + name); } catch {}
  BT.models = BT.models.filter(m => m.name !== name); saveBtModels(); renderBtModels();
  toast(`Đã xóa model ${name}.`);
});
$('#mcBench').addEventListener('click', benchMachine);
$('#mcCopy').addEventListener('click', copyMachine);
$('#mcManualSave').addEventListener('click', () => {
  const name = $('#mcGpuName').value.trim().replace(/\s+/g, ' ').slice(0, 60), vram = +$('#mcVram').value || null;
  if (!name) { toast('Nhập tên GPU, ví dụ NVIDIA GeForce RTX 5060 Ti.', 'warn'); $('#mcGpuName').focus(); return; }
  prefs.gpuManual = {name, vram}; savePrefs(); renderMachine();
  if (BT.gflops) { const s = suggest(BT.gflops); $('#btTile').value = String(s.tile); $('#btBatch').value = String(s.batch); $('#btSteps').value = s.steps; }
  toast(`Đã lưu: ${name}${vram ? `, ${vram} GB VRAM` : ''}.${BT.gflops ? ' Đã cập nhật cấu hình gợi ý.' : ' Bấm “Đo tốc độ” để nhận cấu hình gợi ý.'}`, 'ok');
});
$('#mcManualClear').addEventListener('click', () => { delete prefs.gpuManual; savePrefs(); $('#mcGpuName').value = ''; $('#mcVram').value = ''; renderMachine(); toast('Đã xóa khai báo GPU.'); });
$('#btStart').addEventListener('click', btTrain);
$('#btStop').addEventListener('click', () => { if (BT.run && !BT.run.done) { BT.run.stop = true; toast('Đang dừng sau bước hiện tại, model sẽ được lưu.'); } });
$('#btScope').addEventListener('change', renderBtData);
$('#btModels').addEventListener('change', renderBtModels);
$('#btPredict').addEventListener('click', btPredict);
$('#btExport').addEventListener('click', btExportModel);
$('#btImport').addEventListener('click', () => $('#inBtModel').click());
$('#inBtModel').addEventListener('change', e => { if (e.target.files[0]) btImportModel(e.target.files[0]); e.target.value = ''; });
function onTrainTab(){
  if (!BT.info) readMachine();
  if (!$('#btName').value) $('#btName').value = 'unet_' + new Date().toISOString().slice(2, 16).replace(/[-:T]/g, '').replace(/^(\d{6})/, '$1_');
  renderBtModels(); renderBtData();
}
$$('.tabs [data-tab="train"]').forEach(b => b.addEventListener('click', onTrainTab));
if (prefs.tab === 'train') onTrainTab();
window.addEventListener('beforeunload', e => { if (BT.run && !BT.run.done) { e.preventDefault(); e.returnValue = ''; } });
