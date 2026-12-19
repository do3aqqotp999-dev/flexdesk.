<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="theme-color" content="#10051f">
  <meta name="description" content="Flexi Net Store — اختار باقتك واطلبها بسهولة.">
  <title>Flexi Net Store — اشحن جيجاتك الآن</title>
  <link rel="icon" href="./icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="./store.css?v=26">
  <script src="./firebase-config.js?v=17"></script>
  <script defer src="./store.js?v=27"></script>
</head>
<body>
  <div class="store-shell">
    <header class="store-header">
      <a class="store-brand" href="./store.html" aria-label="Flexi Net Store - الرئيسية">
        <span class="brand-wifi">◉</span><span class="brand-name">Flexi<span>Net</span><small>STORE</small></span>
      </a>
      <nav class="store-nav" aria-label="القائمة الرئيسية">
        <button class="nav-link active" data-view="shop" onclick="showStoreView('shop')">الرئيسية</button>
        <button class="nav-link" data-view="rewards" onclick="showStoreView('rewards')">المكافآت</button>
        <button class="nav-link" data-view="track" onclick="showStoreView('track')">طلباتي</button>
      </nav>
      <a class="support-mini" href="https://wa.me/201559522024?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7%D9%8B%20%D8%8C%20%D8%B9%D9%86%D8%AF%D9%8A%20%D8%A7%D8%B3%D8%AA%D9%81%D8%B3%D8%A7%D8%B1%20%D8%A8%D8%AE%D8%B5%D9%88%D8%B5%20Flexi%20Net%20Store" target="_blank" rel="noopener">الدعم</a>
    </header>

    <main>
      <section class="store-view" id="view-shop">
        <div class="hero-store">
          <div class="hero-orbit orbit-a"></div><div class="hero-orbit orbit-b"></div>
          <div class="hero-copy">
            <span class="eyebrow"><i></i> FLEXI NET STORE</span>
            <h1>اشحن جيجاتك الآن<br><em>بسهولة وأمان</em></h1>
            <p>اختار باقتك، ابعت إثبات التحويل، وتابع طلبك خطوة بخطوة.</p>
            <div class="hero-points"><span>دفع يدوي آمن</span><span>إثبات تحويل</span><span>متابعة الطلب</span></div>
            <button class="btn btn-glow" onclick="document.getElementById('packages').scrollIntoView({behavior:'smooth'})">اختار باقتك <b>←</b></button>
          </div>
          <div class="hero-art" aria-hidden="true"><img src="./store-hero.webp" alt="" fetchpriority="high"></div>
          <div class="hero-discount"><b>10</b><span>جنيه خصم<br>على كل شحنة</span><small>لكل عملية شحن مدفوعة</small></div>
        </div>

        <div class="trust-row">
          <div><span class="trust-icon">✓</span><b>طلب واضح</b><small>كل التفاصيل قبل الإرسال</small></div>
          <div><span class="trust-icon">↗</span><b>دفع مرن</b><small>إنستا باي أو فودافون كاش</small></div>
          <div><span class="trust-icon">◷</span><b>متابعة سهلة</b><small>اعرف حالة طلبك بالكود</small></div>
        </div>

        <section class="section-block" id="packages">
          <div class="section-heading"><div><span class="eyebrow">اختار اللي يناسبك</span><h2>الباقات المتاحة</h2><p>أسعار واضحة ومحددة قبل ما تطلب.</p></div><span class="live-dot">متاح للطلب</span></div>
          <div class="package-grid" id="packageGrid"></div>
        </section>

        <section class="welcome-offer-strip">
          <div class="gift-icon">✦</div>
          <div><small>خصم على كل شحنة</small><strong>خصم 10 جنيه على كل عملية شحن</strong><span>يُطبق تلقائيًا على كل طلب مدفوع.</span></div>
          <b class="offer-value">-10 ج</b>
        </section>

        <section class="section-block benefits-block">
          <div class="section-heading"><div><span class="eyebrow">ليه Flexi Net؟</span><h2>تجربة طلب مريحة</h2></div></div>
          <div class="benefit-grid">
            <article><span>⌁</span><b>اختيار سريع</b><small>حدد الجيجا والسعر في ثواني.</small></article>
            <article><span>▧</span><b>إيصال التحويل</b><small>ارفع صورة التحويل مع الطلب.</small></article>
            <article><span>✓</span><b>مراجعة بشرية</b><small>يتم التأكد من وصول المبلغ قبل التنفيذ.</small></article>
          </div>
        </section>
      </section>

      <section class="store-view hidden" id="view-rewards">
        <div class="page-hero rewards-hero"><span class="trophy">🏆</span><div><span class="eyebrow">FLEXI NET REWARDS</span><h1>كل ما تشحن أكتر<br><em>تكسب أكتر</em></h1><p>مكافآت للعميل الجديد والعملاء المستمرين.</p></div></div>
        <div class="reward-cards">
          <article class="reward-card welcome-reward"><span class="reward-tag">خصم مستمر</span><div class="reward-art">🎁<b>-10</b></div><div><h2>خصم 10 جنيه</h2><p>على كل عملية شحن من Flexi Net Store.</p><small>يُطبق تلقائيًا على كل طلب مدفوع.</small></div></article>
          <article class="reward-card"><span class="reward-tag gold">عرض الباقات</span><div class="reward-art">🎁<b>5 + 1</b></div><div><h2>اشتري 5 باقات وخد السادسة مجانًا</h2><p>كل خمس باقات مدفوعة ومكتملة تمنحك باقة مجانية بحجم آخر باقة مدفوعة.</p></div></article>
          <article class="reward-card"><span class="reward-tag cyan">عرض الاستمرار</span><div class="reward-art">🗓️<b>5 → 6</b></div><div><h2>جدّد 5 شهور متتالية</h2><p>عند إتمام طلب اشتراك شهري مدفوع في كل شهر لمدة خمسة شهور متتالية، تستحق باقة الشهر السادس مجانًا.</p></div></article>
        </div>
        <div class="reward-lookup panel-glass">
          <h3>تابع تقدم مكافآتك</h3><p>اكتب آخر كود طلب مكتمل علشان تشوف رصيد مكافآتك.</p>
          <form id="rewardLookupForm" onsubmit="lookupRewards(event)"><input id="rewardPhone" type="tel" inputmode="tel" maxlength="11" placeholder="رقم الموبايل المرتبط بالطلبات" required><input id="rewardCode" type="text" inputmode="text" maxlength="12" placeholder="كود آخر طلب مكتمل (12 رمزًا)" required><button class="btn btn-glow" type="submit">عرض مكافآتي</button></form>
          <div id="rewardLookupResult" class="lookup-result" aria-live="polite"></div>
        </div>
        <div class="terms-box"><h3>شروط المكافآت</h3><ul><li>تُحتسب الباقة بعد مراجعة الدفع واعتماد تنفيذ الطلب.</li><li>الباقة المجانية تكون بنفس حجم آخر باقة مدفوعة مكتملة.</li><li>الاشتراك الشهري يُحتسب مرة واحدة فقط لكل شهر ميلادي، ويلزم عدم انقطاع التجديد.</li><li>لا يمكن تحويل المكافأة إلى مبلغ نقدي.</li></ul></div>
      </section>

      <section class="store-view hidden" id="view-track">
        <div class="page-hero track-hero"><span class="track-icon">▤</span><div><span class="eyebrow">ORDER TRACKING</span><h1>تابع طلبك</h1><p>اكتب كود الطلب اللي ظهر لك بعد الإرسال.</p></div></div>
        <form class="track-form panel-glass" id="trackForm" onsubmit="trackOrder(event)"><label for="trackCode">كود الطلب</label><div class="track-input-row"><input id="trackCode" placeholder="كود الطلب (12 رمزًا)" maxlength="12" required><button class="btn btn-glow" type="submit">بحث</button></div><div class="track-result" id="trackResult" aria-live="polite"></div></form>
      </section>
    </main>

    <footer class="store-footer"><span class="footer-brand">Flexi<span>Net</span> Store</span><small>خدمة طلب باقات الإنترنت عبر مراجعة التحويل وإثبات الدفع.</small><a href="https://wa.me/201559522024" target="_blank" rel="noopener">الدعم عبر واتساب</a></footer>
  </div>

  <a class="whatsapp-float" href="https://wa.me/201559522024?text=%D9%85%D8%B1%D8%AD%D8%A8%D8%A7%D9%8B%D8%8C%20%D8%B9%D8%A7%D9%8A%D8%B2%20%D8%A3%D8%B3%D8%A3%D9%84%20%D8%B9%D9%86%20%D8%A8%D8%A7%D9%82%D8%A9" target="_blank" rel="noopener" aria-label="تواصل مع الدعم عبر واتساب"><b>◔</b><span>محتاج مساعدة؟<small>كلّمنا واتساب</small></span></a>

  <div class="checkout-backdrop hidden" id="checkoutBackdrop" role="presentation" onclick="if(event.target===this)closeCheckout()">
    <section class="checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkoutTitle">
      <div class="checkout-head"><div><span class="eyebrow">ORDER CHECKOUT</span><h2 id="checkoutTitle">تأكيد طلب الباقة</h2></div><button class="close-button" type="button" onclick="closeCheckout()">×</button></div>
      <div class="selected-plan" id="selectedPlan"></div>
      <form id="checkoutForm" onsubmit="submitStoreOrder(event)">
        <div class="form-grid"><label>الاسم الكامل<input id="customerName" autocomplete="name" maxlength="80" placeholder="اكتب اسمك" required></label><label>رقم الموبايل المراد شحنه<input id="customerPhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="11" placeholder="01xxxxxxxxx" required></label></div>
        <div class="first-order-note" id="firstOrderNote">خصم 10 جنيه يُطبق تلقائيًا على كل عملية شحن مدفوعة.</div>
        <label class="reward-code-field">كود آخر طلب مكتمل للتحقق من مكافآتك (اختياري)<input id="rewardSourceCode" type="text" inputmode="text" maxlength="12" placeholder="اكتب كود طلب سابق من 12 رمزًا"><small>استخدم نفس رقم الموبايل المسجل في الطلب السابق.</small></label>
        <div class="monthly-option"><label><input type="checkbox" id="monthlySubscription"> <span>ده تجديد اشتراك شهري، وعايز أشارك في عرض 5 شهور متتالية.</span></label></div>
        <div class="payment-heading">اختار طريقة الدفع</div>
        <div class="payment-options">
          <label class="payment-option selected"><input type="radio" name="paymentMethod" value="instapay" checked><span class="pay-logo insta-logo">IP</span><b>InstaPay</b><small>إنستا باي</small></label>
          <label class="payment-option"><input type="radio" name="paymentMethod" value="vodafone_cash"><span class="pay-logo vodafone-logo">V</span><b>Vodafone Cash</b><small>فودافون كاش</small></label>
        </div>
        <div class="transfer-panel" id="transferPanel"></div>
        <div class="receipt-upload" id="whatsappReceiptNote"><span class="upload-symbol">↗</span><b>إرسال إيصال التحويل عبر واتساب</b><small>بعد تسجيل الطلب، افتح واتساب من زر الإرسال وأرفق صورة الإيصال يدويًا داخل المحادثة.</small></div>
        <label class="free-redeem-toggle hidden" id="freeRedeemWrap"><input type="checkbox" id="redeemFreePackage"><span id="freeRedeemText">لديك باقة مجانية متاحة</span></label>
        <div class="checkout-total"><div><small>السعر الأصلي</small><b id="originalPrice">—</b></div><div><small>الخصم</small><b id="discountAmount">—</b></div><div class="total-due"><small>المطلوب تحويله</small><strong id="amountDue">—</strong></div></div>
        <p class="payment-disclaimer">إرسال الإيصال لا يعني تأكيد الدفع. سنراجع وصول المبلغ إلى حسابنا أولًا ثم نحدّث حالة الطلب.</p>
        <button class="btn btn-submit" id="submitOrderButton" type="submit">إرسال الطلب <span>←</span></button>
        <div class="checkout-error" id="checkoutError" role="alert"></div>
      </form>
    </section>
  </div>

  <div class="success-backdrop hidden" id="successBackdrop"><section class="success-card"><div class="success-check">✓</div><span class="eyebrow">ORDER RECEIVED</span><h2>طلبك وصل بنجاح</h2><p>تم تسجيل الطلب. اضغط الزر لإرسال تفاصيله على واتساب، ثم أرفق صورة إيصال التحويل داخل المحادثة.</p><div class="order-code-box"><small>كود الطلب</small><strong id="successOrderCode">—</strong><button type="button" onclick="copyOrderCode()">نسخ</button></div><div class="success-actions"><button class="btn btn-glow" type="button" onclick="sendReceiptWhatsApp()">إرسال تفاصيل الطلب على واتساب</button><button class="btn btn-secondary" type="button" onclick="goTrackOrder()">تابع الطلب</button><button class="btn btn-secondary" type="button" onclick="closeSuccess()">العودة للمتجر</button></div></section></div>

  <div class="toast-store" id="storeToast" role="status"></div>
</body>
</html>
