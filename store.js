'use strict';

const STORE_PACKAGES = [
  { gb: 15, price: 240 }, { gb: 20, price: 270 }, { gb: 30, price: 340 },
  { gb: 35, price: 380 }, { gb: 40, price: 420 }, { gb: 50, price: 500 },
  { gb: 60, price: 565 }, { gb: 70, price: 640 }, { gb: 80, price: 725 },
  { gb: 90, price: 810 }, { gb: 100, price: 900 }
];
const PER_ORDER_DISCOUNT = 10;

const PROVIDER_CATALOG = {
  we: { name: 'WE', title: 'باقات WE المتاحة', description: 'أسعار WE المعتمدة حاليًا — والخصم يظهر قبل تأكيد الطلب.', packages: STORE_PACKAGES },
  vodafone: { name: 'فودافون', title: 'باقات فودافون', description: 'قائمة الأسعار قيد الإضافة بعد اعتماد تفاصيل الباقات.', packages: [] },
  etisalat: { name: 'اتصالات', title: 'باقات اتصالات', description: 'قائمة الأسعار قيد الإضافة بعد اعتماد تفاصيل الباقات.', packages: [] },
  orange: { name: 'أورانج', title: 'باقات أورانج', description: 'قائمة الأسعار قيد الإضافة بعد اعتماد تفاصيل الباقات.', packages: [] }
};
let activeProvider = 'we';

const STORE_PAYMENTS = {
  instapay: { label: 'InstaPay', account: 'ahmed117118117@instapay', link: 'https://ipn.eg/S/ahmed117118117/instapay/8c0yeB' },
  vodafone_cash: { label: 'Vodafone Cash', account: '01500288887', link: '' }
};
const WHATSAPP_URL = 'https://wa.me/201559522024';
let storeDb = null;
let storeFs = null;
let selectedPackage = null;
let baseSelectedPackage = null;
let customerStatus = null;
let customerPhoneHash = '';
let lastOrderCode = '';
let lastWhatsAppOrderUrl = '';
let currentTransferMethod = 'instapay';
let rewardLookupHash = '';

const $ = id => document.getElementById(id);
const safeText = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const moneyText = value => `${Number(value || 0).toLocaleString('en-US')} جنيه`;

function showStoreToast(message) {
  const toast = $('storeToast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(showStoreToast.timer);
  showStoreToast.timer = window.setTimeout(() => toast.classList.remove('show'), 3200);
}

function showStoreView(view) {
  const views = ['shop', 'account', 'rewards', 'track', 'reviews'];
  views.forEach(key => $(`view-${key}`)?.classList.toggle('hidden', key !== view));
  document.querySelectorAll('.nav-link, .bottom-nav-item[data-view]').forEach(button => {
    button.classList.toggle('active', button.dataset.view === view);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function selectProvider(providerKey) {
  const provider = PROVIDER_CATALOG[providerKey];
  if (!provider) return;
  activeProvider = providerKey;
  document.querySelectorAll('.provider-card').forEach(button => {
    const selected = button.dataset.provider === providerKey;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  const title = $('packageSectionTitle');
  const description = $('packageDescription');
  if (title) title.textContent = provider.title;
  if (description) description.textContent = provider.description;
  renderPackages();
  $('packages')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderPackages() {
  const host = $('packageGrid');
  if (!host) return;
  const provider = PROVIDER_CATALOG[activeProvider] || PROVIDER_CATALOG.we;
  if (!provider.packages.length) {
    const message = `مرحبًا، أريد معرفة أسعار باقات ${provider.name} من Flexi Net Store.`;
    const link = `${WHATSAPP_URL}?text=${encodeURIComponent(message)}`;
    host.innerHTML = `<div class="provider-pending"><span class="pending-icon">✦</span><div><strong>قريبًا — ${safeText(provider.title)}</strong><p>هنضيف الباقات والأسعار هنا بعد تأكيد قائمة الأسعار، بدل عرض أسعار غير دقيقة.</p><a href="${link}" target="_blank" rel="noopener">اسأل عن الأسعار عبر واتساب ←</a></div></div>`;
    return;
  }
  host.innerHTML = provider.packages.map((plan, index) => `
    <button class="package-card ${plan.gb === 50 ? 'popular' : ''}" type="button" onclick="openCheckout(${plan.gb})">
      <span class="package-icon">⌁</span>
      <strong>${plan.gb} GB</strong>
      <span class="gb-label">باقة إنترنت ${safeText(provider.name)}</span>
      <span class="package-price">${moneyText(plan.price)}</span>
    </button>`).join('');
}

function normalizePhone(value) { return String(value || '').replace(/\D/g, '').trim(); }
function validEgyptianMobile(phone) { return /^01[0125]\d{8}$/.test(phone); }

async function hashPhone(phone) {
  const bytes = new TextEncoder().encode(phone);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

function generateOrderCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map(value => alphabet[value & 31]).join('');
}
function validOrderCode(value) { return /^[A-HJ-NP-Z2-9]{12}$/.test(String(value || '').trim().toUpperCase()); }

function customerCacheKey(phoneHash) { return `flexiNetStoreCustomer:${phoneHash}`; }
function readCachedCustomerStatus(phoneHash) {
  try { return JSON.parse(localStorage.getItem(customerCacheKey(phoneHash)) || 'null') || {}; }
  catch { return {}; }
}
function saveCachedCustomerStatus(phoneHash, status) {
  if (!phoneHash || !status) return;
  try { localStorage.setItem(customerCacheKey(phoneHash), JSON.stringify(status)); } catch {}
}

async function loadRewardsForPhone(phone, code) {
  const normalized = normalizePhone(phone);
  if (!validEgyptianMobile(normalized)) throw new Error('اكتب رقم موبايل مصري صحيح أولًا.');
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!validOrderCode(normalizedCode)) throw new Error('اكتب كود آخر طلب مكتمل المكوّن من 12 رمزًا.');
  if (!storeDb || !storeFs) throw new Error('خدمة المكافآت غير جاهزة حاليًا.');
  const snap = await storeFs.getDoc(storeFs.doc(storeDb, 'storeOrderPublicStatus', normalizedCode));
  if (!snap.exists()) throw new Error('لم نعثر على طلب بهذا الكود.');
  const publicOrder = snap.data();
  const phoneHash = await hashPhone(normalized);
  // Public tracking docs expose only the last four digits, never a hash of the
  // complete phone number (the Egyptian mobile-number space is enumerable).
  if (!publicOrder.phoneLast4 || publicOrder.phoneLast4 !== normalized.slice(-4)) throw new Error('كود الطلب غير مرتبط برقم الموبايل ده. راجع الرقم والكود.');
  if (publicOrder.status !== 'completed' || !publicOrder.rewardSummary) throw new Error('المكافآت تظهر بعد اكتمال تنفيذ الطلب.');
  customerPhoneHash = phoneHash;
  customerStatus = publicOrder.rewardSummary;
  saveCachedCustomerStatus(phoneHash, customerStatus);
  try { localStorage.setItem('flexiNetLastRewardOrderCode', normalizedCode); } catch {}
  return customerStatus;
}

async function refreshCustomerStatus() {
  const phone = normalizePhone($('customerPhone')?.value);
  if (!validEgyptianMobile(phone)) {
    customerStatus = null;
    customerPhoneHash = '';
    renderCheckoutTotals();
    return;
  }
  try {
    customerPhoneHash = await hashPhone(phone);
    customerStatus = readCachedCustomerStatus(customerPhoneHash);
    const code = String($('rewardSourceCode')?.value || '').trim().toUpperCase();
    if (code) {
      try {
        const latest = await loadRewardsForPhone(phone, code);
        customerStatus = { ...latest, verifiedForSession: true };
      } catch (lookupError) {
        customerStatus = { ...readCachedCustomerStatus(customerPhoneHash), lookupFailed: true, verifiedForSession: false, lookupMessage: lookupError.message };
      }
    }
    renderCheckoutTotals();
  } catch (error) {
    console.error('Customer status cache failed', error);
    customerStatus = { lookupFailed: true };
    customerPhoneHash = '';
    renderCheckoutTotals();
    $('checkoutError').textContent = 'تعذر قراءة حالة المكافآت المحفوظة على هذا الجهاز.';
  }
}

function openCheckout(gb) {
  selectedPackage = STORE_PACKAGES.find(plan => plan.gb === Number(gb)) || null;
  baseSelectedPackage = selectedPackage;
  if (!selectedPackage) return;
  $('checkoutError').textContent = '';
  $('customerName').value = '';
  $('customerPhone').value = '';
  $('rewardSourceCode').value = ''; // Never prefill a prior customer's reward code on a shared device.
  $('monthlySubscription').checked = false;
  $('redeemFreePackage').checked = false;
  currentTransferMethod = 'instapay';
  document.querySelector('input[name="paymentMethod"][value="instapay"]').checked = true;
  document.querySelectorAll('.payment-option').forEach(item => item.classList.toggle('selected', item.querySelector('input').value === currentTransferMethod));
  $('checkoutBackdrop').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  $('selectedPlan').innerHTML = `<div><span class="eyebrow">الباقة المختارة</span><strong>${selectedPackage.gb} GB</strong></div><span>${moneyText(selectedPackage.price)}</span>`;
  customerStatus = null;
  customerPhoneHash = '';
  renderCheckoutTotals();
  renderTransferPanel();
  setTimeout(() => $('customerName').focus(), 100);
}

function closeCheckout() {
  $('checkoutBackdrop')?.classList.add('hidden');
  document.body.style.overflow = '';
}

function renderCheckoutTotals() {
  if (!selectedPackage) return;
  const rewardCodeVerified = customerStatus?.verifiedForSession === true;
  const redeemed = Boolean($('redeemFreePackage')?.checked && rewardCodeVerified && Number(customerStatus?.freePackagesAvailable || 0) > 0);
  // Every paid top-up gets the same fixed discount; free reward redemptions are already free.
  const discount = redeemed ? 0 : Math.min(PER_ORDER_DISCOUNT, Number(selectedPackage.price) || 0);
  const due = redeemed ? 0 : Math.max(0, selectedPackage.price - discount);
  $('originalPrice').textContent = moneyText(selectedPackage.price);
  $('discountAmount').textContent = redeemed ? 'مكافأة مجانية' : discount ? `-${moneyText(discount)}` : '0 جنيه';
  $('amountDue').textContent = moneyText(due);
  $('firstOrderNote').textContent = redeemed
    ? '🎁 سيتم استخدام مكافأة مجانية من رصيدك بعد مراجعتها.'
    : 'خصم ثابت 10 جنيه بيتطبق تلقائيًا على كل عملية شحن مدفوعة.';
  const receiptNote = $('whatsappReceiptNote');
  if (receiptNote) receiptNote.textContent = redeemed
    ? 'هذه باقة مجانية؛ لا يلزم تحويل أو إرسال إيصال.'
    : 'بعد إرسال الطلب، افتح واتساب واضغط إرفاق لإرسال صورة إيصال التحويل يدويًا.';
  const freeWrap = $('freeRedeemWrap');
  const freeCount = Number(customerStatus?.freePackagesAvailable || 0);
  const canRedeem = rewardCodeVerified && freeCount > 0 && validOrderCode($('rewardSourceCode')?.value);
  freeWrap.classList.toggle('hidden', !canRedeem);
  if (!canRedeem) $('redeemFreePackage').checked = false;
  if (canRedeem) {
    const size = Number(customerStatus?.lastCompletedPackageGb || selectedPackage.gb);
    $('freeRedeemText').textContent = `استخدم باقتك المجانية المتاحة (${size} جيجا) — رصيدك ${freeCount}`;
    if (redeemed && selectedPackage.gb !== size) {
      // The free bundle follows the last paid bundle size, matching the published offer terms.
      $('redeemFreePackage').checked = false;
    }
  }
  document.querySelectorAll('.payment-option').forEach(item => item.classList.toggle('disabled', due === 0));
  document.querySelector('.payment-options').classList.toggle('hidden', due === 0);
  document.querySelector('.payment-heading').classList.toggle('hidden', due === 0);
  renderTransferPanel();
}

function handleFreeRedemptionToggle() {
  if ($('redeemFreePackage').checked && (!validOrderCode($('rewardSourceCode')?.value) || customerStatus?.verifiedForSession !== true)) {
    $('redeemFreePackage').checked = false;
    showStoreToast('اكتب رقم الموبايل وكود آخر طلب مكتمل للتحقق من المكافأة.');
  }
  if ($('redeemFreePackage').checked && Number(customerStatus?.freePackagesAvailable || 0) > 0) {
    const size = Number(customerStatus?.lastCompletedPackageGb || 0);
    const matching = STORE_PACKAGES.find(plan => plan.gb === size);
    if (matching) {
      selectedPackage = matching;
      $('selectedPlan').innerHTML = `<div><span class="eyebrow">مكافأتك المجانية</span><strong>${matching.gb} GB</strong></div><span>مجانا</span>`;
    } else {
      $('redeemFreePackage').checked = false;
      showStoreToast('لم نتمكن من تحديد حجم آخر باقة؛ تواصل مع الدعم.');
    }
  } else if (!$('redeemFreePackage').checked && baseSelectedPackage) {
    selectedPackage = baseSelectedPackage;
    $('selectedPlan').innerHTML = `<div><span class="eyebrow">الباقة المختارة</span><strong>${selectedPackage.gb} GB</strong></div><span>${moneyText(selectedPackage.price)}</span>`;
  }
  renderCheckoutTotals();
}

function renderTransferPanel() {
  const method = $('redeemFreePackage')?.checked && Number(customerStatus?.freePackagesAvailable || 0) > 0 ? 'free' : currentTransferMethod;
  const host = $('transferPanel');
  if (!host) return;
  if (method === 'free') {
    host.innerHTML = '<b>طلب مكافأة مجانية</b><div class="transfer-value"><strong>لا يلزم تحويل مبلغ لهذه الباقة.</strong></div><small>سيتم مراجعة رصيد المكافآت قبل التنفيذ.</small>';
    return;
  }
  const payment = STORE_PAYMENTS[method];
  host.innerHTML = `<b>حوّل المبلغ إلى ${payment.label}</b><div class="transfer-value"><strong>${safeText(payment.account)}</strong><button class="copy-transfer" type="button" onclick="copyTransferAccount('${payment.account}')">نسخ</button></div>${payment.link ? `<a class="transfer-link" href="${payment.link}" target="_blank" rel="noopener">فتح رابط InstaPay</a>` : '<small>حوّل المبلغ على رقم فودافون كاش الموضح أعلاه.</small>'}`;
}

async function copyTransferAccount(value) {
  try { await navigator.clipboard.writeText(value); showStoreToast('تم نسخ بيانات التحويل.'); }
  catch { showStoreToast('تعذر النسخ التلقائي؛ انسخ الرقم يدويًا.'); }
}


async function submitStoreOrder(event) {
  event.preventDefault();
  const button = $('submitOrderButton');
  const error = $('checkoutError');
  error.textContent = '';
  if (!storeDb || !storeFs) return error.textContent = 'خدمة الطلبات غير جاهزة. حدّث الصفحة أو تواصل مع الدعم.';
  if (!selectedPackage) return error.textContent = 'اختار الباقة أولًا.';
  const customerName = $('customerName').value.trim();
  const customerPhone = normalizePhone($('customerPhone').value);
  if (customerName.length < 2) return error.textContent = 'اكتب اسمك بشكل صحيح.';
  if (!validEgyptianMobile(customerPhone)) return error.textContent = 'اكتب رقم موبايل مصري صحيح مكوّن من 11 رقمًا.';

  // Open a tab during the real submit click so the browser does not block
  // the WhatsApp handoff after the asynchronous Firestore save completes.
  let whatsappPopup = null;
  try { whatsappPopup = window.open('about:blank', '_blank'); } catch (popupError) {
    console.warn('Could not pre-open WhatsApp tab', popupError);
  }
  const closePendingWhatsApp = () => {
    try { if (whatsappPopup && !whatsappPopup.closed) whatsappPopup.close(); } catch {}
  };

  const latestHash = await hashPhone(customerPhone);
  customerPhoneHash = latestHash;
  customerStatus = readCachedCustomerStatus(latestHash);
  const rewardSourceCode = String($('rewardSourceCode')?.value || '').trim().toUpperCase();
  if (rewardSourceCode) {
    try {
      const latest = await loadRewardsForPhone(customerPhone, rewardSourceCode);
      customerStatus = { ...latest, verifiedForSession: true };
    } catch (lookupError) {
      closePendingWhatsApp();
      if ($('redeemFreePackage').checked) return error.textContent = lookupError.message;
      return error.textContent = lookupError.message + ' أو امسح الكود وأرسل طلبًا عاديًا.';
    }
  }
  renderCheckoutTotals();
  const freeRedemption = Boolean($('redeemFreePackage').checked && Number(customerStatus?.freePackagesAvailable || 0) > 0);
  if ($('redeemFreePackage').checked && (!freeRedemption || !validOrderCode(rewardSourceCode))) {
    closePendingWhatsApp();
    return error.textContent = 'لا يمكن تأكيد المكافأة. اكتب كود آخر طلب مكتمل وتأكد من وجود رصيد مجاني.';
  }
  if (freeRedemption) {
    const allowedGb = Number(customerStatus?.lastCompletedPackageGb || selectedPackage.gb);
    if (selectedPackage.gb !== allowedGb) {
      closePendingWhatsApp();
      return error.textContent = `المكافأة المجانية تكون بحجم آخر باقة مدفوعة (${allowedGb} جيجا).`;
    }
  }
  const orderDiscount = freeRedemption ? 0 : Math.min(PER_ORDER_DISCOUNT, Number(selectedPackage.price) || 0);
  const totalDue = freeRedemption ? 0 : Math.max(0, selectedPackage.price - orderDiscount);
  const method = document.querySelector('input[name="paymentMethod"]:checked')?.value || 'instapay';

  button.disabled = true;
  button.textContent = 'جارٍ إرسال الطلب…';
  try {
    const orderCode = generateOrderCode();
    const orderRef = storeFs.doc(storeDb, 'storeOrders', orderCode);
    const publicStatusRef = storeFs.doc(storeDb, 'storeOrderPublicStatus', orderCode);
    const data = {
      orderCode,
      customerName,
      customerPhone,
      phoneHash: latestHash,
      rewardSourceCode: freeRedemption ? rewardSourceCode : '',
      packageGb: selectedPackage.gb,
      packagePrice: selectedPackage.price,
      orderDiscount,
      discountType: freeRedemption ? 'free_reward' : 'per_order',
      // Keep the legacy field at zero so older order records remain distinguishable.
      welcomeDiscount: 0,
      totalDue,
      paymentMethod: freeRedemption ? 'reward' : method,
      paymentStatus: freeRedemption ? 'not_required' : 'pending_verification',
      receiptPath: '',
      isFreeRedemption: freeRedemption,
      monthlySubscription: !freeRedemption && $('monthlySubscription').checked,
      status: 'pending_review',
      source: 'Flexi Net Store',
      createdAt: storeFs.serverTimestamp()
    };
    const batch = storeFs.writeBatch(storeDb);
    batch.set(orderRef, data);
    batch.set(publicStatusRef, {
      orderCode,
      status: 'pending_review',
      packageGb: data.packageGb,
      totalDue: data.totalDue,
      phoneLast4: customerPhone.slice(-4),
      createdAt: storeFs.serverTimestamp()
    });
    await batch.commit();
    lastOrderCode = orderCode;
    $('successOrderCode').textContent = orderCode;
    const whatsappText = [
      'مرحبًا، أرسلت طلبًا جديدًا من Flexi Net Store.',
      `كود الطلب: ${orderCode}`,
      `الاسم: ${customerName}`,
      `رقم الشحن: ${customerPhone}`,
      `الباقة: ${selectedPackage.gb} جيجا`,
      `السعر الأصلي: ${moneyText(selectedPackage.price)}`,
      `الخصم: ${freeRedemption ? 'باقة مجانية' : moneyText(orderDiscount)}`,
      `المطلوب: ${moneyText(totalDue)}`,
      `طريقة الدفع: ${freeRedemption ? 'مكافأة مجانية' : (STORE_PAYMENTS[method]?.label || method)}`,
      freeRedemption ? 'هذا طلب مكافأة مجانية ولا يحتاج إيصال تحويل.' : 'سأرفق صورة إيصال التحويل في هذه المحادثة.'
    ].join('\n');
    lastWhatsAppOrderUrl = `${WHATSAPP_URL}?text=${encodeURIComponent(whatsappText)}`;
    try { localStorage.setItem('flexiNetLastRewardOrderCode', orderCode); } catch {}
    // Navigate the tab opened on submit. The success-screen button remains as
    // a fallback in case the browser blocks or closes the new tab.
    try {
      if (whatsappPopup && !whatsappPopup.closed) {
        whatsappPopup.location.href = lastWhatsAppOrderUrl;
        whatsappPopup.opener = null;
      }
    } catch (whatsappError) {
      console.warn('Automatic WhatsApp handoff failed; use the success-screen button', whatsappError);
    }
    closeCheckout();
    $('successBackdrop').classList.remove('hidden');
    $('trackCode').value = orderCode;
  } catch (submitError) {
    closePendingWhatsApp();
    console.error('Flexi Net Store order submission failed', submitError);
    error.textContent = submitError?.code === 'permission-denied'
      ? 'قواعد Firestore لم تسمح بإنشاء الطلب. راجع قواعد المتجر قبل المحاولة مرة أخرى.'
      : 'تعذر إرسال الطلب الآن. تأكد من الإنترنت وحاول مرة أخرى.';
  } finally {
    button.disabled = false;
    button.innerHTML = 'إرسال الطلب <span>←</span>';
  }
}

function paymentStatusLabel(status) {
  const labels = { pending_review: 'بانتظار مراجعة الإيصال', payment_verified: 'تم تأكيد الدفع — جاري التنفيذ', completed: 'تم تنفيذ الطلب', rejected: 'الطلب مرفوض — تواصل مع الدعم' };
  return labels[status] || 'حالة غير معروفة';
}

async function trackOrder(event) {
  event.preventDefault();
  const code = String($('trackCode').value || '').trim().toUpperCase();
  const host = $('trackResult');
  host.innerHTML = '';
  if (!validOrderCode(code)) return host.textContent = 'اكتب كود الطلب المكوّن من 12 رمزًا.';
  if (!storeDb || !storeFs) return host.textContent = 'خدمة متابعة الطلب غير جاهزة.';
  try {
    const snap = await storeFs.getDoc(storeFs.doc(storeDb, 'storeOrderPublicStatus', code));
    if (!snap.exists()) return host.textContent = 'لم نعثر على طلب بهذا الكود. راجع الكود وحاول مرة أخرى.';
    const order = snap.data();
    if (order.rewardSummary) { try { localStorage.setItem('flexiNetLastRewardOrderCode', code); } catch {} }
    host.innerHTML = `<div class="track-state"><strong>${safeText(paymentStatusLabel(order.status))}</strong><small>كود الطلب: ${safeText(code)} · الباقة: ${safeText(order.packageGb)} جيجا · المبلغ: ${moneyText(order.totalDue)}</small>${order.rewardSummary ? `<small>مكافآتك: ${Number(order.rewardSummary.paidPackagesTowardFree || 0)}/5 باقات · ${Number(order.rewardSummary.monthlyStreak || 0)}/5 شهور · ${Number(order.rewardSummary.freePackagesAvailable || 0)} باقة مجانية</small>` : ''}</div>`;
  } catch (error) {
    console.error(error);
    host.textContent = 'تعذر جلب حالة الطلب. حاول مرة أخرى.';
  }
}

async function lookupRewards(event) {
  event.preventDefault();
  const code = String($('rewardCode').value || '').trim().toUpperCase();
  const phone = normalizePhone($('rewardPhone').value);
  const host = $('rewardLookupResult');
  host.innerHTML = '';
  if (!validEgyptianMobile(phone)) return host.textContent = 'اكتب رقم الموبايل المصري المرتبط بالطلبات.';
  if (!validOrderCode(code)) return host.textContent = 'اكتب كود طلب صحيحًا مكوّنًا من 12 رمزًا.';
  try {
    const status = await loadRewardsForPhone(phone, code);
    host.innerHTML = `<div class="lookup-card"><div class="lookup-stat"><small>الباقات للهدية التالية</small><b>${Number(status.paidPackagesTowardFree || 0)}/5</b></div><div class="lookup-stat"><small>شهور متتالية</small><b>${Number(status.monthlyStreak || 0)}/5</b></div><div class="lookup-stat"><small>باقات مجانية متاحة</small><b>${Number(status.freePackagesAvailable || 0)}</b></div></div><p class="muted">خصم 10 جنيه يُطبق تلقائيًا على كل عملية شحن مدفوعة.</p>`;
  } catch (error) {
    console.error(error);
    host.textContent = error.message || 'تعذر قراءة المكافآت حاليًا. حاول مرة أخرى.';
  }
}

function sendReceiptWhatsApp() {
  if (!lastWhatsAppOrderUrl) return showStoreToast('رابط واتساب غير جاهز. أعد إرسال الطلب أو تواصل مع الدعم.');
  const whatsappWindow = window.open(lastWhatsAppOrderUrl, '_blank');
  if (whatsappWindow) {
    whatsappWindow.opener = null;
  } else {
    showStoreToast('المتصفح منع فتح نافذة جديدة؛ سيتم فتح واتساب في نفس الصفحة.');
    window.location.href = lastWhatsAppOrderUrl;
  }
}

function copyOrderCode() {
  if (!lastOrderCode) return;
  navigator.clipboard?.writeText(lastOrderCode).then(() => showStoreToast('تم نسخ كود الطلب.')).catch(() => showStoreToast(`كود طلبك: ${lastOrderCode}`));
}
function goTrackOrder() {
  $('successBackdrop').classList.add('hidden');
  showStoreView('track');
  $('trackCode').value = lastOrderCode;
  $('trackForm').requestSubmit();
}
function closeSuccess() { $('successBackdrop').classList.add('hidden'); }


function dashboardStatusLabel(status) {
  const labels = {
    pending_review: 'بانتظار مراجعة الدفع',
    payment_verified: 'تم تأكيد الدفع — جاري التنفيذ',
    completed: 'تم تنفيذ الباقة',
    rejected: 'الطلب مرفوض — تواصل مع الدعم'
  };
  return labels[String(status || '')] || 'حالة الطلب غير متاحة';
}
function formatDashboardDate(value) {
  if (!value) return '—';
  const date = value && typeof value.toDate === 'function' ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(date);
}
function renderCustomerDashboard(order) {
  const host = $('customerDashboardResult');
  if (!host) return;

  const packageGb = Math.max(0, Number(order.packageGb) || 0);
  const totalDue = Math.max(0, Number(order.totalDue) || 0);
  const status = String(order.status || '');
  const reward = order.rewardSummary && typeof order.rewardSummary === 'object'
    ? order.rewardSummary
    : null;
  const progress = Math.max(0, Math.min(5, Number(reward?.paidPackagesTowardFree) || 0));
  const freeCount = Math.max(0, Number(reward?.freePackagesAvailable) || 0);
  const monthlyStreak = Math.max(0, Math.min(5, Number(reward?.monthlyStreak) || 0));
  const lastCompletedGb = Math.max(0, Number(reward?.lastCompletedPackageGb) || 0);
  const orderCode = safeText(order.orderCode || '', 20);
  const statusLabel = dashboardStatusLabel(status);

  const rewardMarkup = reward
    ? '<section class="account-reward panel-glass"><div class="account-reward-heading"><div><span class="eyebrow">مكافأة الولاء</span>' +
      '<h3>اشحن 5 باقات وخد السادسة مجانًا</h3></div><strong>' + progress + '/5</strong></div>' +
      '<div class="account-progress"><span style="width:' + (progress * 20) + '%"></span></div><p>' +
      (freeCount > 0 ? 'عندك ' + freeCount + ' باقة مجانية متاحة للاستبدال.' : 'فاضلك ' + (5 - progress) + ' باقة مكتملة علشان تستحق الباقة المجانية.') +
      '</p><small>الشهور المتتالية: ' + monthlyStreak + '/5 · حجم آخر باقة مكتملة: ' + (lastCompletedGb ? lastCompletedGb + ' GB' : '—') + '</small></section>'
    : '<section class="account-reward panel-glass"><div class="account-reward-heading"><div><span class="eyebrow">مكافآتك</span><h3>رصيد المكافآت لم يتوفر بعد</h3></div><strong>🎁</strong></div>' +
      '<p>' + (status === 'completed'
        ? 'الطلب مكتمل، لكن ملخص المكافآت غير موجود في بيانات هذا الطلب.'
        : 'سيظهر ملخص المكافآت بعد اكتمال تنفيذ الطلب وتحديث حالته.') +
      '</p></section>';

  host.innerHTML =
    '<section class="account-welcome panel-glass"><div><span class="eyebrow">FLEXI NET • حساب العميل</span>' +
    '<h2>ملخص طلبك</h2><p>دي حالة الطلب والمكافآت المرتبطة به.</p></div><span class="account-welcome-icon">✦</span></section>' +
    '<section class="account-stats"><article class="account-stat"><small>حجم الباقة</small><strong>' +
    packageGb.toLocaleString('en-US') + ' GB</strong></article><article class="account-stat"><small>المبلغ المطلوب</small><strong>' +
    moneyText(totalDue) + '</strong></article><article class="account-stat"><small>حالة الطلب</small><strong>' +
    safeText(statusLabel) + '</strong></article></section>' +
    rewardMarkup +
    '<section class="account-orders-section"><div class="section-heading"><div><span class="eyebrow">ORDER DETAILS</span>' +
    '<h3>تفاصيل الطلب</h3><p>كود الطلب: <bdi>' + orderCode + '</bdi></p></div></div>' +
    '<div class="account-orders"><article class="account-order"><div class="account-order-main"><strong>' +
    packageGb + ' GB</strong><span>تاريخ الطلب: ' + formatDashboardDate(order.createdAt) +
    '</span></div><div class="account-order-side"><b>' + moneyText(totalDue) +
    '</b><span class="account-order-status status-' + safeText(status || 'unknown', 24) + '">' +
    safeText(statusLabel) + '</span></div></article></div></section>';
  host.classList.remove('hidden');
}

async function loadCustomerDashboard(event) {
  event.preventDefault();
  const phone = normalizePhone($('accountPhone') && $('accountPhone').value);
  const orderCode = String(($('accountProofCode') && $('accountProofCode').value) || '').trim().toUpperCase();
  const error = $('customerAccountError');
  const button = $('accountLookupButton');
  const host = $('customerDashboardResult');

  if (error) error.textContent = '';
  if (host) { host.classList.add('hidden'); host.innerHTML = ''; }
  if (!validEgyptianMobile(phone)) {
    if (error) error.textContent = 'اكتب رقم موبايل مصري صحيح مكوّن من 11 رقمًا.';
    return;
  }
  if (!validOrderCode(orderCode)) {
    if (error) error.textContent = 'اكتب كود طلب صحيح مكوّن من 12 رمزًا.';
    return;
  }
  if (!storeDb || !storeFs) {
    if (error) error.textContent = 'خدمة الطلبات غير جاهزة. حدّث الصفحة وحاول مرة أخرى.';
    return;
  }

  if (button) { button.disabled = true; button.textContent = 'جارٍ تحميل طلبك…'; }
  try {
    const snapshot = await storeFs.getDoc(
      storeFs.doc(storeDb, 'storeOrderPublicStatus', orderCode)
    );
    if (!snapshot.exists()) {
      throw new Error('لم نعثر على طلب بهذا الكود.');
    }

    const order = snapshot.data() || {};
    if (String(order.phoneLast4 || '') !== phone.slice(-4)) {
      throw new Error('كود الطلب أو آخر 4 أرقام من رقم الموبايل غير متطابقة.');
    }

    renderCustomerDashboard({ ...order, orderCode });
  } catch (loadError) {
    console.error('Customer order summary lookup failed', loadError);
    if (error) error.textContent = loadError.message || 'تعذر تحميل بيانات الطلب الآن. حاول مرة أخرى.';
  } finally {
    if (button) { button.disabled = false; button.textContent = 'عرض ملخص الطلب'; }
  }
}

function initPaymentOptions() {
  document.querySelectorAll('input[name="paymentMethod"]').forEach(input => input.addEventListener('change', () => {
    currentTransferMethod = input.value;
    document.querySelectorAll('.payment-option').forEach(item => item.classList.toggle('selected', item.querySelector('input').checked));
    renderTransferPanel();
  }));
  $('redeemFreePackage')?.addEventListener('change', handleFreeRedemptionToggle);
  $('customerPhone')?.addEventListener('change', refreshCustomerStatus);
  $('customerPhone')?.addEventListener('blur', refreshCustomerStatus);
  $('rewardSourceCode')?.addEventListener('change', refreshCustomerStatus);
  $('rewardSourceCode')?.addEventListener('blur', refreshCustomerStatus);
}

async function initStoreFirebase() {
  const config = window.FIREBASE_CONFIG || {};
  if (!config.apiKey || !config.projectId || !config.appId) {
    showStoreToast('إعداد Firebase غير مكتمل.');
    return;
  }
  try {
    const [appSdk, firestoreSdk] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js')
    ]);
    const app = appSdk.initializeApp(config, 'FlexiNetStore');
    storeDb = firestoreSdk.getFirestore(app);
    storeFs = { ...firestoreSdk };
    document.body.dataset.firebase = 'ready';
  } catch (error) {
    console.error('Store Firebase initialization failed', error);
    showStoreToast('تعذر تشغيل خدمة الطلبات. حدّث الصفحة أو تواصل مع الدعم.');
  }
}

window.showStoreView = showStoreView;
window.selectProvider = selectProvider;
window.openCheckout = openCheckout;
window.closeCheckout = closeCheckout;
window.submitStoreOrder = submitStoreOrder;
window.trackOrder = trackOrder;
window.lookupRewards = lookupRewards;
window.loadCustomerDashboard = loadCustomerDashboard;
window.copyTransferAccount = copyTransferAccount;
window.copyOrderCode = copyOrderCode;
window.sendReceiptWhatsApp = sendReceiptWhatsApp;
window.goTrackOrder = goTrackOrder;
window.closeSuccess = closeSuccess;

renderPackages();
initPaymentOptions();
initStoreFirebase();

const params = new URLSearchParams(location.search);
const trackParam = params.get('track');
if (trackParam) { showStoreView('track'); $('trackCode').value = trackParam.toUpperCase(); $('trackForm').requestSubmit(); }