// ====== الإعداد: ضع هنا رابط نشر Apps Script (ينتهي بـ /exec) ======
const API_URL = 'https://script.google.com/macros/s/AKfycbwPbfRp6iIL3DlfaWb7EGOqcrrC0spiL5gNA1Ndl8_6Nv-eDX1OBE6ZXPdVqoXmqKzlow/exec';

(function () {
  'use strict';

  /* ======================== أدوات ======================== */
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  };

  const FORM_FIELDS = ['deed_number', 'sketch_number', 'waqf_name', 'waqf_type', 'beneficiary',
    'registered_owner', 'wilayat', 'area', 'area_size', 'usage', 'status', 'tenant_name',
    'lease_end', 'paper_file_no', 'notes', 'extracted_text', 'plot_number', 'block'];

  const LABELS = {
    deed_number: 'رقم الملكية', sketch_number: 'رقم الكروكي', waqf_name: 'اسم الوقف',
    waqf_type: 'نوع الوقف', beneficiary: 'الموقوف عليه', registered_owner: 'المالك المسجل',
    wilayat: 'الولاية', area: 'المنطقة', area_size: 'المساحة', usage: 'الاستعمال',
    status: 'الحالة', tenant_name: 'المستأجر', lease_end: 'انتهاء العقد',
    paper_file_no: 'رقم الملف الورقي', notes: 'ملاحظات',
    plot_number: 'رقم القطعة', block: 'المربع'
  };
  const ROLE_NAMES = { admin: 'مدير', editor: 'مدخل بيانات', viewer: 'مطّلع' };

  let token = store.get('wq_token');
  let me = null;
  let currentImage = '';      // صورة جديدة مختارة (data URL)
  let editingHasImage = false;
  let removeImage = false;
  let searchPage = 1;
  let searchTimer = null;
  let searchSeq = 0;
  let statusTimer = null;
  let busyCount = 0;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function busy(on) {
    busyCount += on ? 1 : -1;
    if (busyCount < 0) busyCount = 0;
    $('loading').classList.toggle('hidden', busyCount === 0);
  }

  // استدعاء دوال الخادم (Apps Script) عبر fetch
  // نستخدم text/plain حتى لا يرسل المتصفح طلب CORS تمهيدياً لا يدعمه Apps Script
  async function call(action, ...args) {
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(API_URL)) {
      throw new Error('لم يُضبط رابط الخادم: ضع رابط نشر Apps Script (ينتهي بـ /exec) في أعلى ملف app.js.');
    }
    let res;
    try {
      res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: action, args: args }),
        redirect: 'follow'
      });
    } catch (e) {
      throw new Error('تعذر الاتصال بالخادم. تحقق من الإنترنت، ومن أن النشر مضبوط على Anyone.');
    }
    let data;
    try {
      data = await res.json();
    } catch (e) {
      throw new Error('رد غير متوقع من الخادم. تأكد من رابط API_URL ومن نشر نسخة جديدة (New version).');
    }
    if (!data.ok) {
      if (/انتهت الجلسة/.test(data.error || '')) forceLogout(data.error);
      throw new Error(data.error || 'حدث خطأ غير معروف.');
    }
    return data.result;
  }

  async function withBusy(promise) {
    busy(true);
    try { return await promise; } finally { busy(false); }
  }

  function showStatus(msg, type = 'success') {
    const b = $('status-banner');
    b.textContent = msg;
    b.className = 'status-banner ' + type;
    clearTimeout(statusTimer);
    if (type === 'success') statusTimer = setTimeout(hideStatus, 6000);
    b.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function hideStatus() { $('status-banner').className = 'status-banner hidden'; }

  function titleOf(r) {
    return r.title || r.waqf_name || r.registered_owner || ('كروكي ' + (r.sketch_number || ''));
  }

  function hasRole(...roles) { return me && roles.indexOf(me.role) !== -1; }

  function statusClass(s) {
    if (s === 'مستأجر') return 'st-مستأجر';
    if (s === 'شاغر') return 'st-شاغر';
    if (s === 'قيد النزاع') return 'st-قيد';
    return '';
  }

  /* ======================== الدخول والخروج ======================== */
  function showLogin(msg) {
    $('app-view').classList.add('hidden');
    $('login-view').classList.remove('hidden');
    $('login-error').textContent = msg || '';
    $('login-user').focus();
  }

  function forceLogout(msg) {
    token = null; me = null;
    store.del('wq_token');
    closeModal();
    showLogin(msg);
  }

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-error').textContent = '';
    $('login-btn').disabled = true;
    try {
      const res = await withBusy(call('login', $('login-user').value, $('login-pass').value));
      token = res.token;
      store.set('wq_token', token);
      $('login-pass').value = '';
      startApp(res.user);
    } catch (err) {
      $('login-error').textContent = err.message;
    } finally {
      $('login-btn').disabled = false;
    }
  });

  $('logout-btn').addEventListener('click', async () => {
    try { await call('logout', token); } catch (e) {}
    forceLogout('');
  });

  function startApp(user) {
    me = user;
    $('login-view').classList.add('hidden');
    $('app-view').classList.remove('hidden');
    $('user-label').textContent = user.display_name + ' — ' + (ROLE_NAMES[user.role] || user.role);
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const roles = b.dataset.roles;
      b.classList.toggle('hidden', !!roles && roles.split(',').indexOf(user.role) === -1);
    });
    loadOptions();
    showTab('dash');
  }

  /* ======================== التبويبات ======================== */
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.tab === 'form') resetForm();
      showTab(btn.dataset.tab);
    });
  });

  function showTab(name) {
    hideStatus();
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
    if (name === 'dash') loadStats();
    if (name === 'search') doSearch(searchPage);
    if (name === 'users') loadUsers();
    if (name === 'log') loadLog(1);
  }

  /* ======================== الخيارات ======================== */
  async function loadOptions() {
    try {
      const o = await call('getOptions', token);
      fillSelect('filter-wilayat', o.wilayats, 'الكل');
      fillSelect('filter-type', o.waqf_types, 'الكل');
      fillSelect('filter-status', o.statuses, 'الكل');
      fillSelect('f-waqf_type', o.waqf_types, '— اختر —');
      fillSelect('f-status', o.statuses, '— اختر —');
      $('wilayat-list').innerHTML = o.wilayats.map((w) => '<option value="' + esc(w) + '">').join('');
    } catch (e) { /* غير حرج */ }
  }

  function fillSelect(id, values, emptyLabel) {
    const el = $(id);
    const cur = el.value;
    el.innerHTML = '<option value="">' + esc(emptyLabel) + '</option>' +
      values.map((v) => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
    el.value = cur;
  }

  /* ======================== الرئيسية ======================== */
  async function loadStats() {
    try {
      const s = await withBusy(call('getStats', token));
      $('stats-cards').innerHTML = [
        ['إجمالي الوثائق', s.total],
        ['مستأجرة', s.leased],
        ['شاغرة', s.vacant],
        ['وثائق بصور ممسوحة', s.with_image]
      ].map(([l, n]) => '<div class="stat-card"><div class="num">' + Number(n).toLocaleString('ar-OM') +
        '</div><div class="lbl">' + esc(l) + '</div></div>').join('');
      renderBars('chart-status', s.by_status, 'status');
      renderBars('chart-type', s.by_type, 'waqf_type');
      renderBars('chart-wilayat', s.by_wilayat, 'wilayat');
      $('recent-list').innerHTML = s.recent.length
        ? s.recent.map(cardHtml).join('')
        : '<p class="empty">لا توجد وثائق بعد.</p>';
    } catch (e) { showStatus(e.message, 'error'); }
  }

  function renderBars(id, rows, filterKey) {
    const el = $(id);
    if (!rows.length) { el.innerHTML = '<p class="empty">لا توجد بيانات.</p>'; return; }
    const max = Math.max.apply(null, rows.map((r) => r.count));
    el.innerHTML = rows.map((r) =>
      '<div class="bar-row" role="button" tabindex="0" data-key="' + esc(filterKey) + '" data-val="' + esc(r.label) + '" style="cursor:pointer" title="عرض الوثائق">' +
      '<span class="bar-label">' + esc(r.label) + '</span>' +
      '<span class="bar-track"><span class="bar-fill" style="display:block;width:' + Math.round(r.count / max * 100) + '%"></span></span>' +
      '<span class="bar-count">' + r.count + '</span></div>'
    ).join('');
  }

  // الضغط على عمود في الإحصائيات يفتح البحث مفلتراً
  document.addEventListener('click', (e) => {
    const row = e.target.closest('.bar-row');
    if (!row || row.dataset.val === 'غير محدد') return;
    const map = { status: 'filter-status', waqf_type: 'filter-type', wilayat: 'filter-wilayat' };
    $('search-input').value = '';
    ['filter-status', 'filter-type', 'filter-wilayat'].forEach((id) => { $(id).value = ''; });
    $(map[row.dataset.key]).value = row.dataset.val;
    searchPage = 1;
    showTab('search');
  });

  /* ======================== البحث ======================== */
  function cardHtml(r) {
    return '<button type="button" class="record-card" data-id="' + esc(r.id) + '">' +
      '<h3>' + esc(titleOf(r)) + '</h3>' +
      '<div class="record-row"><strong>رقم الكروكي:</strong> <span dir="ltr">' + esc(r.sketch_number) + '</span></div>' +
      (r.deed_number ? '<div class="record-row"><strong>رقم الملكية:</strong> ' + esc(r.deed_number) + '</div>' : '') +
      (r.waqf_name && r.registered_owner ? '<div class="record-row"><strong>المالك:</strong> ' + esc(r.registered_owner) + '</div>' : '') +
      (r.wilayat || r.area ? '<div class="record-row"><strong>الموقع:</strong> ' + esc([r.wilayat, r.area].filter(Boolean).join(' - ')) + '</div>' : '') +
      (r.tenant_name ? '<div class="record-row"><strong>المستأجر:</strong> ' + esc(r.tenant_name) + '</div>' : '') +
      '<div class="badges">' +
      (r.status ? '<span class="badge ' + statusClass(r.status) + '">' + esc(r.status) + '</span>' : '') +
      (r.waqf_type ? '<span class="badge">' + esc(r.waqf_type) + '</span>' : '') +
      (r.has_image ? '<span class="badge">📎 صورة</span>' : '') +
      '</div></button>';
  }

  document.addEventListener('click', (e) => {
    const card = e.target.closest('.record-card');
    if (card) openRecord(card.dataset.id);
  });

  async function doSearch(page) {
    searchPage = page || 1;
    const seq = ++searchSeq;
    $('results-count').textContent = 'جاري البحث...';
    try {
      const res = await call('searchRecords', token, {
        q: $('search-input').value,
        scope: $('search-scope').value,
        wilayat: $('filter-wilayat').value,
        waqf_type: $('filter-type').value,
        status: $('filter-status').value,
        page: searchPage
      });
      if (seq !== searchSeq) return; // تجاهل نتائج بحث قديم
      searchPage = res.page;
      $('results-count').textContent = 'عدد الوثائق المطابقة: ' + res.total.toLocaleString('ar-OM');
      $('results-list').innerHTML = res.items.length
        ? res.items.map(cardHtml).join('')
        : '<div class="card"><p class="empty">لا توجد نتائج مطابقة.</p></div>';
      renderPagination('pagination', res.page, res.pages, doSearch);
    } catch (e) {
      if (seq === searchSeq) { $('results-count').textContent = ''; showStatus(e.message, 'error'); }
    }
  }

  function renderPagination(id, page, pages, fn) {
    const el = $(id);
    if (pages <= 1) { el.innerHTML = ''; return; }
    el.innerHTML =
      '<button class="btn btn-secondary btn-sm" type="button" data-p="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>السابق</button>' +
      '<span>صفحة ' + page + ' من ' + pages + '</span>' +
      '<button class="btn btn-secondary btn-sm" type="button" data-p="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>التالي</button>';
    el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      fn(Number(b.dataset.p));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
  }

  $('search-input').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => doSearch(1), 350);
  });
  ['search-scope', 'filter-wilayat', 'filter-type', 'filter-status'].forEach((id) =>
    $(id).addEventListener('change', () => doSearch(1)));
  $('clear-search-btn').addEventListener('click', () => {
    $('search-input').value = '';
    ['filter-wilayat', 'filter-type', 'filter-status'].forEach((id) => { $(id).value = ''; });
    $('search-scope').value = 'all';
    doSearch(1);
  });

  /* ======================== عرض الوثيقة ======================== */
  async function openRecord(id) {
    try {
      const r = await withBusy(call('getRecord', token, id));
      const items = Object.keys(LABELS).filter((k) => k !== 'notes' && r[k]).map((k) =>
        '<div class="detail-item"><div class="k">' + esc(LABELS[k]) + '</div><div class="v">' + esc(r[k]) + '</div></div>'
      ).join('');
      const actions = [];
      if (hasRole('admin', 'editor')) actions.push('<button class="btn btn-primary" type="button" id="edit-rec-btn">تعديل</button>');
      if (hasRole('admin')) actions.push('<button class="btn btn-danger" type="button" id="del-rec-btn">حذف</button>');

      openModal(
        '<h2 style="margin:0 0 4px;color:var(--primary)">' + esc(titleOf(r)) + '</h2>' +
        '<div class="badges">' + (r.status ? '<span class="badge ' + statusClass(r.status) + '">' + esc(r.status) + '</span>' : '') +
        (r.waqf_type ? '<span class="badge">' + esc(r.waqf_type) + '</span>' : '') + '</div>' +
        '<div class="detail-grid">' + items + '</div>' +
        (r.notes ? '<div class="field-group"><label>ملاحظات</label><div class="detail-text">' + esc(r.notes) + '</div></div>' : '') +
        (r.has_image ? '<div class="preview-box" id="rec-image-box"><p class="hint">جاري تحميل الصورة...</p></div>' : '') +
        (r.extracted_text ? '<details style="margin-top:12px"><summary>النص المستخرج</summary><div class="detail-text">' + esc(r.extracted_text) + '</div></details>' : '') +
        '<div class="meta-line">أُضيفت بواسطة ' + esc(r.created_by) + ' في ' + esc(r.created_at) +
        (r.updated_at && r.updated_at !== r.created_at ? ' — آخر تعديل بواسطة ' + esc(r.updated_by) + ' في ' + esc(r.updated_at) : '') + '</div>' +
        (actions.length ? '<div class="form-actions" style="margin-top:16px">' + actions.join('') + '</div>' : '')
      );

      if ($('edit-rec-btn')) $('edit-rec-btn').addEventListener('click', () => { closeModal(); startEdit(r); });
      if ($('del-rec-btn')) $('del-rec-btn').addEventListener('click', () => confirmDelete(r));

      if (r.has_image) {
        call('getImage', token, id).then((src) => {
          const box = $('rec-image-box');
          if (!box) return;
          if (!src) { box.innerHTML = '<p class="hint">تعذر تحميل الصورة.</p>'; return; }
          box.innerHTML = '<img alt="صورة الوثيقة">';
          box.querySelector('img').src = src;
        }).catch(() => {});
      }
    } catch (e) { showStatus(e.message, 'error'); }
  }

  function confirmDelete(r) {
    openModal(
      '<h2>تأكيد الحذف</h2><p>هل تريد حذف وثيقة <strong>' + esc(titleOf(r)) + '</strong> (كروكي رقم <span dir="ltr">' + esc(r.sketch_number) + '</span>) نهائياً؟</p>' +
      '<p class="hint">تُنقل الصورة إلى سلة المهملات في Drive، ويبقى أثر العملية في سجل العمليات.</p>' +
      '<div class="form-actions"><button class="btn btn-danger" type="button" id="confirm-del">نعم، احذف</button>' +
      '<button class="btn btn-secondary" type="button" id="cancel-del">إلغاء</button></div>'
    );
    $('cancel-del').addEventListener('click', closeModal);
    $('confirm-del').addEventListener('click', async () => {
      try {
        await withBusy(call('deleteRecord', token, r.id));
        closeModal();
        showStatus('تم حذف الوثيقة.');
        showTab('search');
      } catch (e) { closeModal(); showStatus(e.message, 'error'); }
    });
  }

  /* ======================== النموذج ======================== */
  function resetForm() {
    $('record-form').reset();
    $('f-id').value = '';
    $('form-title').textContent = '2. بيانات الوثيقة';
    $('save-btn').textContent = 'حفظ الوثيقة';
    $('scan-file-input').value = '';
    currentImage = '';
    editingHasImage = false;
    removeImage = false;
    $('preview-box').classList.add('hidden');
    $('scan-preview').removeAttribute('src');
    $('ocr-progress').textContent = '';
    $('run-ocr-btn').disabled = true;
    $('remove-image-btn').classList.add('hidden');
  }

  function startEdit(r) {
    resetForm();
    $('f-id').value = r.id;
    FORM_FIELDS.forEach((f) => { if ($('f-' + f)) $('f-' + f).value = r[f] || ''; });
    $('form-title').textContent = 'تعديل وثيقة: ' + titleOf(r);
    $('save-btn').textContent = 'حفظ التعديلات';
    editingHasImage = r.has_image;
    if (r.has_image) {
      $('ocr-progress').textContent = 'للوثيقة صورة محفوظة. اختر صورة جديدة لاستبدالها.';
      $('remove-image-btn').classList.remove('hidden');
    }
    showTab('form');
  }

  $('reset-form-btn').addEventListener('click', resetForm);

  $('remove-image-btn').addEventListener('click', () => {
    currentImage = '';
    removeImage = editingHasImage;
    $('scan-file-input').value = '';
    $('preview-box').classList.add('hidden');
    $('run-ocr-btn').disabled = true;
    $('remove-image-btn').classList.add('hidden');
    $('ocr-progress').textContent = removeImage ? 'ستُحذف الصورة المحفوظة عند الحفظ.' : '';
  });

  // تصغير الصورة قبل الرفع (أسرع وأقل حجماً، مع دقة كافية للقراءة)
  function resizeImage(file, max) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error('تعذر قراءة الملف.'));
      fr.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
        img.onload = () => {
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.85));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }

  // نفس المعالجة للكاميرا ومعرض الصور؛ الصورة تُحوَّل دائماً إلى JPG
  async function handleImageInput(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.type && !/^image\//.test(file.type)) {
      $('ocr-progress').textContent = 'الملف المختار ليس صورة.';
      e.target.value = '';
      return;
    }
    try {
      $('ocr-progress').textContent = 'جاري تجهيز الصورة...';
      currentImage = await resizeImage(file, 2200);
      removeImage = false;
      $('scan-preview').src = currentImage;
      $('preview-box').classList.remove('hidden');
      $('run-ocr-btn').disabled = false;
      $('remove-image-btn').classList.remove('hidden');
      $('ocr-progress').textContent = 'الصورة جاهزة. اضغط "قراءة تلقائية" لتعبئة الحقول.';
    } catch (err) {
      $('ocr-progress').textContent = err.message + ' جرّب صورة بصيغة JPG أو PNG.';
    } finally {
      e.target.value = ''; // يسمح باختيار نفس الصورة مرة أخرى
    }
  }
  $('scan-file-input').addEventListener('change', handleImageInput);
  $('camera-file-input').addEventListener('change', handleImageInput);

  $('run-ocr-btn').addEventListener('click', async () => {
    if (!currentImage) return;
    $('run-ocr-btn').disabled = true;
    $('ocr-progress').textContent = 'جاري قراءة الوثيقة... قد يستغرق ذلك حتى 30 ثانية.';
    try {
      const res = await withBusy(call('runOcr', token, currentImage));
      const filled = [];
      Object.keys(res.fields || {}).forEach((k) => {
        const el = $('f-' + k);
        if (el && !el.value.trim()) { el.value = res.fields[k]; filled.push(LABELS[k] || k); }
      });
      if (res.text) $('f-extracted_text').value = res.text;
      $('ocr-progress').textContent = filled.length
        ? 'تمت القراءة وعُبّئت الحقول: ' + filled.join('، ') + '. راجعها قبل الحفظ.'
        : (res.text ? 'تمت قراءة النص لكن لم يُتعرف على حقول محددة. انسخ البيانات من النص المستخرج.' : 'لم يُعثر على نص واضح في الصورة.');
    } catch (err) {
      $('ocr-progress').textContent = 'تعذرت القراءة التلقائية: ' + err.message;
    } finally {
      $('run-ocr-btn').disabled = false;
    }
  });

  $('record-form').addEventListener('submit', (e) => {
    e.preventDefault();
    submitRecord(false);
  });

  async function submitRecord(force) {
    const rec = { id: $('f-id').value, remove_image: removeImage };
    FORM_FIELDS.forEach((f) => { rec[f] = $('f-' + f).value; });
    const missing = ['sketch_number'].filter((f) => !rec[f].trim());
    if (missing.length) {
      showStatus('الحقول الإلزامية ناقصة: ' + missing.map((f) => LABELS[f]).join('، '), 'error');
      $('f-' + missing[0]).focus();
      return;
    }
    $('save-btn').disabled = true;
    try {
      const res = await withBusy(call('saveRecord', token, rec, currentImage || null, force));
      if (res.duplicate) {
        openModal(
          '<h2>' + esc(res.by) + ' مكرر</h2><p>يوجد سجل آخر بنفس ' + esc(res.by) + ': <strong>' + esc(titleOf(res.existing)) +
          '</strong> (كروكي <span dir="ltr">' + esc(res.existing.sketch_number) + '</span>' +
          (res.existing.deed_number ? '، ملكية ' + esc(res.existing.deed_number) : '') + ')</p>' +
          '<div class="form-actions"><button class="btn btn-secondary" type="button" id="dup-view">عرض السجل الموجود</button>' +
          '<button class="btn btn-primary" type="button" id="dup-force">حفظ رغم التكرار</button>' +
          '<button class="btn btn-secondary" type="button" id="dup-cancel">إلغاء</button></div>'
        );
        $('dup-cancel').addEventListener('click', closeModal);
        $('dup-view').addEventListener('click', () => { closeModal(); openRecord(res.existing.id); });
        $('dup-force').addEventListener('click', () => { closeModal(); submitRecord(true); });
        return;
      }
      const wasEdit = !!rec.id;
      resetForm();
      loadOptions();
      showStatus(wasEdit ? 'تم حفظ التعديلات.' : 'تم حفظ الوثيقة وأصبحت متاحة للبحث.');
    } catch (err) {
      showStatus(err.message, 'error');
    } finally {
      $('save-btn').disabled = false;
    }
  }

  /* ======================== المستخدمون ======================== */
  async function loadUsers() {
    try {
      const users = await withBusy(call('listUsers', token));
      $('users-table').innerHTML =
        '<thead><tr><th>اسم المستخدم</th><th>الاسم</th><th>الصلاحية</th><th>الحالة</th><th>أُنشئ في</th><th></th></tr></thead><tbody>' +
        users.map((u) =>
          '<tr><td dir="ltr" class="nowrap">' + esc(u.username) + '</td><td>' + esc(u.display_name) + '</td>' +
          '<td>' + esc(ROLE_NAMES[u.role] || u.role) + '</td><td>' + (u.active ? 'فعّال' : 'معطّل') + '</td>' +
          '<td class="nowrap">' + esc(u.created_at) + '</td>' +
          '<td class="nowrap"><button class="btn btn-secondary btn-sm" type="button" data-edit="' + esc(u.username) + '">تعديل</button> ' +
          '<button class="btn btn-secondary btn-sm" type="button" data-reset="' + esc(u.username) + '">كلمة مرور جديدة</button></td></tr>'
        ).join('') + '</tbody>';

      $('users-table').querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
        const u = users.find((x) => x.username === b.dataset.edit);
        $('u-username').value = u.username;
        $('u-username').readOnly = true;
        $('u-display').value = u.display_name;
        $('u-role').value = u.role;
        $('u-active').value = u.active ? '1' : '0';
        $('user-form-title').textContent = 'تعديل المستخدم: ' + u.username;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }));
      $('users-table').querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
        try {
          const res = await withBusy(call('resetUserPassword', token, b.dataset.reset));
          showPassword('كلمة المرور الجديدة للمستخدم ' + b.dataset.reset, res.password);
        } catch (e) { showStatus(e.message, 'error'); }
      }));
    } catch (e) { showStatus(e.message, 'error'); }
  }

  function resetUserForm() {
    $('user-form').reset();
    $('u-username').readOnly = false;
    $('user-form-title').textContent = 'إضافة مستخدم';
  }
  $('user-form-reset').addEventListener('click', resetUserForm);

  $('user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await withBusy(call('saveUser', token, {
        username: $('u-username').value,
        display_name: $('u-display').value,
        role: $('u-role').value,
        active: $('u-active').value === '1'
      }));
      const uname = $('u-username').value.trim().toLowerCase();
      resetUserForm();
      loadUsers();
      if (res.created) showPassword('تم إنشاء المستخدم ' + uname + '. كلمة المرور المؤقتة:', res.password);
      else showStatus('تم حفظ بيانات المستخدم.');
    } catch (err) { showStatus(err.message, 'error'); }
  });

  function showPassword(title, pwd) {
    openModal('<h2>' + esc(title) + '</h2><div class="password-box">' + esc(pwd) + '</div>' +
      '<p class="hint" style="margin-top:12px">انسخها الآن وسلّمها للمستخدم؛ لن تظهر مرة أخرى. يُفضّل أن يغيّرها بعد أول دخول.</p>' +
      '<button class="btn btn-primary" type="button" id="pwd-ok">تم</button>');
    $('pwd-ok').addEventListener('click', closeModal);
  }

  /* ======================== تغيير كلمة المرور ======================== */
  $('change-pass-btn').addEventListener('click', () => {
    openModal(
      '<h2>تغيير كلمة المرور</h2><form id="cp-form">' +
      '<div class="field-group"><label for="cp-old">كلمة المرور الحالية</label><input id="cp-old" type="password" dir="ltr" required autocomplete="current-password"></div>' +
      '<div class="field-group"><label for="cp-new">كلمة المرور الجديدة (8 أحرف على الأقل)</label><input id="cp-new" type="password" dir="ltr" required minlength="8" autocomplete="new-password"></div>' +
      '<div class="field-group"><label for="cp-new2">تأكيد كلمة المرور الجديدة</label><input id="cp-new2" type="password" dir="ltr" required autocomplete="new-password"></div>' +
      '<div class="error-text" id="cp-err"></div>' +
      '<button class="btn btn-primary" type="submit">حفظ</button></form>'
    );
    $('cp-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if ($('cp-new').value !== $('cp-new2').value) { $('cp-err').textContent = 'كلمتا المرور غير متطابقتين.'; return; }
      try {
        await withBusy(call('changePassword', token, $('cp-old').value, $('cp-new').value));
        closeModal();
        showStatus('تم تغيير كلمة المرور.');
      } catch (err) { $('cp-err').textContent = err.message; }
    });
  });

  /* ======================== سجل العمليات ======================== */
  async function loadLog(page) {
    try {
      const res = await withBusy(call('getAuditLog', token, page));
      $('log-table').innerHTML =
        '<thead><tr><th>الوقت</th><th>المستخدم</th><th>العملية</th><th>التفاصيل</th></tr></thead><tbody>' +
        (res.items.length ? res.items.map((r) =>
          '<tr><td class="nowrap" dir="ltr">' + esc(r.timestamp) + '</td><td dir="ltr">' + esc(r.username) + '</td>' +
          '<td class="nowrap">' + esc(r.action) + '</td><td>' + esc(r.details) + '</td></tr>'
        ).join('') : '<tr><td colspan="4" class="empty">لا توجد عمليات.</td></tr>') + '</tbody>';
      renderPagination('log-pagination', res.page, res.pages, loadLog);
    } catch (e) { showStatus(e.message, 'error'); }
  }

  /* ======================== النافذة المنبثقة ======================== */
  function openModal(html) {
    $('modal-body').innerHTML = html;
    $('modal').classList.remove('hidden');
  }
  function closeModal() {
    $('modal').classList.add('hidden');
    $('modal-body').innerHTML = '';
  }
  document.querySelector('.modal-close').addEventListener('click', closeModal);
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  /* ======================== البدء ======================== */
  if (token) {
    busy(true);
    call('me', token)
      .then(startApp)
      .catch(() => forceLogout(''))
      .finally(() => busy(false));
  } else {
    showLogin('');
  }
})();
