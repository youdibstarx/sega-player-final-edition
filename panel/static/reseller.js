'use strict';
const $ = selector => document.querySelector(selector);
async function api(path, method='GET', body) {
  const response = await fetch('/reseller/api/' + path, {
    method,
    cache: 'no-store',
    headers: {'Content-Type':'application/json', 'X-Reseller-Request':'1'},
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  if (!response.ok) {
    if (response.status === 401) {
      window.location.replace('/reseller/login');
      throw Error('انتهت جلسة الموزع. رجاء سجّل الدخول من جديد.');
    }
    let detail = '';
    try { detail = (await response.json()).detail || ''; } catch (error) {}
    const messages = {
      'MAC not registered. Open SEGA PLAYER on this device first.': 'هاد MAC باقي ما تسجّلش فالنظام. فتح تطبيق SEGA PLAYER فالجهاز أولاً.',
      'Multiple devices registered with this MAC; contact admin.': 'كاين أكثر من جهاز بنفس MAC. تاصل بالمدير باش يصحح التسجيل.',
      'This MAC already has an active license.': 'هاد MAC عندو رخصة مفعّلة وسارية، ما غاديش يتخصم ليك الرصيد.',
      'Insufficient reseller credits or disabled account.': 'الرصيد ما كافيش أو حساب الموزع موقوف.',
      'MAC not found in your reseller devices.': 'هاد MAC ما مرتبطش بحساب الموزع ديالك.'
    };
    throw Error(messages[detail] || ('تعذر تنفيذ العملية (خطأ ' + response.status + ')' + (detail ? ': ' + detail : '')));
  }
  return response.json();
}
async function load() {
  const data = await api('state');
  $('#username').textContent = data.username;
  $('#credits').textContent = String(data.credits);
  $('#count').textContent = String(data.devices.length);
  const replacement = data.m3u_host_replacement || {old_host: '', new_host: ''};
  $('#old-m3u-host').value = replacement.old_host || '';
  $('#new-m3u-host').value = replacement.new_host || '';
  const tbody = $('#devices');
  tbody.replaceChildren();
  for (const device of data.devices) {
    const row = document.createElement('tr');
    const status = device.active ? (device.plan === 'trial' ? 'تجربة' : 'مفعّل') : 'غير مفعّل';
    for (const value of [device.label || device.id, device.mac_alias, status, device.expires_at || '—']) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    tbody.append(row);
  }
  if (!data.devices.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 4;
    cell.textContent = 'مازال ما فعّلتي حتى جهاز.';
    row.append(cell);
    tbody.append(row);
  }
  const ledger = $('#ledger');
  ledger.replaceChildren();
  for (const operation of data.ledger) {
    const row = document.createElement('tr');
    for (const value of [operation.created_at, operation.reason, String(operation.delta)]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    ledger.append(row);
  }
  $('#status').textContent = 'الحساب جاهز';
}
$('#m3u-host-form').addEventListener('submit', async event => {
  event.preventDefault();
  const oldHost = $('#old-m3u-host').value.trim();
  const newHost = $('#new-m3u-host').value.trim();
  if (!!oldHost !== !!newHost) {
    $('#status').textContent = 'دخل الهوست القديم والجديد بجوج، أو مسحهم بجوج باش ترجع الروابط الأصلية.';
    return;
  }
  const count = $('#count').textContent;
  const action = oldHost ? 'تبديل ' + oldHost + ' بـ ' + newHost : 'مسح إعداد استبدال الهوست';
  if (!confirm(action + ' على جميع أجهزة MAC التابعة لحسابك (' + count + ' جهاز)؟')) return;
  const button = $('#save-m3u-host');
  button.disabled = true;
  $('#status').textContent = 'جارٍ حفظ إعداد الهوست...';
  try {
    await api('m3u-host', 'PUT', {old_host: oldHost, new_host: newHost});
    await load();
    $('#status').textContent = oldHost
      ? 'تسجّل استبدال الهوست لجميع أجهزة MAC التابعة لحسابك.'
      : 'تحيد إعداد الاستبدال ورجعات الروابط للهوست الأصلي.';
  } catch (error) {
    $('#status').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$('#activate-form').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('#mac');
  const button = $('#activate-button');
  const mac = input.value.trim().toUpperCase();
  if (!mac || !confirm('تأكيد تفعيل MAC ' + mac + ' لمدة سنة مقابل وحدة رصيد واحدة؟')) return;
  button.disabled = true;
  $('#status').textContent = 'جارٍ التفعيل...';
  try {
    const result = await api('activate', 'POST', {mac});
    await load();
    input.value = '';
    $('#status').textContent = 'تم تفعيل ' + result.mac + ' بنجاح حتى ' + result.expires_at + '، الرصيد المتبقي: ' + result.credits;
  } catch (error) {
    $('#status').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
load().catch(error => { $('#status').textContent = error.message; });

$('#logout').addEventListener('click', async () => {
  const button = $('#logout');
  button.disabled = true;
  try {
    await api('logout', 'POST');
    window.location.replace('/reseller/login');
  } catch (error) {
    $('#status').textContent = error.message;
    button.disabled = false;
  }
});
