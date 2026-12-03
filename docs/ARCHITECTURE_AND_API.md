# Pakistan QR Print Network — Technical Reference

## 1. Firestore Collections (`firebase-blueprint.json`)
- `users/{uid}` & `users/{uid}/private/profile`
- `admins/{adminUid}`
- `shops/{shopId}` & `shops/{shopId}/private/verification`
- `shopApplications/{applicationId}`
- `shopQR/{qrId}`
- `customers/{customerId}`
- `orders/{orderId}` & `orderItems/{itemId}`
- `uploadedFiles/{fileId}`
- `payments/{paymentId}`, `refunds/{refundId}`, `commissions/{commissionId}`, `shopPayouts/{payoutId}`
- `printJobs/{jobId}`, `printDevices/{deviceId}`
- `notifications/{notificationId}`
- `provinces/{id}`, `districts/{id}`, `cities/{id}`
- `platformSettings/global`
- `auditLogs/{logId}`

## 2. Backend REST API Endpoints (`server.ts`)
| Endpoint | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Health check & Asia/Karachi timestamp |
| `POST /api/pricing/calculate` | Public | Authoritative PKR calculation + HMAC signature |
| `POST /api/files/upload` | Public | Multipart upload, magic-byte check, PDF page count |
| `POST /api/files/signed-url` | Firebase Bearer | Issue 5-minute HMAC download URL |
| `GET /api/files/download/:fileId` | Signed Token / Agent Token | Stream document attachment |
| `GET /api/payments/gateways` | Public | JazzCash, Easypaisa, Bank config status |
| `POST /api/payments/initiate` | Public | Create checkout session |
| `POST /api/payments/verify-callback` | Gateway HMAC / Sandbox | Verify payment & prevent duplicates |
| `POST /api/orders/guest` | Public | Guest QR order creation |
| `GET /api/orders/track/:orderNumber` | Public | Safe order status tracking |
| `POST /api/agent/register-device` | Firebase Bearer | Issue one-time `pqpn_` Print Agent token |
| `POST /api/agent/heartbeat` | `X-Agent-Token` | Report Windows printer online/offline status |
| `GET /api/agent/jobs` | `X-Agent-Token` | Poll authorized print jobs with signed URLs |
| `POST /api/agent/jobs/:jobId/status` | `X-Agent-Token` | Report Downloading/Printing/Printed/Failed |

## 3. Windows Print Agent Setup (`windows-print-agent/`)
1. Install **.NET 8 SDK** on Windows 10 or Windows 11.
2. Open `windows-print-agent/PakistanQrPrintAgent.csproj` in Visual Studio 2022 or run `dotnet build` and `dotnet run`.
3. In the Shop Owner Web Dashboard -> **Print Devices**, generate a Device Auth Token.
4. Paste your server HTTPS URL and Device Auth Token into the Windows Agent GUI, select your USB/Wi-Fi printer, click **Test Print**, and click **Start Agent**.

## 4. Android Studio Build Instructions (`android-app/`)
1. Open `/android-app` in **Android Studio Ladybug (2024.2+)**.
2. Place your Firebase project's `google-services.json` inside `android-app/app/`.
3. Sync Gradle and run on an Android 7.0+ (API 24+) device or emulator, or build a release bundle via `./gradlew bundleRelease`.

## 5. Backups & Cloud Run Deployment
- **Cloud Run**: Build container (`npm run build`) and run `npm start` (`node server.ts`) on port `3000` (or `$PORT`).
- **Firestore Backups**: Enable scheduled daily exports via `gcloud firestore export gs://<backup-bucket>`.
