/* ============================== App desktop: cập nhật, thư mục dữ liệu và thư mục xuất ==============================
   Chỉ chạy khi trang được mở bởi app (window.AIRLABEL_APP do app_server.py chèn vào). */
const appPost = (path) => fetch(path, {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}}).then(r => r.json().catch(() => ({})));
let updPoll = null;
function showUpdateDialog(moi, cur){
  $('#updTitle').textContent = `Có bản AirLabel ${moi.phien_ban}`;
  $('#updCur').textContent = `Bản bạn đang dùng: ${cur}${moi.kich_thuoc ? ` · tải về khoảng ${nf1.format(moi.kich_thuoc / 1048576)} MB` : ''}`;
  $('#updNotes').innerHTML = (moi.ghi_chu || []).map(t => `<li>${esc(t)}</li>`).join('') || '<li>Sửa lỗi và cải thiện.</li>';
  $('#updBar').hidden = true; $('#updMsg').textContent = '';
  ['updNow', 'updLater', 'updSkip'].forEach(id => { $('#' + id).disabled = false; $('#' + id).hidden = false; });
  $('#dlgUpd').dataset.ver = moi.phien_ban;
  if (!$('#dlgUpd').open) $('#dlgUpd').showModal();
}
async function checkUpdate(manual){
  if (!IN_APP) return;
  let st = await (await fetch('/api/app/capnhat', {cache: 'no-store'})).json().catch(() => null);
  if (manual || !st || (!st.dang_kiem && !st.moi && !st.loi)) st = await appPost('/api/app/capnhat/kiem_tra').catch(() => null);
  else for (let i = 0; i < 20 && st?.dang_kiem; i++) { await new Promise(r => setTimeout(r, 300)); st = await (await fetch('/api/app/capnhat', {cache: 'no-store'})).json().catch(() => st); }
  renderAppInfo(st);
  if (!st) return;
  if (st.moi && (manual || !(st.bo_qua || []).includes(st.moi.phien_ban))) showUpdateDialog(st.moi, st.phien_ban);
  else if (manual) toast(st.loi ? st.loi + '. Kiểm tra kết nối Internet rồi thử lại.' : `Bạn đang dùng bản mới nhất (${st.phien_ban}).`, st.loi ? 'warn' : 'ok', 6000);
}
async function runUpdate(){
  ['updNow', 'updLater', 'updSkip'].forEach(id => { $('#' + id).disabled = true; });
  $('#updBar').hidden = false; $('#updBar').value = 0.05; $('#updMsg').textContent = 'Đang tải bản mới qua Internet…';
  snapshotCur(); if (cur) await saveCurrent();                  // lưu nhãn đang sửa trước khi khởi động lại
  await appPost('/api/app/capnhat/tai');
  clearInterval(updPoll);
  updPoll = setInterval(async () => {
    const st = await (await fetch('/api/app/capnhat', {cache: 'no-store'})).json().catch(() => null); if (!st) return;
    $('#updBar').value = (st.phan_tram || 0) / 100;
    if (st.loi && !st.dang_tai) {
      clearInterval(updPoll); $('#updMsg').textContent = st.loi + ' Bạn vẫn dùng bản hiện tại bình thường.';
      ['updNow', 'updLater'].forEach(id => { $('#' + id).disabled = false; }); $('#updSkip').hidden = true;
    } else if (st.xong) {
      clearInterval(updPoll); $('#updMsg').textContent = `Đã cài bản ${st.xong}. AirLabel đang khởi động lại…`;
      setTimeout(() => appPost('/api/app/khoi_dong_lai'), 800);
    }
  }, 500);
}
function renderAppInfo(st){
  if (!IN_APP) return;
  $('#appSec').hidden = false;
  $('#appVerTxt').textContent = `Phiên bản đang dùng: ${APP_VERSION}` + (st?.moi ? ` · có bản mới ${st.moi.phien_ban}` : st?.loi ? ' · chưa kiểm tra được bản mới' : ' · mới nhất');
  if (server?.thu_muc_du_lieu) $('#appDataTxt').textContent = `Ảnh và nhãn lưu trên máy tại ${server.thu_muc_du_lieu}; gói xuất lưu vào ${server.thu_muc_xuat}.`;
}
let lastOutDir = null;
function setupAppMode(){
  if (!IN_APP || !server) return;
  $('#srvChip').textContent = 'App desktop';
  $('#wipeTitle').textContent = 'Dữ liệu trên máy';
  $('#wipeHint').textContent = 'Ảnh và nhãn tự lưu thẳng xuống ổ đĩa của máy này (không phụ thuộc trình duyệt). Cập nhật app không đụng tới dữ liệu này.';
  $('#outDest').querySelector('option[value="server"]').textContent = `Lưu vào máy (${server.thu_muc_xuat})`;
  if (!prefs.appInit) { prefs.dest = 'server'; prefs.appInit = true; savePrefs(); }   // lần đầu mở app: xuất thẳng vào thư mục trên máy
  $('#outDest').value = prefs.dest === 'zip' ? 'zip' : 'server';
  renderAppInfo(null);
  checkUpdate(false);
}
$('#updNow').addEventListener('click', runUpdate);
$('#updLater').addEventListener('click', () => $('#dlgUpd').close());
$('#updSkip').addEventListener('click', async () => { await appPost('/api/app/capnhat/bo_qua?phien_ban=' + encodeURIComponent($('#dlgUpd').dataset.ver || '')); $('#dlgUpd').close(); toast('Sẽ không hỏi lại về bản này. Vẫn cập nhật được trong Cài đặt.'); });
$('#btnCheckUpd').addEventListener('click', () => checkUpdate(true));
$('#btnOpenData').addEventListener('click', () => appPost('/api/app/mo_thu_muc?duong=' + encodeURIComponent(server?.thu_muc_du_lieu || '')));
$('#btnOpenOut').addEventListener('click', () => appPost('/api/app/mo_thu_muc?duong=' + encodeURIComponent(lastOutDir || server?.thu_muc_xuat || '')));
/* Cửa sổ app (AirLabel.exe) gọi trước khi đóng: 'ok' = đóng được luôn; 'hoi' = còn thay đổi chưa lưu ở chế độ lưu thủ công. */
window.__alDong = async () => {
  if (!dirty || !cur) return 'ok';
  if (saveMode() === 'auto') { await saveCurrent('tu_dong'); return 'ok'; }
  return 'hoi';
};
window.__alLuu = async () => (cur ? await saveCurrent('tay') : true) ? 'ok' : 'loi';
