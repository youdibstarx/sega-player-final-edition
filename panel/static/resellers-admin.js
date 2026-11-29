'use strict';
(() => {
  const form = document.querySelector('#reseller-form');
  const directory = document.querySelector('#resellers-manager');
  const cancel = document.querySelector('#cancel-edit');
  const passwordLabel = document.querySelector('#password-label');
  const initialLabel = passwordLabel.textContent;
  let editing = null;

  function selectAccount(account) {
    editing = account;
    form.reset();
    form.elements.username.value = account?.username || '';
    form.elements.password.required = !account;
    passwordLabel.textContent = account ? 'تغيير كلمة السر اختياري' : initialLabel;
    document.querySelector('#editor-title').textContent = account ? 'تعديل الموزع' : 'إنشاء موزع';
    cancel.hidden = !account;
    form.elements.username.focus();
  }

  function button(text, action) {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'btn btn-quiet';
    element.textContent = text;
    element.addEventListener('click', action);
    return element;
  }

  const endpoint = '/admin/api/resellers';
  async function refresh() {
    const data = await call(endpoint);
    directory.replaceChildren();
    if (!data.resellers.length) directory.textContent = 'لا يوجد موزعون بعد';
    for (const account of data.resellers) {
      const row = document.createElement('article');
      row.className = 'dealer-row';
      const name = document.createElement('strong');
      name.textContent = account.username;
      const balance = document.createElement('span');
      balance.textContent = 'الرصيد: ' + account.credits;
      const edit = button('تعديل', () => selectAccount(account));
      const topup = button('تعبئة الرصيد', async () => {
        const amount = prompt('عدد وحدات التفعيل المضافة');
        if (!amount) return;
        try {
          await call(endpoint + '/' + account.id + '/credits', {
            method: 'POST', body: JSON.stringify({amount: Number(amount), note: 'Manual admin top-up'})
          });
          await refresh();
        } catch (error) { toast(error.message); }
      });
      row.append(name, balance, edit, topup);
      directory.append(row);
    }
  }

  cancel.addEventListener('click', () => selectAccount(null));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const payload = {username: form.elements.username.value.trim()};
    if (form.elements.password.value) payload.password = form.elements.password.value;
    const save = form.querySelector('[type=submit]');
    save.disabled = true;
    try {
      await call(editing ? endpoint + '/' + editing.id : endpoint, {
        method: editing ? 'PATCH' : 'POST', body: JSON.stringify(payload)
      });
      selectAccount(null);
      await refresh();
      toast('تم حفظ التغييرات بنجاح');
    } catch (error) { toast(error.message); }
    finally { save.disabled = false; }
  });
  refresh().catch(error => { directory.textContent = error.message; });
})();
