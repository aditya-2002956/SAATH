# SAATH - SOS and emergency alerts (Member 2)

## 1. Get the team repo (from your computer)
    git clone <REPO-URL>
    cd <repo-folder>
    git checkout -b feature/sos-alerts

If the repo has no package.json yet, ask Member 1 who creates the Expo app. Only ONE person
should do it (`npx create-expo-app@latest`), push it, and then everyone pulls.

## 2. Copy files
Unzip, then copy `src/`, `supabase/`, `docs/` and `.env.example` into the folder with package.json.
`.env.example` is a hidden file on Mac/Linux.
If `src/lib/supabase.js` or `src/theme/colors.js` already exist, do NOT overwrite them; merge instead.

## 3. Install
    npx expo install @supabase/supabase-js @react-native-async-storage/async-storage react-native-url-polyfill expo-location expo-sms react-native-safe-area-context

## 4. Supabase
1. One shared Supabase project for the whole team.
2. SQL Editor: run `001_emergency_contacts.sql`, then `002_sos.sql`.
3. Copy `.env.example` to `.env`; add the Project URL and publishable key.
4. Add a line `.env` to `.gitignore`.
5. Start with `npx expo start -c` and open in Expo Go.

## 5. Connect the screen
### Expo Router (there is an app/ or src/app/ folder)
Create `sos.js` in that folder. For `src/app/sos.js`:

    import { router } from 'expo-router';
    import { SOSScreen } from '../features/sos';

    export default function SOS() {
      return <SOSScreen onBack={() => router.back()} />;
    }

For a root `app/sos.js` the import is `'../src/features/sos'`. Hide the default header for this route.

### React Navigation (App.js with a Stack navigator)
    import { SOSScreen } from './src/features/sos';

    <Stack.Screen name="SOS" options={{ headerShown: false }}>
      {({ navigation }) => <SOSScreen onBack={() => navigation.goBack()} />}
    </Stack.Screen>

### Just testing, no navigation yet (blank App.js)
    import { SafeAreaProvider } from 'react-native-safe-area-context';
    import { SOSScreen } from './src/features/sos';

    export default function App() {
      return <SafeAreaProvider><SOSScreen onBack={() => {}} /></SafeAreaProvider>;
    }

Once a contacts screen exists, also pass `onOpenContacts={() => ...navigate to it}`.

## 6. What connects to what
| Who | What to do |
|---|---|
| Member 1 (Home) | `<SOSButton onPress={...open the SOS screen} />` |
| Member 1 (Login) | Use `src/lib/supabase.js`. SOS reads the logged-in session automatically. Check for an active SOS before login, see "Login and logout" below |
| Member 1 (Logout) | Call `clearSOSOnLogout()` before signing out, see "Login and logout" below |
| Contacts screen owner (agree who) | Contacts are stored on this phone only (`readContacts()`, `saveContacts()`). The table `emergency_contacts` is not used by the app yet |
| Member 3 (Maps) | Read `sos_alerts` and `sos_locations` (latitude, longitude, recorded_at) |

### Login and logout: to be done by the authentication teammate (Member 1)
Login and logout are not built yet, and the SOS module does not do them. The authentication
teammate owns this integration. This is what the SOS module needs from it.

**Before login: check for an active SOS.** Before any call that can sign someone in, look at
`status` from `useSOS()`. There is no separate function for this.

| `status` | What to do |
|---|---|
| `ready` | No SOS is running on this phone that the app can show. Login can go ahead |
| `loading` | Wait: a saved SOS may still be loading |
| `sending`, `active` | Do not log in yet. Show the SOS. Only the user may stop it, on the SOS screen |
| `ending` | Wait until the end is saved |

**An SOS started while signed out has no owner.**
- It is never given to the user who logs in later, and never uploaded under any account.
- Someone can start an SOS while a login request is already running, so the check above is not
  enough. If login happens anyway, the SOS MUST stay visible on Home and the SOS screen, and its
  countdown and location tracking go on. The SOS module does this. Do not hide or reset it.
- The screens say that it is only on this phone (`ownerless` from `useSOS()`).
- While it is active no second SOS can be started, so nothing is online until the user has
  stopped it and started a new one.
- Only an SOS of a DIFFERENT account is hidden. It stays saved for its owner.

**Before logout: call `clearSOSOnLogout()`** and go on only if it returns `ok: true`. Otherwise
show its `message`. It never stops an SOS and never deletes a saved one.

| `reason` | Meaning | What to do |
|---|---|---|
| `active-sos` | An SOS is running | Open the SOS screen. The user must stop it there. Never stop it for them |
| `not-saved` | Stopped, but the phone could not store that yet | Keep the app open and try again |
| `storage` | The phone's storage can't be read | Stay signed in and try again |
| `waiting-upload` | Stopped and stored, but not online yet | Try again with a connection. If the user accepts the limitations below, `clearSOSOnLogout({ allowWaitingUploads: true })` allows it |

**Logout limitations**
- After logging out with a waiting upload, the end is sent only when the SAME user logs in on this
  phone again. Until then the online alert can stay active. If they never do, it is never sent.
- If only location points are still waiting, logout is allowed without a warning. They are kept
  for their owner in the same way.
- Offline, Supabase's default `signOut()` returns an error and the user stays signed in. With
  `signOut({ scope: 'local' })` the user is signed out on this phone, but it can still return an
  error. Check whether there is still a session instead of relying on the error.
- Contacts are stored only on this phone. They are not in Supabase and not separated by user:
  the next user of this phone sees the same contacts, and an SOS would message them. If they
  are deleted, they are gone. How to handle this is for the authentication and contacts
  teammates to agree. The SOS module does not decide it.

**SOS storage: leave it alone.** Keys that start with `saath.` hold alerts, owners and location
points that may still have to be uploaded. The SOS module looks after them itself.

Data flow: SOS button > confirm > contacts (stored on this phone) + GPS > SMS app >
alert saved to `sos_alerts` > location updates saved to `sos_locations`.

## 7. Test on a real phone
Add a teammate's number on the Contacts tab. Tell them it is a test. Never test by calling 112.
- [ ] SOS > Cancel does nothing
- [ ] SOS > Yes opens SMS with the right number and map link
- [ ] Location permission denied: SMS still opens and asks the contact to call
- [ ] Airplane mode: the saved contacts are still there
- [ ] "I'm safe" opens the safe message
- [ ] Close and reopen the app during an alert, open SOS: still active
- [ ] Signed out: the SOS says it is only on this phone
- [ ] Logged in: rows appear in sos_alerts and sos_locations

## 8. Limitations (say these in your presentation)
- SMS is not sent silently. The user presses Send. Automatic sending needs a server-side SMS provider.
- Android does not say whether the SMS was sent, so the screen asks the user to check.
- The SMS carries a one-time map link. Later positions are saved to Supabase, but contacts
  cannot view them until a viewer is built.
- Location updates run only while the app is open in the foreground.
- If the phone is offline when an alert ends, the database gets the final status later, once the
  same user is signed in and online in SAATH again. An SOS started while signed out never gets there.

## 9. Push to GitHub (from the project root)
    git status        # .env must NOT appear in this list
    git add src/features/sos src/lib/supabase.js src/theme/colors.js supabase/migrations docs/SOS_GUIDE.md .env.example .gitignore package.json package-lock.json
    git add <the navigation file you edited, e.g. src/app/sos.js>
    git commit -m "Add SOS and emergency alerts module"
    git push -u origin feature/sos-alerts
Then on GitHub click "Compare & pull request" so Member 1 can review and merge.
If push is refused (403), ask the repo owner to add you under Settings > Collaborators.
