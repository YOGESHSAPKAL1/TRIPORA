# Tripora — secure hosting + owner admin upgrade

This package preserves the existing Firebase project and the current Realtime Database paths. It adds four selectable map styles and a Google-authenticated owner dashboard backed by Firebase Cloud Functions.

## What is included

- Existing trip creation/join, live GPS, leader route planning, chat, SOS, and shared expenses remain in the frontend.
- Map style selector: Premium Dark and Clean Light use the no-key OpenStreetMap standard tile service; Satellite (Esri) and Terrain (OpenTopoMap) remain available.
- Owner Admin panel: overview of trips/members/expenses, list and disable/enable Firebase Auth accounts, permanently delete a trip, and export a JSON backup.
- Admin operations run through callable Cloud Functions using the Firebase Admin SDK. The browser never receives service-account credentials.
- The first Google sign-in is linked to the current anonymous Firebase account when possible, preserving that user's Firebase UID and existing ride membership. New trip creation records a numeric client timestamp for the member profile, and error alerts identify the exact create/join stage.

## Hosting architecture

Recommended: keep the GitHub source repository **Private** and connect it to **Cloudflare Pages** for public static hosting. Cloudflare Pages builds/deploys from the private repository; the deployed website itself is public, and browser-delivered frontend code can still be inspected. Never put private keys or privileged credentials in frontend files.

GitHub Pages on GitHub Free does not support publishing Pages from a private repository. Private-repository Pages publishing requires an eligible paid plan, and the resulting website is still public unless separately protected. Do not switch this project to private and assume the existing GitHub Pages deployment will continue working.

## Before deployment — required setup

1. Create or convert the source repository to **Private** in GitHub. Keep the deployment provider connected only to this repository. Deploy the folder contents (the files in this folder) as the site root.
2. In Firebase Console → Authentication → Sign-in method, enable **Google**. Keep Anonymous enabled for normal trip users.
3. Set up Firebase CLI locally and select the existing project `bike-ride-safety`:
   - `npm install -g firebase-tools`
   - `firebase login`
   - `firebase use bike-ride-safety` (or `firebase use --add` and select the existing project)
4. Set the owner Google email in `functions/.env.bike-ride-safety` (create this file locally; do not commit it):
   `TRIPORA_ADMIN_EMAIL=your-google-email@example.com`
5. From this folder run:
   - `cd functions && npm install && cd ..`
   - `firebase deploy --only functions`
   - `firebase deploy --only database`
6. The project must have billing enabled (Firebase Blaze) for Cloud Functions deployment. Set budget alerts in Google Cloud Billing before enabling it. Function invocations and network usage may incur charges.
7. Deploy the static files to Cloudflare Pages from the private GitHub repository. Framework preset: None; build command: leave blank; output directory: `/` (or the repository root setting offered by the dashboard). Add no Firebase Admin credentials to Cloudflare build variables.

## Admin access and security

- Open the public Tripora site and tap the gear icon → Continue with Google.
- The backend grants the `triporaAdmin` custom claim only if the signed-in account is Google-authenticated, email-verified, and exactly matches `TRIPORA_ADMIN_EMAIL` configured in the Cloud Functions environment.
- Admin overview, user enable/disable, trip deletion, and backup export verify the custom claim on the server. Do not grant this claim to anyone else.
- If the same browser currently has an anonymous trip account, Google sign-in uses `linkWithPopup` so the UID and existing trip membership are preserved. If Google linking reports that the account is already in use, do not delete any account or ride data; sign into the intended Google account separately and contact the administrator for a safe account migration.
- Admin delete permanently removes the selected `rides/{code}` subtree. Export a backup first. Backups contain sensitive location/chat/profile/expense information: store them privately and delete them when no longer needed.
- The admin overview displays up to 100 trips and 200 auth accounts in the UI; backup export returns the full `rides` tree.
- Existing Realtime Database rules are preserved in `database.rules.json`. Admin actions use Cloud Functions/Admin SDK and do not require opening database rules to the public.

## Map providers

- Dark and Light: CARTO basemaps using OpenStreetMap data.
- Satellite: Esri World Imagery.
- Terrain: OpenTopoMap.

These public tile endpoints have usage policies, availability limits, and attribution requirements. They are suitable for small testing use, not a guaranteed unlimited production tile service. For sustained use, select a provider/plan and use its permitted tile endpoint/API key. Do not scrape or bulk-download tiles.

## Important limitations

- A private source repository does not make the deployed site private. The website is public by design; trip data remains protected by Firebase Authentication and Realtime Database Rules.
- This frontend currently uses Firebase Anonymous Authentication for trip participants. Ride codes are invite codes, not strong identity verification. Anyone who obtains a valid code may be able to join under the current join model. A future upgrade should add member approval or invite tokens before using this with sensitive groups.
- Google Admin sign-in does not make all trip users use Google; anonymous trip use remains supported.
- Cloud Functions require billing-enabled Firebase/Google Cloud. Set budget alerts and review usage.
- Public routing/geocoding services and public map tiles can throttle requests. ETA is not live-traffic ETA.
- SOS is not an emergency service and may not reach members who are offline or whose browser is suspended.
- GPS can pause in mobile browser background/locked-screen states.

## Preserve existing data

This update does not run a data migration or delete existing rides. Deploying the provided database rules file updates rules only; it does not clear database contents. Do not manually delete or reset the Realtime Database. Always export a backup before using the Admin delete action.
