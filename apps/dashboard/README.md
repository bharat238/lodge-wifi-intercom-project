# LodgeLink Reception Web Dashboard

Staff web dashboard for LodgeLink (check-ins, access codes, guest requests with voice alerts, WebRTC voice intercom, and manager/admin WiFi network configuration).

## Prerequisites

- Node.js 20+
- A Firebase project on the free **Spark** plan with:
  - **Authentication**: Email/Password (staff) and Anonymous (guests) enabled
  - **Cloud Firestore**: database created and security rules pasted manually in the Firebase Console
  - **Hosting**: initialized for your project ID
- At least one staff account created in Authentication and a matching `staff/{uid}` document in Firestore:
  ```json
  {
    "displayName": "Front Desk",
    "role": "manager",
    "active": true
  }
  ```

## Environment setup

1. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
2. Fill in the six required Firebase web config values from **Project Settings -> General -> Your apps -> Web app**:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
3. Optional variables:
   - `VITE_APK_URL` (defaults to `https://<PROJECT_ID>.web.app/download/lodgelink.apk`)
   - `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` (optional TURN relay for strict NAT/mobile networks)

If required Firebase variables are missing, the dashboard displays a clear **Firebase is not configured** screen listing which keys are missing.

## Commands

Install dependencies:
```bash
npm install
```

Run locally in development:
```bash
npm run dev
```

Typecheck:
```bash
npm run typecheck
```

Lint (TypeScript check):
```bash
npm run lint
```

Run unit tests (Vitest):
```bash
npm test
```

Build for production:
```bash
npm run build
```

## Deploy to Firebase Hosting

1. Replace `YOUR_FIREBASE_PROJECT_ID` in `.firebaserc` with your Firebase project ID.
2. (Optional) Place the built guest APK at `public/download/lodgelink.apk`.
3. Build and deploy Hosting only (Firestore rules are pasted manually in the Firebase Console):
   ```bash
   npm run build
   firebase deploy --only hosting
   ```
