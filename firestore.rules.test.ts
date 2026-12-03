/**
 * Security Rules Verification Spec ("Dirty Dozen" Payload Assertions)
 * Run against Firebase Emulator Suite when testing rules locally:
 *   npx firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
  ruleGuard: string;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Role Escalation on users',
    collection: 'users/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', displayName: 'Evil', role: 'super_admin', preferredLanguage: 'en' },
    ruleGuard: "incoming().role in ['customer', 'shop_owner']",
  },
  {
    id: 2,
    name: 'Admin Collection Spoofing',
    collection: 'admins/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker_uid', email: 'evil@example.com', role: 'super_admin', permissions: ['*'] },
    ruleGuard: 'isSuperAdmin() required for /admins writes',
  },
  {
    id: 3,
    name: 'Pre-Approved Shop Bypass',
    collection: 'shops/fake_shop_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { shopId: 'fake_shop_1', ownerUid: 'attacker_uid', status: 'approved', qrToken: 'hijack' },
    ruleGuard: "incoming().status == 'pending' && incoming().qrToken == ''",
  },
  {
    id: 4,
    name: 'Unverified Email Spoofing',
    collection: 'platformSettings/global',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    ruleGuard: 'request.auth.token.email_verified == true enforced in isBootstrappedAdmin() & isVerified()',
  },
  {
    id: 5,
    name: 'Cross-Tenant PII Read (Shop KYC/CNIC)',
    collection: 'shops/shop_1/private/verification',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    ruleGuard: 'Master Gate get(/shops/$(shopId)).data.ownerUid == request.auth.uid || isAdmin()',
  },
  {
    id: 6,
    name: 'Shadow Update Ghost Field on Shop',
    collection: 'shops/shop_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { shopName: 'Legit', status: 'approved', commissionRateOverride: 0 },
    ruleGuard: 'affectedKeys().hasOnly(["shopName","openingHours","businessPhone","allowCashOnCollection","pricing","logoUrl","updatedAt"])',
  },
  {
    id: 7,
    name: 'Timestamp Forgery on Order',
    collection: 'orders/ord_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    ruleGuard: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 8,
    name: 'Path Poisoning 1.5KB ID',
    collection: `orders/${'a'.repeat(1500)}`,
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    ruleGuard: 'isValidId(orderId) checks id.size() <= 128 && id.matches("^[a-zA-Z0-9_\\\\-]+$")',
  },
  {
    id: 9,
    name: 'Cross-Customer Order Scraping',
    collection: 'orders',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    ruleGuard: 'allow list checks resource.data.customerUid == request.auth.uid || resource.data.shopOwnerUid == request.auth.uid || isBootstrappedAdmin()',
  },
  {
    id: 10,
    name: 'Terminal Order Tampering',
    collection: 'orders/ord_printed',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { paymentStatus: 'refunded' },
    ruleGuard: "!(existing().printStatus in ['Printed', 'Cancelled'])",
  },
  {
    id: 11,
    name: 'Unbounded Array Exhaustion on City',
    collection: 'cities/lahore',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { areas: Array(50).fill('Area') },
    ruleGuard: 'data.areas is list && data.areas.size() <= 30 && (data.areas.size() == 0 || data.areas[0] is string)',
  },
  {
    id: 12,
    name: 'Audit Log Modification / Deletion',
    collection: 'auditLogs/log_1',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    ruleGuard: 'allow update, delete: if false;',
  },
];

console.log(`Loaded ${DIRTY_DOZEN_TESTS.length} Dirty Dozen Firestore security invariants.`);
