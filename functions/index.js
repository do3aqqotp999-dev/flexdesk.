'use strict';

const crypto = require('node:crypto');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');

if (getApps().length === 0) initializeApp();

const REGION = 'us-central1';
const ADMIN_EMAIL = 'do3aqqotp999@gmail.com';
const TOKEN_COLLECTION = 'storeAdminPushTokens';
const db = getFirestore();
const messaging = getMessaging();

exports.registerAdminPushToken = onCall(
  { region: REGION, maxInstances: 5 },
  async (request) => {
    const auth = request.auth;
    const claims = auth?.token || {};
    const email = String(claims.email || '').trim().toLowerCase();

    if (!auth?.uid || email !== ADMIN_EMAIL || claims.email_verified !== true) {
      throw new HttpsError(
        'permission-denied',
        'Only the verified FlexDesk administrator can register push notifications.'
      );
    }

    const token = typeof request.data?.token === 'string'
      ? request.data.token.trim()
      : '';
    if (token.length < 40 || token.length > 4096) {
      throw new HttpsError('invalid-argument', 'A valid FCM device token is required.');
    }

    const tokenId = crypto.createHash('sha256').update(token).digest('hex');
    const tokenRef = db.collection(TOKEN_COLLECTION).doc(tokenId);
    const existing = await tokenRef.get();

    await tokenRef.set({
      token,
      uid: auth.uid,
      email,
      createdAt: existing.exists && existing.data()?.createdAt
        ? existing.data().createdAt
        : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    return { success: true };
  }
);


function normalizeEgyptianPhone(value) {
  return String(value ?? '').replace(/\\D/g, '').trim();
}

exports.getCustomerDashboard = onCall(
  { region: REGION, maxInstances: 5 },
  async (request) => {
    const phone = normalizeEgyptianPhone(request.data?.phone);
    const orderCode = String(request.data?.orderCode ?? '').trim().toUpperCase();

    if (!/^01[0125]\\d{8}$/.test(phone) || !/^[A-HJ-NP-Z2-9]{12}$/.test(orderCode)) {
      throw new HttpsError('invalid-argument', 'رقم الموبايل أو كود الطلب غير صحيح.');
    }

    const phoneHash = crypto.createHash('sha256').update(phone).digest('hex');
    const proofSnapshot = await db.collection('storeOrders').doc(orderCode).get();

    // Keep the same generic response for a missing order and a mismatched phone.
    if (!proofSnapshot.exists || (proofSnapshot.get('phoneHash') !== phoneHash && normalizeEgyptianPhone(proofSnapshot.get('customerPhone')) !== phone)) {
      throw new HttpsError('permission-denied', 'رقم الموبايل أو كود الطلب غير صحيح.');
    }

    const [hashedOrdersSnapshot, legacyOrdersSnapshot, customerSnapshot] = await Promise.all([
      db.collection('storeOrders').where('phoneHash', '==', phoneHash).get(),
      db.collection('storeOrders').where('customerPhone', '==', phone).get(),
      db.collection('storeCustomerStatus').doc(phoneHash).get()
    ]);

    // Include older orders created before phoneHash was added, using the exact
    // normalized customerPhone value after the order-code proof succeeds.
    const uniqueOrderDocs = new Map();
    for (const snapshot of [hashedOrdersSnapshot, legacyOrdersSnapshot]) {
      for (const doc of snapshot.docs) uniqueOrderDocs.set(doc.id, doc);
    }

    const allOrders = [...uniqueOrderDocs.values()].map((doc) => {
      const order = doc.data() || {};
      const toIso = (value) => value && typeof value.toDate === 'function'
        ? value.toDate().toISOString()
        : null;
      const createdAtMillis = order.createdAt && typeof order.createdAt.toMillis === 'function'
        ? order.createdAt.toMillis()
        : 0;

      return {
        orderCode: safeText(order.orderCode || doc.id, 24),
        packageGb: Number(order.packageGb) || 0,
        packagePrice: Number(order.packagePrice) || 0,
        orderDiscount: Number(order.orderDiscount) || 0,
        totalDue: Number(order.totalDue) || 0,
        paymentStatus: safeText(order.paymentStatus, 40),
        status: safeText(order.status, 40),
        isFreeRedemption: order.isFreeRedemption === true,
        monthlySubscription: order.monthlySubscription === true,
        createdAt: toIso(order.createdAt),
        createdAtMillis,
        completedAt: toIso(order.completedAt)
      };
    }).sort((a, b) => b.createdAtMillis - a.createdAtMillis);

    const orders = allOrders.slice(0, 50).map(({ createdAtMillis, ...order }) => order);
    const completedOrders = allOrders.filter((order) => order.status === 'completed');
    const customer = customerSnapshot.exists ? customerSnapshot.data() : {};

    return {
      customerName: safeText(proofSnapshot.get('customerName') || 'عميلنا العزيز', 80),
      summary: {
        ordersShown: orders.length,
        hasMoreOrders: allOrders.length > 50,
        totalOrders: allOrders.length,
        completedOrders: completedOrders.length,
        totalCompletedGb: completedOrders.reduce((total, order) => total + order.packageGb, 0),
        paidPackagesTowardFree: Number(customer.paidPackagesTowardFree) || 0,
        freePackagesAvailable: Number(customer.freePackagesAvailable) || 0,
        monthlyStreak: Number(customer.monthlyStreak) || 0,
        lastCompletedPackageGb: Number(customer.lastCompletedPackageGb) || 0,
        welcomeDiscountUsed: customer.welcomeDiscountUsed === true
      },
      orders
    };
  }
);

function safeText(value, maxLength = 100) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

exports.notifyAdminOnNewStoreOrder = onDocumentCreated(
  {
    document: 'storeOrders/{orderId}',
    region: REGION,
    maxInstances: 10
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const order = snapshot.data() || {};
    const orderId = safeText(event.params.orderId, 120);
    const orderCode = safeText(order.orderCode || orderId, 40);
    const customerName = safeText(order.customerName, 80);
    const packageGb = Number(order.packageGb);

    const details = [];
    if (customerName) details.push(`من ${customerName}`);
    if (Number.isFinite(packageGb) && packageGb > 0) details.push(`${packageGb} جيجا`);
    if (orderCode) details.push(`كود ${orderCode}`);

    const title = 'طلب جديد — Flexi Net Store';
    const body = details.length
      ? `وصلك طلب جديد ${details.join(' — ')}`
      : 'وصلك طلب جديد. افتح لوحة التحكم لمراجعته.';

    const tokenSnapshot = await db.collection(TOKEN_COLLECTION).get();
    if (tokenSnapshot.empty) {
      console.info('No administrator devices are registered for push notifications.');
      return;
    }

    const tokenDocs = tokenSnapshot.docs;
    let successCount = 0;
    let failureCount = 0;
    const invalidTokenRefs = [];

    for (let offset = 0; offset < tokenDocs.length; offset += 500) {
      const chunk = tokenDocs.slice(offset, offset + 500);
      const chunkDocs = chunk.filter((doc) => {
        const value = doc.get('token');
        return typeof value === 'string' && value.length > 0;
      });
      if (chunkDocs.length === 0) continue;

      const response = await messaging.sendEachForMulticast({
        tokens: chunkDocs.map((doc) => doc.get('token')),
        data: {
          title,
          body,
          orderCode,
          tag: `flexi-store-order-${orderId}`,
          url: './?open=storeOrders'
        },
        webpush: { headers: { Urgency: 'high' } }
      });

      successCount += response.successCount;
      failureCount += response.failureCount;

      response.responses.forEach((item, index) => {
        const code = item.error?.code;
        if (
          !item.success &&
          (code === 'messaging/invalid-registration-token' ||
           code === 'messaging/registration-token-not-registered')
        ) invalidTokenRefs.push(chunkDocs[index].ref);
      });
    }

    for (let offset = 0; offset < invalidTokenRefs.length; offset += 500) {
      const batch = db.batch();
      invalidTokenRefs.slice(offset, offset + 500).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    console.info('Store order push delivery completed.', {
      orderId, successCount, failureCount,
      removedInvalidTokens: invalidTokenRefs.length
    });
  }
);
