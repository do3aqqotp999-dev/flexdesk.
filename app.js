'use strict';

const STORAGE_KEY = 'flexdesk_data_v1';
const LEGACY_OWNER_KEY = 'flexdesk_legacy_owner_uid_v1';
let cloudUnsubscribe = null;
let cloudWriteChain = Promise.resolve();
let isApplyingCloudData = false;
const SALE_PRICES = Object.freeze({ 15: 240, 20: 270, 30: 340, 35: 380, 40: 420, 50: 500, 60: 565 });
let data = { families: [] };
let toastTimer = null;
let editingFamilyId = null;
let currentUser = null;

function uid() { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; }
function num(value) { const result = Number(value); return Number.isFinite(result) ? result : 0; }
function money(value) { return `${num(value).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ج`; }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char])); }
function wholesale(gigs) { return num(gigs) * 8.5; }
function salePrice(member) {
  const gigs = num(member.gigs);
  return Object.prototype.hasOwnProperty.call(SALE_PRICES, gigs) ? SALE_PRICES[gigs] : (member.saleOverride === '' || member.saleOverride == null ? null : num(member.saleOverride));
}
function discountValue(member) { return member.discountEnabled ? num(member.discount) : 0; }
function profit(member) {
  const sale = salePrice(member);
  return sale == null ? null : sale - discountValue(member) - wholesale(member.gigs);
}
function normalizeMember(member) {
  return {
    id: member.id || uid(), number: String(member.number || ''), gigs: String(member.gigs ?? ''),
    saleOverride: member.saleOverride ?? (Object.prototype.hasOwnProperty.call(SALE_PRICES, num(member.gigs)) ? '' : (member.sale ?? '')),
    discountEnabled: Boolean(member.discountEnabled), discount: String(member.discount ?? '0'),
    invoicePaid: Boolean(member.invoicePaid), cycleDay: String(member.cycleDay || '1')
  };
}
function normalizeData(raw) {
  if (raw && Array.isArray(raw.families)) {
    return { families: raw.families.map(f => ({ id:f.id || uid(), name:f.name || '', personalNumber:f.personalNumber || '', personalCycleDay:['1','16'].includes(String(f.personalCycleDay || '')) ? String(f.personalCycleDay) : '', members:Array.isArray(f.members) ? f.members.map(normalizeMember) : [] })) };
  }
  // Migration from older versions: preserve each old family and all customer numbers.
  if (raw && Array.isArray(raw.lines)) {
    const families = raw.lines.flatMap(line => Array.isArray(line.families) ? line.families.map(f => ({
      id:f.id || uid(), name:f.name || line.name || '', personalNumber:f.personalNumber || '',
      personalCycleDay:['1','16'].includes(String(f.personalCycleDay || '')) ? String(f.personalCycleDay) : '', legacyLineName: line.name || '', legacyLineNumber: line.number || '',
      members:Array.isArray(f.members) ? f.members.map(normalizeMember) : []
    })) : []);
    return { families };
  }
  return { families: [] };
}
function userStorageKey(userId) { return `${STORAGE_KEY}_user_${userId}`; }
function readStoredData(key) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? normalizeData(JSON.parse(stored)) : null;
  } catch (error) {
    console.error(`Could not read FlexDesk data from ${key}`, error);
    return null;
  }
}
function hasFamilyData(value) {
  return Boolean(value && Array.isArray(value.families) && value.families.length);
}
function updateSyncStatus(message, state='idle') {
  const element = document.getElementById('syncStatus');
  if (!element) return;
  element.textContent = message;
  element.dataset.state = state;
}
async function initializeAccountData(user) {
  if (!user?.uid) throw new Error('مفيش حساب نشط لتحميل البيانات.');
  const uid = user.uid;
  const accountKey = userStorageKey(uid);
  const accountCache = readStoredData(accountKey);
  updateSyncStatus('جارٍ تحميل بيانات حسابك من السحابة…', 'loading');

  // Do not read the old shared localStorage key until the cloud confirms that
  // this account has no data and the account owner explicitly approves migration.
  const cloudRecord = await window.flexCloudStore.read(uid);
  if (cloudRecord.exists && cloudRecord.data) {
    data = normalizeData(cloudRecord.data);
    localStorage.setItem(accountKey, JSON.stringify(data));
    updateSyncStatus('بيانات حسابك متزامنة مع السحابة.', 'synced');
  } else if (accountCache && hasFamilyData(accountCache)) {
    data = accountCache;
    await window.flexCloudStore.write(uid, data);
    updateSyncStatus('تم رفع بيانات هذا الحساب المحفوظة على الجهاز.', 'synced');
  } else {
    const legacyOwner = localStorage.getItem(LEGACY_OWNER_KEY);
    const legacyData = legacyOwner && legacyOwner !== uid ? null : readStoredData(STORAGE_KEY);
    if (hasFamilyData(legacyData)) {
      const approved = window.confirm(
        `وجدنا ${legacyData.families.length} عيلة محفوظة من النسخة القديمة على هذا الجهاز.\n\nهل تريد نقلها إلى الحساب التالي؟\n${user.email || 'حسابك الحالي'}\n\nوافق فقط لو ده حسابك الأساسي القديم. البيانات القديمة ستظل محفوظة كنسخة احتياطية.`
      );
      data = approved ? legacyData : { families: [] };
      await window.flexCloudStore.write(uid, data);
      if (approved) {
        localStorage.setItem(`${STORAGE_KEY}_legacy_backup_${uid}`, JSON.stringify(legacyData));
        localStorage.setItem(LEGACY_OWNER_KEY, uid);
        localStorage.removeItem(STORAGE_KEY);
      }
      localStorage.setItem(accountKey, JSON.stringify(data));
      updateSyncStatus(approved ? 'تم نقل بياناتك القديمة إلى حسابك.' : 'تم إنشاء حسابك ببيانات جديدة وفارغة.', 'synced');
      if (approved) toast('تم نقل بياناتك القديمة إلى حسابك بنجاح');
    } else {
      data = accountCache || { families: [] };
      await window.flexCloudStore.write(uid, data);
      localStorage.setItem(accountKey, JSON.stringify(data));
      updateSyncStatus('الحساب جاهز والمزامنة السحابية مفعّلة.', 'synced');
    }
  }

  if (cloudUnsubscribe) cloudUnsubscribe();
  cloudUnsubscribe = window.flexCloudStore.watch(uid, remoteData => {
    if (!currentUser || currentUser.uid !== uid || isApplyingCloudData) return;
    const next = normalizeData(remoteData);
    const nextJson = JSON.stringify(next);
    if (nextJson !== JSON.stringify(data)) {
      isApplyingCloudData = true;
      data = next;
      try { localStorage.setItem(accountKey, nextJson); } catch (error) { console.warn('Account cache could not be refreshed', error); }
      render();
      isApplyingCloudData = false;
      updateSyncStatus('وصل تحديث جديد من جهاز آخر.', 'synced');
    }
  }, error => {
    console.error('Firestore live sync error', error);
    updateSyncStatus('المزامنة متوقفة مؤقتًا. راجع اتصال الإنترنت وقواعد Firestore.', 'error');
  });
}
async function save() {
  if (!currentUser?.uid) {
    toast('سجّل الدخول أولًا لحفظ بيانات حسابك.');
    return;
  }
  const uid = currentUser.uid;
  const payload = JSON.stringify(data);
  try {
    localStorage.setItem(userStorageKey(uid), payload);
  } catch (error) {
    toast('مساحة الحفظ المحلية ممتلئة. صدّر نسخة احتياطية أولًا.');
    console.error(error);
    return;
  }
  render();
  if (!window.flexCloudStore) {
    updateSyncStatus('تم الحفظ على هذا الجهاز فقط؛ خدمة السحابة غير جاهزة.', 'error');
    toast('البيانات محفوظة على الجهاز، لكن المزامنة السحابية غير جاهزة.');
    return;
  }
  // Serialize writes to avoid older requests finishing after newer ones.
  cloudWriteChain = cloudWriteChain.catch(() => {}).then(() => window.flexCloudStore.write(uid, JSON.parse(payload)));
  try {
    await cloudWriteChain;
    if (currentUser?.uid === uid) updateSyncStatus('تم الحفظ والمزامنة مع حسابك.', 'synced');
  } catch (error) {
    console.error('Cloud save failed', error);
    if (currentUser?.uid === uid) updateSyncStatus('اتحفظت نسخة على الجهاز، لكن المزامنة فشلت. اتصل بالإنترنت وراجع Firestore.', 'error');
    toast('تم الحفظ على الجهاز، لكن لم نتمكن من المزامنة السحابية.');
  }
}
function allMembers() { return data.families.flatMap(f => f.members.map(m => ({ ...m, familyName:f.name, familyId:f.id }))); }
function showWelcomeScreen() {
  document.getElementById('appRoot').classList.add('hidden');
  document.getElementById('authScreen').classList.add('hidden');
  document.getElementById('splashScreen').classList.remove('hidden');
}
function showAuthScreen() {
  document.getElementById('splashScreen').classList.add('hidden');
  document.getElementById('authScreen').classList.remove('hidden');
}
async function setAuthUser(user, showLogin = false) {
  if (cloudUnsubscribe) { cloudUnsubscribe(); cloudUnsubscribe = null; }
  currentUser = user || null;
  window.flexDeskSessionActive = Boolean(currentUser);
  if (currentUser) {
    document.getElementById('splashScreen').classList.add('hidden');
    document.getElementById('authScreen').classList.add('hidden');
    document.getElementById('appRoot').classList.add('hidden');
    document.getElementById('userEmail').textContent = currentUser.email || '';
    document.getElementById('settingsUser').textContent = currentUser.email || '';
    data = { families: [] };
    try {
      if (!window.flexCloudStore) throw new Error('Firestore SDK is not initialized');
      await initializeAccountData(currentUser);
      if (!currentUser || currentUser.uid !== user.uid) return;
      document.getElementById('appRoot').classList.remove('hidden');
      render();
    } catch (error) {
      console.error('Could not initialize account data', error);
      const cached = readStoredData(userStorageKey(user.uid));
      data = cached || { families: [] };
      updateSyncStatus('تعذر الاتصال بقاعدة بيانات الحساب. البيانات المعروضة محلية فقط حتى تكتمل إعدادات Firestore.', 'error');
      document.getElementById('appRoot').classList.remove('hidden');
      render();
      toast('تعذر تحميل بيانات السحابة. راجع إعداد Firestore وقواعد الحماية.');
    }
  } else {
    data = { families: [] };
    updateSyncStatus('سجّل الدخول لمزامنة بيانات حسابك.', 'idle');
    document.getElementById('appRoot').classList.add('hidden');
    if (showLogin) {
      document.getElementById('splashScreen').classList.add('hidden');
      document.getElementById('authScreen').classList.remove('hidden');
    }
  }
}
function navigate(page) {
  document.querySelectorAll('.page').forEach(node => node.classList.add('hidden'));
  const target = document.getElementById(`page-${page}`);
  if (target) target.classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(node => node.classList.toggle('active', node.dataset.page === page));
  window.scrollTo({ top:0, behavior:'smooth' });
  render();
}
function emptyState(title, description, actionLabel='إضافة عيلة') {
  return `<div class="empty-state"><svg><use href="#i-empty"/></svg><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description)}</p><button class="btn btn-primary" style="margin-top:14px" onclick="openFamilyWizard()"><svg><use href="#i-plus"/></svg>${escapeHtml(actionLabel)}</button></div>`;
}
function render() {
  const members = allMembers();
  const unknownPriceCount = members.filter(member => salePrice(member) == null).length;
  const totalProfit = members.reduce((sum, member) => sum + (profit(member) ?? 0), 0);
  const unpaid = members.filter(member => !member.invoicePaid).length;
  const discounts = members.reduce((sum, member) => sum + discountValue(member), 0);
  const netSales = members.reduce((sum, member) => sum + (salePrice(member) ?? 0) - discountValue(member), 0);
  const totalWholesale = members.reduce((sum, member) => sum + wholesale(member.gigs), 0);
  document.getElementById('stat-members').textContent = members.length;
  document.getElementById('stat-families').textContent = data.families.length;
  document.getElementById('stat-profit').textContent = money(totalProfit);
  document.getElementById('stat-unpaid').textContent = unpaid;
  document.getElementById('fin-sales').textContent = money(netSales);
  document.getElementById('fin-wholesale').textContent = money(totalWholesale);
  document.getElementById('fin-discounts').textContent = money(discounts);
  document.getElementById('recentFamilies').innerHTML = data.families.length
    ? data.families.slice(-3).reverse().map(f => `<div class="activity-empty family-activity"><div class="family-icon"><svg><use href="#i-phone"/></svg></div><div style="flex:1;min-width:0"><div class="family-number-title" dir="ltr">${escapeHtml(f.personalNumber || 'رقم غير محدد')}</div><div class="family-meta">${f.members.length} خطوط · دورة يوم ${escapeHtml(f.personalCycleDay || 'غير محدد')}</div></div><button class="textbtn" onclick="editFamily('${f.id}')">فتح</button></div>`).join('')
    : `<div class="activity-empty">لسه مفيش عائلات. اضغط على «إضافة عيلة جديدة» للبدء.</div>`;
  document.getElementById('familiesList').innerHTML = renderFamilies('all');
  document.getElementById('financeRows').innerHTML = members.length ? members.map(m => {
    const sale = salePrice(m), profitValue = profit(m);
    return `<tr><td dir="ltr">${escapeHtml(m.number)}</td><td>${escapeHtml(m.gigs)} GB</td><td>${money(wholesale(m.gigs))}</td><td>${sale == null ? 'غير محدد' : money(sale)}</td><td>${money(discountValue(m))}</td><td style="color:${profitValue == null ? 'var(--orange)' : profitValue >= 0 ? 'var(--green)' : 'var(--red)'}">${profitValue == null ? 'أدخل سعر البيع' : money(profitValue)}</td></tr>`;
  }).join('') : `<tr><td colspan="6" class="muted">لا توجد بيانات حتى الآن</td></tr>`;
  if (unknownPriceCount) {
    document.getElementById('financeRows').insertAdjacentHTML('beforeend', `<tr><td colspan="6" class="muted">تنبيه: ${unknownPriceCount} رقم بسعة غير موجودة في جدول البيع ويحتاج سعر بيع يدوي.</td></tr>`);
  }
}
function renderFamilies(filter) {
  let families = data.families.slice();
  if (filter === 'unpaid') families = families.filter(f => f.members.some(m => !m.invoicePaid));
  if (filter === 'discount') families = families.filter(f => f.members.some(m => m.discountEnabled && num(m.discount) > 0));
  if (!families.length) return emptyState('مفيش عائلات هنا', 'أضف عيلة واحدة، وسجّل رقمك الشخصي وأرقام العملاء بداخلها.');
  return families.map(f => {
    const total = f.members.reduce((s,m) => s + (profit(m) ?? 0), 0);
    const unpaid = f.members.filter(m => !m.invoicePaid).length;
    const discount = f.members.reduce((s,m) => s + discountValue(m), 0);
    return `<article class="family-card">
      <div class="family-card-banner">
        <div class="family-card-mark"><svg><use href="#i-phone"/></svg></div>
        <div class="family-card-identity"><span class="family-card-label">رقمك الأساسي</span><strong class="family-number-title" dir="ltr">${escapeHtml(f.personalNumber || 'رقم غير محدد')}</strong></div>
        <span class="family-cycle-badge ${f.personalCycleDay === '16' ? 'day-16' : f.personalCycleDay === '1' ? 'day-1' : 'cycle-unset'}">${f.personalCycleDay ? `باقة يوم ${escapeHtml(f.personalCycleDay)}` : 'حدد دورة الباقة'}</span>
      </div>
      <div class="family-card-progress"><div class="family-count">${f.members.length} من 6 خطوط</div><div class="family-progress-track"><span style="width:${Math.min(100, (f.members.length / 6) * 100)}%"></span></div></div>
      <div class="member-list">${f.members.length ? f.members.map(m => {
        const sale = salePrice(m), gain = profit(m);
        return `<div class="member-row"><div><div class="member-number">${escapeHtml(m.number)}</div><div class="member-details">${escapeHtml(m.gigs)} جيجا · جملة ${money(wholesale(m.gigs))} · بيع ${sale == null ? 'غير محدد' : money(sale)} · خصم ${money(discountValue(m))}</div><div class="member-badges"><span class="status ${m.invoicePaid?'paid':'unpaid'}">${m.invoicePaid?'الفاتورة مدفوعة':'الفاتورة مستحقة'}</span><span class="status">دورة يوم ${escapeHtml(m.cycleDay)}</span>${m.discountEnabled && num(m.discount)>0 ? '<span class="status discount">خصم</span>' : ''}</div></div><div class="member-money"><strong>${gain == null ? '—' : money(gain)}</strong><span>صافي المكسب</span></div></div>`;
      }).join('') : '<div class="activity-empty">لا توجد أرقام مسجلة في العيلة.</div>'}</div>
      <div class="family-footer"><div class="family-summary"><span>إجمالي المكسب<strong>${money(total)}</strong></span><span>فواتير مستحقة<strong>${unpaid}</strong></span><span>الخصومات<strong>${money(discount)}</strong></span></div><button class="btn btn-soft" onclick="editFamily('${f.id}')">تعديل العيلة</button></div>
    </article>`;
  }).join('');
}
function setFamilyFilters() {
  document.querySelectorAll('#familyFilters .filter').forEach(button => {
    button.addEventListener('click', () => {
      document.querySelectorAll('#familyFilters .filter').forEach(item => item.classList.remove('active'));
      button.classList.add('active');
      document.getElementById('familiesList').innerHTML = renderFamilies(button.dataset.filter);
    });
  });
}
function memberEntryMarkup(index, member={}) {
  const number = escapeHtml(member.number || '');
  const gigs = escapeHtml(member.gigs || '');
  const saleOverride = escapeHtml(member.saleOverride || '');
  const discount = escapeHtml(member.discount ?? '0');
  const discountEnabled = Boolean(member.discountEnabled);
  const invoicePaid = Boolean(member.invoicePaid);
  const cycleDay = String(member.cycleDay || '1');
  return `<div class="member-entry" data-member-entry>
    <div class="member-entry-head"><strong>رقم العميل ${index + 1}</strong>${index > 0 ? `<button class="remove-member" type="button" onclick="removeMemberRow(this)">حذف الرقم</button>` : ''}</div>
    <div class="member-fields">
      <div class="field"><label>رقم العميل</label><input data-field="number" type="tel" inputmode="tel" placeholder="01xxxxxxxxx" value="${number}"></div>
      <div class="field"><label>عدد الجيجا</label><input data-field="gigs" type="number" min="1" step="1" inputmode="numeric" placeholder="مثال: 30" value="${gigs}" oninput="updateFamilyPreviews()"></div>
      <div class="field"><label>هل يوجد خصم؟</label><select data-field="discountEnabled" onchange="toggleDiscountField(this);updateFamilyPreviews()"><option value="no" ${discountEnabled?'':'selected'}>مفيش خصم</option><option value="yes" ${discountEnabled?'selected':''}>فيه خصم</option></select></div>
      <div class="field ${discountEnabled?'':'hidden'}" data-discount-field><label>قيمة الخصم بالجنيه</label><input data-field="discount" type="number" min="0" step="0.01" inputmode="decimal" value="${discount}" oninput="updateFamilyPreviews()"></div>
      <div class="field"><label>حالة الفاتورة</label><select data-field="invoicePaid"><option value="no" ${invoicePaid?'':'selected'}>لسه مدفعتش</option><option value="yes" ${invoicePaid?'selected':''}>مدفوعة</option></select></div>
      <div class="field"><label>دورة الباقة</label><select data-field="cycleDay"><option value="1" ${cycleDay==='1'?'selected':''}>يوم 1</option><option value="16" ${cycleDay==='16'?'selected':''}>يوم 16</option></select></div>
      <div class="field wide ${Object.prototype.hasOwnProperty.call(SALE_PRICES, num(member.gigs))?'hidden':''}" data-manual-sale-field><label>سعر البيع (للباقات غير الموجودة بالجدول فقط)</label><input data-field="saleOverride" type="number" min="0" step="0.01" inputmode="decimal" placeholder="سعر البيع" value="${saleOverride}" oninput="updateFamilyPreviews()"></div>
    </div>
    <div class="price-preview" data-price-preview><div class="price-chip"><span>سعر الجملة</span><strong data-wholesale>—</strong></div><div class="price-chip"><span>سعر البيع</span><strong data-sale>—</strong></div><div class="price-chip profit"><span>المكسب بعد الخصم</span><strong data-profit>—</strong></div></div>
    <div class="price-warning hidden" data-price-warning>الباقة دي مش موجودة في جدول البيع. أدخل سعر البيع يدويًا علشان يتحسب المكسب.</div>
  </div>`;
}
function openFamilyWizard(familyId=null) {
  editingFamilyId = familyId;
  const family = familyId ? data.families.find(item => item.id === familyId) : null;
  if (familyId && !family) return;
  document.getElementById('familyModalTitle').textContent = family ? 'تعديل العيلة' : 'إضافة عيلة جديدة';
  document.getElementById('personalNumber').value = family?.personalNumber || '';
  document.getElementById('personalCycleDay').value = family?.personalCycleDay || ''; 
  const rows = family?.members?.length ? family.members : [{}];
  document.getElementById('familyMembersEditor').innerHTML = rows.map((m,index) => memberEntryMarkup(index,m)).join('');
  updateFamilyPreviews();
  refreshMemberCount();
  document.getElementById('familyBackdrop').classList.add('show');
}
function editFamily(familyId) { openFamilyWizard(familyId); }
function closeFamilyWizard() { document.getElementById('familyBackdrop').classList.remove('show'); editingFamilyId = null; }
function addMemberRow() {
  const container = document.getElementById('familyMembersEditor');
  const count = container.querySelectorAll('[data-member-entry]').length;
  if (count >= 6) return toast('العيلة وصلت للحد الأقصى: 6 أرقام');
  container.insertAdjacentHTML('beforeend', memberEntryMarkup(count,{}));
  refreshMemberCount();
  updateFamilyPreviews();
}
function removeMemberRow(button) {
  const row = button.closest('[data-member-entry]');
  row?.remove();
  document.querySelectorAll('[data-member-entry] .member-entry-head strong').forEach((el,index) => { el.textContent = `رقم العميل ${index+1}`; });
  document.querySelectorAll('[data-member-entry] .remove-member').forEach(el => { el.style.display = document.querySelectorAll('[data-member-entry]').length > 1 ? '' : 'none'; });
  refreshMemberCount();
}
function refreshMemberCount() {
  const count = document.querySelectorAll('[data-member-entry]').length;
  document.getElementById('memberCountBadge').textContent = `${count} / 6`;
  document.getElementById('addMemberRowButton').disabled = count >= 6;
  document.getElementById('addMemberRowButton').style.opacity = count >= 6 ? '.5' : '1';
}
function toggleDiscountField(select) {
  const row = select.closest('[data-member-entry]');
  const field = row.querySelector('[data-discount-field]');
  field.classList.toggle('hidden', select.value !== 'yes');
  if (select.value !== 'yes') row.querySelector('[data-field="discount"]').value = '0';
}
function updateFamilyPreviews() {
  document.querySelectorAll('[data-member-entry]').forEach(row => {
    const gigs = num(row.querySelector('[data-field="gigs"]').value);
    const discountEnabled = row.querySelector('[data-field="discountEnabled"]').value === 'yes';
    const discount = discountEnabled ? num(row.querySelector('[data-field="discount"]').value) : 0;
    const manualInput = row.querySelector('[data-field="saleOverride"]');
    const isKnown = Object.prototype.hasOwnProperty.call(SALE_PRICES,gigs);
    const manualField = row.querySelector('[data-manual-sale-field]');
    manualField.classList.toggle('hidden', !gigs || isKnown);
    const sale = isKnown ? SALE_PRICES[gigs] : (manualInput.value === '' ? null : num(manualInput.value));
    const whole = gigs ? wholesale(gigs) : null;
    const gain = sale == null || !gigs ? null : sale - discount - whole;
    row.querySelector('[data-wholesale]').textContent = whole == null ? '—' : money(whole);
    row.querySelector('[data-sale]').textContent = sale == null ? '—' : money(sale);
    row.querySelector('[data-profit]').textContent = gain == null ? '—' : money(gain);
    row.querySelector('[data-price-warning]').classList.toggle('hidden', !gigs || isKnown || manualInput.value !== '');
  });
}
function saveFamilyWizard(event) {
  event.preventDefault();
  const personalNumber = document.getElementById('personalNumber').value.trim();
  const personalCycleDay = document.getElementById('personalCycleDay').value;
  if (!personalNumber) return toast('اكتب رقمك الشخصي');
  if (!personalCycleDay) return toast('اختار دورة باقة رقمك الأساسي: يوم 1 أو يوم 16');
  const rows = [...document.querySelectorAll('[data-member-entry]')];
  if (!rows.length || rows.length > 6) return toast('العيلة لازم تضم من رقم إلى 6 أرقام');
  const members = [];
  for (const row of rows) {
    const get = key => row.querySelector(`[data-field="${key}"]`)?.value ?? '';
    const number = get('number').trim();
    const gigs = get('gigs').trim();
    if (!number && !gigs) continue;
    if (!number || !gigs || num(gigs) <= 0) return toast('أكمل رقم العميل وعدد الجيجا لكل رقم');
    const discountEnabled = get('discountEnabled') === 'yes';
    const saleOverride = get('saleOverride').trim();
    if (!Object.prototype.hasOwnProperty.call(SALE_PRICES,num(gigs)) && saleOverride === '') return toast(`أدخل سعر البيع اليدوي لباقة ${gigs} جيجا`);
    members.push({
      id: uid(), number, gigs, saleOverride: Object.prototype.hasOwnProperty.call(SALE_PRICES,num(gigs)) ? '' : saleOverride,
      discountEnabled, discount: discountEnabled ? (get('discount') || '0') : '0',
      invoicePaid: get('invoicePaid') === 'yes', cycleDay: get('cycleDay') || '1'
    });
  }
  if (!members.length) return toast('أضف رقم عميل واحد على الأقل');
  const family = editingFamilyId ? data.families.find(f => f.id === editingFamilyId) : null;
  if (family) Object.assign(family,{name:personalNumber,personalNumber,personalCycleDay,members});
  else data.families.push({id:uid(),name:personalNumber,personalNumber,personalCycleDay,members});
  const wasEditing = Boolean(editingFamilyId);
  closeFamilyWizard();
  save();
  navigate('families');
  toast(wasEditing ? 'تم تحديث الرقم الأساسي والأرقام' : 'تم إضافة الرقم الأساسي والأرقام بنجاح');
}
function toast(message) {
  const element = document.getElementById('toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'),2600);
}
function exportData() {
  const blob = new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = `flexdesk-backup-${new Date().toISOString().slice(0,10)}.json`;
  anchor.click(); URL.revokeObjectURL(url); toast('تم تجهيز النسخة الاحتياطية');
}
function importData(event) {
  const file = event.target.files?.[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try { data = normalizeData(JSON.parse(reader.result)); await save(); toast('تم استيراد البيانات إلى حسابك الحالي'); }
    catch (error) { console.error('Backup import failed', error); toast('ملف النسخة الاحتياطية غير صالح'); }
    event.target.value = '';
  };
  reader.readAsText(file);
}
function showPrices() {
  alert('سعر الجملة = عدد الجيجا × 8.5 جنيه\n\nأسعار البيع:\n' + Object.entries(SALE_PRICES).map(([g,p]) => `${g} جيجا: ${p} جنيه`).join('\n') + '\n\nالمكسب = سعر البيع − الخصم − سعر الجملة.');
}
function togglePassword() {
  const input = document.getElementById('authPassword');
  input.type = input.type === 'password' ? 'text' : 'password';
}
function logoutApp() {
  if (window.flexAuthSignOut) window.flexAuthSignOut();
  else toast('تسجيل الدخول غير متصل بعد.');
}
window.showWelcomeScreen = showWelcomeScreen;
window.showAuthScreen = showAuthScreen;
window.setAuthUser = setAuthUser;
window.navigate = navigate;
window.openFamilyWizard = openFamilyWizard;
window.editFamily = editFamily;
window.closeFamilyWizard = closeFamilyWizard;
window.addMemberRow = addMemberRow;
window.removeMemberRow = removeMemberRow;
window.toggleDiscountField = toggleDiscountField;
window.updateFamilyPreviews = updateFamilyPreviews;
window.saveFamilyWizard = saveFamilyWizard;
window.exportData = exportData;
window.importData = importData;
window.showPrices = showPrices;
window.togglePassword = togglePassword;
window.logoutApp = logoutApp;
window.addEventListener('DOMContentLoaded', setFamilyFilters);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Service worker registration failed', error)));
}
