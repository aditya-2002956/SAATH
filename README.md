# SAFE//NET — Women's Safety & Emergency Assistance

> **Plan with context. Check in with confidence. Reach help faster.**
>
> Working project codename. Replace it with the team's approved product name before public release.

SAFE//NET is a mobile-first safety companion designed to help users plan journeys, share trips with trusted contacts, request assistance and find nearby help. The application is being developed as a modular project by a four-person student team. The existing project identity may retain the tagline **“She Stands Unbroken”** if the team confirms it for the final brand.

**Important:** SAFE//NET is an assistance tool, not a guaranteed emergency response service. It is not a replacement for calling emergency services. The app must never claim that a route is guaranteed safe, that a push notification was received when it was only submitted, or that police / ambulance services are officially integrated unless a formal integration exists and has been tested.

---

## 1. Product direction

### Experience principles

- Make the next useful action obvious. The home screen is a user dashboard, not an analytics page.
- Share location only after a clear user action and with selected recipients.
- Show honest states: loading, permission denied, offline, attempted, sent, acknowledged, failed, cancelled and resolved.
- Do not fabricate crowd, lighting, crime or incident data.
- Keep the visual language discreet, calm and credible.
- Build the reliable core before adding experimental features.

### Visual system

| Token | Value | Use |
|---|---|---|
| `background` | `#090A0D` | Main screen canvas |
| `surface` | `#14161C` | Cards and panels |
| `surfaceSecondary` | `#1D2028` | Inputs and nested surfaces |
| `primary` | `#C82D49` | Routine primary actions and selected controls |
| `primaryMuted` | `#761D32` | Muted crimson surfaces |
| `emergency` | `#F04452` | SOS and critical states only |
| `text` | `#E9E9ED` | Main text |
| `textSecondary` | `#A3A6B0` | Supporting text and labels |
| `success` | `#55B88B` | Confirmed safe / success status |
| `warning` | `#E5AA55` | Warning and pending status |
| `border` | `#30313A` | Subtle dividers |

The Expo implementation keeps its shared palette in `src/theme/colors.js`, with spacing, radius and typography tokens alongside it. The Safer Route screen uses dark CARTO/OpenStreetMap tiles and retains visible provider attribution. Route efficiency is based on returned time and distance only, never a safety rating.

Use a consistent spacing scale, clear typography, restrained motion and comfortable touch targets. Red is reserved for high-priority actions and status. Avoid neon gradients, excessive glow, generic glassmorphism, fake counters, decorative charts, random emoji and stock illustrations that do not support a task. The clandestine mood is visual only; permissions, location sharing and recording must remain obvious and consent-based.

---

## 2. Technology stack

| Layer | Choice | Responsibility |
|---|---|---|
| Mobile | React Native + Expo + TypeScript | Android-first app with a shared cross-platform codebase |
| Navigation | Expo Router | File-based routes and protected authenticated route groups |
| Forms | React Hook Form + Zod | Form state, validation and field errors |
| UI | React Native `StyleSheet` + shared design tokens | Reusable, consistent components without a heavy UI kit initially |
| Auth | Firebase Authentication | Email/password account lifecycle |
| Database | Cloud Firestore | Profiles, contacts, incidents, journeys and safety reports |
| Server | Cloud Functions for Firebase, TypeScript | Trusted server-side workflows and validation |
| Storage | Cloud Storage for Firebase | Private, explicitly consented incident media |
| Notifications | `expo-notifications` + Expo Push Service | Push notifications; Android FCM v1 credentials configured through EAS |
| Maps | `react-native-maps` + Google Maps Platform | Map display, routes and places |
| Location | `expo-location` + `expo-task-manager` | Foreground/background location where OS permissions permit |
| Local secure storage | `expo-secure-store` | Small device-local sensitive settings |
| Build | EAS Build | Cloud development and release builds |
| Quality | TypeScript, ESLint, Prettier, Jest / `jest-expo`, React Native Testing Library | Type, lint and test checks |
| Collaboration | Git + GitHub PRs + GitHub Actions | Feature branches, reviews and CI |

### Version policy

Do not hard-code package versions from an old tutorial. Create the project using the current Expo template, use `npx expo install` for Expo-managed native packages, and commit `package-lock.json`. All four members must use the same Node LTS line and lockfile. Do not upgrade the Expo SDK in the middle of a sprint without an agreed migration issue.

### Firebase Auth setup for React Native

Use the Firebase JavaScript SDK for the first version. The current Expo Firebase guide states that Expo SDK requires `firebase@12.0.0` or later. Install compatible packages through Expo:

```bash
npx expo install firebase @react-native-async-storage/async-storage
```

In Firebase Console, create a project, register a Web app to obtain the client configuration, enable **Email/Password** under Authentication sign-in providers, and create the development Firestore database. Member 2 owns the shared Firebase project and approves the final config / profile contract.

**Session persistence matters:** without a React Native persistence adapter, Auth can fall back to in-memory persistence and a user may be signed out after closing the app. Initialise Auth once in a shared module, not in each screen or provider:

```ts
// src/services/firebase/app.ts
import { getApp, getApps, initializeApp } from "firebase/app";
import {
  getReactNativePersistence,
  initializeAuth,
} from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY!,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN!,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID!,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET!,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID!,
};

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = initializeAuth(firebaseApp, {
  persistence: getReactNativePersistence(AsyncStorage),
});
```

Keep this in one module. If your team adds web support, handle web persistence separately using the Expo guidance. Member 2 must decide whether profile creation happens in the sign-up flow or a trusted Auth-triggered Cloud Function; do not create duplicate profile documents from both places.

### Why an Expo development build is required

Expo Go is useful for the first UI prototype. Background location, push notifications and other native integrations may require a development build and native app configuration. Build through EAS cloud services to avoid requiring Android Studio on every developer machine. Real-world permissions and location behaviour must still be tested on physical Android phones.

---

## 3. Feature roadmap

### Stage 0 — Foundation

- Shared GitHub repository and branch rules.
- Expo TypeScript app shell and Expo Router.
- Shared theme tokens and reusable controls.
- Firebase development project and environment template.
- Shared TypeScript models and `docs/contracts.md`.
- Type-check / lint / test baseline.

**Exit criteria:** all four developers can clone, install and run the same app; a first test PR has been reviewed and merged.

### Stage 1 — MVP identity and dashboard

- Email/password registration and login.
- Password reset and logout.
- Session restore and protected routes.
- User profile creation / read.
- Emergency contact create, edit and delete.
- Home dashboard with real profile and contact state.

**Exit criteria:** authentication is real Firebase Authentication, not a local mock; dashboard shows real user data and meaningful empty/error/loading states.

### Stage 2 — Core SOS

- Manual SOS action.
- Location permission and current location capture.
- Incident record and incident status timeline.
- Push notification to selected emergency contacts.
- Contact acknowledgement.
- Cancel / resolve flow.
- Direct tap-to-call option for emergency services (India: 112).

**Exit criteria:** end-to-end test on physical devices. Distinguish “request created”, “notification submitted”, “provider accepted”, “acknowledged” and “resolved”. Do not treat them as interchangeable.

### Stage 3 — Journey Monitor

- Start a journey with destination and expected arrival.
- Share a journey with selected contacts.
- Active journey state and check-in.
- Arrival confirmation.
- Missed check-in and escalation workflow.
- Stop sharing when journey ends.

### Stage 4 — SafeRoute

- Map display and route alternatives.
- Route comparison using available, disclosed inputs.
- Nearby police stations, hospitals and other help locations.
- Community safety reports: poor lighting, isolated road, harassment concern, road hazard, transport gap and other.
- Report timestamps, moderation status, expiry and freshness labels.

**Important:** map providers do not necessarily provide reliable, real-time lighting, crowd or crime data. If an input is unknown, show it as unknown. Do not turn a few user reports into a definitive safety score. Explain the factors used in a route comparison.

### Stage 5 — Progressive features

- Escalation to backup contacts when an alert is not acknowledged.
- Discreet activation options.
- Foreground shake-to-trigger prototype; measure false triggers before any background implementation.
- Custom voice distress phrase, only after permission, language, background and false-trigger behaviour are tested.
- User-triggered fake incoming call as an exit-assistance tool; it must not pretend to contact real people.
- Safety timer / check-in countdown that escalates only according to the user's configured contacts and response rules.
- Opt-in audio / image evidence capture.
- Private evidence storage with access control and retention.
- Optional AI audio distress-pattern research only as a later experiment; never present it as a reliable danger detector or silently record users.
- Verified volunteer network, only after identity checks, abuse prevention and clear privacy rules exist.

### Stage 6 — Scale and release

- Responsive moderation / admin dashboard.
- Role-based moderation using server-verified roles.
- Retention and deletion workflows.
- Monitoring, error reporting and privacy-conscious analytics.
- Store assets, privacy notice, support and release checklist.

---

## 4. Four-person responsibility map

### Member 1 — Login, registration and user dashboard

**Owns**
- Sign-up, sign-in, forgot password and sign-out screens.
- Auth state provider and session restoration.
- Expo Router protected route behaviour.
- Profile onboarding and profile summary.
- Home dashboard UI and navigation entry points.
- Auth and dashboard component / flow tests.

**Coordinates with**
- Member 2 for AuthService, profile schema, Firebase initialization and security rules.
- Member 3 for SOS and Journey hooks / route names.
- Member 4 for SafeRoute and nearby-help routes / interfaces.

**Does not own**
- Server-side emergency dispatch.
- Background location service.
- Google Routes API calls.
- Firestore security policy or admin permissions.

**Folder ownership:** `src/features/auth/`, `src/features/dashboard/`, and provider files assigned in the integration plan.

### Member 2 — Backend, Firebase and shared contracts

**Owns**
- Firebase project configuration and environment guide.
- Firestore collections and canonical TypeScript types.
- Firestore and Storage Security Rules.
- Cloud Functions in TypeScript.
- Profile / trusted-contact backend rules.
- SOS notification dispatch and server-side escalation workflow.
- Firebase Emulator setup, rules tests and server tests.
- `docs/contracts.md` and backend setup notes.

**Must publish before parallel coding**
- User profile fields and profile creation ownership.
- Contact schema and verification state.
- SOS incident schema and valid status transitions.
- Journey schema and sharing rules.
- Service function names, arguments, results and errors.

**Folder ownership:** `functions/`, `src/services/firebase/`, `src/shared/types/`, Firestore / Storage rules and `docs/contracts.md`.

### Member 3 — SOS, device location and Journey Monitor

**Owns**
- SOS screen and interaction flow.
- Location permission explanations and requests.
- Current GPS capture and accuracy status.
- Foreground / background location task implementation.
- Incident timeline UI.
- Start / check-in / end journey flow.
- Missed-arrival workflow and client-side status display.
- Physical Android device testing for permissions and lifecycle cases.

**Coordinates with**
- Member 2 for incident and journey schemas / Functions.
- Member 1 for dashboard SOS and Journey entry points.
- Member 4 for map location and destination interfaces.

**Folder ownership:** `src/features/emergency/`, `src/features/journey/`, `src/services/location/`.

### Member 4 — SafeRoute, maps, safety reports and nearby help

**Owns**
- Map screen and route comparison UI.
- Route / place API integration.
- Nearby police stations, hospitals and other help locations.
- Safety report submission and browsing.
- Report freshness, expiry and moderation status display.
- Route comparison explanations and tests.

**Coordinates with**
- Member 2 for report / place schemas and server-side API proxy.
- Member 3 for journey origin / destination and active location.
- Member 1 for dashboard route entry points.

**Folder ownership:** `src/features/saferoute/`, `src/features/safety-reports/`, `src/services/maps/`.

### Shared integration owner

Choose one member (recommended: Member 2 or the strongest Git user) to maintain `develop`, review cross-feature changes, manage dependency changes, resolve router / package conflicts, and produce shared development builds. The integration owner does not write everyone else's features; feature owners still own their modules and review their own changes.

---

## 5. Repository layout

```text
safenet/
  app/                          # Expo Router route files; integration owner
    _layout.tsx
    index.tsx
    (auth)/
      sign-in.tsx
      sign-up.tsx
      forgot-password.tsx
    (app)/
      _layout.tsx
      index.tsx                 # Dashboard route
      sos.tsx
      journey.tsx
      safe-route.tsx
      contacts.tsx
  src/
    features/
      auth/                     # Member 1
      dashboard/                # Member 1
      emergency/                # Member 3
      journey/                  # Member 3
      saferoute/                # Member 4
      safety-reports/           # Member 4
    services/
      firebase/                 # Member 2
      notifications/            # Member 2; coordinate with Member 3
      location/                 # Member 3
      maps/                     # Member 4
    providers/                  # Auth / query providers
    shared/
      components/               # Shared UI primitives
      theme/                    # Design tokens
      types/                    # Canonical shared models
      utils/
  functions/                    # Firebase Cloud Functions
  docs/
    architecture.md
    contracts.md
    decisions.md
  .github/workflows/ci.yml
  .env.example
  .gitignore
  app.json
  eas.json
  firestore.rules
  firestore.indexes.json
  storage.rules
  package.json
  package-lock.json
  README.md
```

### Ownership boundaries

- Feature owners work only inside their assigned folder unless the issue explicitly says otherwise.
- `app/_layout.tsx`, route groups, `package.json`, `package-lock.json`, `app.json`, `eas.json` and shared types require coordination with the integration owner / Member 2.
- No feature should create a second Firebase app instance or a second navigation container.
- Screens should call service hooks / functions rather than embedding Firestore document paths and raw queries everywhere.
- Use one root provider tree.

---

## 6. Shared contracts — agree before implementation

Member 2 maintains the canonical versions in `src/shared/types/` and documents them in `docs/contracts.md`. The examples below are a baseline for discussion, not a substitute for an agreed contract.

```ts
export type LocationPoint = {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  capturedAt: string; // ISO 8601
};

export type EmergencyContact = {
  id: string;
  ownerUid: string;
  displayName: string;
  phoneE164: string;
  relationship?: string;
  isVerified: boolean;
  createdAt: string;
};

export type IncidentStatus =
  | "created"
  | "dispatching"
  | "sent"
  | "acknowledged"
  | "resolved"
  | "cancelled"
  | "failed";

export type SOSIncident = {
  id: string;
  ownerUid: string;
  triggerType: "manual" | "gesture" | "journey_timeout";
  status: IncidentStatus;
  initialLocation?: LocationPoint;
  startedAt: string;
  resolvedAt?: string;
};

export type JourneyStatus =
  | "planned"
  | "active"
  | "completed"
  | "cancelled"
  | "overdue";

export type Journey = {
  id: string;
  ownerUid: string;
  destinationLabel: string;
  expectedArrivalAt: string;
  status: JourneyStatus;
  sharedWithContactIds: string[];
  startedAt?: string;
  endedAt?: string;
};

export type SafetyReport = {
  id: string;
  reporterUid: string;
  category:
    | "poor_lighting"
    | "isolated"
    | "harassment_concern"
    | "road_hazard"
    | "transport_gap"
    | "other";
  location: LocationPoint;
  note?: string;
  createdAt: string;
  expiresAt?: string;
  reviewStatus: "pending" | "approved" | "rejected";
};
```

### Public service interfaces

```ts
// Auth / profile - Member 2 implements; Member 1 consumes.
signUp(email, password, displayName): Promise<UserProfile>
signIn(email, password): Promise<UserProfile>
signOut(): Promise<void>
sendPasswordReset(email): Promise<void>
subscribeToAuthState(callback): Unsubscribe

// SOS / journeys - Member 3 implements; Member 1 and Member 4 consume.
createSOSIncident(input): Promise<{ incidentId: string; status: IncidentStatus }>
resolveSOSIncident(incidentId): Promise<void>
startJourney(input): Promise<Journey>
endJourney(journeyId): Promise<void>

// SafeRoute / reports - Member 4 implements; Member 1 and Member 3 consume.
getRouteOptions(input): Promise<RouteOption[]>
createSafetyReport(input): Promise<SafetyReport>
getNearbyHelp(input): Promise<NearbyPlace[]>
```

Rules:

1. Use ISO 8601 timestamps in shared TypeScript interfaces.
2. Convert Firestore Timestamp values at the service boundary.
3. Include typed error results or documented thrown errors.
4. Do not import another feature's private implementation file. Import its public hook / service.
5. Do not let the screen decide whether a server-side incident status is valid.

---

## 7. Firebase data layout and security

Suggested collection layout:

```text
users/{uid}
users/{uid}/emergencyContacts/{contactId}
incidents/{incidentId}
incidents/{incidentId}/events/{eventId}
journeys/{journeyId}
safetyReports/{reportId}
devices/{uid}/tokens/{tokenId}
evidence/{uid}/{fileId}
```

| Path | Access design |
|---|---|
| `users/{uid}` | Owner reads / updates their profile. Privileged role fields are server-controlled. |
| `users/{uid}/emergencyContacts/{id}` | Only owner manages their contacts. Phone numbers are never public. |
| `incidents/{id}` | Owner and server-controlled workflow. Validate ownership and state transitions server-side. |
| `incidents/{id}/events/{id}` | Append-only timeline; client cannot rewrite delivery history. |
| `journeys/{id}` | Owner controls journey and active sharing. Location writes only while an active, consented journey exists. |
| `safetyReports/{id}` | Reports begin pending. Only approved/current reports are eligible for general display. |
| `devices/{uid}/tokens/{id}` | Device owner and server dispatch only. |
| `evidence/{uid}/{fileId}` | Private by default. Restrict access, validate uploads and apply retention. |

**Security is not a UI feature.** Use Firebase Authentication with Firestore and Storage Security Rules. A malicious client can bypass UI checks. Cloud Functions using the Admin SDK bypass Firestore Security Rules, so every privileged Function must independently validate authentication, ownership, role and allowed state transition.

### Required privacy controls

- Location sharing is off by default.
- The user chooses recipients and can stop sharing.
- Do not make exact location or phone numbers publicly queryable.
- Use short, documented retention for location points and incident media.
- Server timestamps and report freshness must be explicit.
- Moderator roles must be server-verified, not a client-side flag.
- Add rate limits / abuse controls and App Check before public release.
- Obtain explicit permission for background location, notifications and optional recording.

---

## 8. GitHub collaboration — one app, four contributors

### Branch model

| Branch | Purpose |
|---|---|
| `main` | Stable presentation / release branch |
| `develop` | Shared integration branch |
| `feat/auth-dashboard` | Member 1 |
| `feat/firebase-contracts` | Member 2 |
| `feat/sos-journey` | Member 3 |
| `feat/saferoute-reports` | Member 4 |

### One-time setup by integration owner

1. Create an empty GitHub repository named `safenet` (or the final approved app name).
2. Invite all four members as collaborators.
3. Create the Expo starter app and commit the baseline from the integration owner's machine:

```bash
npx create-expo-app@latest safenet
cd safenet
# Add the shared project folders and the README / docs agreed by the team.
git init
git add .
git commit -m "chore: create Expo TypeScript app baseline"
git branch -M main
git remote add origin https://github.com/ORG_OR_USER/safenet.git
git push -u origin main
git switch -c develop
git push -u origin develop
```

If the GitHub repository was created with a README or licence, clone that repository first and copy the Expo scaffold into it, or create the GitHub repository empty to avoid an unrelated initial-history merge.

Every teammate then clones the same repository and works from `develop`:

```bash
git clone https://github.com/ORG_OR_USER/safenet.git
cd safenet
git switch develop
git pull origin develop
npm ci
npx expo start
```

Open this same folder in VS Code. Do not create separate repositories for each member's module.

Configure branch protection / rulesets for `main` and `develop` where available:

- Require pull requests.
- Require at least one approving review.
- Require checks to pass before merging.
- Block force pushes and branch deletion.

### Daily workflow for every member

```bash
# Start from the latest shared integration code
git switch develop
git pull origin develop

# Create a branch for one task
git switch -c feat/short-task-name

# Make changes only in your assigned folders
git status
git add src/features/your-feature
git commit -m "feat(auth): build sign-in screen"
git push -u origin feat/short-task-name
```

Then open a Pull Request:

- **Base:** `develop`
- **Compare:** your `feat/...` branch
- Include purpose, screenshots, test instructions, changed contracts and known limitations.
- Request review from the relevant module owner.
- Fix review comments and wait for CI checks.
- Merge only after approval.

After another PR is merged, update your branch:

```bash
git switch develop
git pull origin develop
git switch feat/your-branch
git merge develop
```

### Team rules

- One task = one feature branch = one PR.
- Never push directly to `main` or `develop`.
- Never commit `.env`, service-account JSON, private API keys, signing files or real user data.
- Do not force-push shared branches.
- Coordinate dependency changes; the integration owner installs packages and commits the lockfile.
- Keep PRs focused and reviewable.
- Before merging, run the app, type-check, lint and relevant tests.

### Suggested commit names

```text
feat(auth): add email sign-in
feat(dashboard): add trusted contacts preview
feat(sos): create incident flow
feat(journey): add arrival check-in
feat(map): compare route options
fix(auth): handle expired session
chore(ci): add pull request checks
```

---

## 9. How modules become one app

The team does not combine separate APKs or copy four apps into one. Everyone contributes code to the same Git repository. The root Expo app imports each module through the agreed route files and service interfaces.

1. Member 2 publishes the shared models and function contracts.
2. Integration owner creates the Expo shell, root providers and route groups.
3. Each member builds their feature in the assigned folder and exports a screen / hook / service.
4. Feature owner opens a PR to `develop`.
5. Reviewer checks the shared contract and tests the feature.
6. Integration owner wires the exported screen into Expo Router.
7. Team tests the merged `develop` branch on a physical Android phone.
8. Stable milestones are merged from `develop` to `main` through a release PR.

Example thin route wrapper:

```tsx
// app/(app)/index.tsx
import { DashboardScreen } from "@/features/dashboard/screens/DashboardScreen";

export default function HomeRoute() {
  return <DashboardScreen />;
}
```

A feature should not create its own navigation container or Firebase app instance. Configure a single root provider tree and a single Firebase initialization module.

---

## 10. Environment variables and secrets

Commit `.env.example` with placeholder names only. Each member creates a local `.env` file. Add `.env` and credentials to `.gitignore`.

```dotenv
EXPO_PUBLIC_FIREBASE_API_KEY=replace_me
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=replace_me
EXPO_PUBLIC_FIREBASE_PROJECT_ID=replace_me
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=replace_me
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=replace_me
EXPO_PUBLIC_FIREBASE_APP_ID=replace_me
```

`EXPO_PUBLIC_` variables are included in the client bundle and must be treated as public. Firebase client config is not the security boundary; rules and server validation are. Never place a service-account key, private signing key, SMS provider secret or server-side Google Routes / Places key in a mobile app environment variable.

For Maps:

- Restrict Android SDK keys by package name and signing certificate.
- Keep Routes / Places web-service keys server-side where possible.
- Enable only the APIs required by the feature.
- Set quotas and billing alerts before broad testing.

Create separate development and production Firebase projects before any public release.

---

## 11. Local setup and run commands

### Prerequisites

- Node.js LTS
- npm
- Git
- VS Code or another code editor
- Expo Go for early UI prototyping
- Android phone for physical-device tests
- GitHub access and approved Firebase development config

### Clone and run

```bash
git clone https://github.com/ORG_OR_USER/safenet.git
cd safenet
npm ci
# Copy .env.example to .env and fill in approved Firebase client values.
npx expo start
```

Use Expo Go only while the modules you need are supported there. For background location, push notifications and native integrations, use a development build.

### Create an Android development build

```bash
npm install --global eas-cli
eas login
eas build:configure
npx expo install expo-dev-client
eas build --platform android --profile development
```

Install the generated build on your test phone, then:

```bash
npx expo start
```

Use EAS cloud builds to reduce local machine requirements. Native configuration changes or new native dependencies can require a fresh build.

### Firebase emulator (recommended for backend work)

```bash
npm install --global firebase-tools
firebase login
firebase emulators:start
```

Configure local app code to use emulators only in development. Seed test users and fake locations. Never trigger test alerts to real contacts without their permission.

### Suggested package scripts

Add the scripts that match the generated project and the packages actually installed. Do not assume every command exists before configuring it.

```json
{
  "scripts": {
    "start": "expo start",
    "android": "expo start --android",
    "typecheck": "tsc --noEmit",
    "lint": "eslint .",
    "format:check": "prettier --check .",
    "test": "jest"
  }
}
```

---

## 12. Quality gates and test checklist

| Area | Minimum checks |
|---|---|
| Auth | Valid signup/login, wrong password, reset, logout, session restore and protected route. |
| Dashboard | Real profile, no contacts, active journey, active SOS, offline, loading and API error states. |
| SOS | Permission denied, inaccurate GPS fix, cancel window, duplicate activation, push failure, acknowledgement and resolve. |
| Journey | Start, share, check-in, end, missed arrival, lost network and app lifecycle limitations. |
| SafeRoute | No route, stale reports, unknown lighting data, map API failure and clear comparison explanation. |
| Security | User A cannot read User B profile, phone numbers, contacts, incidents, journeys, location or evidence. |
| Integration | Clean clone, `npm ci`, typecheck, lint, tests and Android app boot. |

### Demo checklist

- Use a dedicated development Firebase project and test accounts.
- Test at least two physical Android devices.
- Use clearly labelled demo mode for simulated flows.
- Do not make simulated messages look like actual emergency dispatch.
- Demonstrate one complete happy path and one failure path.
- Keep a short screen recording as backup if campus Wi-Fi or notification delivery fails.
- Explain limitations honestly: GPS accuracy, OS background restrictions, third-party API costs and absence of official responder integration.

---

## 13. AI coding-agent rules

AI tools should receive one task at a time. Do not ask an agent to build the entire application in one prompt. Paste the following project rules into the repository's AI instructions (for example, Cursor rules or an agent instruction file):

```text
You are contributing to SAFE//NET, an Expo React Native application written in TypeScript.
Read README.md and docs/contracts.md before editing.
Follow the existing module ownership and shared interfaces.
Do not change navigation root, package versions, app config, Firebase initialization,
Firestore rules or shared types unless the task explicitly assigns those files.
Use the shared theme tokens and reusable components.
Avoid generic AI-looking gradients, excessive glassmorphism, fake statistics,
random decorative charts, emoji-driven UI and unnecessary visual clutter.
Implement real loading, empty, error, permission-denied and offline states.
Never hard-code credentials, personal data, phone numbers or real user locations.
Never claim a notification was received when it was only submitted.
Never claim background tracking continues after force-stop.
Do not expose precise location to an unauthorized user.
Add or update tests. Run typecheck, lint and relevant tests.
Summarize changed files, commands run, assumptions and manual device checks.
Do not push, merge or deploy without human approval.
```

### Task prompt for Member 1

> Implement Firebase email/password authentication and the signed-in home dashboard in `src/features/auth` and `src/features/dashboard`. Follow `docs/contracts.md`. Add field validation, loading/error states, route protection, profile read/create according to the agreed ownership decision, and tests. Do not implement SOS dispatch, background location or Firestore security rules.

### Task prompt for Member 2

> Create Firestore models/rules and TypeScript Cloud Functions for profiles, trusted contacts, incident creation, notification dispatch and escalation. Publish interfaces in `docs/contracts.md`. Validate auth and ownership server-side. Add Emulator tests. Do not put server secrets in the mobile app.

### Task prompt for Member 3

> Implement SOS and Journey Monitor using `expo-location`, `expo-task-manager` and the agreed Member 2 contracts. Handle permission denial, poor accuracy, network loss, cancellation and app lifecycle constraints. Test on physical Android devices.

### Task prompt for Member 4

> Implement SafeRoute, nearby help and safety reports using the shared map and report contracts. Display only provider data and current approved reports; show unknown when information is missing. Explain every route comparison input and add tests.

**AI-generated code is a draft, not proof of correctness.** A human team member must review code, privacy rules, security rules and emergency workflows before merging.

---

## 14. Risk register and non-negotiable constraints

| Risk | Required handling |
|---|---|
| Background location stops | Explain OS limits; show active tracking state; test on target phones. App force-stop may stop tracking. |
| Push is best-effort | Store attempted / provider response / acknowledged states separately. |
| SMS and emergency calling | MVP offers tap-to-call 112. Automated SMS needs a compatible implementation, provider, cost and policy review. |
| Incomplete safety data | Show unknown; use timestamped and moderated reports; do not claim guaranteed safe routes. |
| False reports / abuse | Rate-limit, moderate, expire and audit reports; avoid publishing identifying allegations. |
| Evidence privacy | Explicit consent, private storage, controlled access, retention and deletion workflow. |
| API expenses | Restricted keys, quotas, billing alerts and server-side web-service requests. |
| Overreliance | Show emergency-services access; make limitations clear. |

---

## 15. Official documentation

Use official documentation as the implementation source of truth. Confirm current version-specific setup at the time you create the project.

- [Expo TypeScript guide](https://docs.expo.dev/guides/typescript/)
- [Expo Router authentication and protected routes](https://docs.expo.dev/router/advanced/authentication/)
- [Expo development builds](https://docs.expo.dev/develop/development-builds/introduction/)
- [Expo Location](https://docs.expo.dev/versions/latest/sdk/location/)
- [Expo Notifications overview](https://docs.expo.dev/push-notifications/overview/)
- [Expo push notification setup](https://docs.expo.dev/push-notifications/push-notifications-setup/)
- [Expo + Firebase guide](https://docs.expo.dev/guides/using-firebase/)
- [Firebase Authentication](https://firebase.google.com/docs/auth/web/start)
- [Firestore Security Rules](https://firebase.google.com/docs/firestore/security/get-started)
- [Cloud Functions for Firebase](https://firebase.google.com/docs/functions)
- [GitHub pull requests](https://docs.github.com/en/pull-requests/reference/pull-requests)
- [GitHub branches and protected branches](https://docs.github.com/en/pull-requests/reference/branches)
- [Google Routes API usage and billing](https://developers.google.com/maps/documentation/routes/usage-and-billing)

---

## 16. Project definition of done

The first college demonstration is ready when:

- A fresh clone installs from the committed lockfile.
- The app launches on a physical Android device.
- A user can register, sign in, restore a session and sign out.
- The dashboard reads real profile data and has working navigation.
- A manual SOS creates an incident and follows a tested notification path to a consenting test contact.
- A journey can be started, shared, checked in and ended.
- A route can be displayed with transparent, evidence-based comparison information.
- Access rules prevent one user from reading another user's private data.
- Every feature has loading, error, permission and offline states.
- The team can explain system boundaries, data flow, limitations and future stages.

**Build the reliable foundation first. Add the advanced features only when the underlying workflow is secure, testable and honest about its limits.**
