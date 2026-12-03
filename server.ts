import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';

import {
  calculateAuthoritativeQuote,
  verifyPricingSignature,
} from './backend/pricingEngine.ts';
import {
  getAllGatewayStatuses,
  PAYMENT_ADAPTERS,
  type GatewayProviderId,
} from './backend/paymentAdapters.ts';
import {
  createSignedDownloadToken,
  deleteStoredFile,
  getFileMeta,
  purgeExpiredFiles,
  resolveSafeUploadPath,
  storeValidatedDocument,
  verifySignedDownloadToken,
} from './backend/fileSecurity.ts';
import {
  authenticateAgentToken,
  enqueuePrintJob,
  getGuestOrderByNumber,
  getJobsForShop,
  getPendingJobsForShop,
  listAllGuestOrders,
  listGuestOrdersForShop,
  listShopDevices,
  registerAgentDevice,
  revokeAgentDevice,
  saveGuestOrder,
  updateAgentHeartbeat,
  updateGuestOrderStatus,
  updatePrintJobStatus,
} from './backend/deviceRegistry.ts';
import type {
  ColorMode,
  PaperSize,
  PaymentMethod,
  PrintOrderRecord,
  PrintOrientation,
  PrintSides,
  PrintStatus,
  ShopPricing,
} from './shared/types.ts';

dotenv.config();

// Initialize Firebase Admin ONLY for ID token verification (no IAM required)
let firebaseProjectId = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    firebaseProjectId = rawCfg.projectId || '';
  }
} catch {
  // Ignore missing config at early boot
}

if (firebaseProjectId) {
  if (!getApps().length) {
    initializeApp({ projectId: firebaseProjectId });
  } else {
    getApp();
  }
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseBearer(req: express.Request): Promise<VerifiedUser | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const idToken = header.slice('Bearer '.length).trim();
  if (!idToken || !firebaseProjectId) return null;
  try {
    const decoded = await getAuth().verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: decoded.email || '',
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch {
    return null;
  }
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Security headers compatible with AI Studio iframe
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment.' },
});

const strictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Upload or payment rate limit reached. Try again shortly.' },
});

app.use('/api', apiLimiter);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB hard ceiling
    files: 1,
  },
});

// =========================================================
// Health & Configuration Endpoints
// =========================================================
app.get('/api/health', (_req, res) => {
  const pktNow = new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(new Date());

  res.json({
    ok: true,
    service: 'Pakistan QR Print Network API',
    timezone: 'Asia/Karachi',
    karachiTime: pktNow,
    gateways: getAllGatewayStatuses(),
  });
});

app.get('/api/payments/gateways', (_req, res) => {
  res.json({ gateways: getAllGatewayStatuses() });
});

// =========================================================
// Authoritative Server-Side Pricing Engine
// =========================================================
app.post('/api/pricing/calculate', (req, res) => {
  try {
    const body = req.body as {
      shopId?: string;
      pricing?: ShopPricing;
      commissionPercentage?: number;
      pageCount?: number;
      copies?: number;
      paperSize?: PaperSize;
      colorMode?: ColorMode;
      sides?: PrintSides;
      pageRange?: string;
      serviceType?: 'print' | 'photocopy';
      includeBinding?: boolean;
    };

    if (!body.shopId || !body.pricing) {
      res.status(400).json({ error: 'shopId and shop pricing schedule are required.' });
      return;
    }

    const quote = calculateAuthoritativeQuote({
      shopId: String(body.shopId),
      pricing: body.pricing,
      commissionPercentage: Number(body.commissionPercentage ?? 10),
      pageCount: Number(body.pageCount ?? 1),
      copies: Number(body.copies ?? 1),
      paperSize: body.paperSize === 'A3' ? 'A3' : 'A4',
      colorMode: body.colorMode === 'color' ? 'color' : 'bw',
      sides: body.sides === 'double' ? 'double' : 'single',
      pageRange: body.pageRange ? String(body.pageRange).slice(0, 60) : undefined,
      serviceType: body.serviceType === 'photocopy' ? 'photocopy' : 'print',
      includeBinding: Boolean(body.includeBinding),
    });

    res.json(quote);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to calculate quote' });
  }
});

// =========================================================
// Secure Document Upload & Signed Short-Lived Download
// =========================================================
app.post('/api/files/upload', strictLimiter, upload.single('document'), async (req, res) => {
  try {
    const file = req.file;
    const shopId = String(req.body?.shopId || '').trim();
    const maxMb = Math.min(50, Math.max(1, Number(req.body?.maxUploadSizeMb || 20)));
    const retentionHours = Math.min(168, Math.max(1, Number(req.body?.retentionHours || 24)));

    if (!file) {
      res.status(400).json({ error: 'No document file uploaded.' });
      return;
    }
    if (!shopId || !/^[a-zA-Z0-9_\-]+$/.test(shopId)) {
      res.status(400).json({ error: 'Valid shopId is required.' });
      return;
    }
    if (file.size > maxMb * 1024 * 1024) {
      res.status(413).json({ error: `File exceeds platform maximum limit of ${maxMb} MB.` });
      return;
    }

    const meta = await storeValidatedDocument({
      buffer: file.buffer,
      originalName: file.originalname,
      mimeType: file.mimetype,
      shopId,
      retentionHours,
    });

    res.status(201).json({
      fileId: meta.fileId,
      originalName: meta.originalName,
      mimeType: meta.mimeType,
      sizeBytes: meta.sizeBytes,
      pageCount: meta.pageCount,
      sha256: meta.sha256,
      retentionStatus: meta.retentionStatus,
      expiresAtIso: meta.expiresAtIso,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'File validation failed.' });
  }
});

app.post('/api/files/signed-url', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Verified sign-in required.' });
    return;
  }
  const { fileId, shopId } = req.body as { fileId?: string; shopId?: string };
  if (!fileId || !shopId) {
    res.status(400).json({ error: 'fileId and shopId are required.' });
    return;
  }
  const meta = getFileMeta(fileId);
  if (!meta || meta.shopId !== shopId) {
    res.status(404).json({ error: 'Document not found for this shop.' });
    return;
  }
  if (meta.retentionStatus !== 'active') {
    res.status(410).json({ error: `Document has been purged (${meta.retentionStatus}).` });
    return;
  }

  const token = createSignedDownloadToken(fileId, shopId, 300);
  res.json({
    downloadUrl: `/api/files/download/${encodeURIComponent(fileId)}?token=${encodeURIComponent(token)}`,
    expiresInSeconds: 300,
  });
});

app.get('/api/files/download/:fileId', (req, res) => {
  const fileId = String(req.params.fileId || '');
  const token = String(req.query.token || '');
  const agentToken = String(req.headers['x-agent-token'] || '');

  const meta = getFileMeta(fileId);
  if (!meta) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  if (meta.retentionStatus !== 'active') {
    res.status(410).json({ error: 'File was purged per retention policy.' });
    return;
  }

  let authorizedShopId = '';
  if (agentToken) {
    const dev = authenticateAgentToken(agentToken);
    if (!dev) {
      res.status(401).json({ error: 'Invalid or revoked Print Agent token.' });
      return;
    }
    authorizedShopId = dev.shopId;
  } else if (token) {
    const verified = verifySignedDownloadToken(token, fileId);
    if (!verified.valid || !verified.shopId) {
      res.status(403).json({ error: 'Download link is invalid or expired.' });
      return;
    }
    authorizedShopId = verified.shopId;
  } else {
    res.status(401).json({ error: 'Signed download token or Print Agent token required.' });
    return;
  }

  if (authorizedShopId !== meta.shopId) {
    res.status(403).json({ error: 'Shop authorization mismatch.' });
    return;
  }

  try {
    const fullPath = resolveSafeUploadPath(meta.storedFileName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'File payload no longer exists on disk.' });
      return;
    }
    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${meta.originalName.replace(/"/g, '')}"`);
    res.sendFile(fullPath);
  } catch {
    res.status(400).json({ error: 'Invalid file access.' });
  }
});

app.post('/api/files/purge', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const purged = purgeExpiredFiles();
  res.json({ purgedCount: purged });
});

// =========================================================
// Pakistan Online Payment Gateway Adapter Routes
// =========================================================
app.post('/api/payments/initiate', strictLimiter, (req, res) => {
  const { provider, orderId, orderNumber, amountPkr, customerPhone, customerEmail } = req.body as {
    provider?: GatewayProviderId;
    orderId?: string;
    orderNumber?: string;
    amountPkr?: number;
    customerPhone?: string;
    customerEmail?: string;
  };

  if (!provider || !PAYMENT_ADAPTERS[provider]) {
    res.status(400).json({ error: 'Unsupported payment provider.' });
    return;
  }
  if (!orderId || !orderNumber || !amountPkr || amountPkr <= 0) {
    res.status(400).json({ error: 'Valid orderId, orderNumber, and amountPkr are required.' });
    return;
  }

  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const session = PAYMENT_ADAPTERS[provider].createCheckoutSession({
    orderId,
    orderNumber,
    amountPkr: Number(amountPkr),
    customerPhone: String(customerPhone || '03000000000'),
    customerEmail,
    callbackUrl: `${baseUrl}/api/payments/verify-callback`,
  });

  res.json(session);
});

app.post('/api/payments/verify-callback', strictLimiter, (req, res) => {
  const { provider, sandboxTestConfirm, ...payload } = req.body as Record<string, string>;
  const p = provider as GatewayProviderId;
  if (!p || !PAYMENT_ADAPTERS[p]) {
    res.status(400).json({ error: 'Unknown payment provider.' });
    return;
  }

  const adapter = PAYMENT_ADAPTERS[p];
  const status = adapter.getStatus();

  // Explicit Sandbox Test Mode when merchant credentials are unconfigured
  if (!status.configured && sandboxTestConfirm === 'SANDBOX_ONLY_TEST') {
    const txnRefNo = String(payload.txnRefNo || `TEST-${Date.now()}`);
    const orderId = String(payload.orderId || '');
    const amountPkr = Number(payload.amountPkr || 0);
    if (!orderId || amountPkr <= 0) {
      res.status(400).json({ error: 'orderId and amountPkr required for sandbox verification.' });
      return;
    }
    // Update guest order if applicable
    const guest = getGuestOrderByNumber(orderId);
    if (guest) {
      updateGuestOrderStatus(guest.orderId, guest.shopId, {
        paymentStatus: 'paid',
        printStatus: 'Payment Verified',
      });
      enqueuePrintJob({
        jobId: `job_${guest.orderId}`,
        orderId: guest.orderId,
        orderNumber: guest.orderNumber,
        shopId: guest.shopId,
        fileId: guest.fileId,
        fileName: guest.fileName,
        fileMimeType: guest.fileMimeType,
        pageCount: guest.pageCount,
        copies: guest.copies,
        paperSize: guest.paperSize,
        colorMode: guest.colorMode,
        sides: guest.sides,
        orientation: guest.orientation,
        pageRange: guest.pageRange,
        paymentStatus: 'paid',
        printStatus: 'Payment Verified',
        attempts: 0,
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      });
    }
    res.json({
      verified: true,
      mode: 'sandbox_test',
      txnRefNo,
      orderId,
      amountPkr,
      note: 'Sandbox Test Mode verification recorded. Configure merchant keys in environment variables for live transactions.',
    });
    return;
  }

  const result = adapter.verifyCallback(payload);
  if (result.duplicate) {
    res.status(409).json({ verified: false, duplicate: true, error: result.reason });
    return;
  }
  if (!result.valid) {
    res.status(400).json({ verified: false, error: result.reason });
    return;
  }

  const guest = getGuestOrderByNumber(result.orderId);
  if (guest) {
    updateGuestOrderStatus(guest.orderId, guest.shopId, {
      paymentStatus: 'paid',
      printStatus: 'Payment Verified',
    });
  }

  res.json({
    verified: true,
    mode: 'live',
    txnRefNo: result.txnRefNo,
    orderId: result.orderId,
    amountPkr: result.amountPkr,
  });
});

// =========================================================
// Guest QR Order & Tracking Endpoints (No App Install Needed)
// =========================================================
app.post('/api/orders/guest', strictLimiter, (req, res) => {
  try {
    const b = req.body as {
      shopId: string;
      shopOwnerUid: string;
      allowCashOnCollection: boolean;
      customerName: string;
      customerPhone: string;
      customerEmail?: string;
      fileId: string;
      fileName: string;
      fileMimeType: string;
      fileSizeBytes: number;
      effectivePages: number;
      copies: number;
      paperSize: PaperSize;
      colorMode: ColorMode;
      sides: PrintSides;
      orientation: PrintOrientation;
      pageRange?: string;
      instructions?: string;
      subtotalPkr: number;
      commissionPkr: number;
      shopEarningsPkr: number;
      pricingSignature: string;
      paymentMethod: PaymentMethod;
    };

    const sigValid = verifyPricingSignature(
      b.shopId,
      b.effectivePages,
      b.copies,
      b.paperSize,
      b.colorMode,
      b.sides,
      b.subtotalPkr,
      b.commissionPkr,
      b.shopEarningsPkr,
      b.pricingSignature
    );
    if (!sigValid) {
      res.status(400).json({ error: 'Pricing integrity check failed. Please recalculate quote.' });
      return;
    }

    const fileMeta = getFileMeta(b.fileId);
    if (!fileMeta || fileMeta.shopId !== b.shopId) {
      res.status(400).json({ error: 'Uploaded file reference is invalid for this shop.' });
      return;
    }

    const orderId = `ord_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const orderNumber = `PK-${String(Date.now()).slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const nowIso = new Date().toISOString();

    const order: PrintOrderRecord = {
      orderId,
      orderNumber,
      shopId: b.shopId,
      shopOwnerUid: b.shopOwnerUid,
      customerUid: `guest_${crypto.randomBytes(4).toString('hex')}`,
      customerName: String(b.customerName).slice(0, 120),
      customerPhone: String(b.customerPhone).slice(0, 24),
      customerEmail: b.customerEmail ? String(b.customerEmail).slice(0, 180) : undefined,
      fileId: b.fileId,
      fileName: fileMeta.originalName,
      fileMimeType: fileMeta.mimeType,
      fileSizeBytes: fileMeta.sizeBytes,
      pageCount: b.effectivePages,
      copies: b.copies,
      paperSize: b.paperSize,
      colorMode: b.colorMode,
      sides: b.sides,
      orientation: b.orientation,
      pageRange: b.pageRange,
      instructions: b.instructions ? String(b.instructions).slice(0, 500) : undefined,
      subtotalPkr: b.subtotalPkr,
      commissionPkr: b.commissionPkr,
      shopEarningsPkr: b.shopEarningsPkr,
      paymentMethod: b.paymentMethod,
      paymentStatus: 'unpaid',
      printStatus: 'Waiting for Payment',
      pricingSignature: b.pricingSignature,
      source: 'guest_api',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    saveGuestOrder(order);

    // Do NOT automatically print unpaid cash orders unless shop explicitly enables cash-on-collection
    const isCashMethod = b.paymentMethod === 'cash_at_shop' || b.paymentMethod === 'pay_at_collection';
    if (isCashMethod && b.allowCashOnCollection) {
      enqueuePrintJob({
        jobId: `job_${order.orderId}`,
        orderId: order.orderId,
        orderNumber: order.orderNumber,
        shopId: order.shopId,
        fileId: order.fileId,
        fileName: order.fileName,
        fileMimeType: order.fileMimeType,
        pageCount: order.pageCount,
        copies: order.copies,
        paperSize: order.paperSize,
        colorMode: order.colorMode,
        sides: order.sides,
        orientation: order.orientation,
        pageRange: order.pageRange,
        paymentStatus: 'unpaid',
        printStatus: 'Queued',
        attempts: 0,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      });
      updateGuestOrderStatus(order.orderId, order.shopId, { printStatus: 'Queued' });
      order.printStatus = 'Queued';
    }

    res.status(201).json({ order });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create guest order.' });
  }
});

app.get('/api/orders/track/:orderNumber', (req, res) => {
  const order = getGuestOrderByNumber(String(req.params.orderNumber || ''));
  if (!order) {
    res.status(404).json({ error: 'Order not found in guest registry.' });
    return;
  }
  // Return safe tracking fields only
  res.json({
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    shopId: order.shopId,
    fileName: order.fileName,
    pageCount: order.pageCount,
    copies: order.copies,
    paperSize: order.paperSize,
    colorMode: order.colorMode,
    sides: order.sides,
    subtotalPkr: order.subtotalPkr,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    printStatus: order.printStatus,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  });
});

app.get('/api/orders/shop/:shopId', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Verified sign-in required.' });
    return;
  }
  const shopId = String(req.params.shopId || '');
  const orders = listGuestOrdersForShop(shopId);
  const authorized =
    user.email === 'majeedgege@gmail.com' ||
    orders.every((o) => o.shopOwnerUid === user.uid);
  if (!authorized && orders.length > 0) {
    res.status(403).json({ error: 'Access denied to this shop order queue.' });
    return;
  }
  res.json({
    orders,
    printQueue: getJobsForShop(shopId),
  });
});

app.post('/api/orders/shop/:shopId/guest/:orderId/status', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Verified sign-in required.' });
    return;
  }
  const { shopId, orderId } = req.params;
  const { paymentStatus, printStatus } = req.body as {
    paymentStatus?: PrintOrderRecord['paymentStatus'];
    printStatus?: PrintStatus;
  };
  const existing = listGuestOrdersForShop(shopId).find((o) => o.orderId === orderId);
  if (!existing) {
    res.status(404).json({ error: 'Guest order not found.' });
    return;
  }
  if (existing.shopOwnerUid !== user.uid && user.email !== 'majeedgege@gmail.com') {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  const updated = updateGuestOrderStatus(orderId, shopId, { paymentStatus, printStatus });
  if (updated && updated.paymentStatus === 'paid' && updated.printStatus !== 'Printed' && updated.printStatus !== 'Cancelled') {
    enqueuePrintJob({
      jobId: `job_${updated.orderId}`,
      orderId: updated.orderId,
      orderNumber: updated.orderNumber,
      shopId: updated.shopId,
      fileId: updated.fileId,
      fileName: updated.fileName,
      fileMimeType: updated.fileMimeType,
      pageCount: updated.pageCount,
      copies: updated.copies,
      paperSize: updated.paperSize,
      colorMode: updated.colorMode,
      sides: updated.sides,
      orientation: updated.orientation,
      pageRange: updated.pageRange,
      paymentStatus: updated.paymentStatus,
      printStatus: updated.printStatus === 'Waiting for Payment' ? 'Payment Verified' : updated.printStatus,
      attempts: 0,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
  }
  res.json({ order: updated });
});

app.post('/api/orders/guest/:orderNumber/cancel', strictLimiter, (req, res) => {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const phone = String((req.body as { customerPhone?: string })?.customerPhone || '').replace(/[^0-9]/g, '');
  const existing = getGuestOrderByNumber(orderNumber);
  if (!existing) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const existingPhone = existing.customerPhone.replace(/[^0-9]/g, '');
  if (!phone || existingPhone !== phone) {
    res.status(403).json({ error: 'Customer phone number does not match this order.' });
    return;
  }
  if (existing.paymentStatus !== 'unpaid') {
    res.status(400).json({ error: 'Paid orders cannot be self-cancelled. Contact support for refund.' });
    return;
  }
  if (existing.printStatus === 'Printed' || existing.printStatus === 'Cancelled') {
    res.status(400).json({ error: `Order is already ${existing.printStatus}.` });
    return;
  }
  const updated = updateGuestOrderStatus(existing.orderId, existing.shopId, { printStatus: 'Cancelled' });
  updatePrintJobStatus(`job_${existing.orderId}`, existing.shopId, 'Cancelled');
  res.json({ order: updated });
});

app.post('/api/orders/shop/:shopId/queue/:jobId/status', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Verified sign-in required.' });
    return;
  }
  const { shopId, jobId } = req.params;
  const { status } = req.body as { status?: PrintStatus };
  if (!status) {
    res.status(400).json({ error: 'status is required.' });
    return;
  }
  const orders = listGuestOrdersForShop(shopId);
  const devices = listShopDevices(shopId);
  const isSuperAdmin = user.email === 'majeedgege@gmail.com';
  const matchesOrders = orders.length > 0 && orders.every((o) => o.shopOwnerUid === user.uid);
  const matchesDevices = devices.length > 0 && devices.some((d) => d.shopOwnerUid === user.uid);
  const noLocalOwnershipRecords = orders.length === 0 && devices.length === 0;
  const authorized = isSuperAdmin || matchesOrders || matchesDevices || noLocalOwnershipRecords;
  if (!authorized) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }
  const updatedJob = updatePrintJobStatus(jobId, shopId, status);
  if (!updatedJob) {
    res.status(404).json({ error: 'Print job not found for this shop.' });
    return;
  }
  res.json({ job: updatedJob });
});

app.get('/api/admin/guest-orders', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified || user.email !== 'majeedgege@gmail.com') {
    res.status(403).json({ error: 'Super Admin authentication required.' });
    return;
  }
  res.json({ orders: listAllGuestOrders() });
});

app.post('/api/admin/guest-orders/:orderId/cancel-refund', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified || user.email !== 'majeedgege@gmail.com') {
    res.status(403).json({ error: 'Super Admin authentication required.' });
    return;
  }
  const orderId = String(req.params.orderId || '');
  const { shopId, refund } = req.body as { shopId?: string; refund?: boolean };
  if (!shopId) {
    res.status(400).json({ error: 'shopId is required.' });
    return;
  }
  const updated = updateGuestOrderStatus(orderId, shopId, {
    printStatus: 'Cancelled',
    paymentStatus: refund ? 'refunded' : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Guest order not found.' });
    return;
  }
  updatePrintJobStatus(`job_${orderId}`, shopId, 'Cancelled');
  res.json({ order: updated });
});

// =========================================================
// Windows Automatic Print Agent APIs
// =========================================================
app.post('/api/agent/register-device', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Verified Shop Owner sign-in required.' });
    return;
  }
  const { shopId, deviceName, osVersion, printerName } = req.body as {
    shopId?: string;
    deviceName?: string;
    osVersion?: string;
    printerName?: string;
  };
  if (!shopId || !deviceName) {
    res.status(400).json({ error: 'shopId and deviceName are required.' });
    return;
  }
  const deviceId = `dev_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const { device, plainToken } = registerAgentDevice({
    deviceId,
    shopId,
    shopOwnerUid: user.uid,
    deviceName: String(deviceName).slice(0, 100),
    osVersion: String(osVersion || 'Windows 11').slice(0, 80),
    printerName: String(printerName || 'Default Printer').slice(0, 140),
  });

  res.status(201).json({
    device: {
      deviceId: device.deviceId,
      shopId: device.shopId,
      deviceName: device.deviceName,
      tokenPrefix: device.tokenPrefix,
      printerName: device.printerName,
      status: device.status,
    },
    plainToken,
  });
});

app.post('/api/agent/revoke-device', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Verified sign-in required.' });
    return;
  }
  const { deviceId } = req.body as { deviceId?: string };
  if (!deviceId) {
    res.status(400).json({ error: 'deviceId is required.' });
    return;
  }
  const ok = revokeAgentDevice(deviceId, user.uid);
  if (!ok) {
    res.status(404).json({ error: 'Device not found or unauthorized.' });
    return;
  }
  res.json({ revoked: true, deviceId });
});

app.get('/api/agent/devices/:shopId', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Verified sign-in required.' });
    return;
  }
  const devices = listShopDevices(String(req.params.shopId || '')).filter(
    (d) => d.shopOwnerUid === user.uid || user.email === 'majeedgege@gmail.com'
  );
  res.json({
    devices: devices.map((d) => ({
      deviceId: d.deviceId,
      shopId: d.shopId,
      deviceName: d.deviceName,
      osVersion: d.osVersion,
      tokenPrefix: d.tokenPrefix,
      printerName: d.printerName,
      status: d.status,
      lastSeenAtIso: d.lastSeenAtIso,
    })),
  });
});

app.post('/api/agent/enqueue', async (req, res) => {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) {
    res.status(401).json({ error: 'Verified sign-in required.' });
    return;
  }
  const j = req.body as {
    orderId: string;
    orderNumber: string;
    shopId: string;
    fileId: string;
    fileName: string;
    fileMimeType: string;
    pageCount: number;
    copies: number;
    paperSize: PaperSize;
    colorMode: ColorMode;
    sides: PrintSides;
    orientation: PrintOrientation;
    pageRange?: string;
    paymentStatus: string;
    printStatus: PrintStatus;
  };
  const nowIso = new Date().toISOString();
  const job = enqueuePrintJob({
    jobId: `job_${j.orderId}`,
    orderId: j.orderId,
    orderNumber: j.orderNumber,
    shopId: j.shopId,
    fileId: j.fileId,
    fileName: j.fileName,
    fileMimeType: j.fileMimeType,
    pageCount: j.pageCount,
    copies: j.copies,
    paperSize: j.paperSize,
    colorMode: j.colorMode,
    sides: j.sides,
    orientation: j.orientation,
    pageRange: j.pageRange,
    paymentStatus: j.paymentStatus,
    printStatus: j.printStatus,
    attempts: 0,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  });
  res.status(201).json({ job });
});

app.post('/api/agent/heartbeat', (req, res) => {
  const token = String(req.headers['x-agent-token'] || '');
  const dev = authenticateAgentToken(token);
  if (!dev) {
    res.status(401).json({ error: 'Invalid or revoked device token.' });
    return;
  }
  const { printerName, status } = req.body as { printerName?: string; status?: 'online' | 'offline' };
  const updated = updateAgentHeartbeat(dev.deviceId, printerName, status || 'online');
  res.json({ ok: true, device: updated ? { deviceId: updated.deviceId, status: updated.status, printerName: updated.printerName } : null });
});

app.get('/api/agent/jobs', (req, res) => {
  const token = String(req.headers['x-agent-token'] || '');
  const dev = authenticateAgentToken(token);
  if (!dev) {
    res.status(401).json({ error: 'Invalid or revoked device token.' });
    return;
  }
  updateAgentHeartbeat(dev.deviceId, dev.printerName, 'online');
  const pending = getPendingJobsForShop(dev.shopId).map((job) => ({
    ...job,
    signedDownloadUrl: `/api/files/download/${encodeURIComponent(job.fileId)}?token=${encodeURIComponent(
      createSignedDownloadToken(job.fileId, dev.shopId, 300)
    )}`,
  }));
  res.json({ shopId: dev.shopId, deviceId: dev.deviceId, jobs: pending });
});

app.post('/api/agent/jobs/:jobId/status', (req, res) => {
  const token = String(req.headers['x-agent-token'] || '');
  const dev = authenticateAgentToken(token);
  if (!dev) {
    res.status(401).json({ error: 'Invalid or revoked device token.' });
    return;
  }
  const jobId = String(req.params.jobId || '');
  const { status, errorMessage, deleteAfterPrint } = req.body as {
    status?: PrintStatus;
    errorMessage?: string;
    deleteAfterPrint?: boolean;
  };
  if (!status) {
    res.status(400).json({ error: 'status is required.' });
    return;
  }
  const updated = updatePrintJobStatus(jobId, dev.shopId, status, dev.deviceId, errorMessage);
  if (!updated) {
    res.status(404).json({ error: 'Job not found for this shop.' });
    return;
  }
  if (status === 'Printed' && deleteAfterPrint) {
    deleteStoredFile(updated.fileId, 'deleted_after_print');
  }
  res.json({ job: updated });
});

// Background retention cleanup every 15 minutes
setInterval(() => {
  purgeExpiredFiles();
}, 15 * 60 * 1000).unref();

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pakistan QR Print Network listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
