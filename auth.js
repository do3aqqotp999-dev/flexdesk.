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
const config = window.FIREBASE_CONFIG || {};
const configured = Boolean(config.apiKey && !config.apiKey.includes('PASTE_') && config.projectId && !config.projectId.includes('PASTE_') && config.appId && !config.appId.includes('PASTE_'));
let sdk = null;
let firestoreSdk = null;
let firestore = null;
const ADMIN_EMAIL = 'do3aqqotp999@gmail.com';

function setError(message) { errorBox.textContent = message || ''; }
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
    if (mode === 'signup') {
      await sdk.createUserWithEmailAndPassword(auth,email,password);
    } else {
      await sdk.signInWithEmailAndPassword(auth,email,password);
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
    const [appSdk, authSdk, fsSdk] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js')
    ]);
    const firebaseApp = appSdk.initializeApp(config);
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
initializeFirebaseAuth();
