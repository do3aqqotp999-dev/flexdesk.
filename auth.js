let auth = null;
let mode = 'signin';
const form = document.getElementById('authForm');
const submit = document.getElementById('authSubmit');
const errorBox = document.getElementById('authError');
const title = document.getElementById('authTitle');
const subtitle = document.getElementById('authSubtitle');
const switchText = document.getElementById('authSwitchText');
const switchButton = document.getElementById('authSwitch');
const forgotButton = document.getElementById('forgotPassword');
const passwordInput = document.getElementById('authPassword');
const emailInput = document.getElementById('authEmail');
const rememberButton = document.getElementById('rememberCredentialsButton');
const rememberMark = document.getElementById('rememberCredentialsMark');
const rememberHelp = document.getElementById('rememberCredentialsHelp');
const REMEMBER_EMAIL_KEY = 'flexdesk.rememberedEmail.v1';
const REMEMBER_ENABLED_KEY = 'flexdesk.rememberCredentials.v1';
let rememberCredentials = false;

try {
  rememberCredentials = localStorage.getItem(REMEMBER_ENABLED_KEY) === 'yes';
  if (rememberCredentials) emailInput.value = localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
} catch (error) {
  console.warn('Remembered email is unavailable in this browser', error);
}
const config = window.FIREBASE_CONFIG || {};
const configured = Boolean(config.apiKey && !config.apiKey.includes('PASTE_') && config.projectId && !config.projectId.includes('PASTE_') && config.appId && !config.appId.includes('PASTE_'));
let sdk = null;
let firestoreSdk = null;
let firestore = null;
const ADMIN_EMAIL = 'do3aqqotp999@gmail.com';

async function hashStoreCustomerPhone(phone) {
  const normalized = String(phone || '').replace(/\\D/g, '');
  if (!/^01[0125]\\d{8}$/.test(normalized)) {
    throw new Error('رقم موبايل العميل غير صالح؛ لا يمكن تحديث المكافآت.');
  }
  if (!window.crypto?.subtle) {
    throw new Error('المتصفح لا يدعم التحقق الآمن من رقم العميل.');
  }
  const bytes = new TextEncoder().encode(normalized);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map(value => value.toString(16).padStart(2, '0'))
    .join('');
}

function setError(message) { errorBox.textContent = message || ''; }
function renderRememberButton() {
  if (!rememberButton) return;
  rememberButton.classList.toggle('is-enabled', rememberCredentials);
  rememberButton.setAttribute('aria-pressed', String(rememberCredentials));
  if (rememberMark) rememberMark.textContent = rememberCredentials ? '✓' : '○';
  if (rememberHelp) rememberHelp.textContent = rememberCredentials
    ? 'تم تذكّر البريد على هذا الجهاز. بعد تسجيل الدخول، اسمح للمتصفح بحفظ كلمة المرور بأمان.'
    : 'يحفظ البريد على هذا الجهاز، ويتيح للمتصفح حفظ كلمة المرور في مدير كلمات المرور الآمن.';
}
function setRememberCredentials(enabled) {
  rememberCredentials = Boolean(enabled);
  try {
    if (rememberCredentials) {
      const email = emailInput.value.trim();
      if (!email) {
        rememberCredentials = false;
        setError('اكتب البريد الإلكتروني أولًا، ثم اضغط «تذكّر بيانات الدخول».');
        renderRememberButton();
        emailInput.focus();
        return;
      }
      localStorage.setItem(REMEMBER_ENABLED_KEY, 'yes');
      localStorage.setItem(REMEMBER_EMAIL_KEY, email);
    } else {
      localStorage.removeItem(REMEMBER_ENABLED_KEY);
      localStorage.removeItem(REMEMBER_EMAIL_KEY);
    }
  } catch (error) {
    console.warn('Could not update remembered email', error);
    setError('المتصفح منع حفظ البريد على هذا الجهاز. يمكنك استخدام مدير كلمات المرور في المتصفح.');
  }
  renderRememberButton();
}
rememberButton?.addEventListener('click', () => {
  setError('');
  setRememberCredentials(!rememberCredentials);
});
emailInput?.addEventListener('change', () => {
  if (rememberCredentials) {
    try { localStorage.setItem(REMEMBER_EMAIL_KEY, emailInput.value.trim()); } catch {}
  }
});
async function askBrowserToStoreCredential() {
  if (!rememberCredentials) return;
  // Never store the password in app storage. Use the browser's secure
  // credential manager where supported; standard autocomplete attributes
  // also allow the browser to offer its normal save-password prompt.
  try {
    if ('PasswordCredential' in window && navigator.credentials?.store) {
      const credential = new PasswordCredential(form);
      await navigator.credentials.store(credential);
    }
  } catch (error) {
    console.info('Browser password manager did not accept a credential-store request', error);
  }
}
function translateError(error) {
  const code = error?.code || '';
  const messages = {
    'auth/invalid-email':'البريد الإلكتروني غير صحيح.',
    'auth/invalid-credential':'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    'auth/user-not-found':'الحساب غير موجود. أنشئ حسابًا جديدًا أولًا.',
    'auth/wrong-password':'كلمة المرور غير صحيحة.',
    'auth/email-already-in-use':'البريد ده مسجل بالفعل. سجّل دخولك بدل إنشاء حساب.',
    'auth/weak-password':'كلمة المرور لازم تكون 6 أحرف على الأقل.',
    'auth/too-many-requests':'محاولات كتير. استنى قليلًا وجرب تاني.',
    'auth/network-request-failed':'في مشكلة اتصال بالإنترنت. جرّب تاني.',
    'auth/operation-not-allowed':'فعّل طريقة Email/Password من إعدادات Firebase Authentication.',
    'auth/unauthorized-domain':'أضف دومين GitHub Pages إلى Authorized domains داخل Firebase Authentication.'
  };
  return messages[code] || 'حصل خطأ أثناء تسجيل الدخول. راجع إعدادات Firebase وحاول مرة أخرى.';
}
function updateMode() {
  setError('');
  const creating = mode === 'signup';
  title.textContent = creating ? 'إنشاء حساب جديد' : 'تسجيل الدخول';
  subtitle.textContent = creating ? 'استخدم بريدك الإلكتروني وكلمة مرور لحساب FlexDesk.' : 'سجّل دخولك بحسابك للوصول إلى بياناتك.';
  submit.textContent = creating ? 'إنشاء الحساب' : 'تسجيل الدخول';
  switchText.textContent = creating ? 'عندك حساب بالفعل؟' : 'لسه معندكش حساب؟';
  switchButton.textContent = creating ? 'تسجيل الدخول' : 'إنشاء حساب جديد';
  forgotButton.classList.toggle('hidden', creating);
  rememberButton?.classList.toggle('hidden', creating);
  if (creating) rememberHelp?.classList.add('hidden'); else rememberHelp?.classList.remove('hidden');
  passwordInput.autocomplete = creating ? 'new-password' : 'current-password';
}
switchButton.addEventListener('click', () => { mode = mode === 'signin' ? 'signup' : 'signin'; updateMode(); });
forgotButton.addEventListener('click', async () => {
  if (!auth || !sdk) return setError('تسجيل الدخول غير جاهز. لازم تكمل إعداد Firebase أولًا.');
  const email = document.getElementById('authEmail').value.trim();
  if (!email) return setError('اكتب بريدك الإلكتروني الأول علشان نبعت رابط تغيير كلمة المرور.');
  try { auth.languageCode = 'ar'; await sdk.sendPasswordResetEmail(auth,email); setError('تم إرسال رابط استعادة كلمة المرور إلى بريدك.'); }
  catch (error) { setError(translateError(error)); }
});
form.addEventListener('submit', async event => {
  event.preventDefault(); setError('');
  if (!auth || !sdk) return setError('لسه محتاجين إعداد Firebase. انسخ إعدادات تطبيق الويب في ملف firebase-config.js ثم ارفع الملف على GitHub.');
  const email = document.getElementById('authEmail').value.trim();
  const password = passwordInput.value;
  submit.disabled = true; submit.textContent = 'جارٍ التحقق...';
  try {
    // Firebase's auth-state observer handles profile checks and app entry.
    // Do not initialize the account here as well, otherwise sign-in can race
    // the observer and create duplicate Firestore listeners.
    if (rememberCredentials) {
      try { localStorage.setItem(REMEMBER_EMAIL_KEY, email); } catch {}
    }
    if (mode === 'signup') {
      await sdk.createUserWithEmailAndPassword(auth,email,password);
    } else {
      await sdk.signInWithEmailAndPassword(auth,email,password);
      await askBrowserToStoreCredential();
    }
  } catch (error) {
    console.error('Sign-in or account data initialization failed', error);
    setError(error?.code ? translateError(error) : (error?.message || 'تم تسجيل الدخول، لكن تعذر تحميل بيانات الحساب. تأكد من إعداد Firestore وقواعد الحماية.'));
  }
  finally { submit.disabled = false; submit.textContent = mode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول'; }
});

async function initializeFirebaseAuth() {
  if (!configured) {
    console.warn('Firebase is not configured. Auth UI is ready, but real sign-in requires firebase-config.js.');
    return;
  }
  try {
    const [appSdk, authSdk, fsSdk, storageSdk, functionsSdk, messagingSdk] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging.js')
    ]);
    const firebaseApp = appSdk.initializeApp(config);
    const storage = storageSdk.getStorage(firebaseApp);
    const cloudFunctions = functionsSdk.getFunctions(firebaseApp, 'us-central1');
    let pushMessaging = null;
    let pushForegroundListenerAttached = false;

    async function registerAdminPush(promptPermission) {
      if (!auth.currentUser?.email || auth.currentUser.email.toLowerCase() !== ADMIN_EMAIL || !auth.currentUser.emailVerified) {
        throw new Error('إشعارات الطلبات متاحة لبريد المدير بعد تأكيده فقط.');
      }
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        throw new Error('المتصفح الحالي لا يدعم إشعارات الويب. جرّب Chrome على Android أو Safari على iPhone بعد إضافة FlexDesk للشاشة الرئيسية.');
      }
      const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const isStandalone = Boolean(navigator.standalone) || window.matchMedia('(display-mode: standalone)').matches;
      if (isIOS && !isStandalone) {
        throw new Error('على iPhone: افتح FlexDesk في Safari، واضغط مشاركة ثم «إضافة إلى الشاشة الرئيسية»، وافتحه من الأيقونة قبل تفعيل الإشعارات.');
      }
      const vapidKey = String(window.FIREBASE_VAPID_KEY || '').trim();
      if (!vapidKey || vapidKey.includes('PASTE_VAPID')) {
        throw new Error('ناقص مفتاح إشعارات VAPID العام في firebase-config.js.');
      }
      if (!(await messagingSdk.isSupported())) {
        throw new Error('خدمة Push غير مدعومة في هذا المتصفح أو هذا الوضع. حدّث المتصفح وجرب تثبيت التطبيق على الشاشة الرئيسية.');
      }
      if (promptPermission && Notification.permission !== 'granted') {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('لم تسمح بالإشعارات. فعّلها من إعدادات الموقع في المتصفح ثم حاول مرة أخرى.');
      }
      if (Notification.permission !== 'granted') return false;
      const registration = await navigator.serviceWorker.register('./sw.js?v=28');
      await navigator.serviceWorker.ready;
      if (!pushMessaging) pushMessaging = messagingSdk.getMessaging(firebaseApp);
      const token = await messagingSdk.getToken(pushMessaging, { vapidKey, serviceWorkerRegistration: registration });
      if (!token) throw new Error('لم يستطع المتصفح إنشاء رمز إشعارات لهذا الجهاز.');
      const saveToken = functionsSdk.httpsCallable(cloudFunctions, 'registerAdminPushToken');
      await saveToken({ token });
      if (!pushForegroundListenerAttached) {
        messagingSdk.onMessage(pushMessaging, payload => {
          const data = payload?.data || {};
          const ordersPage = document.getElementById('page-storeOrders');
          if (ordersPage?.classList.contains('hidden') && typeof window.toast === 'function') {
            window.toast(data.body || 'وصلك طلب جديد من Flexi Net Store.');
          }
        });
        pushForegroundListenerAttached = true;
      }
      return true;
    }
    auth = authSdk.getAuth(firebaseApp);
    sdk = authSdk;
    // Keep the user's Firebase session across refreshes and browser restarts.
    await authSdk.setPersistence(auth, authSdk.browserLocalPersistence);
    firestoreSdk = fsSdk;
    firestore = fsSdk.getFirestore(firebaseApp);

    window.flexCloudStore = {
      async read(uid) {
        const ref = fsSdk.doc(firestore, 'users', uid, 'appData', 'main');
        const snap = await fsSdk.getDoc(ref);
        return { exists: snap.exists(), data: snap.exists() ? (snap.data().payload || null) : null };
      },
      async write(uid, payload) {
        const ref = fsSdk.doc(firestore, 'users', uid, 'appData', 'main');
        await fsSdk.setDoc(ref, { ownerUid: uid, payload, schemaVersion: 1, updatedAt: Date.now() });
      },
      watch(uid, onData, onError) {
        const ref = fsSdk.doc(firestore, 'users', uid, 'appData', 'main');
        return fsSdk.onSnapshot(ref, snap => {
          if (snap.exists() && snap.data().payload) onData(snap.data().payload);
        }, onError);
      }
    };

    window.flexAdminStore = {
      isAdmin(user = auth.currentUser) {
        return Boolean(user?.email && user.email.toLowerCase() === ADMIN_EMAIL);
      },
      async ensureProfile(user) {
        if (!user?.uid || !user.email) throw new Error('تعذر تحديد بريد الحساب الحالي.');
        const ref = fsSdk.doc(firestore, 'userProfiles', user.uid);
        const snap = await fsSdk.getDoc(ref);
        if (!snap.exists()) {
          const profile = {
            email: user.email,
            displayName: user.displayName || '',
            blocked: false,
            createdAt: fsSdk.serverTimestamp(),
            lastLoginAt: fsSdk.serverTimestamp(),
            updatedAt: fsSdk.serverTimestamp()
          };
          await fsSdk.setDoc(ref, profile);
          return { ...profile, blocked: false };
        }
        const profile = snap.data();
        if (profile.blocked === true) return profile;
        await fsSdk.updateDoc(ref, {
          email: user.email,
          displayName: user.displayName || profile.displayName || '',
          lastLoginAt: fsSdk.serverTimestamp(),
          updatedAt: fsSdk.serverTimestamp()
        });
        return profile;
      },
      watchMyProfile(uid, onBlocked, onError) {
        const ref = fsSdk.doc(firestore, 'userProfiles', uid);
        return fsSdk.onSnapshot(ref, snap => {
          if (snap.exists() && snap.data().blocked === true) onBlocked(snap.data());
        }, onError);
      },
      async listUsers() {
        if (!this.isAdmin()) throw new Error('لوحة الإدارة متاحة للبريد المخصص للمدير فقط.');
        if (!auth.currentUser.emailVerified) throw new Error('لازم تأكد بريد المدير أولًا قبل فتح قائمة المستخدمين.');
        const result = await fsSdk.getDocs(fsSdk.collection(firestore, 'userProfiles'));
        return result.docs.map(docSnap => ({ uid: docSnap.id, ...docSnap.data() }));
      },
      async setBlocked(uid, blocked) {
        if (!this.isAdmin() || !auth.currentUser.emailVerified) throw new Error('صلاحية المدير تتطلب تأكيد البريد الإلكتروني.');
        if (uid === auth.currentUser.uid) throw new Error('لا يمكنك إيقاف حساب المدير الحالي.');
        const ref = fsSdk.doc(firestore, 'userProfiles', uid);
        await fsSdk.updateDoc(ref, {
          blocked: Boolean(blocked),
          blockedAt: blocked ? fsSdk.serverTimestamp() : null,
          blockedBy: auth.currentUser.uid,
          updatedAt: fsSdk.serverTimestamp()
        });
      },
      async sendResetEmail(email) {
        if (!this.isAdmin() || !auth.currentUser.emailVerified) throw new Error('صلاحية المدير تتطلب تأكيد البريد الإلكتروني.');
        auth.languageCode = 'ar';
        await authSdk.sendPasswordResetEmail(auth, email);
      },
      async sendAdminVerification() {
        if (!this.isAdmin()) throw new Error('البريد الحالي ليس بريد المدير المحدد.');
        auth.languageCode = 'ar';
        await authSdk.sendEmailVerification(auth.currentUser);
      },
      async refreshCurrentUser() {
        if (!this.isAdmin()) throw new Error('البريد الحالي ليس بريد المدير المحدد.');
        await authSdk.reload(auth.currentUser);
        await authSdk.getIdToken(auth.currentUser, true);
        return Boolean(auth.currentUser.emailVerified);
      }
    };

    window.flexStoreAdmin = {
      assertAdmin() {
        if (!auth.currentUser?.email || auth.currentUser.email.toLowerCase() !== ADMIN_EMAIL || !auth.currentUser.emailVerified) {
          throw new Error('إدارة طلبات المتجر تتطلب تسجيل الدخول ببريد المدير وتأكيده.');
        }
      },
      watchOrders(onData, onError) {
        this.assertAdmin();
        const ordersQuery = fsSdk.query(
          fsSdk.collection(firestore, 'storeOrders'),
          fsSdk.orderBy('createdAt', 'desc'),
          fsSdk.limit(200)
        );
        return fsSdk.onSnapshot(ordersQuery, snapshot => {
          onData(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
        }, onError);
      },
      async listStoreCustomerAccounts() {
        this.assertAdmin();
        const snapshot = await fsSdk.getDocs(fsSdk.collection(firestore, 'storeCustomerAccounts'));
        return snapshot.docs
          .map(item => ({ uid: item.id, ...item.data() }))
          .filter(item => item.activationStatus === 'pending' || item.activationStatus === 'rejected')
          .sort((a,b) => {
            const av = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
            const bv = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
            return bv - av;
          });
      },
      async setStoreCustomerActivation(uid, status) {
        this.assertAdmin();
        if (!uid || !['active', 'rejected'].includes(status)) throw new Error('حالة تفعيل غير صالحة.');
        const ref = fsSdk.doc(firestore, 'storeCustomerAccounts', uid);
        await fsSdk.updateDoc(ref, {
          activationStatus: status,
          activatedAt: status === 'active' ? fsSdk.serverTimestamp() : null,
          activatedBy: status === 'active' ? auth.currentUser.uid : null,
          rejectedAt: status === 'rejected' ? fsSdk.serverTimestamp() : null,
          rejectedBy: status === 'rejected' ? auth.currentUser.uid : null,
          updatedAt: fsSdk.serverTimestamp()
        });
      },
      async getReceiptUrl(path) {
        this.assertAdmin();
        if (!path || typeof path !== 'string') throw new Error('مسار الإيصال غير صالح.');
        return await storageSdk.getDownloadURL(storageSdk.ref(storage, path));
      },
      async setPaymentVerified(orderId) {
        this.assertAdmin();
        const orderRef = fsSdk.doc(firestore, 'storeOrders', orderId);
        await fsSdk.runTransaction(firestore, async transaction => {
          const snap = await transaction.get(orderRef);
          if (!snap.exists()) throw new Error('الطلب غير موجود.');
          const order = snap.data();
          if (order.isFreeRedemption) throw new Error('هذا طلب مكافأة مجانية ولا يحتاج تحويلًا. استخدم زر اعتماد وتنفيذ المكافأة.');
          if (order.status !== 'pending_review') throw new Error('حالة الطلب تغيّرت بالفعل. حدّث القائمة.');
          transaction.update(orderRef, {
            status: 'payment_verified',
            paymentStatus: 'verified',
            paymentVerifiedAt: fsSdk.serverTimestamp(),
            paymentVerifiedBy: auth.currentUser.uid,
            updatedAt: fsSdk.serverTimestamp()
          });
          const publicRef = fsSdk.doc(firestore, 'storeOrderPublicStatus', order.orderCode);
          transaction.update(publicRef, { status: 'payment_verified', updatedAt: fsSdk.serverTimestamp() });
        });
      },
      async rejectOrder(orderId) {
        this.assertAdmin();
        const orderRef = fsSdk.doc(firestore, 'storeOrders', orderId);
        await fsSdk.runTransaction(firestore, async transaction => {
          const snap = await transaction.get(orderRef);
          if (!snap.exists()) throw new Error('الطلب غير موجود.');
          const order = snap.data();
          if (order.status === 'completed') throw new Error('لا يمكن رفض طلب تم تنفيذه.');
          let claimRef = null;
          let claimSnap = null;
          let customerSnap = null;
          if (Number(order.welcomeDiscount || 0) > 0) {
            // Derive the key from the phone number instead of trusting a client-supplied hash.
            const customerHash = await hashStoreCustomerPhone(order.customerPhone);
            claimRef = fsSdk.doc(firestore, 'storeWelcomeClaims', customerHash);
            const customerRef = fsSdk.doc(firestore, 'storeCustomerStatus', customerHash);
            claimSnap = await transaction.get(claimRef);
            customerSnap = await transaction.get(customerRef);
          }
          transaction.update(orderRef, { status: 'rejected', rejectedAt: fsSdk.serverTimestamp(), rejectedBy: auth.currentUser.uid, updatedAt: fsSdk.serverTimestamp() });
          const publicRef = fsSdk.doc(firestore, 'storeOrderPublicStatus', order.orderCode);
          transaction.update(publicRef, { status: 'rejected', updatedAt: fsSdk.serverTimestamp() });
          if (claimSnap?.exists() && claimSnap.data().orderCode === order.orderCode && claimSnap.data().status === 'reserved') {
            if (customerSnap?.exists() && customerSnap.data().welcomeDiscountUsed) {
              transaction.update(claimRef, { status: 'used', usedAt: fsSdk.serverTimestamp(), updatedAt: fsSdk.serverTimestamp() });
            } else {
              transaction.delete(claimRef);
            }
          }
        });
      },
      async completeOrder(orderId) {
        this.assertAdmin();
        const orderRef = fsSdk.doc(firestore, 'storeOrders', orderId);
        await fsSdk.runTransaction(firestore, async transaction => {
          const orderSnap = await transaction.get(orderRef);
          if (!orderSnap.exists()) throw new Error('الطلب غير موجود.');
          const order = orderSnap.data();
          if (order.status === 'completed') return;
          if (order.status === 'rejected') throw new Error('لا يمكن تنفيذ طلب مرفوض.');
          if (!order.isFreeRedemption && Number(order.totalDue || 0) > 0 && order.paymentStatus !== 'verified') {
            throw new Error('أكد وصول المبلغ أولًا، ثم نفّذ الباقة.');
          }
          // Recompute the reward key from the verified order phone; never trust the client-supplied hash.
          const customerHash = await hashStoreCustomerPhone(order.customerPhone);
          const customerRef = fsSdk.doc(firestore, 'storeCustomerStatus', customerHash);
          const welcomeClaimRef = fsSdk.doc(firestore, 'storeWelcomeClaims', customerHash);
          const customerSnap = await transaction.get(customerRef);
          const welcomeClaimSnap = await transaction.get(welcomeClaimRef);
          const customer = customerSnap.exists() ? customerSnap.data() : {};
          let freePackagesAvailable = Number(customer.freePackagesAvailable || 0);
          let paidPackagesTowardFree = Number(customer.paidPackagesTowardFree || 0);
          let monthlyStreak = Number(customer.monthlyStreak || 0);
          let lastMonthlyMonth = String(customer.lastMonthlyMonth || '');
          let welcomeDiscountUsed = Boolean(customer.welcomeDiscountUsed);
          let lastCompletedPackageGb = Number(customer.lastCompletedPackageGb || 0);
          let rewardMessages = [];

          if (order.isFreeRedemption) {
            if (freePackagesAvailable < 1) throw new Error('لا توجد مكافأة مجانية متاحة لهذا الرقم. راجع تقدم العميل قبل التنفيذ.');
            freePackagesAvailable -= 1;
          } else {
            if (Number(order.welcomeDiscount || 0) > 0) {
              if (welcomeDiscountUsed) throw new Error('هذا الرقم استخدم خصم أول طلب بالفعل. لا تعتمد الطلب قبل مراجعة فرق السعر أو رفضه.');
              if (!welcomeClaimSnap.exists() || welcomeClaimSnap.data().orderCode !== order.orderCode || welcomeClaimSnap.data().status !== 'reserved') {
                throw new Error('حجز خصم أول طلب غير موجود أو مرتبط بطلب آخر. راجع الطلب قبل اعتماده.');
              }
            }
            // The first paid and completed purchase consumes first-order eligibility,
            // even if the customer did not receive the discount in that order.
            welcomeDiscountUsed = true;
            paidPackagesTowardFree += 1;
            if (paidPackagesTowardFree >= 5) {
              paidPackagesTowardFree = 0;
              freePackagesAvailable += 1;
              rewardMessages.push('استحق باقة مجانية بعد 5 باقات مدفوعة');
            }
            if (order.monthlySubscription) {
              const orderDate = typeof order.createdAt?.toDate === 'function' ? order.createdAt.toDate() : new Date();
              const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).formatToParts(orderDate);
              const year = parts.find(part => part.type === 'year')?.value || String(orderDate.getFullYear());
              const month = parts.find(part => part.type === 'month')?.value || String(orderDate.getMonth() + 1).padStart(2, '0');
              const currentMonth = `${year}-${month}`;
              const monthIndex = key => { const [y, m] = String(key || '').split('-').map(Number); return y && m ? y * 12 + m : -999999; };
              if (lastMonthlyMonth !== currentMonth) {
                monthlyStreak = monthIndex(lastMonthlyMonth) === monthIndex(currentMonth) - 1 ? monthlyStreak + 1 : 1;
                lastMonthlyMonth = currentMonth;
                if (monthlyStreak >= 5) {
                  monthlyStreak = 0;
                  freePackagesAvailable += 1;
                  rewardMessages.push('استحق باقة مجانية بعد 5 شهور متتالية');
                }
              }
            }
            lastCompletedPackageGb = Number(order.packageGb || 0);
          }

          if (!order.isFreeRedemption) {
            if (welcomeClaimSnap.exists()) {
              const existingClaim = welcomeClaimSnap.data();
              if (existingClaim.status !== 'used') {
                transaction.update(welcomeClaimRef, {
                  status: 'used', orderCode: order.orderCode,
                  usedAt: fsSdk.serverTimestamp(), updatedAt: fsSdk.serverTimestamp()
                });
              }
            } else {
              transaction.set(welcomeClaimRef, {
                phoneHash: customerHash, orderCode: order.orderCode, status: 'used',
                createdAt: fsSdk.serverTimestamp(), usedAt: fsSdk.serverTimestamp()
              });
            }
          }
          transaction.set(customerRef, {
            welcomeDiscountUsed,
            paidPackagesTowardFree,
            monthlyStreak,
            lastMonthlyMonth,
            freePackagesAvailable,
            lastCompletedPackageGb,
            updatedAt: fsSdk.serverTimestamp()
          }, { merge: true });
          const rewardSummary = {
            welcomeDiscountUsed,
            paidPackagesTowardFree,
            monthlyStreak,
            freePackagesAvailable,
            lastCompletedPackageGb
          };
          transaction.update(orderRef, {
            status: 'completed',
            completedAt: fsSdk.serverTimestamp(),
            completedBy: auth.currentUser.uid,
            rewardMessages,
            rewardSummary,
            updatedAt: fsSdk.serverTimestamp()
          });
          const publicRef = fsSdk.doc(firestore, 'storeOrderPublicStatus', order.orderCode);
          transaction.update(publicRef, {
            status: 'completed',
            rewardSummary,
            updatedAt: fsSdk.serverTimestamp()
          });
        });
      },
      async enablePushNotifications() {
        this.assertAdmin();
        return await registerAdminPush(true);
      },
      async syncPushToken() {
        this.assertAdmin();
        if (!('Notification' in window) || Notification.permission !== 'granted') return false;
        return await registerAdminPush(false);
      }
    };

    window.flexAuthSignOut = () => authSdk.signOut(auth);
    authSdk.onAuthStateChanged(auth, async user => {
      // Restore a previously signed-in session after refresh. The same path
      // also handles a fresh sign-in and an explicit sign-out.
      if (user) {
        try {
          await window.setAuthUser(user);
        } catch (error) {
          console.error('Could not restore Firebase session', error);
          setError('تعذر استعادة جلسة الحساب. حدّث الصفحة وحاول مرة أخرى.');
        }
      } else {
        // On a fresh page load with no persisted Firebase user, show login.
        // This also handles an explicit sign-out without relying on an in-memory flag.
        await window.setAuthUser(null,true);
      }
    });
  } catch (error) {
    console.error('Firebase initialization failed',error);
    setError('تعذر تشغيل تسجيل الدخول. تأكد من اتصال الإنترنت وبيانات Firebase.');
  }
}
updateMode();
renderRememberButton();
initializeFirebaseAuth();
