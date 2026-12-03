import fs from 'node:fs';
import path from 'node:path';
import type { ShopPricing } from '../shared/types.ts';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function getFirebaseRuntimeConfig(): { projectId: string; databaseId: string } {
  if (!cachedConfig) {
    try {
      const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        cachedConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebaseAppletConfig;
      } else {
        cachedConfig = {};
      }
    } catch {
      cachedConfig = {};
    }
  }
  return {
    projectId: process.env.FIREBASE_PROJECT_ID || cachedConfig.projectId || '',
    databaseId: process.env.FIREBASE_DATABASE_ID || cachedConfig.firestoreDatabaseId || '(default)',
  };
}

type FirestoreValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  mapValue?: { fields?: Record<string, FirestoreValue> };
  arrayValue?: { values?: FirestoreValue[] };
};

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return undefined;
  if (val.stringValue !== undefined) return val.stringValue;
  if (val.integerValue !== undefined) return Number(val.integerValue);
  if (val.doubleValue !== undefined) return Number(val.doubleValue);
  if (val.booleanValue !== undefined) return Boolean(val.booleanValue);
  if (val.mapValue) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  if (val.arrayValue) {
    return (val.arrayValue.values || []).map((v) => decodeFirestoreValue(v));
  }
  return undefined;
}

function decodeDocument(fields?: Record<string, FirestoreValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function fetchFirestoreDoc(
  docPath: string,
  bearerToken?: string
): Promise<{ exists: boolean; unreachable?: boolean; data?: Record<string, unknown> }> {
  const { projectId, databaseId } = getFirebaseRuntimeConfig();
  if (!projectId) return { exists: false, unreachable: true };

  const cleanPath = docPath.replace(/^\/+/, '');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${cleanPath}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const headers: Record<string, string> = {};
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    const res = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timer);

    if (res.status === 404 || res.status === 403) {
      return { exists: false };
    }
    if (!res.ok) {
      return { exists: false, unreachable: true };
    }
    const json = (await res.json()) as { fields?: Record<string, FirestoreValue> };
    return { exists: true, data: decodeDocument(json.fields) };
  } catch {
    return { exists: false, unreachable: true };
  }
}

export interface ServerShopSnapshot {
  shopId: string;
  ownerUid: string;
  status: string;
  allowCashOnCollection: boolean;
  commissionRateOverride?: number;
  pricing?: ShopPricing;
}

export async function fetchServerShop(
  shopId: string,
  bearerToken?: string
): Promise<{ shop: ServerShopSnapshot | null; unreachable: boolean }> {
  if (!/^[a-zA-Z0-9_\-]+$/.test(shopId)) {
    return { shop: null, unreachable: false };
  }
  const res = await fetchFirestoreDoc(`shops/${shopId}`, bearerToken);
  if (res.unreachable) return { shop: null, unreachable: true };
  if (!res.exists || !res.data) return { shop: null, unreachable: false };

  const d = res.data;
  return {
    shop: {
      shopId: String(d.shopId || shopId),
      ownerUid: String(d.ownerUid || ''),
      status: String(d.status || ''),
      allowCashOnCollection: Boolean(d.allowCashOnCollection),
      commissionRateOverride:
        typeof d.commissionRateOverride === 'number' ? d.commissionRateOverride : undefined,
      pricing: d.pricing as ShopPricing | undefined,
    },
    unreachable: false,
  };
}

export async function fetchServerGlobalCommissionPct(): Promise<number | null> {
  const res = await fetchFirestoreDoc('platformSettings/global');
  if (!res.exists || !res.data) return null;
  const pct = Number(res.data.commissionPercentage);
  return Number.isFinite(pct) ? pct : null;
}

export async function fetchServerAdminRecord(
  uid: string,
  bearerToken: string
): Promise<{ isAdmin: boolean; isSuperAdmin: boolean; permissions: string[]; unreachable: boolean }> {
  if (!/^[a-zA-Z0-9_\-]+$/.test(uid) || !bearerToken) {
    return { isAdmin: false, isSuperAdmin: false, permissions: [], unreachable: false };
  }
  const res = await fetchFirestoreDoc(`admins/${uid}`, bearerToken);
  if (res.unreachable) {
    return { isAdmin: false, isSuperAdmin: false, permissions: [], unreachable: true };
  }
  if (!res.exists || !res.data) {
    return { isAdmin: false, isSuperAdmin: false, permissions: [], unreachable: false };
  }
  const role = String(res.data.role || '');
  const permissions = Array.isArray(res.data.permissions)
    ? res.data.permissions.map((p) => String(p))
    : [];
  return {
    isAdmin: role === 'super_admin' || role === 'limited_admin',
    isSuperAdmin: role === 'super_admin',
    permissions,
    unreachable: false,
  };
}
