import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { getServerHmacSecret } from './pricingEngine.ts';

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage');
export const UPLOAD_DIR = path.resolve(STORAGE_ROOT, 'uploads');
const FILE_INDEX_PATH = path.resolve(STORAGE_ROOT, 'data', 'files_index.json');

export interface StoredFileMeta {
  fileId: string;
  shopId: string;
  originalName: string;
  storedFileName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  pageCount: number;
  sha256: string;
  retentionStatus: 'active' | 'deleted_after_print' | 'expired';
  createdAtIso: string;
  expiresAtIso: string;
}

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
};

export function ensureStorageDirs(): void {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
  const dataDir = path.dirname(FILE_INDEX_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

export function resolveSafeUploadPath(storedFileName: string): string {
  const safeBase = path.basename(storedFileName);
  const resolved = path.resolve(UPLOAD_DIR, safeBase);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid file storage path');
  }
  return resolved;
}

export function validateMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  return false;
}

export async function inspectPageCount(buffer: Buffer, mimeType: string): Promise<number> {
  if (mimeType !== 'application/pdf') {
    return 1;
  }
  try {
    const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
    return Math.max(1, pdfDoc.getPageCount());
  } catch {
    return 1;
  }
}

function loadFileIndex(): Record<string, StoredFileMeta> {
  ensureStorageDirs();
  if (!fs.existsSync(FILE_INDEX_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(FILE_INDEX_PATH, 'utf8'));
  } catch {
    return {};
  }
}

function saveFileIndex(index: Record<string, StoredFileMeta>): void {
  ensureStorageDirs();
  fs.writeFileSync(FILE_INDEX_PATH, JSON.stringify(index, null, 2), 'utf8');
}

export async function storeValidatedDocument(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  shopId: string;
  retentionHours?: number;
}): Promise<StoredFileMeta> {
  ensureStorageDirs();

  const normalizedMime = params.mimeType.toLowerCase();
  const ext = ALLOWED_MIME_TO_EXT[normalizedMime];
  if (!ext) {
    throw new Error('Unsupported file format. Only PDF, JPG, JPEG, and PNG are allowed.');
  }

  if (!validateMagicBytes(params.buffer, normalizedMime)) {
    throw new Error('File signature does not match declared MIME type.');
  }

  const fileId = `fil_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
  const storedFileName = `${fileId}${ext}`;
  const targetPath = resolveSafeUploadPath(storedFileName);
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');
  const pageCount = await inspectPageCount(params.buffer, normalizedMime);

  fs.writeFileSync(targetPath, params.buffer);

  const now = new Date();
  const expiresAt = new Date(now.getTime() + (params.retentionHours || 24) * 3600 * 1000);
  const sanitizedOriginal = path.basename(params.originalName).replace(/[^\w.\- ]+/g, '_').slice(0, 180);

  const meta: StoredFileMeta = {
    fileId,
    shopId: params.shopId,
    originalName: sanitizedOriginal || `document${ext}`,
    storedFileName,
    mimeType: normalizedMime,
    extension: ext,
    sizeBytes: params.buffer.length,
    pageCount,
    sha256,
    retentionStatus: 'active',
    createdAtIso: now.toISOString(),
    expiresAtIso: expiresAt.toISOString(),
  };

  const index = loadFileIndex();
  index[fileId] = meta;
  saveFileIndex(index);

  return meta;
}

export function getFileMeta(fileId: string): StoredFileMeta | null {
  const index = loadFileIndex();
  return index[fileId] || null;
}

export function createSignedDownloadToken(fileId: string, shopId: string, ttlSeconds = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${fileId}|${shopId}|${exp}`;
  const sig = crypto.createHmac('sha256', getServerHmacSecret()).update(payload).digest('hex');
  return Buffer.from(`${payload}|${sig}`, 'utf8').toString('base64url');
}

export function verifySignedDownloadToken(token: string, expectedFileId: string): { valid: boolean; shopId?: string } {
  try {
    const decoded = Buffer.from(token, 'base64url').toString('utf8');
    const parts = decoded.split('|');
    if (parts.length !== 4) return { valid: false };
    const [fileId, shopId, expStr, sig] = parts;
    if (fileId !== expectedFileId) return { valid: false };
    const exp = parseInt(expStr, 10);
    if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) > exp) {
      return { valid: false };
    }
    const payload = `${fileId}|${shopId}|${expStr}`;
    const expectedSig = crypto.createHmac('sha256', getServerHmacSecret()).update(payload).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(expectedSig, 'utf8'), Buffer.from(sig, 'utf8'))) {
      return { valid: false };
    }
    return { valid: true, shopId };
  } catch {
    return { valid: false };
  }
}

export function deleteStoredFile(fileId: string, reason: 'deleted_after_print' | 'expired'): boolean {
  const index = loadFileIndex();
  const meta = index[fileId];
  if (!meta) return false;
  try {
    const fullPath = resolveSafeUploadPath(meta.storedFileName);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  } catch {
    // Continue updating retention status
  }
  meta.retentionStatus = reason;
  index[fileId] = meta;
  saveFileIndex(index);
  return true;
}

export function purgeExpiredFiles(shopId?: string): number {
  const index = loadFileIndex();
  const nowMs = Date.now();
  let purged = 0;
  for (const [fileId, meta] of Object.entries(index)) {
    if (shopId && meta.shopId !== shopId) continue;
    if (meta.retentionStatus === 'active' && new Date(meta.expiresAtIso).getTime() <= nowMs) {
      if (deleteStoredFile(fileId, 'expired')) {
        purged++;
      }
    }
  }
  return purged;
}
