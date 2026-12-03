import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PrintOrderRecord, PrintStatus } from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'storage', 'data');
const DEVICES_FILE = path.resolve(DATA_DIR, 'print_devices.json');
const GUEST_ORDERS_FILE = path.resolve(DATA_DIR, 'guest_orders.json');
const PRINT_QUEUE_FILE = path.resolve(DATA_DIR, 'print_queue.json');

export interface RegisteredAgentDevice {
  deviceId: string;
  shopId: string;
  shopOwnerUid: string;
  deviceName: string;
  osVersion: string;
  tokenHash: string;
  tokenPrefix: string;
  printerName: string;
  status: 'online' | 'offline' | 'revoked';
  lastSeenAtIso: string;
  createdAtIso: string;
}

export interface QueuedAgentJob {
  jobId: string;
  orderId: string;
  orderNumber: string;
  shopId: string;
  fileId: string;
  fileName: string;
  fileMimeType: string;
  pageCount: number;
  copies: number;
  paperSize: 'A4' | 'A3';
  colorMode: 'bw' | 'color';
  sides: 'single' | 'double';
  orientation: 'portrait' | 'landscape';
  pageRange?: string;
  paymentStatus: string;
  printStatus: PrintStatus;
  attempts: number;
  errorMessage?: string;
  assignedDeviceId?: string;
  updatedAtIso: string;
  createdAtIso: string;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readJson<T>(filePath: string, fallback: T): T {
  ensureDataDir();
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(filePath: string, data: unknown): void {
  ensureDataDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

export function hashAgentToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function registerAgentDevice(params: {
  deviceId: string;
  shopId: string;
  shopOwnerUid: string;
  deviceName: string;
  osVersion: string;
  printerName: string;
}): { device: RegisteredAgentDevice; plainToken: string } {
  const plainToken = `pqpn_${crypto.randomBytes(24).toString('hex')}`;
  const tokenPrefix = plainToken.slice(0, 12);
  const nowIso = new Date().toISOString();

  const device: RegisteredAgentDevice = {
    deviceId: params.deviceId,
    shopId: params.shopId,
    shopOwnerUid: params.shopOwnerUid,
    deviceName: params.deviceName,
    osVersion: params.osVersion || 'Windows 11',
    tokenHash: hashAgentToken(plainToken),
    tokenPrefix,
    printerName: params.printerName || 'Default Windows Printer',
    status: 'offline',
    lastSeenAtIso: nowIso,
    createdAtIso: nowIso,
  };

  const devices = readJson<Record<string, RegisteredAgentDevice>>(DEVICES_FILE, {});
  devices[device.deviceId] = device;
  writeJson(DEVICES_FILE, devices);

  return { device, plainToken };
}

export function authenticateAgentToken(rawToken: string): RegisteredAgentDevice | null {
  if (!rawToken || !rawToken.startsWith('pqpn_')) return null;
  const targetHash = hashAgentToken(rawToken);
  const devices = readJson<Record<string, RegisteredAgentDevice>>(DEVICES_FILE, {});
  for (const dev of Object.values(devices)) {
    if (dev.status !== 'revoked' && dev.tokenHash === targetHash) {
      return dev;
    }
  }
  return null;
}

export function revokeAgentDevice(deviceId: string, shopOwnerUid: string): boolean {
  const devices = readJson<Record<string, RegisteredAgentDevice>>(DEVICES_FILE, {});
  const dev = devices[deviceId];
  if (!dev || dev.shopOwnerUid !== shopOwnerUid) return false;
  dev.status = 'revoked';
  dev.lastSeenAtIso = new Date().toISOString();
  devices[deviceId] = dev;
  writeJson(DEVICES_FILE, devices);
  return true;
}

export function updateAgentHeartbeat(deviceId: string, printerName?: string, status: 'online' | 'offline' = 'online'): RegisteredAgentDevice | null {
  const devices = readJson<Record<string, RegisteredAgentDevice>>(DEVICES_FILE, {});
  const dev = devices[deviceId];
  if (!dev || dev.status === 'revoked') return null;
  dev.status = status;
  if (printerName) dev.printerName = printerName;
  dev.lastSeenAtIso = new Date().toISOString();
  devices[deviceId] = dev;
  writeJson(DEVICES_FILE, devices);
  return dev;
}

export function listShopDevices(shopId: string): RegisteredAgentDevice[] {
  const devices = readJson<Record<string, RegisteredAgentDevice>>(DEVICES_FILE, {});
  return Object.values(devices).filter((d) => d.shopId === shopId);
}

export function enqueuePrintJob(job: QueuedAgentJob): QueuedAgentJob {
  const queue = readJson<Record<string, QueuedAgentJob>>(PRINT_QUEUE_FILE, {});
  const existing = queue[job.jobId];
  if (existing) {
    if (existing.printStatus === 'Printed' && job.printStatus === 'Payment Verified') {
      return existing;
    }
    const merged: QueuedAgentJob = {
      ...existing,
      paymentStatus: job.paymentStatus || existing.paymentStatus,
      printStatus: job.printStatus,
      errorMessage: job.printStatus === 'Queued' || job.printStatus === 'Payment Verified' ? undefined : existing.errorMessage,
      updatedAtIso: new Date().toISOString(),
    };
    queue[job.jobId] = merged;
    writeJson(PRINT_QUEUE_FILE, queue);
    return merged;
  }
  queue[job.jobId] = job;
  writeJson(PRINT_QUEUE_FILE, queue);
  return job;
}

export function getPendingJobsForShop(shopId: string): QueuedAgentJob[] {
  const queue = readJson<Record<string, QueuedAgentJob>>(PRINT_QUEUE_FILE, {});
  return Object.values(queue).filter(
    (j) =>
      j.shopId === shopId &&
      ['Payment Verified', 'Queued', 'Downloading', 'Printing'].includes(j.printStatus)
  );
}

export function getJobsForShop(shopId: string): QueuedAgentJob[] {
  const queue = readJson<Record<string, QueuedAgentJob>>(PRINT_QUEUE_FILE, {});
  return Object.values(queue).filter((j) => j.shopId === shopId);
}

export function updatePrintJobStatus(
  jobId: string,
  shopId: string,
  status: PrintStatus,
  deviceId?: string,
  errorMessage?: string
): QueuedAgentJob | null {
  const queue = readJson<Record<string, QueuedAgentJob>>(PRINT_QUEUE_FILE, {});
  const job = queue[jobId];
  if (!job || job.shopId !== shopId) return null;
  job.printStatus = status;
  if (deviceId) job.assignedDeviceId = deviceId;
  if (status === 'Printing') job.attempts += 1;
  if (errorMessage) job.errorMessage = errorMessage.slice(0, 300);
  job.updatedAtIso = new Date().toISOString();
  queue[jobId] = job;
  writeJson(PRINT_QUEUE_FILE, queue);

  // Sync guest order status if order came from guest API
  const guestOrders = readJson<Record<string, PrintOrderRecord>>(GUEST_ORDERS_FILE, {});
  if (guestOrders[job.orderId]) {
    guestOrders[job.orderId].printStatus = status;
    guestOrders[job.orderId].updatedAt = job.updatedAtIso;
    writeJson(GUEST_ORDERS_FILE, guestOrders);
  }

  return job;
}

export function saveGuestOrder(order: PrintOrderRecord): PrintOrderRecord {
  const guestOrders = readJson<Record<string, PrintOrderRecord>>(GUEST_ORDERS_FILE, {});
  guestOrders[order.orderId] = order;
  writeJson(GUEST_ORDERS_FILE, guestOrders);
  return order;
}

export function getGuestOrderByNumber(orderNumber: string): PrintOrderRecord | null {
  const guestOrders = readJson<Record<string, PrintOrderRecord>>(GUEST_ORDERS_FILE, {});
  const normalized = orderNumber.trim().toUpperCase();
  for (const order of Object.values(guestOrders)) {
    if (order.orderNumber.toUpperCase() === normalized || order.orderId === orderNumber.trim()) {
      return order;
    }
  }
  return null;
}

export function listGuestOrdersForShop(shopId: string): PrintOrderRecord[] {
  const guestOrders = readJson<Record<string, PrintOrderRecord>>(GUEST_ORDERS_FILE, {});
  return Object.values(guestOrders).filter((o) => o.shopId === shopId);
}

export function listAllGuestOrders(): PrintOrderRecord[] {
  const guestOrders = readJson<Record<string, PrintOrderRecord>>(GUEST_ORDERS_FILE, {});
  return Object.values(guestOrders);
}

export function updateGuestOrderStatus(
  orderId: string,
  shopId: string,
  updates: Partial<Pick<PrintOrderRecord, 'paymentStatus' | 'printStatus'>>
): PrintOrderRecord | null {
  const guestOrders = readJson<Record<string, PrintOrderRecord>>(GUEST_ORDERS_FILE, {});
  const existing = guestOrders[orderId];
  if (!existing || existing.shopId !== shopId) return null;
  if (updates.paymentStatus) existing.paymentStatus = updates.paymentStatus;
  if (updates.printStatus) existing.printStatus = updates.printStatus;
  existing.updatedAt = new Date().toISOString();
  guestOrders[orderId] = existing;
  writeJson(GUEST_ORDERS_FILE, guestOrders);
  return existing;
}
