'use strict';

const STORE_PACKAGES = [
  { gb: 15, price: 240 }, { gb: 20, price: 270 }, { gb: 30, price: 340 },
  { gb: 35, price: 380 }, { gb: 40, price: 420 }, { gb: 50, price: 500 },
  { gb: 60, price: 565 }, { gb: 70, price: 640 }, { gb: 80, price: 725 },
  { gb: 90, price: 810 }, { gb: 100, price: 900 }
];
const PER_ORDER_DISCOUNT = 10;

const STORE_PAYMENTS = {
  instapay: { label: 'InstaPay', account: 'ahmed117118117@instapay', link: 'https://ipn.eg/S/ahmed117118117/instapay/8c0yeB' },
  vodafone_cash: { label: 'Vodafone Cash', account: '01500288887', link: '' }
};
const WHATSAPP_URL = 'https://wa.me/201559522024';
let storeDb = null;
let storeFs = null;
let storeAuth = null;
let storeAuthSdk = null;
let storeCurrentUser = null;
let storeCustomerProfile = null;
let storeProfileUnsubscribe = null;
let storePendingSignupProfile = null;
const storeProfilePromises = new Map();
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
  if (view === 'account' && storeCustomerProfile?.activationStatus === 'active') loadCustomerDashboard();
  document.querySelectorAll('.nav-link, .bottom-nav-item[data-view]').forEach(button => {
    button.classList.toggle('active', button.dataset.view === view);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderPackages() {
  const host = $('packageGrid');
  if (!host) return;
  host.innerHTML = STORE_PACKAGES.map(plan => `
    <button class="package-card ${plan.gb === 50 ? 'popular' : ''}" type="button" onclick="openCheckout(${plan.gb})">
      <span class="package-icon">⌁</span>
      <strong>${plan.gb} GB</strong>
      <span class="gb-label">باقة إنترنت WE</span>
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
  if (!validEgyptianMobile(normalized)) throw new Error('رقم الموبايل غير صحيح.');
  if (!storeCurrentUser || storeCustomerProfile?.activationStatus !== 'active' || normalized !== storeCustomerProfile.phone) {
    throw new Error('استخدم رقم الموبايل المسجل في حسابك بعد تفعيل الحساب.');
  }
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!validOrderCode(normalizedCode)) throw new Error('اكتب كود آخر طلب مكتمل مكوّن من 12 رمزًا.');
  if (!storeDb || !storeFs) throw new Error('خدمة المكافآت غير جاهزة حاليًا.');
  const privateSnap = await storeFs.getDoc(storeFs.doc(storeDb, 'storeOrders', normalizedCode));
  if (!privateSnap.exists() || privateSnap.get('customerPhone') !== normalized) {
    throw new Error('كود الطلب غير مرتبط بحسابك. راجع الكود وحاول مرة أخرى.');
  }
  const publicSnap = await storeFs.getDoc(storeFs.doc(storeDb, 'storeOrderPublicStatus', normalizedCode));
  if (!publicSnap.exists()) throw new Error('لم نعثر على ملخص هذا الطلب.');
  const publicOrder = publicSnap.data();
  if (publicOrder.status !== 'completed' || !publicOrder.rewardSummary) throw new Error('المكافآت تظهر بعد اكتمال تنفيذ الطلب.');
  const phoneHash = await hashPhone(normalized);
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
  if (!storeCurrentUser || storeCustomerProfile?.activationStatus !== 'active') {
    showStoreToast('سجّل الدخول وانتظر تفعيل حسابك قبل إرسال طلب.');
    return;
  }
  $('customerName').value = storeCustomerProfile.displayName || '';
  $('customerName').readOnly = true;
  $('customerPhone').value = storeCustomerProfile.phone || '';
  $('customerPhone').readOnly = true;
  $('rewardSourceCode').value = '';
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
  if (!storeCurrentUser || storeCustomerProfile?.activationStatus !== 'active') return error.textContent = 'لازم تسجل الدخول ويكون حسابك مفعّلًا لإرسال الطلب.';
  if (!selectedPackage) return error.textContent = 'اختار الباقة أولًا.';
  const customerName = $('customerName').value.trim();
  const customerPhone = normalizePhone($('customerPhone').value);
  if (customerName.length < 2) return error.textContent = 'اكتب اسمك بشكل صحيح.';
  if (!validEgyptianMobile(customerPhone) || customerPhone !== storeCustomerProfile.phone) return error.textContent = 'رقم الموبايل لازم يطابق رقم حسابك المفعّل.';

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
      customerUid: storeCurrentUser.uid,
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
      customerUid: storeCurrentUser.uid,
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
  if (!storeCurrentUser || storeCustomerProfile?.activationStatus !== 'active') return host.textContent = 'سجّل الدخول بحساب مفعّل لمتابعة طلباتك.';
  try {
    const snap = await storeFs.getDoc(storeFs.doc(storeDb, 'storeOrders', code));
    if (!snap.exists() || snap.get('customerPhone') !== storeCustomerProfile.phone) {
      return host.textContent = 'لم نعثر على طلب بهذا الكود داخل حسابك.';
    }
    const order = snap.data();
    let rewardSummary = null;
    try {
      const publicSnap = await storeFs.getDoc(storeFs.doc(storeDb, 'storeOrderPublicStatus', code));
      if (publicSnap.exists()) rewardSummary = publicSnap.get('rewardSummary') || null;
    } catch (rewardError) { console.warn('Could not load public reward summary', rewardError); }
    const rewardText = rewardSummary
      ? '<small>مكافآتك: ' + Number(rewardSummary.paidPackagesTowardFree || 0) + '/5 باقات · ' +
        Number(rewardSummary.monthlyStreak || 0) + '/5 شهور · ' +
        Number(rewardSummary.freePackagesAvailable || 0) + ' باقة مجانية</small>'
      : '';
    host.innerHTML = '<div class="track-state"><strong>' + safeText(paymentStatusLabel(order.status)) +
      '</strong><small>كود الطلب: ' + safeText(code) + ' · الباقة: ' + safeText(order.packageGb) +
      ' جيجا · المبلغ: ' + moneyText(order.totalDue) + '</small>' + rewardText + '</div>';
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
function renderCustomerDashboard(data) {
  const host = $('customerDashboardResult');
  if (!host) return;
  const orders = Array.isArray(data.orders) ? data.orders : [];
  const completedOrders = orders.filter(order => order.status === 'completed');
  const totalGb = completedOrders.reduce((sum, order) => sum + (Number(order.packageGb) || 0), 0);
  const latestReward = data.rewardSummary || completedOrders.find(order => order.rewardSummary)?.rewardSummary || null;
  const progress = Math.max(0, Math.min(5, Number(latestReward?.paidPackagesTowardFree) || 0));
  const freeCount = Math.max(0, Number(latestReward?.freePackagesAvailable) || 0);
  const monthlyStreak = Math.max(0, Number(latestReward?.monthlyStreak) || 0);
  const lastGb = Math.max(0, Number(latestReward?.lastCompletedPackageGb) || 0);
  const rows = orders.length ? orders.map(order => {
    const free = order.isFreeRedemption === true;
    const amount = Math.max(0, Number(order.totalDue) || 0);
    const gb = Math.max(0, Number(order.packageGb) || 0);
    return '<article class="account-order"><div class="account-order-main"><strong>' + gb + ' GB</strong>' +
      '<span>كود الطلب: <bdi>' + safeText(order.orderCode || '', 20) + '</bdi></span>' +
      '<small>' + formatDashboardDate(order.createdAt) + '</small></div>' +
      '<div class="account-order-side"><b>' + (free ? 'مجانًا' : moneyText(amount)) + '</b>' +
      '<span class="account-order-status status-' + safeText(order.status || 'unknown', 24) + '">' +
      safeText(dashboardStatusLabel(order.status)) + '</span></div></article>';
  }).join('') : '<div class="account-empty">لسه مفيش طلبات مسجلة على حسابك. أول طلب ليك هيظهر هنا.</div>';
  const rewardMarkup = latestReward
    ? '<section class="account-reward panel-glass"><div class="account-reward-heading"><div><span class="eyebrow">مكافأة الولاء</span><h3>اشحن 5 باقات وخد السادسة مجانًا</h3></div><strong>' + progress + '/5</strong></div>' +
      '<div class="account-progress"><span style="width:' + (progress * 20) + '%"></span></div><p>' +
      (freeCount > 0 ? 'عندك ' + freeCount + ' باقة مجانية متاحة.' : 'فاضلك ' + (5 - progress) + ' باقة مكتملة علشان تستحق الباقة المجانية.') +
      '</p><small>الشهور المتتالية: ' + monthlyStreak + '/5 · آخر باقة مكتملة: ' + (lastGb ? lastGb + ' GB' : '—') + '</small></section>'
    : '<section class="account-reward panel-glass"><div class="account-reward-heading"><div><span class="eyebrow">مكافآتك</span><h3>مكافآت حسابك</h3></div><strong>🎁</strong></div><p>هيظهر تقدم المكافآت بعد أول طلب مكتمل على حسابك.</p></section>';
  host.innerHTML =
    '<section class="account-welcome panel-glass"><div><span class="eyebrow">FLEXI NET • حساب العميل</span><h2>أهلًا بيك يا ' +
    safeText(storeCustomerProfile?.displayName || 'عميلنا العزيز', 80) + '</h2><p>كل طلباتك ومكافآتك محفوظة على حسابك.</p></div><span class="account-welcome-icon">✦</span></section>' +
    '<section class="account-stats"><article class="account-stat"><small>إجمالي الجيجا المنفذة</small><strong>' + totalGb.toLocaleString('en-US') +
    ' GB</strong></article><article class="account-stat"><small>الطلبات</small><strong>' + orders.length.toLocaleString('en-US') +
    '</strong></article><article class="account-stat"><small>باقات مجانية</small><strong>' + freeCount.toLocaleString('en-US') +
    '</strong></article></section>' + rewardMarkup +
    '<section class="account-orders-section"><div class="section-heading"><div><span class="eyebrow">ORDER HISTORY</span><h3>سجل طلباتك</h3><p>طلبات الرقم المسجل في حسابك.</p></div>' +
    '<button class="btn btn-glow" type="button" onclick="loadCustomerDashboard()">تحديث</button></div><div class="account-orders">' + rows + '</div></section>';
  host.classList.remove('hidden');
}
async function loadCustomerDashboard() {
  const host = $('customerDashboardResult');
  if (!host || !storeDb || !storeFs || !storeCurrentUser || storeCustomerProfile?.activationStatus !== 'active') return;
  host.classList.remove('hidden');
  host.innerHTML = '<div class="account-empty">جارٍ تحميل طلبات حسابك…</div>';
  try {
    const customerOrdersQuery = storeFs.query(
      storeFs.collection(storeDb, 'storeOrders'),
      storeFs.where('customerPhone', '==', storeCustomerProfile.phone),
      storeFs.limit(200)
    );
    const ordersSnapshot = await storeFs.getDocs(customerOrdersQuery);
    const orders = ordersSnapshot.docs.map(item => ({ id: item.id, ...item.data() })).sort((a,b) => {
      const av = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
      const bv = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
      return bv - av;
    });
    let rewardSummary = null;
    const lastCompleted = orders.find(order => order.status === 'completed');
    if (lastCompleted?.orderCode) {
      try {
        const publicSnap = await storeFs.getDoc(storeFs.doc(storeDb, 'storeOrderPublicStatus', lastCompleted.orderCode));
        if (publicSnap.exists()) rewardSummary = publicSnap.get('rewardSummary') || null;
      } catch (rewardError) { console.warn('Could not load customer reward summary', rewardError); }
    }
    renderCustomerDashboard({ orders, rewardSummary });
  } catch (error) {
    console.error('Customer dashboard load failed', error);
    host.innerHTML = '<div class="account-empty">تعذر تحميل طلباتك الآن. حدّث الصفحة وحاول مرة أخرى.</div>';
  }
}

function customerLoginEmail(phone) {
  return 'customer-' + normalizePhone(phone) + '@flexinet.invalid';
}
function customerWhatsAppActivationUrl(profile) {
  const phone = String(profile.phone || '');
  const message = 'مرحبًا، أريد تفعيل حساب Flexi Net Store.\\nالاسم: ' +
    (profile.displayName || '') + '\\nرقم الحساب: ' + phone +
    '\\nيرجى مراجعة الرقم وتفعيل الحساب.';
  return 'https://wa.me/201559522024?text=' + encodeURIComponent(message);
}
function setStoreAuthError(message) {
  const box = $('storeAuthError');
  if (box) box.textContent = message || '';
}
function showStoreAuthMode(mode) {
  $('storeLoginForm')?.classList.toggle('hidden', mode !== 'login');
  $('storeSignupForm')?.classList.toggle('hidden', mode !== 'signup');
  $('storePendingState')?.classList.add('hidden');
  $('storeAuthForms')?.classList.remove('hidden');
  $('storeAuthModeTitle').textContent = mode === 'signup' ? 'إنشاء حساب جديد' : 'تسجيل الدخول';
  $('storeAuthModeSubtitle').textContent = mode === 'signup'
    ? 'سجّل برقم موبايلك وكلمة مرور. التفعيل يتم يدويًا عبر واتساب.'
    : 'ادخل برقم الموبايل وكلمة المرور للوصول لطلباتك.';
  setStoreAuthError('');
}
function showStorePendingState(profile) {
  $('storeLoginForm')?.classList.add('hidden');
  $('storeSignupForm')?.classList.add('hidden');
  $('storePendingState')?.classList.remove('hidden');
  $('storeAuthForms')?.classList.add('hidden');
  $('storeAuthModeTitle').textContent = profile.activationStatus === 'rejected' ? 'تعذر تفعيل الحساب' : 'حسابك قيد المراجعة';
  $('storeAuthModeSubtitle').textContent = profile.activationStatus === 'rejected'
    ? 'تواصل مع الدعم لمراجعة بياناتك قبل إعادة طلب التفعيل.'
    : 'ابعت طلب التفعيل على واتساب. هنراجع رقمك يدويًا وبعدها هتقدر تدخل للمتجر.';
  $('storePendingPhone').textContent = profile.phone || '';
  $('storeWhatsAppActivationLink').href = customerWhatsAppActivationUrl(profile);
  setStoreAuthError('');
}
function showStoreCustomerApp(profile) {
  storeCustomerProfile = profile;
  $('storeAuthGate')?.classList.add('hidden');
  $('storeCustomerApp')?.classList.remove('hidden');
  $('storeAuthForms')?.classList.remove('hidden');
  if ($('storeCustomerPhoneBadge')) $('storeCustomerPhoneBadge').textContent = profile.phone || '';
  if ($('accountPhoneBadge')) $('accountPhoneBadge').textContent = profile.phone || '';
  if ($('rewardPhone')) $('rewardPhone').value = profile.phone || '';
  if ($('customerName')) { $('customerName').value = profile.displayName || ''; $('customerName').readOnly = true; }
  if ($('customerPhone')) { $('customerPhone').value = profile.phone || ''; $('customerPhone').readOnly = true; }
}
async function ensureStoreCustomerProfile(user, requestedProfile = null) {
  if (!user?.uid) throw new Error('تعذر تحديد حساب العميل.');
  if (storeProfilePromises.has(user.uid)) return storeProfilePromises.get(user.uid);
  const task = (async () => {
    const ref = storeFs.doc(storeDb, 'storeCustomerAccounts', user.uid);
    const snap = await storeFs.getDoc(ref);
    if (snap.exists()) return { uid: user.uid, ...snap.data() };
    const embeddedPhone = String(user.email || '').match(/^customer-(01[0125]\d{8})@flexinet\.invalid$/)?.[1] || '';
    const phone = requestedProfile?.phone || embeddedPhone;
    const displayName = String(requestedProfile?.displayName || storePendingSignupProfile?.displayName || user.displayName || '').trim();
    if (!validEgyptianMobile(phone) || displayName.length < 2) throw new Error('بيانات حساب العميل غير مكتملة. تواصل مع الدعم.');
    const profile = {
      phone,
      displayName: displayName.slice(0,80),
      activationStatus: 'pending',
      createdAt: storeFs.serverTimestamp(),
      updatedAt: storeFs.serverTimestamp()
    };
    await storeFs.setDoc(ref, profile);
    return { uid: user.uid, ...profile };
  })();
  storeProfilePromises.set(user.uid, task);
  try { return await task; }
  catch (error) { storeProfilePromises.delete(user.uid); throw error; }
}
function stopStoreProfileWatch() {
  if (storeProfileUnsubscribe) storeProfileUnsubscribe();
  storeProfileUnsubscribe = null;
}
function handleStoreProfileUpdate(profile) {
  storeCustomerProfile = profile;
  if (profile.activationStatus === 'active') {
    $('storeAuthGate')?.classList.add('hidden');
    $('storeCustomerApp')?.classList.remove('hidden');
    $('storeAuthForms')?.classList.remove('hidden');
    if ($('storeCustomerPhoneBadge')) $('storeCustomerPhoneBadge').textContent = profile.phone || '';
    if ($('accountPhoneBadge')) $('accountPhoneBadge').textContent = profile.phone || '';
    if ($('rewardPhone')) $('rewardPhone').value = profile.phone || '';
    if ($('customerName')) { $('customerName').value = profile.displayName || ''; $('customerName').readOnly = true; }
    if ($('customerPhone')) { $('customerPhone').value = profile.phone || ''; $('customerPhone').readOnly = true; }
    loadCustomerDashboard();
  } else {
    $('storeCustomerApp')?.classList.add('hidden');
    $('storeAuthGate')?.classList.remove('hidden');
    $('storeAuthForms')?.classList.add('hidden');
    showStorePendingState(profile);
  }
}
async function watchStoreCustomerProfile(user, initialProfile) {
  stopStoreProfileWatch();
  handleStoreProfileUpdate(initialProfile);
  const ref = storeFs.doc(storeDb, 'storeCustomerAccounts', user.uid);
  storeProfileUnsubscribe = storeFs.onSnapshot(ref, snap => {
    if (snap.exists()) handleStoreProfileUpdate({ uid: user.uid, ...snap.data() });
  }, error => {
    console.error('Customer account watch failed', error);
    setStoreAuthError('تعذر متابعة حالة تفعيل الحساب. حدّث الصفحة أو تواصل مع الدعم.');
  });
}
async function storeCustomerSignup(event) {
  event.preventDefault();
  setStoreAuthError('');
  const name = String($('storeSignupName')?.value || '').trim();
  const phone = normalizePhone($('storeSignupPhone')?.value);
  const password = String($('storeSignupPassword')?.value || '');
  const confirm = String($('storeSignupPasswordConfirm')?.value || '');
  if (name.length < 2) return setStoreAuthError('اكتب اسمك بشكل صحيح.');
  if (!validEgyptianMobile(phone)) return setStoreAuthError('اكتب رقم موبايل مصري صحيح مكوّن من 11 رقمًا.');
  if (password.length < 8) return setStoreAuthError('كلمة المرور لازم تكون 8 أحرف على الأقل.');
  if (password !== confirm) return setStoreAuthError('كلمتا المرور غير متطابقتين.');
  const button = $('storeSignupButton');
  if (button) { button.disabled = true; button.textContent = 'جارٍ إنشاء الحساب…'; }
  try {
    storePendingSignupProfile = { phone, displayName: name };
    const credential = await storeAuthSdk.createUserWithEmailAndPassword(storeAuth, customerLoginEmail(phone), password);
    await storeAuthSdk.updateProfile(credential.user, { displayName: name });
    const profile = await ensureStoreCustomerProfile(credential.user, { phone, displayName: name });
    storePendingSignupProfile = null;
    handleStoreProfileUpdate(profile);
  } catch (error) {
    storePendingSignupProfile = null;
    console.error('Customer registration failed', error);
    if (error.code === 'auth/email-already-in-use') setStoreAuthError('الرقم ده مسجل بالفعل. اختار تسجيل الدخول.');
    else if (error.code === 'auth/weak-password') setStoreAuthError('اختار كلمة مرور أقوى من 8 أحرف.');
    else if (error.code === 'permission-denied') setStoreAuthError('الحساب اتعمل، لكن قواعد حسابات المتجر لم تُنشر في Firestore بعد.');
    else setStoreAuthError(error.message || 'تعذر إنشاء الحساب. حاول مرة أخرى.');
  } finally {
    if (button) { button.disabled = false; button.textContent = 'إنشاء الحساب'; }
  }
}
async function storeCustomerLogin(event) {
  event.preventDefault();
  setStoreAuthError('');
  const phone = normalizePhone($('storeLoginPhone')?.value);
  const password = String($('storeLoginPassword')?.value || '');
  if (!validEgyptianMobile(phone)) return setStoreAuthError('اكتب رقم موبايل مصري صحيح.');
  if (!password) return setStoreAuthError('اكتب كلمة المرور.');
  const button = $('storeLoginButton');
  if (button) { button.disabled = true; button.textContent = 'جارٍ تسجيل الدخول…'; }
  try {
    await storeAuthSdk.signInWithEmailAndPassword(storeAuth, customerLoginEmail(phone), password);
  } catch (error) {
    console.error('Customer sign-in failed', error);
    setStoreAuthError(error.code === 'auth/invalid-credential'
      ? 'رقم الموبايل أو كلمة المرور غير صحيحة.'
      : error.message || 'تعذر تسجيل الدخول. حاول مرة أخرى.');
  } finally {
    if (button) { button.disabled = false; button.textContent = 'تسجيل الدخول'; }
  }
}
async function storeCustomerLogout() {
  try {
    stopStoreProfileWatch();
    storeCustomerProfile = null;
    storeCurrentUser = null;
    await storeAuthSdk.signOut(storeAuth);
  } catch (error) {
    console.error('Customer logout failed', error);
    setStoreAuthError('تعذر تسجيل الخروج. حاول مرة أخرى.');
  }
}
function storeContactForPasswordHelp() {
  const phone = normalizePhone($('storeLoginPhone')?.value);
  const message = 'مرحبًا، أحتاج مساعدة في حساب Flexi Net Store.' +
    (phone ? '\\nرقم الموبايل: ' + phone : '');
  window.open('https://wa.me/201559522024?text=' + encodeURIComponent(message), '_blank', 'noopener');
}
function setStoreAuthReadyState(user) {
  storeCurrentUser = user || null;
  if (!user) {
    stopStoreProfileWatch();
    storeCustomerProfile = null;
    storeProfilePromises.clear();
    $('storeCustomerApp')?.classList.add('hidden');
    $('storeAuthGate')?.classList.remove('hidden');
    $('storeAuthForms')?.classList.remove('hidden');
    $('storePendingState')?.classList.add('hidden');
    showStoreAuthMode('login');
    return;
  }
  ensureStoreCustomerProfile(user).then(profile => watchStoreCustomerProfile(user, profile)).catch(error => {
    console.error('Could not load customer activation profile', error);
    $('storeCustomerApp')?.classList.add('hidden');
    $('storeAuthGate')?.classList.remove('hidden');
    $('storeAuthForms')?.classList.remove('hidden');
    setStoreAuthError('تعذر قراءة حالة الحساب. قد تحتاج قواعد حسابات المتجر إلى النشر في Firestore.');
  });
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
    const [appSdk, firestoreSdk, authSdk] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js')
    ]);
    const app = appSdk.initializeApp(config, 'FlexiNetStore');
    storeDb = firestoreSdk.getFirestore(app);
    storeFs = { ...firestoreSdk };
    storeAuthSdk = authSdk;
    storeAuth = authSdk.getAuth(app);
    await authSdk.setPersistence(storeAuth, authSdk.browserLocalPersistence);
    authSdk.onAuthStateChanged(storeAuth, setStoreAuthReadyState);
    document.body.dataset.firebase = 'ready';
  } catch (error) {
    console.error('Store Firebase initialization failed', error);
    showStoreToast('تعذر تشغيل خدمة الطلبات. حدّث الصفحة أو تواصل مع الدعم.');
  }
}

window.showStoreView = showStoreView;
window.openCheckout = openCheckout;
window.closeCheckout = closeCheckout;
window.submitStoreOrder = submitStoreOrder;
window.trackOrder = trackOrder;
window.lookupRewards = lookupRewards;
window.loadCustomerDashboard = loadCustomerDashboard;
window.storeCustomerSignup = storeCustomerSignup;
window.storeCustomerLogin = storeCustomerLogin;
window.storeCustomerLogout = storeCustomerLogout;
window.showStoreAuthMode = showStoreAuthMode;
window.storeContactForPasswordHelp = storeContactForPasswordHelp;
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