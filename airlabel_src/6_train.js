/* ============================== Train YOLO phân đoạn bằng GPU của máy (qua máy chủ trên máy) ============================== */
const TR_STATE = {khoi_dong: 'Đang khởi động', nap_model: 'Đang nạp model', dang_train: 'Đang train', xong: 'Xong', loi: 'Lỗi', dung: 'Đã dừng', trong: 'Chưa train'};
let trTimer = null, trLast = null;
// Tên lớp theo chỉ số YOLO (chỉ số = số lớp - 1); bỏ lớp Ignore, chỗ trống điền tên tạm.
function trainNames(){
  const nums = cfg.classes.filter(c => c.num !== cfg.ignore).map(c => c.num);
  const max = nums.length ? Math.max(...nums) : 0;
  return Array.from({length: max}, (_, k) => (k + 1 !== cfg.ignore && clsByNum(k + 1)?.code) || `lop_${k + 1}`);
}
function trainImages(){
  snapshotCur();
  const scope = $('#trScope').value;
  return [...images.values()].filter(i => (scope === 'all' || i.status === 'Cho_KD1') && classRecs(i.feats || []).some(r => clsByNum(r.cls) && r.cls !== cfg.ignore));
}
function renderTrainData(){
  if (!server) return;
  const list = trainImages();
  const n = list.reduce((s, i) => s + classRecs(i.feats || []).filter(r => clsByNum(r.cls) && r.cls !== cfg.ignore).length, 0);
  $('#trData').textContent = list.length ? `${list.length} ảnh, ${n} đối tượng sẽ được gửi cho máy train.` : 'Chưa có ảnh nào phù hợp. Chốt ảnh hoặc chọn “Mọi ảnh có nhãn”.';
  $('#trStart').disabled = !list.length || !!trLast?.dang_chay;
}
function renderTrainSetup(){
  const on = !!server && server.train_ok !== false;          // app desktop không có gói AI: ẩn phần train qua máy chủ
  $('#trNoSrv').hidden = on; $('#trBox').hidden = !on;
  if (!on) return;
  $('#trGpu').innerHTML = `<dt>GPU</dt><dd>${esc(server.gpu || 'không thấy GPU NVIDIA')}</dd><dt>Chạy tại</dt><dd>${server.local ? 'máy này' : 'máy chủ trong LAN'}</dd>`;
  const sel = $('#trBase'), v = sel.value;
  sel.innerHTML = (server.bases || []).map(b => `<option value="${esc(b.key)}">${esc(b.ten)}</option>`).join('') || '<option value="">(không có model gốc)</option>';
  if (v) sel.value = v;
  if (!$('#trName').value) $('#trName').value = 'airlabel_seg_' + new Date().toISOString().slice(2, 16).replace(/[-:T]/g, '').replace(/^(\d{6})/, '$1_');
  renderTrainData();
}
function renderTrainStatus(st){
  trLast = st;
  const show = st && st.state !== 'trong';
  $('#trRun').hidden = !show;
  if (!show) { renderTrainData(); return; }
  const ep = st.epoch || 0, tot = st.epochs || 0;
  $('#trState').textContent = TR_STATE[st.state] || st.state;
  $('#trState').className = 'chip ' + (st.state === 'xong' ? 'ok' : st.state === 'loi' ? 'bad' : st.state === 'dung' ? 'warn' : 'acc');
  $('#trMeter').style.width = (tot ? ep / tot * 100 : 0) + '%';
  const el = st.bat_dau ? ((st.ket_thuc || st.cap_nhat || Date.now() / 1000) - st.bat_dau) : 0;
  const eta = st.dang_chay && ep > 0 ? el / ep * (tot - ep) : 0;
  const mm = s => `${Math.floor(s / 60)} phút ${Math.round(s % 60)} giây`;
  const loss = st.loss ? Object.entries(st.loss).filter(([, v]) => v != null).map(([k, v]) => `${k} ${nf1.format(v)}`).join(' · ') : '';
  $('#trKv').innerHTML = `<dt>Model</dt><dd>${esc(st.ten || '')}</dd>
    <dt>Vòng</dt><dd>${ep}/${tot}</dd>
    ${st.anh ? `<dt>Ảnh</dt><dd>${st.anh.train} train · ${st.anh.val} đánh giá</dd>` : ''}
    ${st.gpu ? `<dt>GPU</dt><dd>${esc(st.gpu)}</dd>` : ''}
    ${loss ? `<dt>Loss</dt><dd>${esc(loss)}</dd>` : ''}
    ${st.map50_mask != null ? `<dt>mAP50 mask</dt><dd>${nf1.format(st.map50_mask * 100)}%</dd>` : ''}
    ${st.map5095_mask != null ? `<dt>mAP50-95 mask</dt><dd>${nf1.format(st.map5095_mask * 100)}%</dd>` : ''}
    ${el ? `<dt>Đã chạy</dt><dd>${mm(el)}</dd>` : ''}${eta ? `<dt>Còn khoảng</dt><dd>${mm(eta)}</dd>` : ''}
    ${st.model ? `<dt>Đã lưu</dt><dd>models\\${esc(st.model)}</dd>` : ''}`;
  $('#trStop').hidden = !st.dang_chay;
  $('#trUse').hidden = !st.model || st.dang_chay;
  $('#trErr').hidden = st.state !== 'loi';
  if (st.state === 'loi') $('#trErr').textContent = st.loi || 'Lỗi không rõ, xem file train.log trong thư mục _train trên máy train.';
  renderTrainData();
}
async function pollTrain(){
  clearTimeout(trTimer);
  if (!server) return;
  try {
    const st = await (await fetch('/api/al/train', {cache: 'no-store'})).json();
    const was = trLast?.dang_chay;
    renderTrainStatus(st);
    if (was && !st.dang_chay) {
      if (st.model) { await refreshServer(); $('#ptSel').value = st.model; }
      toast(st.state === 'xong' ? `Train xong: đã lưu model ${st.model}. Dùng ở tab Model → YOLO: chạy cả ảnh.` : st.state === 'dung' ? 'Đã dừng train.' : 'Train dừng do lỗi, xem tab Train.', st.state === 'xong' ? 'ok' : 'warn', 8000);
    }
    if (st.dang_chay) trTimer = setTimeout(pollTrain, 3000);
  } catch { trTimer = setTimeout(pollTrain, 6000); }
}
async function refreshServer(){
  try { const j = await (await fetch('/api/al/info', {cache: 'no-store'})).json(); if (j?.airlabel) { server = j; renderModel(); renderTrainSetup(); } } catch {}
}
async function startTrain(){
  if (!server) return;
  const list = trainImages();
  if (!list.length) { toast('Chưa có ảnh phù hợp để train.', 'warn'); return; }
  const name = $('#trName').value.trim();
  if (!/^[A-Za-z0-9_\-]{1,60}$/.test(name)) { toast('Tên model chỉ gồm chữ không dấu, số, _ và -.', 'warn'); $('#trName').focus(); return; }
  if ((server.models || []).includes(name + '.pt')) { toast(`Đã có model ${name}.pt, hãy đặt tên khác.`, 'warn'); return; }
  if (!LIBS.zip) { toast('Thiếu thư viện nén zip.', 'bad'); return; }
  const zip = new JSZip();
  try {
    for (let k = 0; k < list.length; k++) {
      const img = list[k];
      busy('Đang gom dữ liệu train', k / list.length, img.id); await tick();
      const recs = (img.feats || []).filter(r => r.cls !== cfg.ignore);
      const seg = yoloLines(img, recs).seg;
      if (!seg) continue;
      zip.file(`images/${img.id}.png`, await canvasBlob(await pixelsOf(img)));
      zip.file(`labels/${img.id}.txt`, seg);
    }
    const blob = await zip.generateAsync({type: 'blob', compression: 'STORE'}, m => busy('Đang đóng gói dữ liệu', m.percent / 100));
    busy('Đang gửi dữ liệu cho máy train', 1, `${nf1.format(blob.size / 1048576)} MB`);
    const qs = new URLSearchParams({ten: name, base: $('#trBase').value, epochs: $('#trEpochs').value, imgsz: $('#trImgsz').value, batch: $('#trBatch').value, names: JSON.stringify(trainNames())});
    const r = await fetch('/api/al/train?' + qs, {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}, body: blob});
    const j = await r.json().catch(() => ({}));
    busy(null);
    if (!r.ok) throw new Error(j.loi || `máy chủ trả lỗi ${r.status}`);
    toast(`Bắt đầu train ${name}: ${j.anh.train} ảnh train, ${j.anh.val} ảnh đánh giá. Có thể tiếp tục gán nhãn trong lúc chờ.`, 'ok', 7000);
    trLast = {dang_chay: true};
    pollTrain();
  } catch (err) { busy(null); toast('Không bắt đầu được: ' + (err.message || err), 'bad', 8000); }
}
let trStopArmed = false;
$('#trStop').addEventListener('click', async () => {
  if (!trStopArmed) { trStopArmed = true; $('#trStop').textContent = 'Bấm lần nữa để dừng'; setTimeout(() => { trStopArmed = false; $('#trStop').textContent = 'Dừng train'; }, 4000); return; }
  trStopArmed = false; $('#trStop').textContent = 'Dừng train';
  try {
    const j = await (await fetch('/api/al/train/stop', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}})).json();
    if (j.loi) toast(j.loi, 'warn');
    else toast(j.model ? `Đã dừng; giữ model tốt nhất tới lúc dừng: ${j.model}.` : 'Đã dừng train.', 'warn', 7000);
    await refreshServer(); pollTrain();
  } catch (err) { toast('Không dừng được: ' + (err.message || err), 'bad'); }
});
$('#trUse').addEventListener('click', () => { if (trLast?.model) { $('#ptSel').value = trLast.model; showTab('model'); toast(`Đã chọn ${trLast.model}. Bấm “YOLO: chạy cả ảnh”.`); } });
$('#trStart').addEventListener('click', startTrain);
$('#trScope').addEventListener('change', renderTrainData);
$$('.tabs [data-tab="train"]').forEach(b => b.addEventListener('click', () => { renderTrainSetup(); pollTrain(); }));
