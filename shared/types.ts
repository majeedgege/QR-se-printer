export type UserRole = 'super_admin' | 'limited_admin' | 'admin' | 'shop_owner' | 'customer' | 'print_agent';
export type AppLanguage = 'en' | 'ur';
export type ShopStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type PaperSize = 'A4' | 'A3';
export type ColorMode = 'bw' | 'color';
export type PrintSides = 'single' | 'double';
export type PrintOrientation = 'portrait' | 'landscape';
export type PaymentMethod = 'jazzcash' | 'easypaisa' | 'bank' | 'cash_at_shop' | 'pay_at_collection';
export type PaymentStatus = 'unpaid' | 'pending_verification' | 'paid' | 'refunded';
export type PrintStatus =
  | 'Waiting for Payment'
  | 'Payment Verified'
  | 'Queued'
  | 'Downloading'
  | 'Printing'
  | 'Printed'
  | 'Failed'
  | 'Cancelled';

export interface ShopPricing {
  a4Bw: number;
  a4Color: number;
  a3Bw: number;
  a3Color: number;
  doubleSidedDiscountPct: number;
  photocopy: number;
  binding: number;
}

export interface ShopRecord {
  shopId: string;
  ownerUid: string;
  shopName: string;
  province: string;
  district: string;
  city: string;
  area: string;
  publicAddress: string;
  businessPhone: string;
  openingHours: string;
  status: ShopStatus;
  qrToken?: string;
  allowCashOnCollection: boolean;
  commissionRateOverride?: number;
  pricing: ShopPricing;
  logoUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShopPrivateRecord {
  shopId: string;
  ownerUid: string;
  ownerFullName: string;
  ownerEmail: string;
  ownerPhone: string;
  cnicNumber: string;
  shopPhotoUrl?: string;
  businessDocUrl?: string;
  bankTitle?: string;
  bankIban?: string;
  rejectionReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShopApplicationRecord {
  applicationId: string;
  ownerUid: string;
  shopId: string;
  shopName: string;
  ownerFullName: string;
  mobile: string;
  email: string;
  province: string;
  district: string;
  city: string;
  address: string;
  cnicMasked: string;
  status: ShopStatus;
  reviewedBy?: string;
  reviewNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrintOrderRecord {
  orderId: string;
  orderNumber: string;
  shopId: string;
  shopOwnerUid: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  fileId: string;
  fileName: string;
  fileMimeType: string;
  fileSizeBytes: number;
  pageCount: number;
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
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  printStatus: PrintStatus;
  pricingSignature: string;
  source?: 'firestore' | 'guest_api';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlatformSettingsRecord {
  settingId: string;
  commissionPercentage: number;
  defaultA4BwPkr: number;
  defaultA4ColorPkr: number;
  defaultA3BwPkr: number;
  defaultA3ColorPkr: number;
  maxUploadSizeMb: number;
  allowedFormats: string[];
  retentionHoursAfterPrint: number;
  autoDeleteFailedHours: number;
  jazzCashMode: 'sandbox' | 'live' | 'unconfigured';
  easypaisaMode: 'sandbox' | 'live' | 'unconfigured';
  bankTransferMode: 'sandbox' | 'live' | 'unconfigured';
  updatedBy: string;
  updatedAt?: unknown;
}

export interface PrintDeviceRecord {
  deviceId: string;
  shopId: string;
  shopOwnerUid: string;
  deviceName: string;
  osVersion?: string;
  tokenPrefix: string;
  printerName?: string;
  status: 'online' | 'offline' | 'revoked';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  notificationId: string;
  recipientUid: string;
  shopId?: string;
  title: string;
  body: string;
  category: 'order' | 'payment' | 'shop_status' | 'print_job' | 'system';
  read: boolean;
  createdAt?: unknown;
}

export interface PriceQuoteRequest {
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
}

export interface PriceQuoteResult {
  effectivePages: number;
  unitPagePricePkr: number;
  bindingFeePkr: number;
  serviceType: 'print' | 'photocopy';
  includeBinding: boolean;
  subtotalPkr: number;
  commissionRatePct: number;
  commissionPkr: number;
  shopEarningsPkr: number;
  pricingSignature: string;
  calculatedAtIso: string;
}

export interface PaymentRecord {
  paymentId: string;
  orderId: string;
  shopId: string;
  shopOwnerUid: string;
  customerUid: string;
  provider: 'jazzcash' | 'easypaisa' | 'bank' | 'cash';
  amountPkr: number;
  transactionRef: string;
  status: 'initiated' | 'verified' | 'failed' | 'refunded';
  verifiedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommissionRecord {
  commissionId: string;
  orderId: string;
  shopId: string;
  shopOwnerUid: string;
  grossAmountPkr: number;
  commissionRatePct: number;
  commissionAmountPkr: number;
  shopNetPkr: number;
  createdAt?: unknown;
}

export interface ShopPayoutRecord {
  payoutId: string;
  shopId: string;
  shopOwnerUid: string;
  amountPkr: number;
  referenceNumber: string;
  status: 'pending' | 'paid' | 'failed';
  processedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RefundRecord {
  refundId: string;
  orderId: string;
  paymentId: string;
  shopId: string;
  customerUid: string;
  amountPkr: number;
  reason: string;
  status: 'requested' | 'approved' | 'processed' | 'rejected';
  processedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

