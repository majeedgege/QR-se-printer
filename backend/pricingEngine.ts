import crypto from 'node:crypto';
import type { PriceQuoteRequest, PriceQuoteResult } from '../shared/types.ts';

const HMAC_SECRET =
  process.env.PRINT_NETWORK_HMAC_SECRET ||
  crypto.randomBytes(32).toString('hex');

export function getServerHmacSecret(): string {
  return HMAC_SECRET;
}

/**
 * Parses a page range string (e.g. "1-5, 8, 10-12") and counts unique pages within [1, totalPages].
 */
export function countPagesInRange(totalPages: number, pageRange?: string): number {
  const safeTotal = Math.max(1, Math.min(2000, Math.floor(totalPages)));
  if (!pageRange || !pageRange.trim() || pageRange.trim().toLowerCase() === 'all') {
    return safeTotal;
  }

  const selected = new Set<number>();
  const parts = pageRange.split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(trimmed);
    if (rangeMatch) {
      const start = Math.max(1, parseInt(rangeMatch[1], 10));
      const end = Math.min(safeTotal, parseInt(rangeMatch[2], 10));
      if (start <= end) {
        for (let p = start; p <= end; p++) {
          selected.add(p);
        }
      }
    } else if (/^\d+$/.test(trimmed)) {
      const single = parseInt(trimmed, 10);
      if (single >= 1 && single <= safeTotal) {
        selected.add(single);
      }
    }
  }
  return selected.size > 0 ? selected.size : safeTotal;
}

/**
 * Authoritative Server-Side PKR Pricing Calculator.
 * Never trusts client-submitted totals. Signs the computed quote with HMAC-SHA256.
 */
export function calculateAuthoritativeQuote(req: PriceQuoteRequest): PriceQuoteResult {
  const copies = Math.max(1, Math.min(500, Math.floor(req.copies || 1)));
  const effectivePages = countPagesInRange(req.pageCount, req.pageRange);
  const serviceType = req.serviceType === 'photocopy' ? 'photocopy' : 'print';
  const includeBinding = Boolean(req.includeBinding);

  let baseRate = req.pricing.a4Bw;
  if (serviceType === 'photocopy') {
    baseRate = req.pricing.photocopy || req.pricing.a4Bw;
    if (req.paperSize === 'A3') {
      baseRate = Math.max(baseRate, req.pricing.a3Bw);
    }
  } else if (req.paperSize === 'A4' && req.colorMode === 'color') {
    baseRate = req.pricing.a4Color;
  } else if (req.paperSize === 'A3' && req.colorMode === 'bw') {
    baseRate = req.pricing.a3Bw;
  } else if (req.paperSize === 'A3' && req.colorMode === 'color') {
    baseRate = req.pricing.a3Color;
  }

  let unitPagePricePkr = Number(baseRate);
  if (req.sides === 'double' && req.pricing.doubleSidedDiscountPct > 0) {
    const discountFactor = 1 - Math.min(50, Math.max(0, req.pricing.doubleSidedDiscountPct)) / 100;
    unitPagePricePkr = Math.max(1, Math.round(unitPagePricePkr * discountFactor * 100) / 100);
  }

  const bindingFeePkr = includeBinding
    ? Math.max(0, Math.round(Number(req.pricing.binding || 0) * copies))
    : 0;
  const subtotalPkr = Math.max(1, Math.round(effectivePages * copies * unitPagePricePkr + bindingFeePkr));
  const commissionRatePct = Math.min(50, Math.max(0, Number(req.commissionPercentage || 0)));
  const commissionPkr = Math.round((subtotalPkr * commissionRatePct) / 100);
  const shopEarningsPkr = Math.max(0, subtotalPkr - commissionPkr);

  const calculatedAtIso = new Date().toISOString();
  const payload = `${req.shopId}|${serviceType}|${includeBinding ? '1' : '0'}|${effectivePages}|${copies}|${req.paperSize}|${req.colorMode}|${req.sides}|${unitPagePricePkr}|${bindingFeePkr}|${subtotalPkr}|${commissionPkr}|${shopEarningsPkr}`;
  const pricingSignature = crypto
    .createHmac('sha256', HMAC_SECRET)
    .update(payload)
    .digest('hex');

  return {
    effectivePages,
    unitPagePricePkr,
    bindingFeePkr,
    serviceType,
    includeBinding,
    subtotalPkr,
    commissionRatePct,
    commissionPkr,
    shopEarningsPkr,
    pricingSignature,
    calculatedAtIso,
  };
}

export function verifyPricingSignature(
  shopId: string,
  effectivePages: number,
  copies: number,
  paperSize: string,
  colorMode: string,
  sides: string,
  subtotalPkr: number,
  commissionPkr: number,
  shopEarningsPkr: number,
  signature: string,
  serviceType: 'print' | 'photocopy' = 'print',
  includeBinding = false,
  unitPagePricePkr?: number,
  bindingFeePkr?: number
): boolean {
  if (!signature || typeof signature !== 'string') return false;
  if (unitPagePricePkr !== undefined && bindingFeePkr !== undefined) {
    const payload = `${shopId}|${serviceType}|${includeBinding ? '1' : '0'}|${effectivePages}|${copies}|${paperSize}|${colorMode}|${sides}|${unitPagePricePkr}|${bindingFeePkr}|${subtotalPkr}|${commissionPkr}|${shopEarningsPkr}`;
    const expected = crypto
      .createHmac('sha256', HMAC_SECRET)
      .update(payload)
      .digest('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(signature, 'utf8'));
    } catch {
      return false;
    }
  }
  return false;
}
