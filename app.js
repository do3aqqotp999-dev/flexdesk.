'use strict';

const STORAGE_KEY = 'flexdesk_data_v1';
const LEGACY_OWNER_KEY = 'flexdesk_legacy_owner_uid_v1';
let cloudUnsubscribe = null;
let cloudWriteChain = Promise.resolve();
let isApplyingCloudData = false;
const SALE_PRICES = Object.freeze({ 15: 240, 20: 270, 30: 340, 35: 380, 40: 420, 50: 500, 60: 565 });
const MAX_GIGS_PER_MEMBER = 200;
let data = { families: [] };
let toastTimer = null;
let editingFamilyId = null;
let currentUser = null;
let activeFamilyId = null;
let familyDetailsReturnPage = 'families';
let editingMemberContext = null;
let pendingConfirmAction = null;
let activeFamilyFilter = 'all';
let activeLineFilter = 'all';
let profileUnsubscribe = null;
let adminUsersCache = [];
let storeOrdersUnsubscribe = null;
let storeOrdersCache = [];
let storeCustomerRequestsCache = [];
let storeOrdersFilter = 'all';
let storeOrdersSearch = '';
let storeOrdersLastError = null;
let storeOrderSeenIds = null;
const ADMIN_EMAIL = 'do3aqqotp999@gmail.com';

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
    id: member.id || uid(), customerName: String(member.customerName || ''), number: String(member.number || ''), gigs: String(member.gigs ?? ''),
    saleOverride: member.saleOverride ?? (Object.prototype.hasOwnProperty.call(SALE_PRICES, num(member.gigs)) ? '' : (member.sale ?? '')),
    discountEnabled: Boolean(member.discountEnabled), discount: String(member.discount ?? '0'),
    invoicePaid: Boolean(member.invoicePaid), cycleDay: String(member.cycleDay || '1'),
    paymentMethod: ['instapay','vodafone'].includes(String(member.paymentMethod || '')) ? String(member.paymentMethod) : '',
    transferAmount: String(member.transferAmount ?? '')
  };
}
function currentMonthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
function normalizeFamilyList(families) {
  return (Array.isArray(families) ? families : []).map(f => ({
    id:f.id || uid(), name:f.name || '', personalNumber:f.personalNumber || '',
    personalCycleDay:['1','16'].includes(String(f.personalCycleDay || '')) ? String(f.personalCycleDay) : '',
    members:Array.isArray(f.members) ? f.members.map(normalizeMember) : []
  }));
}
function normalizeData(raw) {
  const thisMonth = currentMonthKey();
  if (raw && raw.periods && typeof raw.periods === 'object' && !Array.isArray(raw.periods)) {
    const periods = {};
    Object.entries(raw.periods).forEach(([key, period]) => {
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) {
        const families = Array.isArray(period) ? period : period?.families;
        periods[key] = { families: normalizeFamilyList(families) };
      }
    });
    if (!Object.keys(periods).length) periods[thisMonth] = { families: [] };
    const requested = String(raw.activePeriod || '');
    const activePeriod = periods[requested] ? requested : Object.keys(periods).sort().slice(-1)[0];
    return { periods, activePeriod, families: periods[activePeriod].families };
  }
  let families = [];
  if (raw && Array.isArray(raw.families)) {
    families = normalizeFamilyList(raw.families);
  } else if (raw && Array.isArray(raw.lines)) {
    // Migration from older versions: preserve each old family and all customer numbers.
    families = raw.lines.flatMap(line => Array.isArray(line.families) ? line.families.map(f => ({
      id:f.id || uid(), name:f.name || line.name || '', personalNumber:f.personalNumber || '',
      personalCycleDay:['1','16'].includes(String(f.personalCycleDay || '')) ? String(f.personalCycleDay) : '',
      legacyLineName: line.name || '', legacyLineNumber: line.number || '',
      members:Array.isArray(f.members) ? f.members.map(normalizeMember) : []
    })) : []);
  }
  return { periods: { [thisMonth]: { families } }, activePeriod: thisMonth, families };
}
function periodLabel(key) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(key || ''))) return String(key || '');
  const [year, month] = key.split('-');
  return `${month}/${year}`;
}
function renderPeriodControls() {
  const picker = document.getElementById('periodPicker');
  const label = document.getElementById('activePeriodLabel');
  if (picker && !picker.options.length) {
    const currentYear = Number(currentMonthKey().slice(0, 4));
    const knownYears = Object.keys(data.periods || {}).map(key => Number(String(key).slice(0, 4))).filter(Number.isFinite);
    const firstYear = Math.min(2020, currentYear, ...knownYears);
    const lastYear = Math.max(currentYear + 2, ...knownYears);
    const options = [];
    for (let year = lastYear; year >= firstYear; year--) {
      for (let month = 12; month >= 1; month--) {
        const key = `${year}-${String(month).padStart(2, '0')}`;
        options.push(`<option value="${key}">${String(month).padStart(2, '0')}/${year}</option>`);
      }
    }
    picker.innerHTML = options.join('');
  }
  if (picker && data.activePeriod) picker.value = data.activePeriod;
  if (label) label.textContent = periodLabel(data.activePeriod);
}
async function openSelectedPeriod() {
  const picker = document.getElementById('periodPicker');
  const key = picker?.value || '';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return toast('اختار شهر صحيح الأول.');
  if (key === data.activePeriod) return toast('أنت بالفعل داخل الشهر ده.');
  const isNew = !data.periods?.[key];
  if (isNew && !window.confirm(`شهر ${periodLabel(key)} لسه مش متسجل. هننشئه ببيانات فاضية، والشهور القديمة هتفضل محفوظة. نكمل؟`)) {
    picker.value = data.activePeriod;
    return;
  }
  await save();
  data.periods ||= {};
  if (isNew) data.periods[key] = { families: [] };
  data.activePeriod = key;
  data.families = data.periods[key].families;
  activeFamilyId = null;
  navigate('home');
  await save();
  toast(isNew ? `تم إنشاء شهر ${periodLabel(key)} ببيانات جديدة وفارغة.` : `تم فتح بيانات ${periodLabel(key)}.`);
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
  if (!value) return false;
  if (Array.isArray(value.families) && value.families.length) return true;
  return Boolean(value.periods && Object.values(value.periods).some(period => Array.isArray(period?.families) && period.families.length));
}
function updateSyncStatus(message, state='idle') {
  const element = document.getElementById('syncStatus');
  if (!element) return;
  element.textContent = message;
  element.dataset.state = state;
}
async function refreshAppData() {
  const button = document.getElementById('refreshAppButton');
  if (!currentUser?.uid) {
    toast('سجّل الدخول أولًا لتحديث بياناتك.');
    return;
  }
  if (!window.flexCloudStore?.read) {
    toast('خدمة المزامنة غير جاهزة. تحقق من الاتصال وحاول مرة أخرى.');
    return;
  }
  if (button?.disabled) return;
  if (button) {
    button.disabled = true;
    button.classList.add('is-refreshing');
    button.setAttribute('aria-busy', 'true');
  }
  const requestedUid = currentUser.uid;
  try {
    // Finish any pending save before reading the newest cloud copy.
    await cloudWriteChain.catch(() => {});
    const result = await window.flexCloudStore.read(requestedUid);
    if (!currentUser || currentUser.uid !== requestedUid) return;
    if (!result?.exists || !result.data) {
      updateSyncStatus('لم نعثر على نسخة سحابية لهذا الحساب. لم يتم تغيير بياناتك الحالية.', 'error');
      toast('لا توجد نسخة سحابية جديدة لهذا الحساب. بياناتك الحالية لم تتغير.');
      return;
    }
    const latest = normalizeData(result.data);
    data = latest;
    localStorage.setItem(userStorageKey(requestedUid), JSON.stringify(latest));
    render();
    updateSyncStatus('تم تحديث البيانات من السحابة بنجاح.', 'synced');
    toast('تم تحديث بياناتك بنجاح.');
  } catch (error) {
    console.error('Manual cloud refresh failed', error);
    updateSyncStatus('تعذر تحديث البيانات من السحابة. تحقق من الإنترنت وحاول مرة أخرى.', 'error');
    toast('تعذر التحديث. بياناتك الحالية لم تتغير.');
  } finally {
    if (button) {
      button.disabled = false;
      button.classList.remove('is-refreshing');
      button.removeAttribute('aria-busy');
    }
  }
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
  data.periods ||= {};
  data.activePeriod ||= currentMonthKey();
  data.periods[data.activePeriod] = { families: data.families };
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
function allMembers() { return data.families.flatMap(f => f.members.map(m => ({ ...m, familyName:f.name, familyId:f.id, personalNumber:f.personalNumber, personalCycleDay:f.personalCycleDay }))); }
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
  if (storeOrdersUnsubscribe) { storeOrdersUnsubscribe(); storeOrdersUnsubscribe = null; }
  storeOrdersCache = [];
  storeOrderSeenIds = null;
  if (cloudUnsubscribe) { cloudUnsubscribe(); cloudUnsubscribe = null; }
  if (profileUnsubscribe) { profileUnsubscribe(); profileUnsubscribe = null; }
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
      if (!window.flexCloudStore || !window.flexAdminStore) throw new Error('Firebase services are not initialized');
      const profile = await window.flexAdminStore.ensureProfile(currentUser);
      if (profile?.blocked) {
        currentUser = null;
        window.flexDeskSessionActive = false;
        await window.flexAuthSignOut?.();
        document.getElementById('appRoot').classList.add('hidden');
        document.getElementById('splashScreen').classList.add('hidden');
        document.getElementById('authScreen').classList.remove('hidden');
        document.getElementById('authError').textContent = 'هذا الحساب موقوف عن استخدام FlexDesk. تواصل مع مسؤول التطبيق.';
        updateAdminEntry(false);
        return false;
      }
      updateAdminEntry(window.flexAdminStore.isAdmin(currentUser));
      profileUnsubscribe = window.flexAdminStore.watchMyProfile(currentUser.uid, async () => {
        if (!currentUser || currentUser.uid !== user.uid) return;
        currentUser = null;
        window.flexDeskSessionActive = false;
        if (cloudUnsubscribe) { cloudUnsubscribe(); cloudUnsubscribe = null; }
        if (profileUnsubscribe) { profileUnsubscribe(); profileUnsubscribe = null; }
        data = { families: [] };
        await window.flexAuthSignOut?.();
        document.getElementById('appRoot').classList.add('hidden');
        document.getElementById('splashScreen').classList.add('hidden');
        document.getElementById('authScreen').classList.remove('hidden');
        document.getElementById('authError').textContent = 'تم إيقاف هذا الحساب بواسطة مدير FlexDesk.';
        updateAdminEntry(false);
      }, error => console.error('Profile status listener failed', error));
      await initializeAccountData(currentUser);
      if (!currentUser || currentUser.uid !== user.uid) return false;
      document.getElementById('appRoot').classList.remove('hidden');
      render();
      const openTarget = new URLSearchParams(location.search).get('open');
      if (openTarget === 'storeOrders' && (currentUser.email || '').toLowerCase() === ADMIN_EMAIL) {
        await openStoreOrders();
      } else if ((currentUser.email || '').toLowerCase() === ADMIN_EMAIL && currentUser.emailVerified) {
        startStoreOrderMonitor();
      }
      return true;
    } catch (error) {
      console.error('Could not initialize account data', error);
      const cached = readStoredData(userStorageKey(user.uid));
      data = cached || { families: [] };
      updateSyncStatus('تعذر الاتصال بقاعدة بيانات الحساب. البيانات المعروضة محلية فقط حتى تكتمل إعدادات Firestore.', 'error');
      document.getElementById('appRoot').classList.remove('hidden');
      render();
      if ((currentUser?.email || '').toLowerCase() === ADMIN_EMAIL && currentUser?.emailVerified) startStoreOrderMonitor();
      toast('تعذر تحميل بيانات السحابة. راجع إعداد Firestore وقواعد الحماية.');
      return false;
    }
  } else {
    updateAdminEntry(false);
    data = { families: [] };
    updateSyncStatus('سجّل الدخول لمزامنة بيانات حسابك.', 'idle');
    document.getElementById('appRoot').classList.add('hidden');
    if (showLogin) {
      document.getElementById('splashScreen').classList.add('hidden');
      document.getElementById('authScreen').classList.remove('hidden');
    }
  }
  return false;
}
function navigate(page) {
  if (['admin','storeOrders'].includes(page) && (!currentUser || (currentUser.email || '').toLowerCase() !== ADMIN_EMAIL)) return toast('هذه الصفحة مخصصة لبريد المدير فقط.');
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
  renderPeriodControls();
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
  document.getElementById('fin-profit').textContent = money(totalProfit);
  const recentLinesHost = document.getElementById('recentLines');
  if (recentLinesHost) recentLinesHost.innerHTML = renderRecentLines();
  document.getElementById('familiesList').innerHTML = renderFamilies(activeFamilyFilter);
  renderReminders();
  const linesHost = document.getElementById('linesList');
  if (linesHost) linesHost.innerHTML = renderLines(activeLineFilter);
  updateLinesSummary(members);
  const unpaidHost = document.getElementById('unpaidInvoicesList');
  if (unpaidHost) unpaidHost.innerHTML = renderUnpaidInvoices();
  const unpaidNavCount = document.getElementById('unpaidNavCount');
  if (unpaidNavCount) { unpaidNavCount.textContent = unpaid; unpaidNavCount.classList.toggle('hidden', unpaid === 0); }
  const unpaidPageCount = document.getElementById('unpaidPageCount');
  if (unpaidPageCount) unpaidPageCount.textContent = unpaid;
  if (activeFamilyId && !document.getElementById('page-family-details').classList.contains('hidden')) renderFamilyDetails();
  renderTransfersLedger();
  document.getElementById('financeRows').innerHTML = members.length ? members.map(m => {
    const sale = salePrice(m), profitValue = profit(m);
    return `<tr><td>${escapeHtml(m.customerName || '—')}</td><td dir="ltr">${escapeHtml(m.number)}</td><td>${escapeHtml(m.gigs)} GB</td><td>${money(wholesale(m.gigs))}</td><td>${sale == null ? 'غير محدد' : money(sale)}</td><td>${money(discountValue(m))}</td><td style="color:${profitValue == null ? 'var(--orange)' : profitValue >= 0 ? 'var(--green)' : 'var(--red)'}">${profitValue == null ? 'أدخل سعر البيع' : money(profitValue)}</td></tr>`;
  }).join('') : `<tr><td colspan="7" class="muted">لا توجد بيانات حتى الآن</td></tr>`;
  if (unknownPriceCount) {
    document.getElementById('financeRows').insertAdjacentHTML('beforeend', `<tr><td colspan="7" class="muted">تنبيه: ${unknownPriceCount} رقم بسعة غير موجودة في جدول البيع ويحتاج سعر بيع يدوي.</td></tr>`);
  }
}
const FAMILY_INVOICE_AMOUNT = 1700;
function renderTransfersLedger() {
  const host = document.getElementById('transfersFamiliesList');
  if (!host) return;
  let instapayTotal = 0, vodafoneTotal = 0, collectedTotal = 0;
  const cards = data.families.map(family => {
    const members = family.members || [];
    const transfers = members.filter(member => num(member.transferAmount) > 0);
    const instapay = transfers.filter(member => member.paymentMethod === 'instapay').reduce((sum, member) => sum + num(member.transferAmount), 0);
    const vodafone = transfers.filter(member => member.paymentMethod === 'vodafone').reduce((sum, member) => sum + num(member.transferAmount), 0);
    const collected = instapay + vodafone;
    const difference = collected - FAMILY_INVOICE_AMOUNT;
    instapayTotal += instapay; vodafoneTotal += vodafone; collectedTotal += collected;
    const rows = members.map(member => {
      const amount = num(member.transferAmount);
      const method = member.paymentMethod === 'instapay' ? 'إنستا باي' : member.paymentMethod === 'vodafone' ? 'فودافون كاش' : 'غير محدد';
      return `<div class="transfer-row"><div><strong dir="ltr">${escapeHtml(member.number || '—')}</strong><small>${escapeHtml(member.customerName || 'عميل بدون اسم')}</small></div><span class="transfer-method">${method}</span><strong>${amount ? money(amount) : 'لم يسجل تحويل'}</strong></div>`;
    }).join('');
    return `<article class="transfer-family-card"><div class="transfer-family-head"><div><small>رقم العيلة الأساسي</small><strong dir="ltr">${escapeHtml(family.personalNumber || family.name || '—')}</strong></div><span>${members.length} / 6 أرقام</span></div><div class="transfer-family-stats"><div><small>إنستا باي</small><strong>${money(instapay)}</strong></div><div><small>فودافون كاش</small><strong>${money(vodafone)}</strong></div><div><small>إجمالي التحويلات</small><strong>${money(collected)}</strong></div></div><div class="transfer-invoice-line"><span>فاتورة العيلة (مرة واحدة)</span><strong>${money(FAMILY_INVOICE_AMOUNT)}</strong></div><div class="transfer-profit-line"><span>${difference >= 0 ? 'صافي بعد الفاتورة' : 'المتبقي لتغطية الفاتورة'}</span><strong>${money(Math.abs(difference))}${difference < 0 ? ' متبقي' : ' مكسب'}</strong></div><div class="transfer-rows-title">تحويلات العملاء</div>${rows || '<p class="muted">لا توجد أرقام مسجلة في العيلة.</p>'}</article>`;
  }).join('');
  document.getElementById('transfersInstapayTotal').textContent = money(instapayTotal);
  document.getElementById('transfersVodafoneTotal').textContent = money(vodafoneTotal);
  document.getElementById('transfersCollectedTotal').textContent = money(collectedTotal);
  host.innerHTML = cards || '<div class="lines-empty">لا توجد عائلات مسجلة حتى الآن.</div>';
}

function normalizeLookupPhone(value) {
  const arabicDigits = String(value ?? '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  return arabicDigits.replace(/\D/g, '');
}
function searchHomeCustomerLine(event) {
  event?.preventDefault();
  const input = document.getElementById('homeCustomerLookupInput');
  const host = document.getElementById('homeCustomerLookupResult');
  if (!input || !host) return;
  const query = normalizeLookupPhone(input.value);
  if (!query) {
    host.innerHTML = '<div class="home-lookup-message">اكتب رقم العميل الأول علشان نبحث عنه.</div>';
    input.focus();
    return;
  }

  const familyMatches = data.families.filter(family =>
    normalizeLookupPhone(family.personalNumber) === query
  );
  const memberMatches = [];
  data.families.forEach(family => {
    (family.members || []).forEach(member => {
      if (normalizeLookupPhone(member.number) === query) memberMatches.push({ family, member });
    });
  });

  if (familyMatches.length > 1) {
    host.innerHTML = '<div class="home-lookup-message is-empty">الرقم متسجل كرقم أساسي لأكتر من عيلة. راجع تسجيل الأرقام.</div>';
    return;
  }
  if (familyMatches.length === 1) {
    const family = familyMatches[0];
    const sameFamilyMembers = memberMatches.filter(match => match.family.id === family.id);
    const otherFamilyMembers = memberMatches.filter(match => match.family.id !== family.id);
    if (otherFamilyMembers.length || sameFamilyMembers.length > 1) {
      host.innerHTML = '<div class="home-lookup-message is-empty">الرقم متسجل أكتر من مرة. راجع تسجيل الأرقام في العائلات.</div>';
      return;
    }
    if (sameFamilyMembers.length === 1) {
      memberMatches.length = 0;
      memberMatches.push(sameFamilyMembers[0]);
    } else {
      const familyDay = family.personalCycleDay || '—';
      const familyName = String(family.name || '').trim();
      host.innerHTML = `<article class="home-lookup-card">
        <div class="home-lookup-card-head"><div><small>رقم العيلة الأساسي</small><strong dir="ltr">${escapeHtml(family.personalNumber || query)}</strong></div><span class="home-lookup-payment is-paid">رقم أساسي</span></div>
        ${familyName ? `<div class="home-lookup-customer">اسم العيلة: <strong>${escapeHtml(familyName)}</strong></div>` : ''}
        <div class="home-lookup-details">
         <div><small>رقم العيلة الأساسي</small><strong dir="ltr">${escapeHtml(family.personalNumber || query)}</strong></div>
         <div><small>يوم التجديد</small><strong>${familyDay === '—' ? 'غير محدد' : `يوم ${escapeHtml(familyDay)}`}</strong></div>
         <div><small>الخطوط التابعة</small><strong>${(family.members || []).length} من 6 خطوط</strong></div>
         <div><small>حالة البحث</small><strong class="lookup-paid-text">العيلة مسجلة</strong></div>
        </div>
       </article>`;
      return;
    }
  }

  if (!memberMatches.length) {
    host.innerHTML = '<div class="home-lookup-message is-empty">ملقيناش الرقم ده كرقم عيلة أساسي أو رقم عميل في الشهر المفتوح.</div>';
    return;
  }
  if (memberMatches.length > 1) {
    host.innerHTML = '<div class="home-lookup-message is-empty">الرقم متسجل أكتر من مرة. راجع تسجيل الأرقام في العائلات.</div>';
    return;
  }
  const { family, member } = memberMatches[0];
  const paid = Boolean(member.invoicePaid);
  const customerName = String(member.customerName || '').trim();
  host.innerHTML = `<article class="home-lookup-card">
    <div class="home-lookup-card-head"><div><small>رقم العميل</small><strong dir="ltr">${escapeHtml(member.number || query)}</strong></div><span class="home-lookup-payment ${paid ? 'is-paid' : 'is-unpaid'}">${paid ? 'مدفوعة' : 'لم تُدفع'}</span></div>
    ${customerName ? `<div class="home-lookup-customer">اسم العميل: <strong>${escapeHtml(customerName)}</strong></div>` : ''}
    <div class="home-lookup-details">
     <div><small>الخط الأساسي للعيلة</small><strong dir="ltr">${escapeHtml(family.personalNumber || family.name || '—')}</strong></div>
     <div><small>يوم التجديد</small><strong>يوم ${escapeHtml(member.cycleDay || '1')}</strong></div>
     <div><small>الباقة</small><strong dir="ltr">${escapeHtml(member.gigs || '—')} GB</strong></div>
     <div><small>حالة الفاتورة</small><strong class="${paid ? 'lookup-paid-text' : 'lookup-unpaid-text'}">${paid ? 'مدفوعة' : 'غير مدفوعة'}</strong></div>
    </div>
   </article>`;
}
function renderFamilies(filter = activeFamilyFilter) {
  let families = data.families.slice();
  const query = (document.getElementById('familySearch')?.value || '').trim().toLocaleLowerCase();
  if (filter === 'unpaid') families = families.filter(f => f.members.some(m => !m.invoicePaid));
  if (filter === 'discount') families = families.filter(f => f.members.some(m => m.discountEnabled && num(m.discount) > 0));
  if (query) families = families.filter(f => {
    const familyFields = [f.personalNumber, f.personalCycleDay].join(' ').toLocaleLowerCase();
    const memberMatch = f.members.some(m => [m.customerName, m.number, m.gigs].join(' ').toLocaleLowerCase().includes(query));
    return familyFields.includes(query) || memberMatch;
  });
  if (!families.length) return query ? `<div class="empty-state"><svg><use href="#i-search"/></svg><h3>مفيش نتائج مطابقة</h3><p>جرّب البحث باسم العميل أو رقم الهاتف أو رقم العيلة الأساسي.</p></div>` : emptyState('مفيش عائلات هنا', 'أضف عيلة واحدة، وسجّل رقم العيلة الأساسي وأرقام العملاء بداخلها.');
  return families.map((f, index) => {
    const total = f.members.reduce((s,m) => s + (profit(m) ?? 0), 0);
    const unpaid = f.members.filter(m => !m.invoicePaid).length;
    const discount = f.members.reduce((s,m) => s + discountValue(m), 0);
    const colors = ['violet','blue','pink','cyan'];
    const inlineMembers = f.members.length ? f.members.map((member, memberIndex) => {
      const sale = salePrice(member);
      const gain = profit(member);
      const customerLabel = member.customerName || `العميل ${memberIndex + 1}`;
      return `<article class="family-inline-member">
        <div class="family-inline-member-head">
          <div class="family-inline-member-identity">
            <strong>${escapeHtml(customerLabel)}</strong>
            <b dir="ltr">${escapeHtml(member.number)}</b>
            <span class="member-cycle-inline">يوم ${escapeHtml(member.cycleDay || '1')}</span>
          </div>
          <div class="family-inline-actions">
            <button class="member-action edit" type="button" title="تعديل الرقم" aria-label="تعديل ${escapeHtml(member.number)}" onclick="editMember('${f.id}','${member.id}')"><svg><use href="#i-edit"/></svg></button>
            <button class="member-action delete" type="button" title="حذف الرقم" aria-label="حذف ${escapeHtml(member.number)}" onclick="requestDeleteMember('${f.id}','${member.id}')"><svg><use href="#i-trash"/></svg></button>
          </div>
        </div>
        <div class="family-inline-data">
          <span><small>الباقة</small><strong>${escapeHtml(member.gigs)} جيجا</strong></span>
          <span><small>الجملة</small><strong>${money(wholesale(member.gigs))}</strong></span>
          <span><small>البيع</small><strong>${sale == null ? 'غير محدد' : money(sale)}</strong></span>
          <span class="inline-profit"><small>المكسب</small><strong>${gain == null ? '—' : money(gain)}</strong></span>
        </div>
        <div class="family-inline-badges">
          <span class="status ${member.invoicePaid ? 'paid' : 'unpaid'}">${member.invoicePaid ? 'الفاتورة مدفوعة' : 'الفاتورة مستحقة'}</span>
          <span class="status">دورة يوم ${escapeHtml(member.cycleDay || '1')}</span>
          ${discountValue(member) > 0 ? `<span class="status discount">خصم ${money(discountValue(member))}</span>` : ''}
        </div>
      </article>`;
    }).join('') : `<div class="family-inline-empty">مفيش أرقام عملاء في العيلة دي لسه.</div>`;
    return `<article class="family-card family-card-${colors[index % colors.length]}">
      <div class="family-card-open">
       <div class="family-card-banner">
        <div class="family-card-mark"><svg><use href="#i-phone"/></svg></div>
        <div class="family-card-identity"><span class="family-card-label">رقم العيلة الأساسي</span><strong class="family-number-title" dir="ltr">${escapeHtml(f.personalNumber || 'رقم غير محدد')}</strong></div>
        <button class="family-expand-toggle" type="button" aria-label="إظهار خطوط العيلة" aria-expanded="false" onclick="const card=this.closest('.family-card');const expanded=card.classList.toggle('is-expanded');this.setAttribute('aria-expanded',String(expanded));this.setAttribute('aria-label',expanded?'إخفاء خطوط العيلة':'إظهار خطوط العيلة')"><svg><use href="#i-arrow-left"/></svg></button>
        <span class="family-cycle-badge ${f.personalCycleDay === '16' ? 'day-16' : f.personalCycleDay === '1' ? 'day-1' : 'cycle-unset'}">${f.personalCycleDay ? `باقة يوم ${escapeHtml(f.personalCycleDay)}` : 'حدد دورة الباقة'}</span>
       </div>
       <div class="family-card-progress"><div class="family-count">${f.members.length} من 6 خطوط</div><div class="family-progress-track"><span style="width:${Math.min(100, (f.members.length / 6) * 100)}%"></span></div><button class="family-open-hint" type="button" onclick="openFamilyDetails('${f.id}')">التفاصيل <svg><use href="#i-arrow-left"/></svg></button></div>
      </div>
      <div class="family-inline-members">${inlineMembers}</div>
      <div class="family-footer"><div class="family-summary"><span>صافي المكسب<strong>${money(total)}</strong></span><span>فواتير مستحقة<strong>${unpaid}</strong></span><span>الخصومات<strong>${money(discount)}</strong></span></div><button class="family-add-line" type="button" onclick="addMemberToFamily('${f.id}')" ${f.members.length >= 6 ? 'disabled title="العيلة وصلت للحد الأقصى"' : ''}><svg><use href="#i-plus"/></svg> إضافة خط جديد</button></div>
    </article>`;
  }).join('');
}

function lineRecords() {
  return data.families.flatMap(family => family.members.map(member => ({
    ...member,
    familyId: family.id,
    familyNumber: family.personalNumber || family.name || 'عيلة بدون رقم',
    familyCycleDay: family.personalCycleDay || '—',
    familyMemberCount: family.members.length
  })));
}
function updateLinesSummary(members = allMembers()) {
  const paidCount = members.filter(member => member.invoicePaid).length;
  const unpaidCount = members.length - paidCount;
  const totalGain = members.reduce((sum, member) => sum + (profit(member) ?? 0), 0);
  const values = {
    linesTotalCount: members.length,
    linesPaidCount: paidCount,
    linesUnpaidCount: unpaidCount,
    linesProfitTotal: money(totalGain)
  };
  Object.entries(values).forEach(([id, value]) => {
    const node = document.getElementById(id);
    if (node) node.textContent = value;
  });
}
function renderRecentLines() {
  // The home page is grouped by the family main number, never by each customer number.
  const recentFamilyIds = [...new Set(lineRecords().reverse().map(record => record.familyId))].slice(0, 4);
  const families = recentFamilyIds.map(id => data.families.find(family => family.id === id)).filter(Boolean);
  if (!families.length) return `<div class="lines-empty-mini">لسه مفيش عائلات بخطوط مضافة. استخدم «إضافة خط جديد» للبدء.</div>`;
  return families.map(family => {
    const members = Array.isArray(family.members) ? family.members : [];
    const allocatedGigs = members.reduce((sum, member) => sum + num(member.gigs), 0);
    const totalCapacity = members.length * MAX_GIGS_PER_MEMBER;
    const usagePercent = totalCapacity ? Math.min(100, (allocatedGigs / totalCapacity) * 100) : 0;
    const familyProfit = members.reduce((sum, member) => sum + (profit(member) ?? 0), 0);
    const paidCount = members.filter(member => member.invoicePaid).length;
    const invoiceStatus = !members.length ? 'unpaid' : paidCount === members.length ? 'paid' : paidCount === 0 ? 'unpaid' : 'partial';
    const invoiceLabel = !members.length ? 'لا توجد فواتير' : paidCount === members.length ? 'كل الفواتير مدفوعة' : paidCount === 0 ? 'الفواتير غير مدفوعة' : `${paidCount} من ${members.length} فواتير مدفوعة`;
    return `<article class="recent-family-row">
      <div class="recent-family-head">
        <div class="recent-family-primary"><small>الرقم الرئيسي للعيلة</small><strong dir="ltr">${escapeHtml(family.personalNumber || family.name || 'رقم غير محدد')}</strong></div>
        <span class="recent-family-cycle"><svg><use href="#i-calendar"/></svg>${family.personalCycleDay ? `الفاتورة يوم ${escapeHtml(family.personalCycleDay)}` : 'يوم الفاتورة غير محدد'}</span>
      </div>
      <div class="recent-family-metrics">
        <div class="recent-family-metric"><small>الخطوط التابعة</small><strong>${members.length} / 6</strong></div>
        <div class="recent-family-metric recent-family-gigs"><small>إجمالي الجيجا الموزعة</small><strong dir="ltr">${allocatedGigs} <span>/ ${totalCapacity}</span> <em>GB</em></strong><div class="recent-gigs-track"><span style="width:${usagePercent.toFixed(1)}%"></span></div></div>
        <div class="recent-family-metric recent-family-profit"><small>مكسب العيلة</small><strong>${money(familyProfit)}</strong></div>
      </div>
      <div class="recent-family-foot"><span class="status ${invoiceStatus}">${invoiceLabel}</span><button type="button" class="recent-family-open" onclick="openFamilyDetails('${family.id}')">تفاصيل العيلة <svg><use href="#i-arrow-left"/></svg></button></div>
    </article>`;
  }).join('');
}
function renderLines(filter = activeLineFilter) {
  const query = (document.getElementById('lineSearch')?.value || '').trim().toLocaleLowerCase();
  let records = lineRecords().reverse();
  if (filter === 'paid') records = records.filter(member => member.invoicePaid);
  if (filter === 'unpaid') records = records.filter(member => !member.invoicePaid);
  if (filter === 'discount') records = records.filter(member => discountValue(member) > 0);
  if (query) records = records.filter(member => [member.number, member.customerName, member.familyNumber, member.gigs, member.cycleDay].join(' ').toLocaleLowerCase().includes(query));
  const count = document.getElementById('linesResultsCount');
  if (count) count.textContent = `${records.length} خط`;
  if (!records.length) {
    const emptyMessage = query || filter !== 'all' ? 'مفيش خطوط مطابقة للبحث أو الفلتر.' : 'لسه مفيش خطوط مسجلة. أضف خط جديد واربطه بالعيلة المناسبة.';
    return `<div class="lines-empty"><span class="lines-empty-icon"><svg><use href="#i-phone"/></svg></span><strong>${emptyMessage}</strong><button class="btn btn-primary" type="button" onclick="openNewLineModal()"><svg><use href="#i-plus"/></svg> إضافة خط جديد</button></div>`;
  }
  return records.map(member => {
    const gain = profit(member);
    const sale = salePrice(member);
    return `<article class="line-record-card">
      <div class="line-record-top">
        <span class="line-network-icon"><svg><use href="#i-phone"/></svg></span>
        <div class="line-record-identity"><strong dir="ltr">${escapeHtml(member.number)}</strong><small>${escapeHtml(member.customerName || 'عميل بدون اسم')}</small></div>
        <span class="line-invoice-pill ${member.invoicePaid ? 'paid' : 'unpaid'}"><svg><use href="#i-${member.invoicePaid ? 'check' : 'receipt'}"/></svg>${member.invoicePaid ? 'تم الدفع' : 'لم يُدفع'}</span>
      </div>
      <div class="line-record-meta">
        <div><small>العيلة</small><strong dir="ltr">${escapeHtml(member.familyNumber)}</strong></div>
        <div><small>عدد أرقام العيلة</small><strong>${member.familyMemberCount} أرقام</strong></div>
        <div><small>الباقة</small><strong>${escapeHtml(member.gigs)} جيجا · يوم ${escapeHtml(member.cycleDay || '1')}</strong></div>
        <div class="line-profit-meta"><small>مكسب الخط</small><strong>${gain == null ? 'حدد سعر البيع' : money(gain)}</strong></div>
      </div>
      <div class="line-record-bottom">
        <span class="line-sale-note">${sale == null ? 'سعر البيع غير محدد' : `البيع ${money(sale)} · الجملة ${money(wholesale(member.gigs))}`}${discountValue(member) > 0 ? ` · خصم ${money(discountValue(member))}` : ''}</span>
        <div class="line-record-actions">
          ${!member.invoicePaid ? `<button class="btn btn-paid" type="button" onclick="markInvoicePaid('${member.familyId}','${member.id}')"><svg><use href="#i-check"/></svg> تسجيل الدفع</button>` : ''}
          <button class="member-action edit" type="button" title="تعديل الخط" onclick="editMember('${member.familyId}','${member.id}')"><svg><use href="#i-edit"/></svg></button>
          <button class="member-action delete" type="button" title="حذف الخط" onclick="requestDeleteMember('${member.familyId}','${member.id}')"><svg><use href="#i-trash"/></svg></button>
        </div>
      </div>
    </article>`;
  }).join('');
}
function setLineFilters() {
  document.getElementById('editMemberFamily')?.addEventListener('change', event => {
    const selectedFamily = data.families.find(family => family.id === event.target.value);
    if (selectedFamily?.personalCycleDay) document.getElementById('editMemberCycle').value = selectedFamily.personalCycleDay;
  });
  document.querySelectorAll('#lineFilters .filter').forEach(button => {
    button.addEventListener('click', () => {
      document.querySelectorAll('#lineFilters .filter').forEach(item => item.classList.remove('active'));
      button.classList.add('active');
      activeLineFilter = button.dataset.lineFilter;
      const host = document.getElementById('linesList');
      if (host) host.innerHTML = renderLines(activeLineFilter);
    });
  });
  document.getElementById('lineSearch')?.addEventListener('input', () => {
    const host = document.getElementById('linesList');
    if (host) host.innerHTML = renderLines(activeLineFilter);
  });
}

function renderUnpaidInvoices() {
  const unpaidMembers = allMembers().filter(member => !member.invoicePaid);
  if (!unpaidMembers.length) return `<div class="empty-state unpaid-empty"><svg><use href="#i-check"/></svg><h3>مفيش فواتير مستحقة</h3><p>كل فواتير العملاء مسددة حاليًا.</p></div>`;
  return unpaidMembers.map(member => {
    const sale = salePrice(member);
    const gain = profit(member);
    return `<article class="unpaid-invoice-card">
      <div class="unpaid-invoice-head">
        <span class="unpaid-invoice-icon"><svg><use href="#i-file"/></svg></span>
        <div class="unpaid-invoice-identity"><strong>${escapeHtml(member.customerName || 'عميل بدون اسم')}</strong><span dir="ltr">${escapeHtml(member.number)}</span><small>رقم العيلة الأساسي: <b dir="ltr">${escapeHtml(member.personalNumber || 'غير محدد')}</b></small></div>
        <span class="unpaid-pill">غير مدفوعة</span>
      </div>
      <div class="unpaid-invoice-meta"><span>${escapeHtml(member.gigs)} جيجا</span><span>دورة يوم ${escapeHtml(member.cycleDay || '1')}</span><span>المطلوب: ${sale == null ? 'سعر البيع غير محدد' : money(sale - discountValue(member))}</span></div>
      <div class="unpaid-invoice-actions">
        <button class="btn btn-soft" type="button" onclick="openFamilyDetails('${member.familyId}')">عرض العيلة</button>
        <button class="btn btn-paid" type="button" onclick="markInvoicePaid('${member.familyId}','${member.id}')"><svg><use href="#i-check"/></svg> تسجيل الدفع</button>
      </div>
    </article>`;
  }).join('');
}
async function markInvoicePaid(familyId, memberId) {
  const family = data.families.find(item => item.id === familyId);
  const member = family?.members.find(item => item.id === memberId);
  if (!member || member.invoicePaid) return;
  member.invoicePaid = true;
  await save();
  toast('تم تسجيل سداد الفاتورة');
}
function applyFamilySearch() {
  const host = document.getElementById('familiesList');
  if (host) host.innerHTML = renderFamilies(activeFamilyFilter);
}

function openFamilyDetails(familyId, returnPage = 'families') {
  const family = data.families.find(item => item.id === familyId);
  if (!family) return toast('العيلة دي مش موجودة');
  activeFamilyId = familyId;
  familyDetailsReturnPage = returnPage === 'reminders' ? 'reminders' : 'families';
  document.querySelectorAll('.page').forEach(node => node.classList.add('hidden'));
  document.getElementById('page-family-details').classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(node => node.classList.toggle('active', node.dataset.page === familyDetailsReturnPage));
  renderFamilyDetails();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderReminders() {
  const host = document.getElementById('remindersList');
  if (!host) return;
  const families = data.families.filter(f => String(f.personalNumber || '').trim()).slice().sort((a,b) => {
    const da = ['1','16'].includes(String(a.personalCycleDay)) ? Number(a.personalCycleDay) : 99;
    const db = ['1','16'].includes(String(b.personalCycleDay)) ? Number(b.personalCycleDay) : 99;
    return da - db || String(a.personalNumber).localeCompare(String(b.personalNumber), 'en');
  });
  if (!families.length) {
    host.innerHTML = '<div class="reminders-empty"><span class="reminders-empty-icon"><svg><use href="#i-calendar"/></svg></span><strong>مفيش خطوط للتذكير لسه</strong><p>أضف عيلة وسجّل رقمها الأساسي ويوم تجديد الباقة، وهتظهر هنا.</p><button class="btn btn-primary" type="button" onclick="openFamilyWizard()">إضافة عيلة</button></div>';
    return;
  }
  host.innerHTML = families.map(f => {
    const day = ['1','16'].includes(String(f.personalCycleDay)) ? String(f.personalCycleDay) : '';
    const count = Array.isArray(f.members) ? f.members.length : 0;
    return `<button class="reminder-family-card" type="button" onclick="openFamilyDetails('${f.id}','reminders')"><span class="reminder-family-icon"><svg><use href="#i-calendar"/></svg></span><span class="reminder-family-main"><strong dir="ltr">${escapeHtml(f.personalNumber)}</strong><small>${escapeHtml(f.name || 'عيلة بدون اسم')} · ${count} أرقام تابعة</small></span><span class="reminder-family-day ${day === '16' ? 'day-16' : day === '1' ? 'day-1' : 'day-unset'}">${day ? `تجديد يوم ${day}` : 'حدد يوم التجديد'}</span><svg class="reminder-chevron"><use href="#i-arrow-left"/></svg></button>`;
  }).join('');
}
function renderFamilyDetails() {
  const host = document.getElementById('familyDetailsContent');
  if (!host || !activeFamilyId) return;
  const family = data.families.find(item => item.id === activeFamilyId);
  if (!family) { activeFamilyId = null; navigate('families'); return; }
  const totalProfit = family.members.reduce((sum, member) => sum + (profit(member) ?? 0), 0);
  const unpaidCount = family.members.filter(member => !member.invoicePaid).length;
  const discountTotal = family.members.reduce((sum, member) => sum + discountValue(member), 0);
  const membersHtml = family.members.length ? family.members.map((member, index) => {
    const sale = salePrice(member);
    const gain = profit(member);
    return `<article class="member-detail-card member-tone-${index % 4}">
      <div class="member-detail-top">
       <div class="member-device-icon"><svg><use href="#i-phone"/></svg></div>
       <div class="member-detail-identity"><span class="customer-name">${escapeHtml(member.customerName || `العميل ${index + 1}`)}</span><strong dir="ltr">${escapeHtml(member.number)}</strong><span class="member-cycle-inline">تجديد يوم ${escapeHtml(member.cycleDay || '1')}</span></div>
       <div class="member-actions">
        <button class="member-action edit" type="button" title="تعديل الرقم" aria-label="تعديل الرقم ${escapeHtml(member.number)}" onclick="editMember('${family.id}','${member.id}')"><svg><use href="#i-edit"/></svg></button>
        <button class="member-action delete" type="button" title="حذف الرقم" aria-label="حذف الرقم ${escapeHtml(member.number)}" onclick="requestDeleteMember('${family.id}','${member.id}')"><svg><use href="#i-trash"/></svg></button>
       </div>
      </div>
      <div class="member-data-grid">
       <div class="member-data-chip"><span>الباقة</span><strong>${escapeHtml(member.gigs)} جيجا</strong></div>
       <div class="member-data-chip"><span>سعر الجملة</span><strong>${money(wholesale(member.gigs))}</strong></div>
       <div class="member-data-chip"><span>سعر البيع</span><strong>${sale == null ? 'غير محدد' : money(sale)}</strong></div>
       <div class="member-data-chip member-profit-chip"><span>صافي المكسب</span><strong>${gain == null ? '—' : money(gain)}</strong></div>
      </div>
      <div class="member-detail-footer">
       <span class="status ${member.invoicePaid ? 'paid' : 'unpaid'}">${member.invoicePaid ? 'الفاتورة مدفوعة' : 'الفاتورة مستحقة'}</span>
       <span class="status cycle-status">دورة يوم ${escapeHtml(member.cycleDay || '1')}</span>
       ${discountValue(member) > 0 ? `<span class="status discount">خصم ${money(discountValue(member))}</span>` : '<span class="status no-discount">بدون خصم</span>'}
      </div>
    </article>`;
  }).join('') : `<div class="details-empty"><div class="empty-glow"><svg><use href="#i-users"/></svg></div><strong>لسه مفيش خطوط في العيلة</strong><span>تقدر تضيف أرقام العملاء من تعديل العيلة.</span></div>`;
  host.innerHTML = `
   <div class="detail-page-head"><button class="detail-back" type="button" onclick="navigate(familyDetailsReturnPage)"><svg><use href="#i-arrow-left"/></svg> رجوع</button><button class="detail-edit-family" type="button" onclick="editFamily('${family.id}')"><svg><use href="#i-edit"/></svg> تعديل بيانات العيلة</button></div>
   <section class="detail-hero-card">
    <div class="detail-hero-orb orb-a"></div><div class="detail-hero-orb orb-b"></div>
    <div class="detail-hero-content"><span class="detail-kicker"><svg><use href="#i-sparkles"/></svg> رقم العيلة الأساسي</span><h1 dir="ltr">${escapeHtml(family.personalNumber)}</h1><span class="detail-cycle ${family.personalCycleDay === '16' ? 'day-16' : 'day-1'}"><svg><use href="#i-calendar"/></svg> باقة يوم ${escapeHtml(family.personalCycleDay || '—')}</span></div>
    <div class="detail-hero-icon"><svg><use href="#i-phone"/></svg></div>
   </section>
   <div class="detail-stats-grid">
    <div class="detail-stat stat-lines"><span class="detail-stat-icon"><svg><use href="#i-users"/></svg></span><strong>${family.members.length}<small>/6</small></strong><span>خطوط العملاء</span></div>
    <div class="detail-stat stat-profit"><span class="detail-stat-icon"><svg><use href="#i-chart"/></svg></span><strong>${money(totalProfit)}</strong><span>إجمالي المكسب</span></div>
    <div class="detail-stat stat-unpaid"><span class="detail-stat-icon"><svg><use href="#i-file"/></svg></span><strong>${unpaidCount}</strong><span>فواتير مستحقة</span></div>
   </div>
   <div class="detail-section-heading"><div><span>YOUR LINES</span><h2>أرقام العملاء</h2></div><span class="detail-count-pill">${family.members.length} من 6</span></div>
   <div class="detail-members-list">${membersHtml}</div>
   <div class="detail-total-strip"><span><svg><use href="#i-discount"/></svg> إجمالي الخصومات</span><strong>${money(discountTotal)}</strong></div>
   <button class="delete-family-button" type="button" onclick="requestDeleteFamily('${family.id}')"><svg><use href="#i-trash"/></svg><span>حذف العيلة بالكامل</span><small>يشمل حذف جميع أرقام العملاء التابعة لها</small></button>
  `;
}

function showConfirmDialog({ title, message, confirmLabel = 'حذف نهائي', onConfirm }) {
  pendingConfirmAction = onConfirm;
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').textContent = message;
  document.getElementById('confirmActionButton').textContent = confirmLabel;
  document.getElementById('confirmBackdrop').classList.add('show');
}
function closeConfirmDialog() {
  document.getElementById('confirmBackdrop').classList.remove('show');
  pendingConfirmAction = null;
}
async function runConfirmAction() {
  const action = pendingConfirmAction;
  closeConfirmDialog();
  if (typeof action === 'function') await action();
}
function requestDeleteMember(familyId, memberId) {
  const family = data.families.find(item => item.id === familyId);
  const member = family?.members.find(item => item.id === memberId);
  if (!family || !member) return;
  showConfirmDialog({
    title: 'حذف رقم العميل؟',
    message: `هل أنت متأكد من حذف الرقم ${member.number}؟ سيتم حذف هذا الرقم فقط من العيلة، ولن تتأثر باقي الأرقام.`,
    confirmLabel: 'احذف الرقم',
    onConfirm: async () => {
      const target = data.families.find(item => item.id === familyId);
      if (!target) return;
      target.members = target.members.filter(item => item.id !== memberId);
      await save();
      renderFamilyDetails();
      toast('تم حذف رقم العميل وتحديث الحسابات');
    }
  });
}
function requestDeleteFamily(familyId) {
  const family = data.families.find(item => item.id === familyId);
  if (!family) return;
  showConfirmDialog({
    title: 'حذف العيلة بالكامل؟',
    message: `هل أنت متأكد من حذف العيلة المرتبطة بالرقم ${family.personalNumber} وجميع أرقام العملاء (${family.members.length} رقم)؟ لا يمكن التراجع بعد التأكيد.`,
    confirmLabel: 'احذف العيلة بالكامل',
    onConfirm: async () => {
      data.families = data.families.filter(item => item.id !== familyId);
      activeFamilyId = null;
      await save();
      navigate('families');
      toast('تم حذف العيلة وجميع أرقامها');
    }
  });
}

function populateLineFamilyOptions(selectedId = '') {
  const select = document.getElementById('editMemberFamily');
  if (!select) return;
  const availableFamilies = data.families.filter(family => family.members.length < 6);
  select.innerHTML = '<option value="">اختار العيلة</option>' + availableFamilies.map(family => `<option value="${escapeHtml(family.id)}" ${family.id === selectedId ? 'selected' : ''}>${escapeHtml(family.personalNumber || family.name || 'عيلة بدون رقم')} · ${family.members.length}/6 أرقام</option>`).join('');
}
function resetMemberEditFields(family = null) {
  document.getElementById('editMemberName').value = '';
  document.getElementById('editMemberNumber').value = '';
  document.getElementById('editMemberGigs').value = '';
  document.getElementById('editMemberCycle').value = family?.personalCycleDay || '1';
  document.getElementById('editMemberDiscountEnabled').value = 'no';
  document.getElementById('editMemberDiscount').value = '0';
  document.getElementById('editMemberInvoice').value = 'no';
  document.getElementById('editMemberPaymentMethod').value = '';
  document.getElementById('editMemberTransferAmount').value = '';
  document.getElementById('editMemberSale').value = '';
  toggleMemberEditDiscount();
  updateMemberEditPreview();
}
function openNewLineModal(navigateAfterSave = false) {
  const availableFamilies = data.families.filter(family => family.members.length < 6);
  if (!availableFamilies.length) {
    if (!data.families.length) {
      toast('أضف عيلة جديدة أولًا، وبعدها اربط الخط بها.');
      navigate('families');
      return;
    }
    return toast('كل العائلات وصلت للحد الأقصى. أضف عيلة جديدة أولًا.');
  }
  editingMemberContext = { familyId: null, memberId: null, chooseFamily: true, navigateAfterSave };
  document.getElementById('memberEditTitle').textContent = 'إضافة خط جديد';
  document.getElementById('memberEditSubtitle').textContent = 'اكتب بيانات الخط واختار العيلة التي سيتبع لها.';
  document.getElementById('memberEditSubmitLabel').textContent = 'حفظ الخط';
  populateLineFamilyOptions(availableFamilies[0].id);
  document.getElementById('editMemberFamilyWrap').classList.remove('hidden');
  resetMemberEditFields(availableFamilies[0]);
  document.getElementById('memberEditBackdrop').classList.add('show');
}
function addMemberToFamily(familyId) {
  const family = data.families.find(item => item.id === familyId);
  if (!family) return toast('العيلة دي مش موجودة');
  if (family.members.length >= 6) return toast('العيلة وصلت للحد الأقصى: 6 أرقام');
  editingMemberContext = { familyId, memberId: null, chooseFamily: false, navigateAfterSave: false };
  document.getElementById('editMemberFamilyWrap').classList.add('hidden');
  document.getElementById('memberEditTitle').textContent = 'إضافة خط جديد للعيلة';
  document.getElementById('memberEditSubtitle').textContent = `إضافة رقم جديد للعيلة المرتبطة بـ ${family.personalNumber}`;
  document.getElementById('memberEditSubmitLabel').textContent = 'حفظ الرقم الجديد';
  resetMemberEditFields(family);
  document.getElementById('memberEditBackdrop').classList.add('show');
}
function editMember(familyId, memberId) {
  const family = data.families.find(item => item.id === familyId);
  const member = family?.members.find(item => item.id === memberId);
  if (!family || !member) return toast('الرقم غير موجود');
  editingMemberContext = { familyId, memberId, chooseFamily: false, navigateAfterSave: false };
  document.getElementById('editMemberFamilyWrap').classList.add('hidden');
  document.getElementById('memberEditTitle').textContent = 'تعديل بيانات الرقم';
  document.getElementById('memberEditSubtitle').textContent = 'حدّث بيانات العميل وسيتم إعادة حساب المكسب تلقائيًا';
  document.getElementById('memberEditSubmitLabel').textContent = 'حفظ التعديل';
  document.getElementById('editMemberName').value = member.customerName || '';
  document.getElementById('editMemberNumber').value = member.number || '';
  document.getElementById('editMemberGigs').value = member.gigs || '';
  document.getElementById('editMemberCycle').value = member.cycleDay || '1';
  document.getElementById('editMemberDiscountEnabled').value = member.discountEnabled ? 'yes' : 'no';
  document.getElementById('editMemberDiscount').value = member.discount || '0';
  document.getElementById('editMemberInvoice').value = member.invoicePaid ? 'yes' : 'no';
  document.getElementById('editMemberPaymentMethod').value = member.paymentMethod || '';
  document.getElementById('editMemberTransferAmount').value = member.transferAmount || '';
  document.getElementById('editMemberSale').value = member.saleOverride || '';
  toggleMemberEditDiscount();
  updateMemberEditPreview();
  document.getElementById('memberEditBackdrop').classList.add('show');
}
function closeMemberEdit() {
  document.getElementById('memberEditBackdrop').classList.remove('show');
  editingMemberContext = null;
}
function toggleMemberEditDiscount() {
  const enabled = document.getElementById('editMemberDiscountEnabled').value === 'yes';
  document.getElementById('editMemberDiscountWrap').classList.toggle('hidden', !enabled);
  updateMemberEditPreview();
}
function updateMemberEditPreview() {
  const gigs = num(document.getElementById('editMemberGigs').value);
  const discount = document.getElementById('editMemberDiscountEnabled').value === 'yes' ? num(document.getElementById('editMemberDiscount').value) : 0;
  const saleInput = document.getElementById('editMemberSale');
  const known = Object.prototype.hasOwnProperty.call(SALE_PRICES, gigs);
  document.getElementById('editMemberSaleWrap').classList.toggle('hidden', !gigs || known);
  const sale = known ? SALE_PRICES[gigs] : (saleInput.value === '' ? null : num(saleInput.value));
  document.getElementById('editPreviewWholesale').textContent = gigs ? money(wholesale(gigs)) : '—';
  document.getElementById('editPreviewSale').textContent = sale == null ? '—' : money(sale);
  document.getElementById('editPreviewProfit').textContent = !gigs || sale == null ? '—' : money(sale - discount - wholesale(gigs));
  const transferInput = document.getElementById('editMemberTransferAmount');
  const manualTransfer = document.getElementById('editMemberDiscountEnabled').value === 'yes';
  transferInput.readOnly = !manualTransfer;
  transferInput.placeholder = manualTransfer ? 'اكتب المبلغ بعد الخصم' : 'يتحدد تلقائيًا من سعر البيع';
  if (!manualTransfer) transferInput.value = sale == null ? '' : String(sale);
}
async function saveMemberEdit(event) {
  event.preventDefault();
  if (!editingMemberContext) return;
  const { familyId, memberId, chooseFamily, navigateAfterSave } = editingMemberContext;
  const selectedFamilyId = chooseFamily ? document.getElementById('editMemberFamily').value : familyId;
  const family = data.families.find(item => item.id === selectedFamilyId);
  const member = memberId ? family?.members.find(item => item.id === memberId) : null;
  if (!selectedFamilyId || !family) return toast('اختار العيلة التي سيتبع لها الخط');
  if (memberId && !member) return toast('الرقم غير موجود');
  if (!memberId && family.members.length >= 6) return toast('العيلة وصلت للحد الأقصى: 6 أرقام');
  const number = document.getElementById('editMemberNumber').value.trim();
  const gigs = document.getElementById('editMemberGigs').value.trim();
  const discountEnabled = document.getElementById('editMemberDiscountEnabled').value === 'yes';
  const saleInput = document.getElementById('editMemberSale').value.trim();
  if (!number || !gigs || num(gigs) <= 0) return toast('اكتب رقم العميل وعدد الجيجا بشكل صحيح');
  if (num(gigs) > MAX_GIGS_PER_MEMBER) return toast(`الحد الأقصى لكل خط عميل ${MAX_GIGS_PER_MEMBER} جيجا`);
  const duplicate = data.families.some(item => item.members.some(existing => existing.number === number && existing.id !== memberId));
  if (duplicate) return toast('رقم الهاتف ده مسجل بالفعل في التطبيق');
  const known = Object.prototype.hasOwnProperty.call(SALE_PRICES, num(gigs));
  if (!known && saleInput === '') return toast(`أدخل سعر البيع اليدوي لباقة ${gigs} جيجا`);
  const updatedMember = {
    id: memberId || uid(),
    customerName: document.getElementById('editMemberName').value.trim(),
    number, gigs, saleOverride: known ? '' : saleInput,
    discountEnabled, discount: discountEnabled ? (document.getElementById('editMemberDiscount').value || '0') : '0',
    invoicePaid: document.getElementById('editMemberInvoice').value === 'yes',
    cycleDay: document.getElementById('editMemberCycle').value || '1',
    paymentMethod: document.getElementById('editMemberPaymentMethod').value || '',
    transferAmount: discountEnabled
      ? document.getElementById('editMemberTransferAmount').value.trim()
      : (salePrice({ gigs, saleOverride: known ? '' : saleInput }) == null ? '' : String(salePrice({ gigs, saleOverride: known ? '' : saleInput })))
  };
  if (member) Object.assign(member, updatedMember);
  else family.members.push(updatedMember);
  closeMemberEdit();
  await save();
  if (activeFamilyId === selectedFamilyId && !document.getElementById('page-family-details').classList.contains('hidden')) renderFamilyDetails();
  if (!member && navigateAfterSave) navigate('lines');
  toast(member ? 'تم تحديث بيانات الرقم وإعادة حساب المكسب' : 'تم إضافة الخط الجديد وربطه بالعيلة بنجاح');
}

function setFamilyFilters() {
  document.querySelectorAll('#familyFilters .filter').forEach(button => {
    button.addEventListener('click', () => {
      document.querySelectorAll('#familyFilters .filter').forEach(item => item.classList.remove('active'));
      button.classList.add('active');
      activeFamilyFilter = button.dataset.filter;
      document.getElementById('familiesList').innerHTML = renderFamilies(activeFamilyFilter);
    });
  });
  document.getElementById('familySearch')?.addEventListener('input', applyFamilySearch);
}
function memberEntryMarkup(index, member={}) {
  const customerName = escapeHtml(member.customerName || '');
  const number = escapeHtml(member.number || '');
  const gigs = escapeHtml(member.gigs || '');
  const saleOverride = escapeHtml(member.saleOverride || '');
  const discount = escapeHtml(member.discount ?? '0');
  const discountEnabled = Boolean(member.discountEnabled);
  const invoicePaid = Boolean(member.invoicePaid);
  const cycleDay = String(member.cycleDay || '1');
  const paymentMethod = String(member.paymentMethod || '');
  const transferAmount = escapeHtml(member.transferAmount ?? '');
  return `<div class="member-entry" data-member-entry data-member-id="${escapeHtml(member.id || '')}">
    <div class="member-entry-head"><strong>رقم العميل ${index + 1}</strong>${index > 0 ? `<button class="remove-member" type="button" onclick="removeMemberRow(this)">حذف الرقم</button>` : ''}</div>
    <div class="member-fields">
      <div class="field"><label>اسم العميل</label><input data-field="customerName" type="text" autocomplete="name" placeholder="اسم العميل" value="${customerName}"></div>
      <div class="field"><label>رقم العميل</label><input data-field="number" type="tel" inputmode="tel" autocomplete="tel" placeholder="01xxxxxxxxx" value="${number}"></div>
      <div class="field"><label>الجيجات المخصصة (حتى 200)</label><input data-field="gigs" type="number" min="1" max="200" step="1" inputmode="numeric" placeholder="من 1 إلى 200" value="${gigs}" oninput="updateFamilyPreviews()"></div>
      <div class="field"><label>هل يوجد خصم؟</label><select data-field="discountEnabled" onchange="toggleDiscountField(this);updateFamilyPreviews()"><option value="no" ${discountEnabled?'':'selected'}>مفيش خصم</option><option value="yes" ${discountEnabled?'selected':''}>فيه خصم</option></select></div>
      <div class="field ${discountEnabled?'':'hidden'}" data-discount-field><label>قيمة الخصم بالجنيه</label><input data-field="discount" type="number" min="0" step="0.01" inputmode="decimal" value="${discount}" oninput="updateFamilyPreviews()"></div>
      <div class="field"><label>حالة الفاتورة</label><select data-field="invoicePaid"><option value="no" ${invoicePaid?'':'selected'}>لسه مدفعتش</option><option value="yes" ${invoicePaid?'selected':''}>مدفوعة</option></select></div>
      <div class="field"><label>طريقة التحويل</label><select data-field="paymentMethod"><option value="" ${paymentMethod?'':'selected'}>لم يحدد</option><option value="instapay" ${paymentMethod==='instapay'?'selected':''}>إنستا باي</option><option value="vodafone" ${paymentMethod==='vodafone'?'selected':''}>فودافون كاش</option></select></div>
      <div class="field"><label>المبلغ المحوّل بالجنيه</label><input data-field="transferAmount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="يتحدد تلقائيًا من سعر البيع" value="${transferAmount}" ${discountEnabled?'':'readonly'}></div>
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
  const membersHeading = document.querySelector('.members-heading');
  const membersEditor = document.getElementById('familyMembersEditor');
  const addMemberButton = document.getElementById('addMemberRowButton');
  [membersHeading, membersEditor, addMemberButton].forEach(element => element?.classList.toggle('hidden', !family));
  const rows = family?.members?.length ? family.members : (family ? [{}] : []);
  membersEditor.innerHTML = rows.map((m,index) => memberEntryMarkup(index,m)).join('');
  if (family) {
    updateFamilyPreviews();
    refreshMemberCount();
  }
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
  const transferInput = row.querySelector('[data-field="transferAmount"]');
  transferInput.readOnly = select.value !== 'yes';
  transferInput.placeholder = select.value === 'yes' ? 'اكتب المبلغ بعد الخصم' : 'يتحدد تلقائيًا من سعر البيع';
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
    const transferInput = row.querySelector('[data-field="transferAmount"]');
    const manualTransfer = discountEnabled;
    transferInput.readOnly = !manualTransfer;
    transferInput.placeholder = manualTransfer ? 'اكتب المبلغ بعد الخصم' : 'يتحدد تلقائيًا من سعر البيع';
    if (!manualTransfer) transferInput.value = sale == null ? '' : String(sale);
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
  if (!personalNumber) return toast('اكتب رقم خطك الأساسي');
  if (!personalCycleDay) return toast('اختار يوم تجديد خطك الأساسي: يوم 1 أو يوم 16');

  const family = editingFamilyId ? data.families.find(f => f.id === editingFamilyId) : null;
  if (editingFamilyId && !family) return toast('العيلة المطلوبة غير موجودة.');

  if (family) {
    const rows = [...document.querySelectorAll('[data-member-entry]')];
    if (!rows.length || rows.length > 6) return toast('العيلة يمكن أن تضم حتى 6 أرقام عملاء');
    const members = [];
    for (const row of rows) {
      const get = key => row.querySelector(`[data-field="${key}"]`)?.value ?? '';
      const number = get('number').trim();
      const gigs = get('gigs').trim();
      const customerName = get('customerName').trim();
      if (!number && !gigs && !customerName) continue;
      if (!number || !gigs || num(gigs) <= 0) return toast('أكمل رقم العميل وعدد الجيجا لكل رقم');
      if (num(gigs) > MAX_GIGS_PER_MEMBER) return toast(`الحد الأقصى لكل رقم عميل ${MAX_GIGS_PER_MEMBER} جيجا`);
      const discountEnabled = get('discountEnabled') === 'yes';
      const saleOverride = get('saleOverride').trim();
      if (!Object.prototype.hasOwnProperty.call(SALE_PRICES,num(gigs)) && saleOverride === '') return toast(`أدخل سعر البيع اليدوي لباقة ${gigs} جيجا`);
      members.push({
        id: row.dataset.memberId || uid(), customerName, number, gigs, saleOverride: Object.prototype.hasOwnProperty.call(SALE_PRICES,num(gigs)) ? '' : saleOverride,
        discountEnabled, discount: discountEnabled ? (get('discount') || '0') : '0',
        invoicePaid: get('invoicePaid') === 'yes', cycleDay: get('cycleDay') || '1',
        paymentMethod: get('paymentMethod') || '', transferAmount: discountEnabled ? get('transferAmount').trim() : (salePrice({ gigs, saleOverride: Object.prototype.hasOwnProperty.call(SALE_PRICES,num(gigs)) ? '' : saleOverride }) == null ? '' : String(salePrice({ gigs, saleOverride: Object.prototype.hasOwnProperty.call(SALE_PRICES,num(gigs)) ? '' : saleOverride })))
      });
    }
    Object.assign(family, { name: personalNumber, personalNumber, personalCycleDay, members });
  } else {
    data.families.push({ id: uid(), name: personalNumber, personalNumber, personalCycleDay, members: [] });
  }

  const wasEditing = Boolean(family);
  const savedFamilyId = family?.id || data.families[data.families.length - 1]?.id;
  closeFamilyWizard();
  save();
  if (wasEditing && savedFamilyId) openFamilyDetails(savedFamilyId);
  else navigate('families');
  toast(wasEditing ? 'تم تحديث بيانات الخط الأساسي وأرقام العملاء' : 'تم إضافة الخط الأساسي بنجاح. يمكنك إضافة أرقام العملاء لاحقًا من تعديل العيلة.');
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
function updateAdminEntry(visible) {
  const row = document.getElementById('adminSettingRow');
  if (row) row.classList.toggle('hidden', !visible);
  const storeRow = document.getElementById('storeOrdersSettingRow');
  if (storeRow) storeRow.classList.toggle('hidden', !visible);
}

function startStoreOrderMonitor() {
  if (!currentUser || (currentUser.email || '').toLowerCase() !== ADMIN_EMAIL || !currentUser.emailVerified) return;
  if (storeOrdersUnsubscribe || !window.flexStoreAdmin?.watchOrders) return;
  let firstSnapshot = true;
  storeOrdersUnsubscribe = window.flexStoreAdmin.watchOrders(orders => {
    const previousIds = storeOrderSeenIds || new Set();
    const nextIds = new Set(orders.map(order => order.id));
    if (!firstSnapshot) orders.filter(order => !previousIds.has(order.id)).forEach(order => notifyNewStoreOrder(order));
    firstSnapshot = false;
    storeOrderSeenIds = nextIds;
    storeOrdersCache = orders;
    renderStoreOrdersStats();
    if (!document.getElementById('page-storeOrders')?.classList.contains('hidden')) renderStoreOrders();
  }, error => {
    console.error('Store order monitor failed', error);
    if (storeOrdersUnsubscribe) { storeOrdersUnsubscribe(); storeOrdersUnsubscribe = null; }
    storeOrdersLastError = error;
    if (!document.getElementById('page-storeOrders')?.classList.contains('hidden')) {
      setStoreOrdersConnection('is-error', 'تعذر الاتصال');
      const host = document.getElementById('storeOrdersList');
      if (host) host.innerHTML = `<div class="store-orders-empty store-orders-error"><div class="store-empty-icon">!</div><h3>تعذر تحميل طلبات المتجر</h3><p>${escapeHtml(storeOrdersPermissionMessage(error))}</p><small>رمز الخطأ: ${escapeHtml(error?.code || 'غير متاح')}</small><button class="btn btn-primary" type="button" onclick="refreshStoreOrders(true)">إعادة الاتصال</button></div>`;
    }
  });
}

function renderStoreCustomerRequests() {
  const host = document.getElementById('storeCustomerRequestsList');
  const count = document.getElementById('storeCustomerRequestsCount');
  if (!host) return;
  const requests = storeCustomerRequestsCache || [];
  if (count) count.textContent = requests.length + ' حساب بانتظار المراجعة أو إعادة التواصل';
  if (!requests.length) {
    host.innerHTML = '<div class="store-customer-requests-empty">لا توجد طلبات تفعيل معلّقة حاليًا.</div>';
    return;
  }
  host.innerHTML = requests.map(account => {
    const phone = String(account.phone || '');
    const waPhone = phone.startsWith('0') ? '20' + phone.slice(1) : phone;
    const waMessage = encodeURIComponent('مرحبًا، بخصوص طلب تفعيل حساب Flexi Net Store.');
    const date = formatAdminDate(account.createdAt);
    const status = account.activationStatus === 'rejected' ? 'مرفوض — ينتظر التواصل' : 'بانتظار التحقق';
    return '<article class="store-customer-request">' +
      '<div class="store-customer-request-info"><strong>' + escapeHtml(account.displayName || 'عميل جديد') + '</strong>' +
      '<bdi>' + escapeHtml(phone) + '</bdi><small>' + escapeHtml(date) + ' · ' + status + '</small></div>' +
      '<div class="store-customer-request-actions">' +
      '<a class="btn btn-soft" href="https://wa.me/' + encodeURIComponent(waPhone) + '?text=' + waMessage + '" target="_blank" rel="noopener">فتح واتساب</a>' +
      '<button class="btn btn-primary" type="button" onclick="setStoreCustomerActivation(\'' + escapeHtml(account.uid) + '\',\'active\')">تفعيل الحساب</button>' +
      '<button class="btn btn-soft" type="button" onclick="setStoreCustomerActivation(\'' + escapeHtml(account.uid) + '\',\'rejected\')">رفض</button>' +
      '</div></article>';
  }).join('');
}
async function refreshStoreCustomerAccounts() {
  if (!currentUser || (currentUser.email || '').toLowerCase() !== ADMIN_EMAIL) return;
  const host = document.getElementById('storeCustomerRequestsList');
  if (!host) return;
  if (!window.flexStoreAdmin?.listStoreCustomerAccounts) {
    host.textContent = 'حدّث ملف auth.js لعرض طلبات التفعيل.';
    return;
  }
  host.innerHTML = '<div class="store-customer-requests-empty">جارٍ تحميل طلبات التفعيل…</div>';
  try {
    storeCustomerRequestsCache = await window.flexStoreAdmin.listStoreCustomerAccounts();
    renderStoreCustomerRequests();
  } catch (error) {
    console.error('Customer activation requests failed', error);
    host.innerHTML = '<div class="store-customer-requests-empty">تعذر تحميل الحسابات. تأكد من تأكيد بريد المدير ونشر قواعد حسابات المتجر.</div>';
  }
}
async function setStoreCustomerActivation(uid, status) {
  const account = storeCustomerRequestsCache.find(item => item.uid === uid);
  if (!account) return toast('لم نعثر على طلب التفعيل.');
  const action = status === 'active' ? 'تفعيل حساب' : 'رفض طلب تفعيل';
  if (!window.confirm('هل راجعت أن رسالة واتساب وصلت من نفس رقم الحساب؟ هل تريد ' + action + ' ' + (account.phone || '') + '؟')) return;
  try {
    await window.flexStoreAdmin.setStoreCustomerActivation(uid, status);
    toast(status === 'active' ? 'تم تفعيل الحساب. العميل يقدر يدخل الآن.' : 'تم رفض طلب التفعيل.');
    await refreshStoreCustomerAccounts();
  } catch (error) {
    console.error('Could not update customer activation', error);
    toast(error.message || 'تعذر تحديث حالة الحساب.');
  }
}

async function openStoreOrders() {
  if (!currentUser || (currentUser.email || '').toLowerCase() !== ADMIN_EMAIL) return toast('طلبات المتجر متاحة لحساب المدير فقط.');
  navigate('storeOrders');
  await refreshStoreOrders(true);
  await refreshStoreCustomerAccounts();
}

function setStoreOrdersConnection(state, message) {
  const pill = document.getElementById('storeOrdersConnectionStatus');
  if (!pill) return;
  pill.className = `store-connection-pill ${state}`;
  pill.innerHTML = `<i></i>${escapeHtml(message)}`;
}

function storeOrdersPermissionMessage(error) {
  const code = String(error?.code || '');
  if (code.includes('permission-denied')) return 'Firebase رفض الوصول. تأكد أنك داخل بالحساب الإداري الصحيح وأن بريده مؤكد، وأن قواعد Firestore المنشورة تسمح للمدير بقراءة طلبات المتجر.';
  if (code.includes('failed-precondition')) return 'قاعدة Firestore أوقفت الاستعلام بسبب شرط غير مكتمل. راجع تفاصيل الخطأ في وحدة تحكم المتصفح.';
  if (code.includes('unavailable') || code.includes('network')) return 'الاتصال بقاعدة البيانات غير متاح حاليًا. افحص الإنترنت ثم أعد المحاولة.';
  if (code.includes('unauthenticated')) return 'انتهت جلسة تسجيل الدخول. سجّل الدخول مرة أخرى بحساب المدير.';
  return error?.message || 'تعذر تحميل الطلبات. أعد المحاولة بعد التأكد من اتصال Firebase.';
}

async function refreshStoreOrders(forceReconnect = false) {
  if (!currentUser || (currentUser.email || '').toLowerCase() !== ADMIN_EMAIL) return toast('طلبات المتجر متاحة لحساب المدير فقط.');
  const host = document.getElementById('storeOrdersList');
  if (!host) return;
  const verifyNotice = document.getElementById('storeAdminVerificationNotice');
  setStoreOrdersConnection('is-loading', 'جارٍ الاتصال');
  try {
    const verified = window.flexAdminStore?.refreshCurrentUser
      ? await window.flexAdminStore.refreshCurrentUser()
      : Boolean(currentUser.emailVerified);
    currentUser = { ...currentUser, emailVerified: Boolean(verified) };
    if (!verified) {
      if (storeOrdersUnsubscribe) { storeOrdersUnsubscribe(); storeOrdersUnsubscribe = null; }
      verifyNotice?.classList.remove('hidden');
      setStoreOrdersConnection('is-warning', 'البريد غير مؤكد');
      host.innerHTML = '<div class="store-orders-empty"><div class="store-empty-icon">✉</div><h3>أكد بريد المدير أولًا</h3><p>افتح رسالة Firebase المرسلة إلى بريد المدير، واضغط رابط التأكيد، ثم ارجع واضغط «أكدت البريد؟ تحديث».</p></div>';
      renderStoreOrdersStats();
      return;
    }
    verifyNotice?.classList.add('hidden');
    if (!window.flexStoreAdmin?.watchOrders) {
      setStoreOrdersConnection('is-error', 'الخدمة غير جاهزة');
      host.innerHTML = '<div class="store-orders-empty"><div class="store-empty-icon">!</div><h3>خدمة طلبات المتجر غير جاهزة</h3><p>ملف Firebase لم يحمّل خدمة الإدارة. تأكد من رفع auth.js المحدّث ثم أعد تحميل الصفحة.</p></div>';
      return;
    }
    if (storeOrdersUnsubscribe) {
      if (!forceReconnect) { renderStoreOrders(); return; }
      storeOrdersUnsubscribe();
      storeOrdersUnsubscribe = null;
    }
    setStoreOrdersConnection('is-loading', 'جارٍ تحميل الطلبات');
    host.innerHTML = '<div class="admin-loading">جارٍ تحميل أحدث الطلبات من Firebase…</div>';
    let firstSnapshot = storeOrderSeenIds === null;
    storeOrdersUnsubscribe = window.flexStoreAdmin.watchOrders(orders => {
      const previousIds = storeOrderSeenIds || new Set();
      const nextIds = new Set(orders.map(order => order.id));
      if (!firstSnapshot) {
        orders.filter(order => !previousIds.has(order.id)).forEach(notifyNewStoreOrder);
      }
      firstSnapshot = false;
      storeOrderSeenIds = nextIds;
      storeOrdersLastError = null;
      storeOrdersCache = orders;
      setStoreOrdersConnection('is-connected', 'متصل · تحديث مباشر');
      renderStoreOrders();
    }, error => {
      console.error('Store order listener failed', error);
      storeOrdersLastError = error;
      if (storeOrdersUnsubscribe) { storeOrdersUnsubscribe(); storeOrdersUnsubscribe = null; }
      setStoreOrdersConnection('is-error', 'تعذر الاتصال');
      host.innerHTML = `<div class="store-orders-empty store-orders-error"><div class="store-empty-icon">!</div><h3>تعذر تحميل طلبات المتجر</h3><p>${escapeHtml(storeOrdersPermissionMessage(error))}</p><small>رمز الخطأ: ${escapeHtml(error?.code || 'غير متاح')}</small><button class="btn btn-primary" type="button" onclick="refreshStoreOrders(true)">إعادة الاتصال</button></div>`;
      renderStoreOrdersStats();
    });
  } catch (error) {
    console.error('Store order refresh failed', error);
    storeOrdersLastError = error;
    setStoreOrdersConnection('is-error', 'فشل التحديث');
    host.innerHTML = `<div class="store-orders-empty store-orders-error"><div class="store-empty-icon">!</div><h3>لم نتمكن من فتح لوحة الطلبات</h3><p>${escapeHtml(storeOrdersPermissionMessage(error))}</p><small>رمز الخطأ: ${escapeHtml(error?.code || 'غير متاح')}</small><button class="btn btn-primary" type="button" onclick="refreshStoreOrders(true)">حاول مرة أخرى</button></div>`;
  }
}

async function refreshStoreAdminVerification() {
  try {
    const verified = await window.flexAdminStore.refreshCurrentUser();
    currentUser = { ...currentUser, emailVerified: Boolean(verified) };
    if (!verified) return toast('لسه البريد غير مؤكد. افتح رسالة Firebase واضغط رابط التأكيد.');
    document.getElementById('storeAdminVerificationNotice')?.classList.add('hidden');
    toast('تم تأكيد البريد بنجاح. جاري تحميل طلبات المتجر.');
    await refreshStoreOrders(true);
  } catch (error) {
    console.error('Store admin verification refresh failed', error);
    toast(error.message || 'تعذر تحديث حالة البريد.');
  }
}

function setStoreOrderSearch(value) {
  storeOrdersSearch = String(value || '').trim().toLocaleLowerCase('ar');
  renderStoreOrders();
}
function clearStoreOrderSearch() {
  storeOrdersSearch = '';
  const input = document.getElementById('storeOrderSearch');
  if (input) input.value = '';
  renderStoreOrders();
}

async function notifyNewStoreOrder(order) {
  const message = `طلب جديد من ${order.customerName || 'عميل'} — ${order.packageGb || ''} جيجا`;
  toast(message);
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const options = {
    body: `${message}\nكود الطلب: ${order.orderCode || order.id}`,
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: `store-order-${order.id}`,
    renotify: true,
    data: { orderId: order.id, url: './?open=storeOrders' }
  };
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.ready;
      if (registration?.showNotification) {
        await registration.showNotification('طلب جديد — Flexi Net Store', options);
        return;
      }
    }
    new Notification('طلب جديد — Flexi Net Store', options);
  } catch (error) {
    console.warn('Browser notification failed', error);
  }
}

async function enableStoreOrderNotifications() {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    return toast('المتصفح لا يدعم إشعارات الويب. جرّب Chrome على Android أو أضف FlexDesk للشاشة الرئيسية على iPhone.');
  }
  try {
    if (Notification.permission !== 'granted') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('لم تسمح بالإشعارات. فعّلها من إعدادات الموقع في المتصفح.');
    }
    if (window.flexStoreAdmin?.enablePushNotifications) {
      try {
        await window.flexStoreAdmin.enablePushNotifications();
        toast('تم تسجيل هذا الموبايل لإشعارات الطلبات. ستصل الإشعارات بالخلفية بعد نشر خدمة الإرسال على Firebase.');
      } catch (pushError) {
        console.warn('Background push setup is not complete; keeping foreground notifications enabled.', pushError);
        toast('تم السماح بإشعارات الموبايل. التنبيه أثناء فتح FlexDesk جاهز؛ إشعارات إغلاق التطبيق تحتاج إكمال نشر خدمة Push على Firebase.');
      }
    } else {
      toast('تم السماح بإشعارات الموبايل. التنبيه أثناء فتح FlexDesk جاهز.');
    }
    startStoreOrderMonitor();
  } catch (error) {
    console.warn('Could not enable mobile order notifications', error);
    toast(error?.message || 'تعذر تفعيل إشعارات الطلبات. راجع إعدادات المتصفح.');
  }
}

function setStoreOrderFilter(filter) {
  storeOrdersFilter = filter;
  document.querySelectorAll('[data-store-filter]').forEach(button => button.classList.toggle('active', button.dataset.storeFilter === filter));
  renderStoreOrders();
}

function storeOrderStatusText(status) {
  return ({
    pending_review: 'بانتظار مراجعة الدفع',
    payment_verified: 'تم تأكيد الدفع — جاري التنفيذ',
    completed: 'تم تنفيذ الطلب',
    rejected: 'مرفوض'
  })[status] || 'حالة غير معروفة';
}

function renderStoreOrdersStats() {
  const orders = storeOrdersCache || [];
  const pending = orders.filter(order => order.status === 'pending_review').length;
  const verified = orders.filter(order => order.status === 'payment_verified').length;
  const completed = orders.filter(order => order.status === 'completed').length;
  const collected = orders.filter(order => ['payment_verified','completed'].includes(order.status) && !order.isFreeRedemption)
    .reduce((sum, order) => sum + num(order.totalDue), 0);
  const set = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
  set('storeAllCount', orders.length);
  set('storePendingCount', pending);
  set('storeVerifiedCount', verified);
  set('storeCompletedCount', completed);
  set('storeCollectedTotal', money(collected));
  const badge = document.getElementById('storeOrdersBadge');
  if (badge) { badge.textContent = pending; badge.classList.toggle('hidden', pending === 0); }
}

function renderStoreOrders() {
  const orders = storeOrdersCache || [];
  renderStoreOrdersStats();
  const host = document.getElementById('storeOrdersList');
  if (!host) return;
  const query = storeOrdersSearch;
  const shown = orders.filter(order => {
    const statusMatch = storeOrdersFilter === 'all' || order.status === storeOrdersFilter;
    if (!statusMatch) return false;
    if (!query) return true;
    const haystack = [order.orderCode, order.id, order.customerName, order.customerPhone, order.packageGb, order.paymentMethod]
      .map(value => String(value ?? '').toLocaleLowerCase('ar')).join(' ');
    return haystack.includes(query);
  });
  const resultsCount = document.getElementById('storeOrdersResultsCount');
  if (resultsCount) resultsCount.textContent = `${shown.length} طلب ظاهر من ${orders.length} طلب محمّل`;
  if (!shown.length) {
    host.innerHTML = `<div class="store-orders-empty"><div class="store-empty-icon">${query ? '⌕' : '✓'}</div><h3>${query ? 'لا توجد نتائج مطابقة' : 'لا توجد طلبات في هذا القسم'}</h3><p>${query ? 'جرّب البحث بكود الطلب أو رقم الهاتف أو اسم العميل.' : 'عندما يرسل عميل طلبًا من Flexi Net Store سيظهر هنا تلقائيًا.'}</p>${query ? '<button class="btn btn-soft" type="button" onclick="clearStoreOrderSearch()">مسح البحث</button>' : ''}</div>`;
    return;
  }
  host.innerHTML = shown.map(order => {
    const method = order.paymentMethod === 'instapay' ? 'InstaPay' : order.paymentMethod === 'vodafone_cash' ? 'Vodafone Cash' : order.paymentMethod === 'reward' ? 'مكافأة مجانية' : 'غير محدد';
    const date = formatAdminDate(order.createdAt);
    const packageLabel = order.packageGb ? `${escapeHtml(order.packageGb)} GB` : escapeHtml(order.productName || order.serviceName || 'خدمة رقمية');
    const discountAmount = Number(order.orderDiscount ?? order.welcomeDiscount ?? 0);
    const discountLabel = order.discountType === 'per_order' ? 'خصم الطلب' : (Number(order.welcomeDiscount || 0) > 0 ? 'خصم ترحيبي' : 'خصم');
    const discountText = discountAmount > 0 ? `<span class="store-order-discount">${discountLabel}: ${money(discountAmount)}</span>` : '';
    const freeText = order.isFreeRedemption ? '<span class="store-order-callout">طلب مكافأة مجانية — راجع رصيد العميل قبل الاعتماد.</span>' : '';
    const monthlyText = order.monthlySubscription ? '<span class="store-order-monthly">اشتراك شهري — يُحتسب ضمن مكافأة 5 شهور متتالية بعد اكتمال التنفيذ.</span>' : '';
    const receiptButton = order.receiptPath
      ? `<button class="btn btn-soft" type="button" onclick="viewStoreReceipt('${escapeHtml(order.id)}')">عرض الإيصال</button>`
      : (order.isFreeRedemption ? '<span class="store-order-receipt-note">لا يلزم إيصال لهذا الطلب</span>' : '<span class="store-order-receipt-note">الإيصال يُستلم عبر واتساب</span>');
    const phone = String(order.customerPhone || '').replace(/\D/g, '');
    const whatsappPhone = phone.startsWith('0') ? `2${phone}` : phone;
    const whatsappLink = whatsappPhone ? `https://wa.me/${whatsappPhone}` : 'https://wa.me/';
    let actions = '';
    if (order.status === 'pending_review' && !order.isFreeRedemption) actions = `<button class="btn btn-primary" type="button" onclick="verifyStorePayment('${escapeHtml(order.id)}')">تأكيد وصول المبلغ</button><button class="btn btn-danger" type="button" onclick="rejectStoreOrder('${escapeHtml(order.id)}')">رفض الطلب</button>`;
    else if (order.status === 'pending_review' && order.isFreeRedemption) actions = `<button class="btn btn-primary" type="button" onclick="completeStoreOrder('${escapeHtml(order.id)}')">اعتماد وتنفيذ المكافأة</button><button class="btn btn-danger" type="button" onclick="rejectStoreOrder('${escapeHtml(order.id)}')">رفض الطلب</button>`;
    else if (order.status === 'payment_verified') actions = `<button class="btn btn-primary" type="button" onclick="completeStoreOrder('${escapeHtml(order.id)}')">تم التنفيذ</button><button class="btn btn-danger" type="button" onclick="rejectStoreOrder('${escapeHtml(order.id)}')">إلغاء الطلب</button>`;
    const paymentStatus = order.isFreeRedemption ? 'لا يتطلب دفعًا' : (order.paymentStatus === 'verified' ? 'تم تأكيد التحويل' : order.status === 'pending_review' ? 'بانتظار مراجعة التحويل' : '—');
    return `<article class="store-order-card store-order-card-pro">
      <div class="store-order-card-head"><div class="store-order-customer"><span class="store-order-code">رقم الطلب · #${escapeHtml(order.orderCode || order.id.slice(-8).toUpperCase())}</span><strong>${escapeHtml(order.customerName || 'بدون اسم')}</strong><a class="store-order-phone" href="${whatsappLink}" target="_blank" rel="noopener" dir="ltr">${escapeHtml(order.customerPhone || '—')}</a></div><span class="store-order-state state-${escapeHtml(order.status || 'pending_review')}">${storeOrderStatusText(order.status)}</span></div>
      <div class="store-order-details-grid"><div><small>الباقة</small><b>${packageLabel}</b></div><div><small>طريقة الدفع</small><b>${method}</b></div><div><small>المبلغ المطلوب</small><b class="store-order-amount">${money(order.totalDue)}</b></div><div><small>تاريخ الطلب</small><b>${escapeHtml(date)}</b></div></div>
      <div class="store-order-payment-line"><span>حالة التحويل</span><b>${paymentStatus}</b></div>
      ${discountText}${freeText}${monthlyText}
      <div class="store-order-actions store-order-actions-pro">${receiptButton}<a class="btn btn-soft" href="${whatsappLink}" target="_blank" rel="noopener">مراسلة العميل واتساب</a><button class="btn btn-soft" type="button" onclick="copyStoreOrderCode('${escapeHtml(order.orderCode || order.id)}')">نسخ الكود</button>${actions}</div>
    </article>`;
  }).join('');
}

function copyStoreOrderCode(code) {
  const value = String(code || '');
  if (!value) return;
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(value).then(() => toast('تم نسخ كود الطلب.')).catch(() => toast(`كود الطلب: ${value}`));
  else toast(`كود الطلب: ${value}`);
}

async function viewStoreReceipt(orderId) {
  const order = storeOrdersCache.find(item => item.id === orderId);
  if (!order?.receiptPath) return toast('لا يوجد إيصال مرفوع لهذا الطلب.');
  try {
    const url = await window.flexStoreAdmin.getReceiptUrl(order.receiptPath);
    window.open(url, '_blank', 'noopener');
  } catch (error) {
    console.error('Receipt open failed', error);
    toast('تعذر فتح الإيصال. راجع صلاحيات Firebase Storage أو اطلب من العميل إعادة إرساله عبر واتساب.');
  }
}

async function verifyStorePayment(orderId) {
  if (!window.flexStoreAdmin) return;
  try {
    await window.flexStoreAdmin.setPaymentVerified(orderId);
    toast('تم تسجيل تأكيد وصول المبلغ. نفّذ الباقة ثم اضغط «تم التنفيذ».');
  } catch (error) {
    console.error(error);
    toast(error?.message || 'تعذر تحديث الطلب.');
  }
}

async function completeStoreOrder(orderId) {
  if (!window.flexStoreAdmin) return;
  try {
    await window.flexStoreAdmin.completeOrder(orderId);
    toast('تم تسجيل تنفيذ الطلب وتحديث مكافآت العميل.');
  } catch (error) {
    console.error(error);
    toast(error?.message || 'تعذر اعتماد التنفيذ. راجع حالة الدفع والمكافآت.');
  }
}

async function rejectStoreOrder(orderId) {
  const order = storeOrdersCache.find(item => item.id === orderId);
  if (!order) return;
  if (!window.confirm(`تأكيد رفض الطلب ${order.orderCode || orderId.slice(-8)}؟`)) return;
  try {
    await window.flexStoreAdmin.rejectOrder(orderId);
    toast('تم رفض الطلب وتحديث حالته للعميل.');
  } catch (error) {
    console.error(error);
    toast(error?.message || 'تعذر رفض الطلب.');
  }
}

function formatAdminDate(value) {
  if (!value) return '—';
  const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ar-EG', { dateStyle:'medium', timeStyle:'short' });
}
function openAdminPanel() {
  if (!currentUser || (currentUser.email || '').toLowerCase() !== ADMIN_EMAIL) return toast('لوحة الإدارة مخصصة لبريد المدير فقط.');
  navigate('admin');
  const verified = Boolean(currentUser.emailVerified);
  document.getElementById('adminVerificationNotice').classList.toggle('hidden', verified);
  if (verified) refreshAdminUsers();
  else {
    document.getElementById('adminUsersCount').textContent = '—';
    document.getElementById('adminUsersList').innerHTML = '<div class="admin-loading">أكد بريد المدير أولًا حتى نقدر نعرض المستخدمين.</div>';
  }
}
async function refreshAdminUsers() {
  if (!currentUser || (currentUser.email || '').toLowerCase() !== ADMIN_EMAIL) return toast('غير مسموح بفتح لوحة الإدارة.');
  if (!currentUser.emailVerified) {
    document.getElementById('adminVerificationNotice').classList.remove('hidden');
    document.getElementById('adminUsersList').innerHTML = '<div class="admin-loading">أكد بريد المدير أولًا حتى نقدر نعرض المستخدمين.</div>';
    return;
  }
  const host = document.getElementById('adminUsersList');
  host.innerHTML = '<div class="admin-loading">جارٍ تحميل حسابات المستخدمين…</div>';
  try {
    const users = await window.flexAdminStore.listUsers();
    users.sort((a,b) => {
      const aa = a.lastLoginAt?.toMillis?.() ?? 0;
      const bb = b.lastLoginAt?.toMillis?.() ?? 0;
      return bb - aa;
    });
    adminUsersCache = users;
    document.getElementById('adminUsersCount').textContent = users.length;
    if (!users.length) {
      host.innerHTML = '<div class="admin-loading">لسه مفيش ملفات مستخدمين. الحسابات هتظهر هنا لما أصحابها يسجلوا الدخول بعد التحديث.</div>';
      return;
    }
    host.innerHTML = users.map((item,index) => {
      const blocked = item.blocked === true;
      const isSelf = item.uid === currentUser.uid;
      return `<article class="admin-user-card">
        <div class="admin-user-head"><span class="admin-avatar"><svg><use href="#i-user"/></svg></span><div class="admin-user-info"><strong>${escapeHtml(item.email || 'بريد غير متاح')}</strong><small>${escapeHtml(item.displayName || 'مستخدم FlexDesk')} · ${isSelf ? 'حساب المدير' : 'حساب مستخدم'}</small></div><span class="admin-status ${blocked ? 'blocked' : 'active'}">${blocked ? 'موقوف' : 'نشط'}</span></div>
        <div class="admin-user-dates"><span>التسجيل: ${escapeHtml(formatAdminDate(item.createdAt))}</span><span>آخر دخول: ${escapeHtml(formatAdminDate(item.lastLoginAt))}</span></div>
        <div class="admin-user-actions">
          <button class="btn btn-reset" type="button" data-admin-action="reset" data-user-index="${index}"><svg><use href="#i-mail"/></svg> إرسال رابط تغيير كلمة المرور</button>
          ${isSelf ? '<span class="admin-self-note">لا يمكن إيقاف حساب المدير</span>' : `<button class="btn ${blocked ? 'btn-unblock' : 'btn-block'}" type="button" data-admin-action="${blocked ? 'unblock' : 'block'}" data-user-index="${index}"><svg><use href="#i-${blocked ? 'check' : 'lock'}"/></svg>${blocked ? 'إعادة تفعيل الوصول' : 'إيقاف الوصول'}</button>`}
        </div>
      </article>`;
    }).join('');
  } catch (error) {
    console.error('Admin user list failed', error);
    host.innerHTML = `<div class="admin-loading admin-error">${escapeHtml(error.message || 'تعذر تحميل المستخدمين. راجع قواعد Firestore وتأكيد بريد المدير.')}</div>`;
    document.getElementById('adminUsersCount').textContent = '—';
  }
}
async function handleAdminUserAction(button) {
  const index = Number(button.dataset.userIndex);
  const selected = adminUsersCache[index];
  if (!selected || !currentUser) return;
  const action = button.dataset.adminAction;
  if (action === 'reset') {
    if (!window.confirm(`إرسال رابط تغيير كلمة المرور إلى ${selected.email}؟`)) return;
    button.disabled = true;
    try {
      await window.flexAdminStore.sendResetEmail(selected.email);
      toast(`تم إرسال رابط تغيير كلمة المرور إلى ${selected.email}`);
    } catch (error) {
      console.error('Admin password reset failed', error);
      toast(error.message || 'تعذر إرسال رسالة تغيير كلمة المرور.');
    } finally { button.disabled = false; }
    return;
  }
  const willBlock = action === 'block';
  const prompt = willBlock
    ? `تأكيد إيقاف وصول ${selected.email} إلى FlexDesk؟ لن يستطيع فتح بيانات التطبيق بعد الإيقاف.`
    : `تأكيد إعادة تفعيل حساب ${selected.email}؟`;
  if (!window.confirm(prompt)) return;
  button.disabled = true;
  try {
    await window.flexAdminStore.setBlocked(selected.uid, willBlock);
    toast(willBlock ? 'تم إيقاف وصول المستخدم إلى FlexDesk.' : 'تمت إعادة تفعيل وصول المستخدم.');
    await refreshAdminUsers();
  } catch (error) {
    console.error('Admin block action failed', error);
    toast(error.message || 'تعذر تحديث حالة المستخدم.');
    button.disabled = false;
  }
}
async function sendAdminVerification() {
  try {
    await window.flexAdminStore.sendAdminVerification();
    toast('أرسلنا رسالة تأكيد إلى do3aqqotp999@gmail.com. افتح الرسالة ثم ارجع للتطبيق.');
  } catch (error) {
    toast(error.message || 'تعذر إرسال رسالة التأكيد.');
  }
}
async function refreshAdminVerification() {
  try {
    const verified = await window.flexAdminStore.refreshCurrentUser();
    if (!verified) return toast('لسه البريد غير مؤكد. افتح رسالة Firebase واضغط رابط التأكيد.');
    currentUser = { ...currentUser, emailVerified: true };
    document.getElementById('adminVerificationNotice').classList.add('hidden');
    toast('تم تأكيد البريد. جاري تحديث لوحة الإدارة.');
    await refreshAdminUsers();
    if (!document.getElementById('page-storeOrders')?.classList.contains('hidden')) await refreshStoreOrders(true);
  } catch (error) {
    toast(error.message || 'تعذر تحديث حالة تأكيد البريد.');
  }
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
window.markInvoicePaid = markInvoicePaid;
window.applyFamilySearch = applyFamilySearch;
window.openFamilyWizard = openFamilyWizard;
window.searchHomeCustomerLine = searchHomeCustomerLine;
window.openSelectedPeriod = openSelectedPeriod;
window.editFamily = editFamily;
window.openFamilyDetails = openFamilyDetails;
window.renderFamilyDetails = renderFamilyDetails;
window.requestDeleteMember = requestDeleteMember;
window.requestDeleteFamily = requestDeleteFamily;
window.editMember = editMember;
window.addMemberToFamily = addMemberToFamily;
window.openNewLineModal = openNewLineModal;
window.closeMemberEdit = closeMemberEdit;
window.toggleMemberEditDiscount = toggleMemberEditDiscount;
window.updateMemberEditPreview = updateMemberEditPreview;
window.saveMemberEdit = saveMemberEdit;
window.closeConfirmDialog = closeConfirmDialog;
window.runConfirmAction = runConfirmAction;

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
window.openAdminPanel = openAdminPanel;
window.refreshAdminUsers = refreshAdminUsers;
window.sendAdminVerification = sendAdminVerification;
window.refreshAdminVerification = refreshAdminVerification;
document.addEventListener('click', event => {
  const button = event.target.closest('[data-admin-action]');
  if (button) handleAdminUserAction(button);
});
window.addEventListener('DOMContentLoaded', () => { setFamilyFilters(); setLineFilters(); });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js?v=39').catch(error => console.warn('Service worker registration failed', error)));
}

window.openStoreOrders = openStoreOrders;
window.refreshStoreCustomerAccounts = refreshStoreCustomerAccounts;
window.setStoreCustomerActivation = setStoreCustomerActivation;
window.startStoreOrderMonitor = startStoreOrderMonitor;
window.refreshStoreOrders = refreshStoreOrders;
window.refreshStoreAdminVerification = refreshStoreAdminVerification;
window.setStoreOrderSearch = setStoreOrderSearch;
window.clearStoreOrderSearch = clearStoreOrderSearch;
window.copyStoreOrderCode = copyStoreOrderCode;
window.setStoreOrderFilter = setStoreOrderFilter;
window.enableStoreOrderNotifications = enableStoreOrderNotifications;
window.viewStoreReceipt = viewStoreReceipt;
window.verifyStorePayment = verifyStorePayment;
window.completeStoreOrder = completeStoreOrder;
window.rejectStoreOrder = rejectStoreOrder;
