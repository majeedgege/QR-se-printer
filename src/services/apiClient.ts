import { auth } from '../firebase';
import type {
  ColorMode,
  PaperSize,
  PaymentMethod,
  PriceQuoteResult,
  PrintOrderRecord,
  PrintOrientation,
  PrintSides,
  PrintStatus,
  ShopPricing,
} from '../../shared/types';

async function authHeaders(): Promise<Record<string, string>> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface AgentQueueJobItem {
  jobId: string;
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
  attempts: number;
  errorMessage?: string;
  assignedDeviceId?: string;
  updatedAtIso: string;
  createdAtIso: string;
}

export async function calculateServerQuote(params: {
  shopId: string;
  pricing: ShopPricing;
  commissionPercentage: number;
  pageCount: number;
  copies: number;
  paperSize: PaperSize;
  colorMode: ColorMode;
  sides: PrintSides;
  pageRange?: string;
  serviceType?: 'print' | 'photocopy';
  includeBinding?: boolean;
}): Promise<PriceQuoteResult> {
  const res = await fetch('/api/pricing/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Quote calculation failed');
  return data as PriceQuoteResult;
}

export async function uploadDocumentSecurely(params: {
  file: File;
  shopId: string;
  maxUploadSizeMb: number;
  retentionHours: number;
}): Promise<{
  fileId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  sha256: string;
}> {
  const form = new FormData();
  form.append('document', params.file);
  form.append('shopId', params.shopId);
  form.append('maxUploadSizeMb', String(params.maxUploadSizeMb));
  form.append('retentionHours', String(params.retentionHours));

  const res = await fetch('/api/files/upload', {
    method: 'POST',
    body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Document upload failed');
  return data;
}

export async function getSignedDownloadUrl(fileId: string, shopId: string): Promise<string> {
  const headers = await authHeaders();
  const res = await fetch('/api/files/signed-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ fileId, shopId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not generate signed URL');
  return data.downloadUrl as string;
}

export async function fetchGatewayStatuses(): Promise<
  Array<{
    provider: 'jazzcash' | 'easypaisa' | 'bank';
    displayName: string;
    configured: boolean;
    mode: string;
    missingEnvVars: string[];
  }>
> {
  const res = await fetch('/api/payments/gateways');
  const data = await res.json();
  return data.gateways || [];
}

export async function initiateOnlinePayment(params: {
  provider: 'jazzcash' | 'easypaisa' | 'bank';
  orderId: string;
  orderNumber: string;
  amountPkr: number;
  customerPhone: string;
  customerEmail?: string;
}) {
  const res = await fetch('/api/payments/initiate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Payment initiation failed');
  return data as {
    provider: 'jazzcash' | 'easypaisa' | 'bank';
    mode: 'live' | 'sandbox_test';
    txnRefNo: string;
    endpointUrl?: string;
    signedPayload?: Record<string, string>;
    message: string;
  };
}

export async function verifySandboxPaymentCallback(params: {
  provider: 'jazzcash' | 'easypaisa' | 'bank';
  txnRefNo: string;
  orderId: string;
  amountPkr: number;
}) {
  const res = await fetch('/api/payments/verify-callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      sandboxTestConfirm: 'SANDBOX_ONLY_TEST',
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Payment verification failed');
  return data;
}

export async function submitGuestOrder(payload: {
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
}): Promise<PrintOrderRecord> {
  const res = await fetch('/api/orders/guest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not submit order');
  return data.order as PrintOrderRecord;
}

export async function trackGuestOrder(orderNumber: string) {
  const res = await fetch(`/api/orders/track/${encodeURIComponent(orderNumber)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Order not found');
  return data as PrintOrderRecord;
}

export async function fetchShopGuestOrders(shopId: string) {
  const headers = await authHeaders();
  const res = await fetch(`/api/orders/shop/${encodeURIComponent(shopId)}`, { headers });
  if (!res.ok) return { orders: [], printQueue: [] as AgentQueueJobItem[] };
  return (await res.json()) as { orders: PrintOrderRecord[]; printQueue: AgentQueueJobItem[] };
}

export async function cancelGuestOrder(orderNumber: string, customerPhone: string) {
  const res = await fetch(`/api/orders/guest/${encodeURIComponent(orderNumber)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ customerPhone }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to cancel guest order');
  return data.order as PrintOrderRecord;
}

export async function updatePrintQueueJob(shopId: string, jobId: string, status: PrintStatus) {
  const headers = await authHeaders();
  const res = await fetch(
    `/api/orders/shop/${encodeURIComponent(shopId)}/queue/${encodeURIComponent(jobId)}/status`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ status }),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update print queue job');
  return data.job as AgentQueueJobItem;
}

export async function purgeExpiredDocuments(): Promise<number> {
  const headers = await authHeaders();
  const res = await fetch('/api/files/purge', {
    method: 'POST',
    headers,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to run document purge');
  return Number(data.purgedCount || 0);
}

export async function adminCancelRefundGuestOrder(shopId: string, orderId: string, refund: boolean) {
  const headers = await authHeaders();
  const res = await fetch(`/api/admin/guest-orders/${encodeURIComponent(orderId)}/cancel-refund`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ shopId, refund }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to cancel/refund guest order');
  return data.order as PrintOrderRecord;
}

export async function updateGuestOrderForShop(
  shopId: string,
  orderId: string,
  updates: { paymentStatus?: PrintOrderRecord['paymentStatus']; printStatus?: PrintStatus }
) {
  const headers = await authHeaders();
  const res = await fetch(
    `/api/orders/shop/${encodeURIComponent(shopId)}/guest/${encodeURIComponent(orderId)}/status`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(updates),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update guest order');
  return data.order as PrintOrderRecord;
}

export async function registerPrintAgentDevice(params: {
  shopId: string;
  deviceName: string;
  osVersion: string;
  printerName: string;
}) {
  const headers = await authHeaders();
  const res = await fetch('/api/agent/register-device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Device registration failed');
  return data as {
    device: {
      deviceId: string;
      shopId: string;
      deviceName: string;
      tokenPrefix: string;
      printerName: string;
      status: string;
    };
    plainToken: string;
  };
}

export async function listPrintAgentDevices(shopId: string) {
  const headers = await authHeaders();
  const res = await fetch(`/api/agent/devices/${encodeURIComponent(shopId)}`, { headers });
  if (!res.ok) return [];
  const data = await res.json();
  return data.devices as Array<{
    deviceId: string;
    shopId: string;
    deviceName: string;
    osVersion: string;
    tokenPrefix: string;
    printerName: string;
    status: 'online' | 'offline' | 'revoked';
    lastSeenAtIso: string;
  }>;
}

export async function revokePrintAgentDevice(deviceId: string) {
  const headers = await authHeaders();
  const res = await fetch('/api/agent/revoke-device', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ deviceId }),
  });
  if (!res.ok) throw new Error('Failed to revoke device token');
}

export async function enqueueJobToAgent(order: PrintOrderRecord) {
  const headers = await authHeaders();
  await fetch('/api/agent/enqueue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(order),
  });
}
