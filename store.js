'use strict';

const STORE_PACKAGES = [
  { gb: 15, price: 240 }, { gb: 20, price: 270 }, { gb: 30, price: 340 },
  { gb: 35, price: 380 }, { gb: 40, price: 420 }, { gb: 50, price: 500 },
  { gb: 60, price: 565 }, { gb: 70, price: 640 }, { gb: 80, price: 725 },
  { gb: 90, price: 810 }, { gb: 100, price: 900 }
];
const STORE_PAYMENTS = {
  instapay: { label: 'InstaPay', account: 'ahmed117118117@instapay', link: 'https://ipn.eg/S/ahmed117118117/instapay/8c0yeB' },
  vodafone_cash: { label: 'Vodafone Cash', account: '01500288887', link: '' }
};
const WHATSAPP_URL = 'https://wa.me/201559522024';
let storeDb = null;
let storeStorage = null;
let storeFs = null;
let selectedPackage = null;
let baseSelectedPackage = null;
let customerStatus = null;
let customerPhoneHash = '';
let lastOrderCode = '';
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
  ['shop','rewards','track'].forEach(key => $(`view-${key}`)?.classList.toggle('hidden', key !== view));
  document.querySelectorAll('.nav-link').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderPackages() {
  const host = $('packageGrid');
  if (!host) return;
  host.innerHTML = STORE_PACKAGES.map((plan, index) => `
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
  $('receiptFile').value = '';
  $('receiptFileName').textContent = 'لم يتم اختيار ملف';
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
  const welcomeEligible = !redeemed && customerStatus != null && customerStatus.lookupFailed !== true
    && customerStatus.welcomeDiscountUsed !== true && customerStatus.firstPaidOrderCompleted !== true;
  const discount = welcomeEligible ? 25 : 0;
  const due = redeemed ? 0 : Math.max(0, selectedPackage.price - discount);
  $('originalPrice').textContent = moneyText(selectedPackage.price);
  $('discountAmount').textContent = redeemed ? 'مكافأة مجانية' : discount ? `-${moneyText(discount)}` : '0 جنيه';
  $('amountDue').textContent = moneyText(due);
  $('firstOrderNote').textContent = welcomeEligible
    ? '🎁 خصم 25 جنيه متاح مبدئيًا لأول طلب لهذا الرقم، وسيتم التحقق منه قبل اعتماد الطلب.'
    : redeemed ? '🎁 سيتم استخدام مكافأة مجانية من رصيدك بعد مراجعتها.'
    : customerStatus?.lookupFailed ? 'تعذر التحقق من الكود أو الرقم. راجع البيانات؛ وسيُراجع الخصم قبل اعتماد الطلب.'
    : customerStatus == null ? 'اكتب رقم الموبايل للتحقق من خصم أول طلب.'
    : (customerStatus.welcomeDiscountUsed || customerStatus.firstPaidOrderCompleted) ? 'تم استخدام فرصة أول طلب لهذا الرقم سابقًا.'
    : 'يمكنك متابعة الطلب وإعادة التحقق من العرض.';
  $('receiptFile').required = due > 0;
  $('receiptUploadLabel').classList.toggle('hidden', due === 0);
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

function getFileExtension(file) {
  const match = String(file?.name || '').toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  if (match) return match[1];
  return ({ 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'application/pdf':'pdf' }[file?.type] || 'bin');
}

async function submitStoreOrder(event) {
  event.preventDefault();
  const button = $('submitOrderButton');
  const error = $('checkoutError');
  error.textContent = '';
  if (!storeDb || !storeFs || !storeStorage) return error.textContent = 'خدمة الطلبات غير جاهزة. جرّب تحديث الصفحة أو تواصل معنا على واتساب.';
  if (!selectedPackage) return error.textContent = 'اختار الباقة أولًا.';
  const customerName = $('customerName').value.trim();
  const customerPhone = normalizePhone($('customerPhone').value);
  if (customerName.length < 2) return error.textContent = 'اكتب اسمك بشكل صحيح.';
  if (!validEgyptianMobile(customerPhone)) return error.textContent = 'اكتب رقم موبايل مصري صحيح مكوّن من 11 رقمًا.';
  const latestHash = await hashPhone(customerPhone);
  customerPhoneHash = latestHash;
  customerStatus = readCachedCustomerStatus(latestHash);
  const rewardSourceCode = String($('rewardSourceCode')?.value || '').trim().toUpperCase();
  if (rewardSourceCode) {
    try {
      const latest = await loadRewardsForPhone(customerPhone, rewardSourceCode);
      customerStatus = { ...latest, verifiedForSession: true };
    } catch (lookupError) {
      if ($('redeemFreePackage').checked) return error.textContent = lookupError.message;
      return error.textContent = lookupError.message + ' أو امسح الكود وأرسل طلبًا عاديًا.';
    }
  }
  renderCheckoutTotals();
  const freeRedemption = Boolean($('redeemFreePackage').checked && Number(customerStatus?.freePackagesAvailable || 0) > 0);
  if ($('redeemFreePackage').checked && (!freeRedemption || !validOrderCode(rewardSourceCode))) return error.textContent = 'لا يمكن تأكيد المكافأة. اكتب كود آخر طلب مكتمل وتأكد من وجود رصيد مجاني.';
  if (freeRedemption) {
    const allowedGb = Number(customerStatus?.lastCompletedPackageGb || selectedPackage.gb);
    if (selectedPackage.gb !== allowedGb) return error.textContent = `المكافأة المجانية تكون بحجم آخر باقة مدفوعة (${allowedGb} جيجا).`;
  }
  const welcomeDiscount = !freeRedemption && customerStatus != null && customerStatus.lookupFailed !== true
    && customerStatus.welcomeDiscountUsed !== true && customerStatus.firstPaidOrderCompleted !== true ? 25 : 0;
  const totalDue = freeRedemption ? 0 : Math.max(0, selectedPackage.price - welcomeDiscount);
  const method = document.querySelector('input[name="paymentMethod"]:checked')?.value || 'instapay';
  const receiptFile = $('receiptFile').files?.[0] || null;
  if (totalDue > 0 && !receiptFile) return error.textContent = 'ارفع صورة إيصال التحويل قبل إرسال الطلب.';
  if (receiptFile && (receiptFile.size > 5 * 1024 * 1024 || !['image/jpeg','image/png','image/webp','application/pdf'].includes(receiptFile.type))) return error.textContent = 'ملف الإيصال لازم يكون صورة أو PDF وبحجم لا يزيد عن 5 ميجابايت.';

  button.disabled = true;
  button.textContent = 'جارٍ إرسال الطلب…';
  let uploadedPath = '';
  try {
    const phoneHash = await hashPhone(customerPhone);
    const orderCode = generateOrderCode();
    const orderRef = storeFs.doc(storeDb, 'storeOrders', orderCode);
    if (receiptFile) {
      const extension = getFileExtension(receiptFile);
      const filePath = `payment-receipts/${orderRef.id}/${Date.now()}-${Math.random().toString(36).slice(2,9)}.${extension}`;
      const fileRef = storeFs.ref(storeStorage, filePath);
      await storeFs.uploadBytes(fileRef, receiptFile, { contentType: receiptFile.type, customMetadata: { orderCode } });
      uploadedPath = filePath;
    }
    const publicStatusRef = storeFs.doc(storeDb, 'storeOrderPublicStatus', orderCode);
    const data = {
      orderCode,
      customerName,
      customerPhone,
      phoneHash,
      rewardSourceCode: freeRedemption ? rewardSourceCode : '',
      packageGb: selectedPackage.gb,
      packagePrice: selectedPackage.price,
      welcomeDiscount,
      totalDue,
      paymentMethod: freeRedemption ? 'reward' : method,
      paymentStatus: freeRedemption ? 'not_required' : 'pending_verification',
      receiptPath: uploadedPath,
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
    if (welcomeDiscount > 0) {
      const claimRef = storeFs.doc(storeDb, 'storeWelcomeClaims', phoneHash);
      batch.set(claimRef, {
        phoneHash,
        orderCode,
        status: 'reserved',
        createdAt: storeFs.serverTimestamp()
      });
    }
    await batch.commit();
    lastOrderCode = orderCode;
    $('successOrderCode').textContent = orderCode;
    try { localStorage.setItem('flexiNetLastRewardOrderCode', orderCode); } catch {}
    closeCheckout();
    $('successBackdrop').classList.remove('hidden');
    $('trackCode').value = orderCode;
  } catch (submitError) {
    console.error('Flexi Net Store order submission failed', submitError);
    if (uploadedPath && storeFs?.deleteObject && storeStorage) {
      try { await storeFs.deleteObject(storeFs.ref(storeStorage, uploadedPath)); }
      catch (cleanupError) { console.warn('Could not clean up an unlinked payment receipt', cleanupError); }
    }
    error.textContent = submitError?.code === 'permission-denied'
      ? (welcomeDiscount > 0
          ? 'خصم أول طلب غير متاح لهذا الرقم أو يوجد طلب أول قيد المراجعة بالفعل. امسح كود المكافأة وجرب بدون الخصم، أو تواصل مع الدعم.'
          : 'قواعد Firebase لم تسمح بالطلب. راجع نشر قواعد Firestore وStorage المرفقة.')
      : 'تعذر إرسال الطلب الآن. تأكد من الإنترنت وحاول مرة أخرى؛ ولو تم رفع الإيصال ولم يظهر الطلب، تواصل معنا على واتساب.';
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
    host.innerHTML = `<div class="lookup-card"><div class="lookup-stat"><small>الباقات للهدية التالية</small><b>${Number(status.paidPackagesTowardFree || 0)}/5</b></div><div class="lookup-stat"><small>شهور متتالية</small><b>${Number(status.monthlyStreak || 0)}/5</b></div><div class="lookup-stat"><small>باقات مجانية متاحة</small><b>${Number(status.freePackagesAvailable || 0)}</b></div></div>${status.welcomeDiscountUsed || status.firstPaidOrderCompleted ? '<p class="muted">تم استخدام فرصة خصم العميل الجديد لهذا الرقم.</p>' : '<p class="muted">خصم 25 جنيه متاح للطلب الأول المؤهل بعد مراجعة سجل الطلبات.</p>'}`;
  } catch (error) {
    console.error(error);
    host.textContent = error.message || 'تعذر قراءة المكافآت حاليًا. حاول مرة أخرى.';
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
  $('receiptFile')?.addEventListener('change', () => {
    const file = $('receiptFile').files?.[0];
    $('receiptFileName').textContent = file ? file.name : 'لم يتم اختيار ملف';
  });
}

async function initStoreFirebase() {
  const config = window.FIREBASE_CONFIG || {};
  if (!config.apiKey || !config.projectId || !config.appId) {
    showStoreToast('إعداد Firebase غير مكتمل.');
    return;
  }
  try {
    const [appSdk, firestoreSdk, storageSdk] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js')
    ]);
    const app = appSdk.initializeApp(config, 'FlexiNetStore');
    storeDb = firestoreSdk.getFirestore(app);
    storeStorage = storageSdk.getStorage(app);
    storeFs = { ...firestoreSdk, ...storageSdk };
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
window.copyTransferAccount = copyTransferAccount;
window.copyOrderCode = copyOrderCode;
window.goTrackOrder = goTrackOrder;
window.closeSuccess = closeSuccess;

renderPackages();
initPaymentOptions();
initStoreFirebase();

const params = new URLSearchParams(location.search);
const trackParam = params.get('track');
if (trackParam) { showStoreView('track'); $('trackCode').value = trackParam.toUpperCase(); $('trackForm').requestSubmit(); }
