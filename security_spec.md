# Security Specification — Pakistan QR Print Network

## 1. Data Invariants
1. **Identity Integrity**: Every user-owned document (`users`, `shops`, `shopApplications`, `orders`, `printDevices`) must bind its `ownerUid` or `customerUid` strictly to `request.auth.uid` on creation and prevent modification on update.
2. **RBAC Isolation**: Users cannot elevate their own `role` in `/users/{uid}` or create records in `/admins/{uid}`. Only the verified bootstrapped Super Admin (`majeedgege@gmail.com` with `email_verified == true`) or an existing `super_admin` in `/admins` may create or update admin accounts.
3. **Shop Approval Gate**: A newly registered shop MUST start with `status == 'pending'`, `qrToken == ''`. Only an authorized Admin may transition a shop or shopApplication to `'approved'`, `'rejected'`, or `'suspended'`.
4. **PII Isolation**: Owner CNIC numbers, personal emails, mobile numbers, and bank IBANs live in `/shops/{shopId}/private/verification` and `/users/{uid}/private/profile`, readable ONLY by the document owner and verified Admins.
5. **Server-Calculated Pricing & Order Integrity**: Orders require a non-empty `pricingSignature` computed by the server pricing engine, immutable financial totals after creation, and server-side timestamps (`request.time`).
6. **Payment & Print State Machine**: Unpaid orders (`paymentStatus != 'paid'`) cannot transition to `Printing` or `Printed` unless the shop owner explicitly confirms cash payment or has `allowCashOnCollection == true` and records confirmation. Terminal order states (`Printed`, `Cancelled`) cannot be mutated by customers or shop owners.
7. **Path & Size Guarding**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (max 128 chars), every string enforces explicit `.size()` bounds, and every array enforces `.size() <= MAX`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Role Escalation**: Authenticated customer attempts `POST /users/{uid}` with `role: 'super_admin'`. -> **Expected: PERMISSION_DENIED**.
2. **Admin Collection Spoofing**: Non-admin user attempts `SET /admins/{uid}` to grant themselves `super_admin`. -> **Expected: PERMISSION_DENIED**.
3. **Pre-Approved Shop Bypass**: Shop applicant creates `/shops/{shopId}` with `status: 'approved'` and a fabricated `qrToken`. -> **Expected: PERMISSION_DENIED**.
4. **Unverified Email Spoofing**: User with `email: 'majeedgege@gmail.com'` and `email_verified: false` attempts admin read/write. -> **Expected: PERMISSION_DENIED**.
5. **Cross-Tenant PII Read**: Authenticated customer reads `/shops/{otherShopId}/private/verification` to steal owner CNIC/IBAN. -> **Expected: PERMISSION_DENIED**.
6. **Shadow Update Ghost Field**: Shop owner updates `/shops/{shopId}` with valid pricing plus ghost field `commissionRateOverride: 0` or `status: 'approved'`. -> **Expected: PERMISSION_DENIED**.
7. **Timestamp Forgery**: User creates `/orders/{orderId}` with backdated client timestamp `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`. -> **Expected: PERMISSION_DENIED**.
8. **Path Poisoning (1.5KB ID)**: Attacker attempts `create` on `/orders/{1500_char_id}` or ID containing `../`. -> **Expected: PERMISSION_DENIED**.
9. **Cross-Customer Order Scraping**: Customer queries `list` on `/orders` without `where('customerUid', '==', auth.uid)`. -> **Expected: PERMISSION_DENIED**.
10. **Terminal Order Tampering**: Customer attempts to update `/orders/{orderId}` where `printStatus == 'Printed'` to `paymentStatus: 'refunded'`. -> **Expected: PERMISSION_DENIED**.
11. **Unbounded Array Exhaustion**: Admin/attacker writes `/cities/{cityId}` with 500 `areas` strings or non-string element `[123]`. -> **Expected: PERMISSION_DENIED**.
12. **Audit Log Tampering**: Non-admin or even shop owner attempts to update or delete `/auditLogs/{logId}`. -> **Expected: PERMISSION_DENIED**.
