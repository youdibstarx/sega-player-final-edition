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
      'MAC not found in your reseller devices.': 'هاد MAC ما مرتبطش بحساب الموزع ديالك.',
      'This MAC is assigned to another reseller.': 'هاد MAC مربوط بموزع آخر.',
      'Select an approved M3U host.': 'اختار هوست M3U من اللائحة.'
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
  const tbody = $('#devices');
  tbody.replaceChildren();
  for (const device of data.devices) {
    const row = document.createElement('tr');
    const status = device.active ? (device.plan === 'trial' ? 'تجربة' : 'مفعّل') : 'غير مفعّل';
    for (const value of [device.label || device.id, device.mac_alias, status, device.expires_at || '—', device.m3u_host || 'الهوست الأصلي']) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const actionCell = document.createElement('td');
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'هوست M3U للجهاز ' + device.mac_alias);
    select.dir = 'ltr';
    select.add(new Option('الهوست الأصلي', ''));
    for (const host of data.m3u_hosts) select.add(new Option(host, host));
    if (device.m3u_host && !data.m3u_hosts.includes(device.m3u_host)) {
      select.add(new Option('الهوست المحفوظ غير متاح', device.m3u_host, true, true));
      select.options[select.selectedIndex].disabled = true;
    }
    select.value = device.m3u_host;
    const changeHost = document.createElement('button');
    changeHost.type = 'button';
    changeHost.textContent = 'حفظ الهوست';
    changeHost.disabled = true;
    select.addEventListener('change', () => {
      changeHost.disabled = select.value === device.m3u_host;
    });
    changeHost.addEventListener('click', async () => {
      select.disabled = true;
      changeHost.disabled = true;
      try {
        await api('m3u-host', 'PUT', {mac: device.mac_alias, host: select.value});
        await load();
        $('#status').textContent = 'تحفظ هوست M3U للجهاز ' + device.mac_alias + '.';
      } catch (error) {
        $('#status').textContent = error.message;
      } finally {
        select.disabled = false;
        changeHost.disabled = select.value === device.m3u_host;
      }
    });
    actionCell.append(select, ' ', changeHost);
    row.append(actionCell);
    tbody.append(row);
  }
  if (!data.devices.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 6;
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

$('#check-mac-form').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('#check-mac');
  const button = $('#check-mac-button');
  const result = $('#check-mac-result');
  button.disabled = true;
  result.textContent = 'جارٍ فحص MAC...';
  try {
    const data = await api('check-mac', 'POST', {mac: input.value.trim().toUpperCase()});
    if (!data.active) {
      result.textContent = data.mac + ': غير مفعّل.';
    } else if (data.valid && !data.expires_at) {
      result.textContent = data.mac + ': الرخصة سارية بدون تاريخ انتهاء.';
    } else if (data.valid) {
      result.textContent = data.mac + ': الرخصة سارية حتى ' + data.expires_at + '.';
    } else {
      result.textContent = data.mac + ': انتهت الصلاحية بتاريخ ' + (data.expires_at || 'غير محدد') + '.';
    }
  } catch (error) {
    result.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
