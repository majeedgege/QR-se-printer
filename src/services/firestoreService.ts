import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  PAKISTAN_CITIES,
  PAKISTAN_DISTRICTS,
  PAKISTAN_PROVINCES,
  type SeedCity,
  type SeedDistrict,
  type SeedProvince,
} from '../../shared/pakistanGeo';
import type {
  CommissionRecord,
  NotificationItem,
  PaymentRecord,
  PlatformSettingsRecord,
  PrintOrderRecord,
  RefundRecord,
  ShopApplicationRecord,
  ShopPayoutRecord,
  ShopPricing,
  ShopPrivateRecord,
  ShopRecord,
  ShopStatus,
} from '../../shared/types';

export const DEFAULT_PLATFORM_SETTINGS: Omit<PlatformSettingsRecord, 'updatedAt'> = {
  settingId: 'global',
  commissionPercentage: 10,
  defaultA4BwPkr: 10,
  defaultA4ColorPkr: 35,
  defaultA3BwPkr: 25,
  defaultA3ColorPkr: 70,
  maxUploadSizeMb: 20,
  allowedFormats: ['pdf', 'jpg', 'jpeg', 'png'],
  retentionHoursAfterPrint: 24,
  autoDeleteFailedHours: 12,
  jazzCashMode: 'sandbox',
  easypaisaMode: 'sandbox',
  bankTransferMode: 'sandbox',
  updatedBy: 'system',
};

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function maskCnic(cnic: string): string {
  const digits = cnic.replace(/[^0-9]/g, '');
  if (digits.length < 8) return '*****-*******-*';
  return `${digits.slice(0, 5)}-*******-${digits.slice(-1)}`;
}

export async function getPlatformSettings(): Promise<PlatformSettingsRecord> {
  try {
    const snap = await getDoc(doc(db, 'platformSettings', 'global'));
    if (snap.exists()) {
      return snap.data() as PlatformSettingsRecord;
    }
    return DEFAULT_PLATFORM_SETTINGS;
  } catch {
    return DEFAULT_PLATFORM_SETTINGS;
  }
}

export async function savePlatformSettings(
  settings: Omit<PlatformSettingsRecord, 'updatedAt' | 'settingId'>,
  adminUid: string,
  adminEmail: string
): Promise<void> {
  const path = 'platformSettings/global';
  try {
    await setDoc(doc(db, 'platformSettings', 'global'), {
      ...settings,
      settingId: 'global',
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'UPDATE_PLATFORM_SETTINGS',
      targetCollection: 'platformSettings',
      targetId: 'global',
      details: `Commission ${settings.commissionPercentage}%, Max Upload ${settings.maxUploadSizeMb}MB`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function bootstrapAdminSeedData(adminUid: string, adminEmail: string): Promise<void> {
  try {
    const settingsSnap = await getDoc(doc(db, 'platformSettings', 'global'));
    if (!settingsSnap.exists()) {
      await setDoc(doc(db, 'platformSettings', 'global'), {
        ...DEFAULT_PLATFORM_SETTINGS,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    }

    const provSnap = await getDocs(query(collection(db, 'provinces'), where('active', '==', true)));
    if (provSnap.empty) {
      for (const p of PAKISTAN_PROVINCES) {
        await setDoc(doc(db, 'provinces', p.provinceId), p);
      }
      for (const d of PAKISTAN_DISTRICTS) {
        await setDoc(doc(db, 'districts', d.districtId), d);
      }
      for (const c of PAKISTAN_CITIES) {
        await setDoc(doc(db, 'cities', c.cityId), c);
      }
      await writeAuditLog({
        actorUid: adminUid,
        actorEmail: adminEmail,
        action: 'BOOTSTRAP_GEO_SEED',
        targetCollection: 'provinces',
        targetId: 'pakistan',
        details: 'Seeded Pakistan provinces, districts, and cities.',
      });
    }
  } catch (err) {
    console.warn('Bootstrap check:', err);
  }
}

export async function fetchGeoCatalog(): Promise<{
  provinces: SeedProvince[];
  districts: SeedDistrict[];
  cities: SeedCity[];
}> {
  try {
    const [pSnap, dSnap, cSnap] = await Promise.all([
      getDocs(query(collection(db, 'provinces'), where('active', '==', true))),
      getDocs(query(collection(db, 'districts'), where('active', '==', true))),
      getDocs(query(collection(db, 'cities'), where('active', '==', true))),
    ]);
    return {
      provinces: pSnap.empty
        ? PAKISTAN_PROVINCES
        : pSnap.docs.map((d) => d.data() as SeedProvince),
      districts: dSnap.empty
        ? PAKISTAN_DISTRICTS
        : dSnap.docs.map((d) => d.data() as SeedDistrict),
      cities: cSnap.empty
        ? PAKISTAN_CITIES
        : cSnap.docs.map((d) => d.data() as SeedCity),
    };
  } catch {
    return {
      provinces: PAKISTAN_PROVINCES,
      districts: PAKISTAN_DISTRICTS,
      cities: PAKISTAN_CITIES,
    };
  }
}

export async function listApprovedShops(): Promise<ShopRecord[]> {
  const path = 'shops';
  try {
    const snap = await getDocs(query(collection(db, 'shops'), where('status', '==', 'approved')));
    return snap.docs.map((d) => d.data() as ShopRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getShopByIdOrQr(idOrToken: string): Promise<ShopRecord | null> {
  try {
    const direct = await getDoc(doc(db, 'shops', idOrToken));
    if (direct.exists()) {
      return direct.data() as ShopRecord;
    }
    const qSnap = await getDocs(
      query(
        collection(db, 'shops'),
        where('status', '==', 'approved'),
        where('qrToken', '==', idOrToken)
      )
    );
    if (!qSnap.empty) {
      return qSnap.docs[0].data() as ShopRecord;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `shops/${idOrToken}`);
  }
}

export async function getMyShops(ownerUid: string): Promise<ShopRecord[]> {
  const path = 'shops';
  try {
    const snap = await getDocs(query(collection(db, 'shops'), where('ownerUid', '==', ownerUid)));
    return snap.docs.map((d) => d.data() as ShopRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function registerNewShop(input: {
  ownerUid: string;
  ownerFullName: string;
  ownerEmail: string;
  mobile: string;
  shopName: string;
  province: string;
  district: string;
  city: string;
  area: string;
  address: string;
  openingHours: string;
  cnicNumber: string;
  bankTitle?: string;
  bankIban?: string;
  shopPhotoUrl?: string;
  businessDocUrl?: string;
  pricing: ShopPricing;
}): Promise<{ shopId: string; applicationId: string }> {
  const shopId = makeId('shop');
  const applicationId = makeId('app');

  try {
    await setDoc(doc(db, 'shops', shopId), {
      shopId,
      ownerUid: input.ownerUid,
      shopName: input.shopName.trim().slice(0, 140),
      province: input.province.trim().slice(0, 80),
      district: input.district.trim().slice(0, 80),
      city: input.city.trim().slice(0, 80),
      area: input.area.trim().slice(0, 100),
      publicAddress: input.address.trim().slice(0, 260),
      businessPhone: input.mobile.trim().slice(0, 24),
      openingHours: input.openingHours.trim().slice(0, 100) || '09:00 AM - 09:00 PM',
      status: 'pending',
      qrToken: '',
      allowCashOnCollection: false,
      commissionRateOverride: -1,
      pricing: input.pricing,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const privPayload: Record<string, unknown> = {
      shopId,
      ownerUid: input.ownerUid,
      ownerFullName: input.ownerFullName.trim().slice(0, 120),
      ownerEmail: input.ownerEmail.trim().slice(0, 180),
      ownerPhone: input.mobile.trim().slice(0, 24),
      cnicNumber: input.cnicNumber.trim().slice(0, 18),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.bankTitle) privPayload.bankTitle = input.bankTitle.trim().slice(0, 120);
    if (input.bankIban) privPayload.bankIban = input.bankIban.trim().slice(0, 34);
    if (input.shopPhotoUrl) privPayload.shopPhotoUrl = input.shopPhotoUrl.trim().slice(0, 500);
    if (input.businessDocUrl) privPayload.businessDocUrl = input.businessDocUrl.trim().slice(0, 500);

    await setDoc(doc(db, 'shops', shopId, 'private', 'verification'), privPayload);

    await setDoc(doc(db, 'shopApplications', applicationId), {
      applicationId,
      ownerUid: input.ownerUid,
      shopId,
      shopName: input.shopName.trim().slice(0, 140),
      ownerFullName: input.ownerFullName.trim().slice(0, 120),
      mobile: input.mobile.trim().slice(0, 24),
      email: input.ownerEmail.trim().slice(0, 180),
      province: input.province.trim().slice(0, 80),
      district: input.district.trim().slice(0, 80),
      city: input.city.trim().slice(0, 80),
      address: input.address.trim().slice(0, 260),
      cnicMasked: maskCnic(input.cnicNumber),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await sendInAppNotification({
      recipientUid: input.ownerUid,
      shopId,
      title: 'Shop Application Submitted',
      body: `Your application for ${input.shopName} is pending administrator review.`,
      category: 'shop_status',
    });

    await writeAuditLog({
      actorUid: input.ownerUid,
      actorEmail: input.ownerEmail,
      action: 'SUBMIT_SHOP_APPLICATION',
      targetCollection: 'shopApplications',
      targetId: applicationId,
      details: `Submitted registration for ${input.shopName} (${input.city})`,
    });

    return { shopId, applicationId };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `shops/${shopId}`);
  }
}

export async function reviewShopStatus(params: {
  shopId: string;
  applicationId?: string;
  ownerUid: string;
  shopName: string;
  nextStatus: ShopStatus;
  reviewNotes: string;
  adminUid: string;
  adminEmail: string;
}): Promise<string> {
  const newQrToken =
    params.nextStatus === 'approved'
      ? `qr_${params.shopId.slice(-6)}_${Math.random().toString(36).slice(2, 10)}`
      : '';

  try {
    const shopRef = doc(db, 'shops', params.shopId);
    const shopSnap = await getDoc(shopRef);
    const existingQr = shopSnap.exists() ? (shopSnap.data().qrToken as string) : '';
    const finalQr = params.nextStatus === 'approved' ? existingQr || newQrToken : '';

    await updateDoc(shopRef, {
      status: params.nextStatus,
      qrToken: finalQr,
      updatedAt: serverTimestamp(),
    });

    if (params.applicationId) {
      await updateDoc(doc(db, 'shopApplications', params.applicationId), {
        status: params.nextStatus,
        reviewedBy: params.adminUid,
        reviewNotes: params.reviewNotes.slice(0, 400),
        updatedAt: serverTimestamp(),
      });
    }

    if (params.nextStatus === 'approved' && finalQr) {
      const qrId = `qr_${params.shopId}`;
      await setDoc(doc(db, 'shopQR', qrId), {
        qrId,
        shopId: params.shopId,
        ownerUid: params.ownerUid,
        qrToken: finalQr,
        active: true,
        scanCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const titleMap: Record<ShopStatus, string> = {
      pending: 'Shop Status Pending',
      approved: 'Shop Approved & QR Activated',
      rejected: 'Shop Application Rejected',
      suspended: 'Shop Temporarily Suspended',
    };

    await sendInAppNotification({
      recipientUid: params.ownerUid,
      shopId: params.shopId,
      title: titleMap[params.nextStatus],
      body:
        params.reviewNotes ||
        `Your shop "${params.shopName}" status is now ${params.nextStatus}.`,
      category: 'shop_status',
    });

    await writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: `SHOP_${params.nextStatus.toUpperCase()}`,
      targetCollection: 'shops',
      targetId: params.shopId,
      details: `${params.shopName}: ${params.reviewNotes || params.nextStatus}`,
    });

    return finalQr;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${params.shopId}`);
  }
}

export async function regenerateShopQrToken(shop: ShopRecord): Promise<string> {
  if (shop.status !== 'approved') {
    throw new Error('Only approved shops can generate or regenerate QR codes.');
  }
  const nextToken = `qr_${shop.shopId.slice(-6)}_${Math.random().toString(36).slice(2, 10)}`;
  try {
    await updateDoc(doc(db, 'shops', shop.shopId), {
      qrToken: nextToken,
      updatedAt: serverTimestamp(),
    });
    const qrId = `qr_${shop.shopId}`;
    await setDoc(doc(db, 'shopQR', qrId), {
      qrId,
      shopId: shop.shopId,
      ownerUid: shop.ownerUid,
      qrToken: nextToken,
      active: true,
      scanCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return nextToken;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shop.shopId}`);
  }
}

export async function updateShopSettings(
  shopId: string,
  updates: {
    shopName: string;
    openingHours: string;
    businessPhone: string;
    allowCashOnCollection: boolean;
    pricing: ShopPricing;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'shops', shopId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${shopId}`);
  }
}

export async function createAuthenticatedOrder(order: Omit<PrintOrderRecord, 'createdAt' | 'updatedAt'> & { unitPagePricePkr: number; sha256: string }): Promise<void> {
  const path = `orders/${order.orderId}`;
  try {
    const orderPayload: Record<string, unknown> = {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      shopId: order.shopId,
      shopOwnerUid: order.shopOwnerUid,
      customerUid: order.customerUid,
      customerName: order.customerName.slice(0, 120),
      customerPhone: order.customerPhone.slice(0, 24),
      fileId: order.fileId,
      fileName: order.fileName.slice(0, 200),
      fileMimeType: order.fileMimeType,
      fileSizeBytes: order.fileSizeBytes,
      pageCount: order.pageCount,
      copies: order.copies,
      paperSize: order.paperSize,
      colorMode: order.colorMode,
      sides: order.sides,
      orientation: order.orientation,
      subtotalPkr: order.subtotalPkr,
      commissionPkr: order.commissionPkr,
      shopEarningsPkr: order.shopEarningsPkr,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      printStatus: order.printStatus,
      pricingSignature: order.pricingSignature,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (order.customerEmail) orderPayload.customerEmail = order.customerEmail.slice(0, 180);
    if (order.pageRange) orderPayload.pageRange = order.pageRange.slice(0, 60);
    if (order.instructions) orderPayload.instructions = order.instructions.slice(0, 500);

    await setDoc(doc(db, 'orders', order.orderId), orderPayload);

    const itemId = `itm_${order.orderId}`;
    await setDoc(doc(db, 'orderItems', itemId), {
      itemId,
      orderId: order.orderId,
      shopId: order.shopId,
      shopOwnerUid: order.shopOwnerUid,
      customerUid: order.customerUid,
      fileName: order.fileName.slice(0, 200),
      pageCount: order.pageCount,
      copies: order.copies,
      unitPricePkr: order.unitPagePricePkr,
      lineTotalPkr: order.subtotalPkr,
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'uploadedFiles', order.fileId), {
      fileId: order.fileId,
      orderId: order.orderId,
      shopId: order.shopId,
      shopOwnerUid: order.shopOwnerUid,
      customerUid: order.customerUid,
      originalName: order.fileName.slice(0, 200),
      mimeType: order.fileMimeType,
      sizeBytes: order.fileSizeBytes,
      sha256: order.sha256,
      retentionStatus: 'active',
      createdAt: serverTimestamp(),
    });

    const jobId = `job_${order.orderId}`;
    await setDoc(doc(db, 'printJobs', jobId), {
      jobId,
      orderId: order.orderId,
      shopId: order.shopId,
      shopOwnerUid: order.shopOwnerUid,
      customerUid: order.customerUid,
      status: order.printStatus,
      attempts: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const custRef = doc(db, 'customers', order.customerUid);
    const custSnap = await getDoc(custRef);
    if (!custSnap.exists()) {
      await setDoc(custRef, {
        customerId: order.customerUid,
        uid: order.customerUid,
        name: order.customerName.slice(0, 120),
        phone: order.customerPhone.slice(0, 24),
        ordersCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(custRef, {
        name: order.customerName.slice(0, 120),
        phone: order.customerPhone.slice(0, 24),
        ordersCount: Number(custSnap.data().ordersCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    }

    await sendInAppNotification({
      recipientUid: order.shopOwnerUid,
      shopId: order.shopId,
      title: `New Print Order ${order.orderNumber}`,
      body: `${order.fileName} · ${order.pageCount}p × ${order.copies} · PKR ${order.subtotalPkr}`,
      category: 'order',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function confirmOrderPayment(params: {
  order: PrintOrderRecord;
  provider: 'jazzcash' | 'easypaisa' | 'bank' | 'cash';
  transactionRef: string;
  verifiedByUid: string;
}): Promise<void> {
  const { order, provider, transactionRef, verifiedByUid } = params;
  const paymentId = `pay_${order.orderId}`;
  const commissionId = `comm_${order.orderId}`;
  const jobId = `job_${order.orderId}`;

  try {
    await updateDoc(doc(db, 'orders', order.orderId), {
      paymentStatus: 'paid',
      printStatus: order.printStatus === 'Waiting for Payment' ? 'Payment Verified' : order.printStatus,
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'payments', paymentId), {
      paymentId,
      orderId: order.orderId,
      shopId: order.shopId,
      shopOwnerUid: order.shopOwnerUid,
      customerUid: order.customerUid,
      provider,
      amountPkr: order.subtotalPkr,
      transactionRef: transactionRef.slice(0, 120),
      status: 'verified',
      verifiedByUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const ratePct = order.subtotalPkr > 0 ? Math.round((order.commissionPkr / order.subtotalPkr) * 100) : 0;
    await setDoc(doc(db, 'commissions', commissionId), {
      commissionId,
      orderId: order.orderId,
      shopId: order.shopId,
      shopOwnerUid: order.shopOwnerUid,
      grossAmountPkr: order.subtotalPkr,
      commissionRatePct: ratePct,
      commissionAmountPkr: order.commissionPkr,
      shopNetPkr: order.shopEarningsPkr,
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'printJobs', jobId), {
      status: order.printStatus === 'Waiting for Payment' ? 'Payment Verified' : order.printStatus,
      updatedAt: serverTimestamp(),
    });

    await sendInAppNotification({
      recipientUid: order.customerUid,
      shopId: order.shopId,
      title: `Payment Confirmed (${order.orderNumber})`,
      body: `PKR ${order.subtotalPkr} verified via ${provider.toUpperCase()}.`,
      category: 'payment',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function updateOrderPrintStatus(
  order: PrintOrderRecord,
  nextStatus: PrintOrderRecord['printStatus']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'orders', order.orderId), {
      printStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'printJobs', `job_${order.orderId}`), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await sendInAppNotification({
      recipientUid: order.customerUid,
      shopId: order.shopId,
      title: `Order ${order.orderNumber}: ${nextStatus}`,
      body: `Your document "${order.fileName}" is now ${nextStatus}.`,
      category: 'print_job',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function sendInAppNotification(input: {
  recipientUid: string;
  shopId?: string;
  title: string;
  body: string;
  category: NotificationItem['category'];
}): Promise<void> {
  const notificationId = makeId('notif');
  try {
    const payload: Record<string, unknown> = {
      notificationId,
      recipientUid: input.recipientUid,
      title: input.title.slice(0, 140),
      body: input.body.slice(0, 400),
      category: input.category,
      read: false,
      createdAt: serverTimestamp(),
    };
    if (input.shopId) payload.shopId = input.shopId;
    await setDoc(doc(db, 'notifications', notificationId), payload);
  } catch (err) {
    console.warn('Notification dispatch failed:', err);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function writeAuditLog(input: {
  actorUid: string;
  actorEmail: string;
  action: string;
  targetCollection: string;
  targetId: string;
  details: string;
}): Promise<void> {
  const logId = makeId('log');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail.slice(0, 180),
      action: input.action.slice(0, 100),
      targetCollection: input.targetCollection.slice(0, 80),
      targetId: input.targetId.slice(0, 128),
      details: input.details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

export function subscribeUserNotifications(
  uid: string,
  cb: (items: NotificationItem[]) => void
): Unsubscribe {
  const q = query(collection(db, 'notifications'), where('recipientUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => d.data() as NotificationItem));
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'notifications');
    }
  );
}

export function subscribeShopOrders(
  shopOwnerUid: string,
  cb: (orders: PrintOrderRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'orders'), where('shopOwnerUid', '==', shopOwnerUid));
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => d.data() as PrintOrderRecord));
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'orders');
    }
  );
}

export async function getShopPrivateDetails(shopId: string): Promise<ShopPrivateRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'shops', shopId, 'private', 'verification'));
    return snap.exists() ? (snap.data() as ShopPrivateRecord) : null;
  } catch {
    return null;
  }
}

export async function adminListAll<T>(collectionName: string): Promise<T[]> {
  try {
    const snap = await getDocs(collection(db, collectionName));
    return snap.docs.map((d) => d.data() as T);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, collectionName);
  }
}

export async function adminCreateGeoLocation(
  type: 'provinces' | 'districts' | 'cities',
  id: string,
  payload: Record<string, unknown>
): Promise<void> {
  try {
    await setDoc(doc(db, type, id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${type}/${id}`);
  }
}

export async function adminDeleteDoc(collectionName: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${id}`);
  }
}

export function subscribeCustomerOrders(
  customerUid: string,
  cb: (orders: PrintOrderRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'orders'), where('customerUid', '==', customerUid));
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => d.data() as PrintOrderRecord));
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'orders');
    }
  );
}

export async function cancelUnpaidCustomerOrder(order: PrintOrderRecord): Promise<void> {
  try {
    await updateDoc(doc(db, 'orders', order.orderId), {
      printStatus: 'Cancelled',
      updatedAt: serverTimestamp(),
    });
    await sendInAppNotification({
      recipientUid: order.shopOwnerUid,
      shopId: order.shopId,
      title: `Order ${order.orderNumber} Cancelled`,
      body: `Customer ${order.customerName} cancelled unpaid order "${order.fileName}".`,
      category: 'order',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.orderId}`);
  }
}

export async function listCustomerRefunds(customerUid: string): Promise<RefundRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'refunds'), where('customerUid', '==', customerUid)));
    return snap.docs.map((d) => d.data() as RefundRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'refunds');
  }
}

export async function submitCustomerRefundRequest(params: {
  order: PrintOrderRecord;
  customerUid: string;
  reason: string;
}): Promise<string> {
  const refundId = makeId('ref');
  try {
    await setDoc(doc(db, 'refunds', refundId), {
      refundId,
      orderId: params.order.orderId,
      paymentId: `pay_${params.order.orderId}`,
      shopId: params.order.shopId,
      customerUid: params.customerUid,
      amountPkr: params.order.subtotalPkr,
      reason: params.reason.trim().slice(0, 300),
      status: 'requested',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await sendInAppNotification({
      recipientUid: params.order.shopOwnerUid,
      shopId: params.order.shopId,
      title: `Refund Requested (${params.order.orderNumber})`,
      body: `Customer requested PKR ${params.order.subtotalPkr} refund: ${params.reason.slice(0, 120)}`,
      category: 'payment',
    });
    return refundId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `refunds/${refundId}`);
  }
}

export async function listShopFinancials(shopOwnerUid: string): Promise<{
  payments: PaymentRecord[];
  commissions: CommissionRecord[];
  payouts: ShopPayoutRecord[];
}> {
  try {
    const [pSnap, cSnap, pySnap] = await Promise.all([
      getDocs(query(collection(db, 'payments'), where('shopOwnerUid', '==', shopOwnerUid))),
      getDocs(query(collection(db, 'commissions'), where('shopOwnerUid', '==', shopOwnerUid))),
      getDocs(query(collection(db, 'shopPayouts'), where('shopOwnerUid', '==', shopOwnerUid))),
    ]);
    return {
      payments: pSnap.docs.map((d) => d.data() as PaymentRecord),
      commissions: cSnap.docs.map((d) => d.data() as CommissionRecord),
      payouts: pySnap.docs.map((d) => d.data() as ShopPayoutRecord),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }
}

export async function adminEditShopDetails(params: {
  shopId: string;
  updates: {
    shopName: string;
    businessPhone: string;
    openingHours: string;
    allowCashOnCollection: boolean;
    commissionRateOverride: number;
  };
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'shops', params.shopId), {
      shopName: params.updates.shopName.trim().slice(0, 140),
      businessPhone: params.updates.businessPhone.trim().slice(0, 24),
      openingHours: params.updates.openingHours.trim().slice(0, 100),
      allowCashOnCollection: Boolean(params.updates.allowCashOnCollection),
      commissionRateOverride: Math.max(-1, Math.min(50, Number(params.updates.commissionRateOverride))),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: 'ADMIN_EDIT_SHOP',
      targetCollection: 'shops',
      targetId: params.shopId,
      details: `Updated shop "${params.updates.shopName}" (commission override: ${params.updates.commissionRateOverride}%)`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `shops/${params.shopId}`);
  }
}

export async function adminProcessRefund(params: {
  refund: RefundRecord;
  nextStatus: 'approved' | 'processed' | 'rejected';
  adminUid: string;
  adminEmail: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'refunds', params.refund.refundId), {
      status: params.nextStatus,
      processedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    });
    if (params.nextStatus === 'processed') {
      try {
        await updateDoc(doc(db, 'orders', params.refund.orderId), {
          paymentStatus: 'refunded',
          printStatus: 'Cancelled',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Order may belong to guest registry; refund doc still processed
      }
      try {
        await updateDoc(doc(db, 'payments', params.refund.paymentId), {
          status: 'refunded',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Payment doc optional if guest order
      }
    }
    await sendInAppNotification({
      recipientUid: params.refund.customerUid,
      shopId: params.refund.shopId,
      title: `Refund ${params.nextStatus.toUpperCase()}`,
      body: `Your refund request for PKR ${params.refund.amountPkr} has been marked ${params.nextStatus}.`,
      category: 'payment',
    });
    await writeAuditLog({
      actorUid: params.adminUid,
      actorEmail: params.adminEmail,
      action: `REFUND_${params.nextStatus.toUpperCase()}`,
      targetCollection: 'refunds',
      targetId: params.refund.refundId,
      details: `Refund PKR ${params.refund.amountPkr} for order ${params.refund.orderId} -> ${params.nextStatus}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `refunds/${params.refund.refundId}`);
  }
}

export async function adminUpdateCity(
  city: SeedCity,
  adminUid: string,
  adminEmail: string
): Promise<void> {
  try {
    await setDoc(doc(db, 'cities', city.cityId), city);
    await writeAuditLog({
      actorUid: adminUid,
      actorEmail: adminEmail,
      action: 'ADMIN_UPDATE_CITY',
      targetCollection: 'cities',
      targetId: city.cityId,
      details: `Updated city ${city.nameEn} (active=${city.active}, areas=${city.areas.length})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cities/${city.cityId}`);
  }
}

export type { ShopApplicationRecord };
