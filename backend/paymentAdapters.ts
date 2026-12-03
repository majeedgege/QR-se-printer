import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type GatewayProviderId = 'jazzcash' | 'easypaisa' | 'bank';

export interface GatewayConfigStatus {
  provider: GatewayProviderId;
  displayName: string;
  configured: boolean;
  mode: 'live' | 'sandbox_unconfigured';
  requiredEnvVars: string[];
  missingEnvVars: string[];
}

export interface CheckoutSessionInput {
  orderId: string;
  orderNumber: string;
  amountPkr: number;
  customerPhone: string;
  customerEmail?: string;
  callbackUrl: string;
}

export interface CheckoutSessionOutput {
  provider: GatewayProviderId;
  mode: 'live' | 'sandbox_test';
  txnRefNo: string;
  endpointUrl?: string;
  signedPayload?: Record<string, string>;
  message: string;
}

export interface WebhookVerifyResult {
  valid: boolean;
  duplicate: boolean;
  txnRefNo: string;
  orderId: string;
  amountPkr: number;
  reason?: string;
}

export interface PaymentGatewayAdapter {
  providerId: GatewayProviderId;
  displayName: string;
  getStatus(): GatewayConfigStatus;
  createCheckoutSession(input: CheckoutSessionInput): CheckoutSessionOutput;
  verifyCallback(payload: Record<string, string>): WebhookVerifyResult;
}

const DATA_DIR = path.resolve(process.cwd(), 'storage', 'data');
const LEDGER_FILE = path.resolve(DATA_DIR, 'verified_txns.json');

function ensureLedgerDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadVerifiedTxns(): Record<string, { orderId: string; amountPkr: number; provider: string; verifiedAt: string }> {
  ensureLedgerDir();
  if (!fs.existsSync(LEDGER_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8'));
  } catch {
    return {};
  }
}

export function recordVerifiedTxn(txnRefNo: string, orderId: string, amountPkr: number, provider: string): void {
  ensureLedgerDir();
  const ledger = loadVerifiedTxns();
  ledger[txnRefNo] = {
    orderId,
    amountPkr,
    provider,
    verifiedAt: new Date().toISOString(),
  };
  fs.writeFileSync(LEDGER_FILE, JSON.stringify(ledger, null, 2), 'utf8');
}

export function isTransactionProcessed(txnRefNo: string): boolean {
  const ledger = loadVerifiedTxns();
  return Boolean(ledger[txnRefNo]);
}

function buildSortedHmac(fields: Record<string, string>, secret: string): string {
  const sortedKeys = Object.keys(fields)
    .filter((k) => fields[k] !== undefined && fields[k] !== '')
    .sort();
  const message = `${secret}&${sortedKeys.map((k) => fields[k]).join('&')}`;
  return crypto.createHmac('sha256', secret).update(message).digest('hex').toUpperCase();
}

export class JazzCashAdapter implements PaymentGatewayAdapter {
  providerId: GatewayProviderId = 'jazzcash';
  displayName = 'JazzCash Merchant API';

  getStatus(): GatewayConfigStatus {
    const required = ['JAZZCASH_MERCHANT_ID', 'JAZZCASH_PASSWORD', 'JAZZCASH_INTEGRITY_SALT'];
    const missing = required.filter((k) => !process.env[k]);
    return {
      provider: this.providerId,
      displayName: this.displayName,
      configured: missing.length === 0,
      mode: missing.length === 0 ? 'live' : 'sandbox_unconfigured',
      requiredEnvVars: required,
      missingEnvVars: missing,
    };
  }

  createCheckoutSession(input: CheckoutSessionInput): CheckoutSessionOutput {
    const status = this.getStatus();
    const txnRefNo = `JC-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    if (!status.configured) {
      return {
        provider: this.providerId,
        mode: 'sandbox_test',
        txnRefNo,
        message:
          'JazzCash merchant credentials are not configured in server environment variables. Order remains unpaid until verified in Sandbox Test Mode or live gateway callback.',
      };
    }

    const fields: Record<string, string> = {
      pp_Version: '1.1',
      pp_TxnType: 'MWALLET',
      pp_Language: 'EN',
      pp_MerchantID: process.env.JAZZCASH_MERCHANT_ID || '',
      pp_Password: process.env.JAZZCASH_PASSWORD || '',
      pp_TxnRefNo: txnRefNo,
      pp_Amount: String(Math.round(input.amountPkr * 100)),
      pp_TxnCurrency: 'PKR',
      pp_TxnDateTime: new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14),
      pp_BillReference: input.orderNumber,
      pp_Description: `Pakistan QR Print Network Order ${input.orderNumber}`,
      pp_ReturnURL: process.env.JAZZCASH_RETURN_URL || input.callbackUrl,
      ppmpf_1: input.orderId,
    };
    fields.pp_SecureHash = buildSortedHmac(fields, process.env.JAZZCASH_INTEGRITY_SALT || '');

    return {
      provider: this.providerId,
      mode: 'live',
      txnRefNo,
      endpointUrl: 'https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/',
      signedPayload: fields,
      message: 'Signed JazzCash Merchant checkout payload generated.',
    };
  }

  verifyCallback(payload: Record<string, string>): WebhookVerifyResult {
    const txnRefNo = payload.pp_TxnRefNo || payload.txnRefNo || '';
    const orderId = payload.ppmpf_1 || payload.orderId || '';
    const amountPkr = Number(payload.pp_Amount ? Number(payload.pp_Amount) / 100 : payload.amountPkr || 0);

    if (!txnRefNo || !orderId) {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: 'Missing transaction reference or order ID.' };
    }
    if (isTransactionProcessed(txnRefNo)) {
      return { valid: false, duplicate: true, txnRefNo, orderId, amountPkr, reason: 'Duplicate transaction reference.' };
    }

    const salt = process.env.JAZZCASH_INTEGRITY_SALT;
    if (!salt) {
      return {
        valid: false,
        duplicate: false,
        txnRefNo,
        orderId,
        amountPkr,
        reason: 'Live JazzCash Integrity Salt not configured; cannot verify production webhook.',
      };
    }

    const incomingHash = (payload.pp_SecureHash || '').toUpperCase();
    const copy = { ...payload };
    delete copy.pp_SecureHash;
    const expectedHash = buildSortedHmac(copy, salt);
    if (!incomingHash || incomingHash !== expectedHash) {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: 'Invalid JazzCash HMAC signature.' };
    }
    if (payload.pp_ResponseCode !== '000') {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: `Gateway response code: ${payload.pp_ResponseCode}` };
    }

    recordVerifiedTxn(txnRefNo, orderId, amountPkr, this.providerId);
    return { valid: true, duplicate: false, txnRefNo, orderId, amountPkr };
  }
}

export class EasypaisaAdapter implements PaymentGatewayAdapter {
  providerId: GatewayProviderId = 'easypaisa';
  displayName = 'Easypaisa Online Payment';

  getStatus(): GatewayConfigStatus {
    const required = ['EASYPAISA_STORE_ID', 'EASYPAISA_HASH_KEY'];
    const missing = required.filter((k) => !process.env[k]);
    return {
      provider: this.providerId,
      displayName: this.displayName,
      configured: missing.length === 0,
      mode: missing.length === 0 ? 'live' : 'sandbox_unconfigured',
      requiredEnvVars: required,
      missingEnvVars: missing,
    };
  }

  createCheckoutSession(input: CheckoutSessionInput): CheckoutSessionOutput {
    const status = this.getStatus();
    const txnRefNo = `EP-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    if (!status.configured) {
      return {
        provider: this.providerId,
        mode: 'sandbox_test',
        txnRefNo,
        message:
          'Easypaisa Store ID and Hash Key are not configured. Configure server env vars for live checkout or use Sandbox Test Mode.',
      };
    }

    const payload: Record<string, string> = {
      storeId: process.env.EASYPAISA_STORE_ID || '',
      amount: input.amountPkr.toFixed(2),
      orderRefNum: txnRefNo,
      postBackURL: process.env.EASYPAISA_RETURN_URL || input.callbackUrl,
      orderId: input.orderId,
    };
    payload.merchantHashedReq = buildSortedHmac(payload, process.env.EASYPAISA_HASH_KEY || '');

    return {
      provider: this.providerId,
      mode: 'live',
      txnRefNo,
      endpointUrl: 'https://easypay.easypaisa.com.pk/easypay/Index.jsf',
      signedPayload: payload,
      message: 'Signed Easypaisa checkout payload generated.',
    };
  }

  verifyCallback(payload: Record<string, string>): WebhookVerifyResult {
    const txnRefNo = payload.orderRefNumber || payload.txnRefNo || '';
    const orderId = payload.orderId || '';
    const amountPkr = Number(payload.transactionAmount || payload.amountPkr || 0);

    if (!txnRefNo || !orderId) {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: 'Missing Easypaisa reference or orderId.' };
    }
    if (isTransactionProcessed(txnRefNo)) {
      return { valid: false, duplicate: true, txnRefNo, orderId, amountPkr, reason: 'Duplicate transaction reference.' };
    }
    const hashKey = process.env.EASYPAISA_HASH_KEY;
    if (!hashKey) {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: 'Easypaisa Hash Key not configured.' };
    }
    const sig = (payload.signature || '').toUpperCase();
    const copy = { ...payload };
    delete copy.signature;
    if (!sig || sig !== buildSortedHmac(copy, hashKey)) {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: 'Invalid Easypaisa signature.' };
    }
    recordVerifiedTxn(txnRefNo, orderId, amountPkr, this.providerId);
    return { valid: true, duplicate: false, txnRefNo, orderId, amountPkr };
  }
}

export class BankGatewayAdapter implements PaymentGatewayAdapter {
  providerId: GatewayProviderId = 'bank';
  displayName = 'Pakistan Bank / 1Link Gateway';

  getStatus(): GatewayConfigStatus {
    const required = ['BANK_GATEWAY_MERCHANT_ID', 'BANK_GATEWAY_SECRET'];
    const missing = required.filter((k) => !process.env[k]);
    return {
      provider: this.providerId,
      displayName: this.displayName,
      configured: missing.length === 0,
      mode: missing.length === 0 ? 'live' : 'sandbox_unconfigured',
      requiredEnvVars: required,
      missingEnvVars: missing,
    };
  }

  createCheckoutSession(input: CheckoutSessionInput): CheckoutSessionOutput {
    const status = this.getStatus();
    const txnRefNo = `BNK-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    if (!status.configured) {
      return {
        provider: this.providerId,
        mode: 'sandbox_test',
        txnRefNo,
        message: 'Bank / 1Link merchant credentials are not configured on server. Use Sandbox Test Mode or configure env vars.',
      };
    }
    const payload: Record<string, string> = {
      merchantId: process.env.BANK_GATEWAY_MERCHANT_ID || '',
      orderNumber: input.orderNumber,
      orderId: input.orderId,
      txnRefNo,
      amountPkr: String(input.amountPkr),
    };
    payload.hmac = buildSortedHmac(payload, process.env.BANK_GATEWAY_SECRET || '');
    return {
      provider: this.providerId,
      mode: 'live',
      txnRefNo,
      signedPayload: payload,
      message: 'Signed Bank gateway session created.',
    };
  }

  verifyCallback(payload: Record<string, string>): WebhookVerifyResult {
    const txnRefNo = payload.txnRefNo || '';
    const orderId = payload.orderId || '';
    const amountPkr = Number(payload.amountPkr || 0);
    if (!txnRefNo || !orderId) {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: 'Missing Bank txnRefNo or orderId.' };
    }
    if (isTransactionProcessed(txnRefNo)) {
      return { valid: false, duplicate: true, txnRefNo, orderId, amountPkr, reason: 'Duplicate transaction reference.' };
    }
    const secret = process.env.BANK_GATEWAY_SECRET;
    if (!secret) {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: 'Bank gateway secret not configured.' };
    }
    const sig = (payload.hmac || '').toUpperCase();
    const copy = { ...payload };
    delete copy.hmac;
    if (!sig || sig !== buildSortedHmac(copy, secret)) {
      return { valid: false, duplicate: false, txnRefNo, orderId, amountPkr, reason: 'Invalid Bank HMAC signature.' };
    }
    recordVerifiedTxn(txnRefNo, orderId, amountPkr, this.providerId);
    return { valid: true, duplicate: false, txnRefNo, orderId, amountPkr };
  }
}

export const PAYMENT_ADAPTERS: Record<GatewayProviderId, PaymentGatewayAdapter> = {
  jazzcash: new JazzCashAdapter(),
  easypaisa: new EasypaisaAdapter(),
  bank: new BankGatewayAdapter(),
};

export function getAllGatewayStatuses(): GatewayConfigStatus[] {
  return Object.values(PAYMENT_ADAPTERS).map((adapter) => adapter.getStatus());
}
