# Pakistan QR Print Network

Complete multi-vendor QR-based online printing marketplace for Pakistan, connecting customers, verified printing shops, Windows Print Agents, Android mobile companions, and Super Administrators.

## Architecture & Directory Layout

- `src/` — React + TypeScript + Vite + Tailwind CSS web platform (Public Directory, Customer QR Portal, Order Tracker, Shop Owner Dashboard, Super Admin Console)
- `server.ts` & `backend/` — Node.js + Express backend (Authoritative PKR pricing engine with HMAC signatures, magic-byte file validation & short-lived signed downloads, JazzCash/Easypaisa/Bank gateway adapters, Windows Print Agent device registry & queue APIs)
- `shared/` — Shared TypeScript domain types, bilingual EN/UR dictionary, Pakistan geo master data
- `functions/` — Firebase Cloud Functions triggers & scheduled retention cleanup
- `windows-print-agent/` — C# / .NET 8 WPF Windows 10/11 Automatic Print Agent
- `android-app/` — Kotlin + Jetpack Compose Android Studio project
- `firebase-blueprint.json` & `firestore.rules` — Firestore schema blueprint and Zero-Trust security rules
- `docs/` — API, Schema, Deployment, Windows Agent, and Android Build documentation

## Quick Start (Web + Backend)

1. Install dependencies: `npm install`
2. Configure `.env` using `.env.example` (leave payment merchant keys blank to use Sandbox Test Mode safely).
3. Start development server on port 3000: `npm run dev`
4. Production build: `npm run build` followed by `npm start`

## Security & Privacy Highlights

- Private secrets remain strictly on the server (`process.env`).
- Uploaded PDF/JPG/PNG documents are validated via magic bytes, stored outside public directories, and served only via 5-minute HMAC-signed URLs or scoped Print Agent device tokens.
- Server-side pricing engine signs PKR quotes with HMAC-SHA256; client totals are never trusted.
- Firestore Security Rules isolate PII (`users/{uid}/private`, `shops/{shopId}/private`), block self-role escalation, and lock terminal order states.
