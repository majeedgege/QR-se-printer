import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

initializeApp();
const db = getFirestore();

/**
 * Triggers when a new print order is created:
 * - Creates in-app notification for the Shop Owner
 * - Dispatches FCM push notification if shop owner has registered tokens
 */
export const onOrderCreated = onDocumentCreated('orders/{orderId}', async (event) => {
  const order = event.data?.data();
  if (!order) return;

  const notificationId = `notif_${order.orderId}_${Date.now()}`;
  await db.collection('notifications').doc(notificationId).set({
    notificationId,
    recipientUid: order.shopOwnerUid,
    shopId: order.shopId,
    title: `New Print Order ${order.orderNumber}`,
    body: `${order.fileName} (${order.pageCount}p x ${order.copies}) — PKR ${order.subtotalPkr}`,
    category: 'order',
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  });

  try {
    await getMessaging().send({
      topic: `shop_${order.shopId}`,
      notification: {
        title: `New Print Order ${order.orderNumber}`,
        body: `PKR ${order.subtotalPkr} · ${order.paperSize} ${order.colorMode.toUpperCase()}`,
      },
      data: {
        orderId: String(order.orderId),
        shopId: String(order.shopId),
      },
    });
  } catch {
    // Topic may have no subscribers yet
  }
});

/**
 * Triggers when order status updates:
 * - Notifies customer on payment verification, printing, or completion
 * - Records commission ledger entry once payment transitions to 'paid'
 */
export const onOrderUpdated = onDocumentUpdated('orders/{orderId}', async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after) return;

  if (before.paymentStatus !== 'paid' && after.paymentStatus === 'paid') {
    const commissionId = `comm_${after.orderId}`;
    const rate = after.subtotalPkr > 0 ? Math.round((after.commissionPkr / after.subtotalPkr) * 100) : 0;
    await db.collection('commissions').doc(commissionId).set(
      {
        commissionId,
        orderId: after.orderId,
        shopId: after.shopId,
        shopOwnerUid: after.shopOwnerUid,
        grossAmountPkr: after.subtotalPkr,
        commissionRatePct: rate,
        commissionAmountPkr: after.commissionPkr,
        shopNetPkr: after.shopEarningsPkr,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  if (before.printStatus !== after.printStatus && after.customerUid) {
    const notifId = `notif_cust_${after.orderId}_${Date.now()}`;
    await db.collection('notifications').doc(notifId).set({
      notificationId: notifId,
      recipientUid: after.customerUid,
      shopId: after.shopId,
      title: `Order ${after.orderNumber}: ${after.printStatus}`,
      body: `Your print job status is now "${after.printStatus}".`,
      category: 'print_job',
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
});

/**
 * Scheduled hourly retention job to mark expired uploaded file records.
 */
export const enforceFileRetentionPolicy = onSchedule('every 60 minutes', async () => {
  const settingsSnap = await db.collection('platformSettings').doc('global').get();
  const retentionHours = Number(settingsSnap.data()?.retentionHoursAfterPrint || 24);
  const cutoff = new Date(Date.now() - retentionHours * 3600 * 1000);

  const expiredSnap = await db
    .collection('uploadedFiles')
    .where('retentionStatus', '==', 'active')
    .where('createdAt', '<=', cutoff)
    .limit(200)
    .get();

  const batch = db.batch();
  for (const docSnap of expiredSnap.docs) {
    batch.update(docSnap.ref, { retentionStatus: 'expired' });
  }
  if (!expiredSnap.empty) {
    await batch.commit();
  }
});
