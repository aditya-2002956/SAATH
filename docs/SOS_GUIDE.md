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
| Member 1 (Login) | Use `src/lib/supabase.js`. SOS reads the logged-in session automatically |
| Member 1 (Logout) | Call `stopTracking()`, `clearContactsCache()` and `AsyncStorage.removeItem('saath.activeAlert')` |
| Contacts screen owner (agree who) | Read/write table `emergency_contacts`; call `loadContacts()` after changes |
| Member 3 (Maps) | Read `sos_alerts` and `sos_locations` (latitude, longitude, recorded_at) |

Data flow: SOS button > confirm > contacts (Supabase, else phone copy) + GPS > SMS app >
alert saved to `sos_alerts` > location updates saved to `sos_locations`.

## 7. Test on a real phone
Before login exists: add a teammate's number to DEV_TEST_CONTACTS in contactsService.js
(remove it before committing). Tell them it is a test. Never test by calling 112.
- [ ] SOS > Cancel does nothing
- [ ] SOS > Yes opens SMS with the right number and map link
- [ ] Location permission denied: SMS still opens and asks the contact to call
- [ ] Airplane mode: contacts come from the saved copy (after one logged-in load)
- [ ] "I'm safe" opens the safe message
- [ ] Close and reopen the app during an alert, open SOS: still active
- [ ] Logged in: rows appear in sos_alerts and sos_locations

## 8. Limitations (say these in your presentation)
- SMS is not sent silently. The user presses Send. Automatic sending needs a server-side SMS provider.
- Android does not say whether the SMS was sent, so the screen asks the user to check.
- The SMS carries a one-time map link. Later positions are saved to Supabase, but contacts
  cannot view them until a viewer is built.
- Location updates run only while the app is open in the foreground.
- If the phone is offline when an alert ends, the database may not get the final status.

## 9. Push to GitHub (from the project root)
    git status        # .env must NOT appear in this list
    git add src/features/sos src/lib/supabase.js src/theme/colors.js supabase/migrations docs/SOS_GUIDE.md .env.example .gitignore package.json package-lock.json
    git add <the navigation file you edited, e.g. src/app/sos.js>
    git commit -m "Add SOS and emergency alerts module"
    git push -u origin feature/sos-alerts
Then on GitHub click "Compare & pull request" so Member 1 can review and merge.
If push is refused (403), ask the repo owner to add you under Settings > Collaborators.
