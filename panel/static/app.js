'use strict';
let state = {devices:[],playlists:[],assignments:[],settings:{}};
const $ = x => document.querySelector(x);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
function toast(message){const t=$('#toast');t.textContent=message;t.classList.add('visible');setTimeout(()=>t.classList.remove('visible'),2800)}
async function call(url, options={}){const res=await fetch(url,{...options,headers:{'X-Panel-Request':'1','Content-Type':'application/json',...(options.headers||{})}});if(res.status===401){window.location.replace('/adminY7iIlt');throw Error('انتهت جلسة الإدارة')}if(!res.ok){let error;try{error=(await res.json()).detail}catch{error=res.statusText}throw Error(typeof error==='string'?error:JSON.stringify(error))}return res.json()}
async function load(){try{state=await call('/admin/api/state');render();if(!$('#tab-proofs').classList.contains('hidden'))await loadProofs()}catch(e){toast('تعذر تحميل البيانات: '+e.message)}}
function showTab(name){document.querySelectorAll('.tab').forEach(el=>el.classList.toggle('hidden',el.id!=='tab-'+name));document.querySelectorAll('.nav').forEach(el=>el.classList.toggle('active',el.dataset.tab===name));$('#page-title').textContent=({overview:'نظرة عامة',devices:'الأجهزة والتفعيل',playlists:'قوائم التشغيل',appearance:'إعدادات المظهر',offers:'عروض التفعيل',resellers:'إدارة الموزعين',proofs:'اعتماد التثبيتات'})[name]||name;if(name==='proofs')loadProofs()}
function deviceConnection(d){const seen=Date.parse(d.last_seen||'');if(!Number.isFinite(seen))return {online:false,label:'لم يتصل بعد',time:'—'};const online=Date.now()-seen<=10*60*1000;const time=new Intl.DateTimeFormat('ar-MA',{dateStyle:'medium',timeStyle:'short'}).format(seen);return {online,label:online?'متصل':'غير متصل',time}}
function deviceRow(d){const connection=deviceConnection(d);return `<tr><td><div class="device-title">${escapeHtml(d.label||'جهاز بدون اسم')}</div><div class="device-id">${escapeHtml(d.id.slice(0,19))}...</div></td><td dir="ltr">${escapeHtml(d.mac_alias)}</td><td dir="ltr">•••• ${escapeHtml(d.key_tail)}</td><td><span class="badge ${connection.online?'shared':'off'}">${connection.label}</span></td><td>${escapeHtml(connection.time)}</td><td><span class="badge ${d.active?'':'off'}">${d.active?'مفعّل':'غير مفعّل'}</span></td><td>${escapeHtml(d.expires_at||'بدون انتهاء')}</td><td><button class="table-btn" data-edit-device="${escapeHtml(d.id)}">إدارة</button></td></tr>`}
function render(){
  $('#stat-devices').textContent=state.devices.length;
  $('#stat-active').textContent=state.devices.filter(d=>d.active&&(!d.expires_at||d.expires_at>=new Date().toISOString().slice(0,10))).length;
  $('#stat-lists').textContent=state.playlists.length;
  const latest=state.devices.slice(0,6);
  $('#latest-devices').innerHTML=latest.length?latest.map(d=>`<div class="list-item"><div><strong>${escapeHtml(d.label||'جهاز جديد')}</strong><small>${escapeHtml(d.mac_alias)}</small></div><button class="table-btn" data-edit-device="${escapeHtml(d.id)}">إدارة ←</button></div>`).join(''):'<div class="empty">لا توجد أجهزة مسجلة بعد</div>';
  const needle=$('#device-search').value.trim().toLowerCase();
  const filtered=state.devices.filter(d=>[d.id,d.mac_alias,d.label].some(t=>(t||'').toLowerCase().includes(needle)));
  $('#device-table').innerHTML=filtered.map(deviceRow).join('')||'<tr><td colspan="8" class="empty">لا توجد نتائج</td></tr>';
  $('#playlist-table').innerHTML=state.playlists.map(p=>`<tr><td><strong>${escapeHtml(p.name)}</strong></td><td><div class="truncate" title="${escapeHtml(p.url)}">${escapeHtml(p.url)}</div></td><td><span class="badge ${p.is_global?'shared':''}">${p.is_global?'جميع الأجهزة':'أجهزة محددة'}</span></td><td><button class="table-btn" data-edit-playlist="${p.id}">تعديل</button><button class="table-btn danger" data-delete-playlist="${p.id}">حذف</button></td></tr>`).join('')||'<tr><td colspan="4" class="empty">لم يتم إضافة أي قائمة حتى الآن</td></tr>';
  const target = $('#theme-target');
  const selected = target.value;
  target.length = 1;
  for (const device of state.devices) {
    target.add(new Option(device.mac_alias + (device.label ? ' — ' + device.label : ''), device.id));
  }
  target.value = selected;
  renderThemeForm();
  updatePreview();
}
function renderThemeForm(){
  const override = state.device_themes?.[$('#theme-target').value];
  const settings = override || state.settings;
  const fields = $('#theme-form').elements;
  for (const key of ['app_name','accent_color','background_url','logo_url','theme_id']) {
    fields[key].value = settings[key];
  }
  $('#inherit-theme').hidden = !override;
  updatePreview();
}
function deviceThemeURL(){
  return '/admin/api/devices/' + encodeURIComponent($('#theme-target').value) + '/theme';
}
function updatePreview(){const form=$('#theme-form').elements;const name=form.app_name.value||'SEGA IPTV Player';document.documentElement.style.setProperty('--accent',form.accent_color.value);$('#preview-brand').textContent=name.toUpperCase();$('#theme-brand').textContent=name.toUpperCase();for(const preview of [$('#theme-preview'),$('#overview-preview')]){preview.style.backgroundImage=form.background_url.value.trim()?`linear-gradient(0deg,#07091866,#07091820),url("${form.background_url.value.replaceAll('"','%22')}")`:''}}
let onSave=()=>Promise.resolve();
function modal(title,body,save){$('#modal-title').textContent=title;$('#modal-body').innerHTML=body;onSave=save;$('#modal').showModal()}
function editDevice(id){const d=state.devices.find(x=>x.id===id);if(!d)return;const selected=new Set(state.assignments.filter(x=>x.device_id===id).map(x=>x.playlist_id));const personal=state.playlists.filter(p=>!p.is_global);
  modal('إدارة الجهاز',`<div class="hint">MAC: <b dir="ltr">${escapeHtml(d.mac_alias)}</b><br>رقم الجهاز: <span dir="ltr">${escapeHtml(d.id)}</span></div><label>اسم الجهاز<input name="label" maxlength="100" value="${escapeHtml(d.label)}"></label><label class="check-line"><input type="checkbox" name="active" ${d.active?'checked':''}> تفعيل هذا الجهاز</label><label>مدة التفعيل<select name="plan"><option value="custom">الحفاظ على التاريخ / تاريخ مخصص</option><option value="year">سنة من اليوم</option><option value="lifetime">مدى الحياة</option></select></label><label>تاريخ انتهاء التفعيل (للخيار المخصص فقط)<input type="date" name="expires" value="${escapeHtml(d.expires_at||'')}"></label><div class="divider"></div><strong>القوائم المخصصة لهذا الجهاز</strong>${personal.length?personal.map(p=>`<label class="check-line"><input type="checkbox" name="assign" value="${p.id}" ${selected.has(p.id)?'checked':''}> ${escapeHtml(p.name)}</label>`).join(''):'<div class="hint">لا توجد قوائم مخصصة. القوائم العامة تظهر تلقائيًا للجميع.</div>'}`,async()=>{
    const form=$('#modal-form');await call('/admin/api/devices/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({active:form.elements.active.checked,plan:form.elements.plan.value,expires_at:form.elements.expires.value||null,label:form.elements.label.value})});
    await call('/admin/api/devices/'+encodeURIComponent(id)+'/playlists',{method:'PUT',body:JSON.stringify({playlist_ids:[...form.querySelectorAll('input[name=assign]:checked')].map(x=>Number(x.value))})});
  });
  const fields=$('#modal-form').elements;
  fields.plan.onchange=()=>{fields.expires.disabled=fields.plan.value!=='custom';if(fields.plan.value!=='custom')fields.active.checked=true;};
}
function editPlaylist(id){const p=state.playlists.find(x=>x.id===id);modal(p?'تعديل القائمة':'إضافة قائمة M3U',`<label>اسم القائمة<input required name="name" maxlength="100" value="${escapeHtml(p?.name||'')}"></label><label>رابط M3U<input required name="url" type="url" dir="ltr" value="${escapeHtml(p?.url||'')}" placeholder="https://example.com/playlist.m3u"></label><label class="check-line"><input name="is_global" type="checkbox" ${!p||p.is_global?'checked':''}> إتاحتها لجميع الأجهزة المفعّلة</label><div class="hint">عند إلغاء خيار جميع الأجهزة، يمكن تخصيص هذه القائمة من شاشة إدارة الجهاز.</div>`,async()=>{const f=$('#modal-form').elements;const data={name:f.name.value,url:f.url.value,is_global:f.is_global.checked};await call(p?'/admin/api/playlists/'+p.id:'/admin/api/playlists',{method:p?'PUT':'POST',body:JSON.stringify(data)})})}
function setup(){document.querySelectorAll('.nav[data-tab]').forEach(el=>el.onclick=()=>showTab(el.dataset.tab));document.querySelectorAll('[data-show]').forEach(el=>el.onclick=()=>showTab(el.dataset.show));$('#refresh').onclick=load;$('#device-search').oninput=()=>renderDevicesOnly();$('#add-playlist').onclick=()=>editPlaylist(null);$('#modal-close').onclick=$('#cancel-modal').onclick=()=>$('#modal').close();$('#modal-form').onsubmit=async ev=>{ev.preventDefault();try{await onSave();$('#modal').close();toast('تم حفظ التغييرات بنجاح');await load()}catch(err){toast('فشل الحفظ: '+err.message)}};document.body.addEventListener('click',async e=>{const d=e.target.closest('[data-edit-device]');if(d)return editDevice(d.dataset.editDevice);const p=e.target.closest('[data-edit-playlist]');if(p)return editPlaylist(Number(p.dataset.editPlaylist));const x=e.target.closest('[data-delete-playlist]');if(x&&confirm('هل تريد حذف هذه القائمة نهائيًا؟')){try{await call('/admin/api/playlists/'+Number(x.dataset.deletePlaylist),{method:'DELETE'});toast('تم حذف القائمة');await load()}catch(err){toast(err.message)}}});$('#theme-target').onchange=renderThemeForm;
  $('#inherit-theme').onclick=async ()=>{
    try { await call(deviceThemeURL(),{method:'DELETE'}); await load(); }
    catch(err){ toast(err.message); }
  };
  $('#theme-form').oninput=updatePreview;$('#theme-form').onsubmit=async ev=>{ev.preventDefault();const f=ev.target.elements;try{await call($('#theme-target').value ? deviceThemeURL() : '/admin/api/settings',{method:'PUT',body:JSON.stringify({app_name:f.app_name.value,accent_color:f.accent_color.value,background_url:f.background_url.value,logo_url:f.logo_url.value,theme_id:f.theme_id.value})});toast('تم حفظ المظهر');await load()}catch(err){toast(err.message)}}}
function renderDevicesOnly(){const needle=$('#device-search').value.trim().toLowerCase();const filtered=state.devices.filter(d=>[d.id,d.mac_alias,d.label].some(t=>(t||'').toLowerCase().includes(needle)));$('#device-table').innerHTML=filtered.map(deviceRow).join('')||'<tr><td colspan="8" class="empty">لا توجد نتائج</td></tr>'}

let proofState = {pending:[], approved:[]};
let proofLoad = 0;
async function loadProofs(){
  const request = ++proofLoad;
  proofState = {pending:[], approved:[]};
  $('#proof-table').textContent = '';
  $('#proof-mode').textContent = 'جارٍ تحميل حالة الحماية...';
  try {
    const result = await call('/admin/api/proofs');
    if(request !== proofLoad)return;
    proofState = result;
    $('#proof-mode').textContent = result.required
      ? 'الاعتماد إلزامي: لا يقبل الخادم إلا التثبيتات المعتمدة ذات الطلبات الموقعة.'
      : 'وضع التوافق: الأجهزة غير المعتمدة قد تتصل دون توقيع. الاعتماد يحمي الجهاز المعتمد فقط.';
    const rows = [...result.pending.map(p=>({...p,approved:false})), ...result.approved.map(p=>({...p,approved:true}))];
    $('#proof-table').innerHTML = rows.map(p=>{
      const d=state.devices.find(d=>d.id===p.device);
      return '<tr><td>'+escapeHtml(d?.label||'جهاز')+'<br><span dir="ltr">'+escapeHtml(d?.mac_alias||'')+'</span><br><small dir="ltr">'+escapeHtml(p.device)+'</small></td><td><code class="proof-fingerprint" dir="ltr">'+escapeHtml(p.fingerprint)+'</code></td><td>'+(p.approved?'معتمد':'بانتظار المطابقة')+'</td><td>'+(p.approved?'—':'<button class="table-btn" data-approve-proof="'+escapeHtml(p.device)+'">مطابقة واعتماد</button>')+'</td></tr>';
    }).join('') || '<tr><td colspan="4" class="empty">لا توجد تثبيتات موقعة حتى الآن</td></tr>';
  } catch(e) {
    if(request !== proofLoad)return;
    $('#proof-mode').textContent = 'تعذر تحميل حالة الحماية. أعد المحاولة.';
    toast(e.message);
  }
}
function approveInstallation(id){
  const pending=proofState.pending.find(p=>p.device===id);
  if(!pending)return;
  const expected=pending.fingerprint;
  modal('مطابقة بصمة التثبيت',
    '<p class="hint">أدخل البصمة الكاملة من تشخيصات التطبيق على الجهاز الموثوق، وليس من الجدول. هذا يربط الجهاز بهذا التثبيت ولا يمكن استبدال المفتاح من هذه الشاشة.</p>'+
    '<label>Installation SHA-256<input required name="fingerprint" dir="ltr" autocomplete="off" spellcheck="false" maxlength="95"></label>'+
    '<label class="check-line"><input required type="checkbox" name="trusted"> تحققت من مصدر النسخة وهوية الجهاز</label>',
    async()=>{
      const f=$('#modal-form').elements;
      const fingerprint=f.fingerprint.value.trim().replace(/[\s:]/g,'').toLowerCase();
      if(!f.trusted.checked||!/^[a-f0-9]{64}$/.test(fingerprint)||fingerprint!==expected)
        throw Error('البصمة لا تطابق الطلب المعروض. تحقق من الجهاز وحدّث القائمة إذا تغيّر الطلب.');
      await call('/admin/api/devices/'+encodeURIComponent(id)+'/proof',{method:'POST',body:JSON.stringify({fingerprint})});
      await loadProofs();
    });
}
setup();
$('#refresh-proofs').onclick=loadProofs;
document.body.addEventListener('click',e=>{
  const button=e.target.closest('[data-approve-proof]');
  if(button)approveInstallation(button.dataset.approveProof);
});
load();

// Revalidate restored pages so browser Back cannot revive a logged-out session.
window.addEventListener('pageshow', event => { if(event.persisted)load(); });
$('#admin-logout').onclick = async () => {
  const button = $('#admin-logout');
  button.disabled = true;
  try {
    await call('/admin/api/logout', {method:'POST'});
    window.location.replace('/adminY7iIlt');
  } catch (error) {
    toast(error.message);
    button.disabled = false;
  }
};

async function loadEndpointSettings(){
  const form=$('#endpoint-form'); if(!form)return;
  form.querySelector('button').disabled=true;
  try{
    const config=await call('/admin/api/endpoints');
    form.elements.primary.value=config.primary;
    form.elements.backup.value=config.backup;
    form.querySelector('button').disabled=!config.signing_enabled;
    $('#endpoint-status').textContent=config.signing_enabled?'التوقيع مفعّل — مراجعة '+config.revision:'يلزم إعداد مفتاح توقيع الروابط قبل النشر';
  }catch(e){$('#endpoint-status').textContent='تعذر تحميل إعدادات الروابط';}
}
const endpointForm=$('#endpoint-form');
if(endpointForm){
  endpointForm.onsubmit=async ev=>{
    ev.preventDefault();
    if(!confirm('تأكد من أن النطاقين يربطان بنفس اللوحة وقاعدة البيانات قبل نشر التغيير. متابعة؟'))return;
    const button=endpointForm.querySelector('button');
    button.disabled=true;
    try{
      await call('/admin/api/endpoints',{method:'PUT',body:JSON.stringify({primary:endpointForm.elements.primary.value,backup:endpointForm.elements.backup.value})});
      toast('تم نشر روابط الخادم');await loadEndpointSettings();
    }catch(e){toast(e.message);button.disabled=false;}
  };
  document.querySelector('[data-tab="appearance"]')?.addEventListener('click',loadEndpointSettings);
}
