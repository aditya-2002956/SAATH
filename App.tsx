import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  AccessibilityInfo,
  Alert,
  type HostInstance,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SOSScreen, saveContacts, readContacts, mergeContacts, useSOS } from './src/features/sos';
/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

// Discreet dark palette: near-black backgrounds so the screen is quiet
// and low-glare, soft teal accents for trust, and a muted clay for SOS
// so it is easy to find without looking alarming.
const colors = {
  background: '#0D0E0F', // near-black app background
  surface: '#17191B', // cards
  surfaceRaised: '#202326', // menus, inputs
  primary: '#8CC5BC', // soft teal for links, active tabs, accents
  primaryStrong: '#2F5D62', // deep teal fill for main buttons
  primarySoft: '#1D3331', // dark teal tint for pills
  onPrimary: '#EEF5F3', // text on deep teal buttons
  sage: '#8FB3A7',
  clay: '#A4604C', // SOS button
  clayDeep: '#8A4F3E', // SOS pressed
  claySoft: '#33231E', // SOS ring / warning tint
  clayText: '#E0A592', // readable clay text (delete, errors)
  text: '#E8E6E3', // main text
  textMuted: '#9AA1A6', // secondary text
  border: '#2A2D30',
  success: '#7FB08E',
  amber: '#D1AE6A',
};

/* ------------------------------------------------------------------ */
/* Sample data (placeholder until contacts are wired up)               */
/* ------------------------------------------------------------------ */

type TrustedContact = {
  id: string;
  name: string;
  relation: string;
  phone: string;
  tint: string; //Colour assigned to view
};

const SAMPLE_CONTACTS: TrustedContact[] = [
  { id: '1', name: 'Priya Sharma', relation: 'Sister', phone: '+91 98765 43210', tint: '#1D3331' },
  { id: '2', name: 'Meera Iyer', relation: 'Best friend', phone: '+91 91234 56780', tint: '#2A2536' },
  { id: '3', name: 'Rohan Verma', relation: 'Flatmate', phone: '+91 99887 76655', tint: '#332C1F' },
];

// Dark, muted avatar colours. New contacts take turns through this list.
const AVATAR_TINTS = ['#1D3331', '#2A2536', '#332C1F', '#1E2934'];

// Keep only the digits, and drop a leading "91" country code if present.
// "+91 98765-43210" -> "9876543210",  "98765 43210" -> "9876543210"
const normalizePhone = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
};

// A valid number is a 10-digit mobile number (with or without +91).
const isValidPhone = (phone: string) => normalizePhone(phone).length === 10;

//To get Initials for Display Picture - round
const getInitials = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

// The four sections of the app. Only one is shown at a time.
type Tab = 'home' | 'contacts' | 'history' | 'settings';

const TABS: { key: Tab; label: string }[] = [
  { key: 'home', label: 'Home' },
  { key: 'contacts', label: 'Contacts' },
  { key: 'history', label: 'History' },
  { key: 'settings', label: 'Settings' },
];

/* ------------------------------------------------------------------ */
/* App: holds shared state and switches between screens                */
/* ------------------------------------------------------------------ */

// SafeAreaProvider measures the phone's system bars (status bar at the top,
// navigation bar / gesture line at the bottom) and shares those sizes with
// every component below it through useSafeAreaInsets().
export default function App() {
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
  const { width } = useWindowDimensions();
  // Real sizes of the system bars on THIS phone, e.g. { top: 32, bottom: 48 }.
  const insets = useSafeAreaInsets();
  const horizontalPadding = width < 360 ? 16 : 20;

  // Which tab is showing. Starts on Home.
  const [activeTab, setActiveTab] = useState<Tab>('home');
  const [showSOS, setShowSOS] = useState(false);
  // The contacts list lives HERE (not inside the Contacts screen) so it
  // survives switching tabs, and so Home can show how many contacts exist.
  // Lives only in memory for now, so it resets when the app reloads.
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [contactsLoaded, setContactsLoaded] = useState(false);
  // The one SOS of the whole app. Using it here loads a saved SOS as soon as
  // the app starts, whichever tab is showing. SOSScreen reads the same one.
  const sos = useSOS();
  const { refreshContacts } = sos;
  useEffect(() => {
    // If storage can't be read, contacts stay "not loaded" (so nothing is
    // saved over them) and reading is tried again: 5s, 10s, 20s ... up to 60s.
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 5000;
    const load = async () => {
      const result = await readContacts();
      if (cancelled) return;
      if (!result.ok) {
        console.error(`Saved contacts could not be read; trying again in ${delay / 1000}s`);
        timer = setTimeout(load, delay);
        delay = Math.min(delay * 2, 60000);
        return;
      }
      // Keep any contacts added while storage could not be read.
      setContacts((added) => mergeContacts(result.contacts, added));
      setContactsLoaded(true);
      // Count only: never log contact names or phone numbers.
      console.log(`Contacts loaded successfully: ${result.contacts.length} contact(s)`);
    };
    load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!contactsLoaded) return; // Don't save until contacts are loaded
    saveContacts(contacts)
      .then(refreshContacts) // an SOS that is running without contacts gets them
      .catch((error) => {
        console.error('Could not save contacts:', error);
      });
  }, [contacts, contactsLoaded, refreshContacts]);
  return (
    // Push content below the status bar by exactly its height.
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {/* Light status-bar icons on the dark background */}
      <StatusBar style="light" />

      {/* Screen area: everything above the bottom navigation */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        
      {showSOS ? (
        <SOSScreen
          onBack={() => setShowSOS(false)}
          onOpenContacts={() => {
            setShowSOS(false);
            setActiveTab('contacts');
          }}
        />
) : (
  <>
    {activeTab === 'home' && (
      <HomeScreen
        sos={sos}
        contacts={contacts}
        contactsUnreadable={!contactsLoaded && sos.contactsStatus === 'unreadable'}
        padding={horizontalPadding}
        onOpenContacts={() => setActiveTab('contacts')}
        onOpenSOS={() => setShowSOS(true)}
      />
    )}
    {activeTab === 'contacts' && (
      <ContactsScreen
        contacts={contacts}
        setContacts={setContacts}
        padding={horizontalPadding}
      />
    )}
    {activeTab === 'history' && <HistoryScreen padding={horizontalPadding} />}
    {activeTab === 'settings' && <SettingsScreen padding={horizontalPadding} />}
  </>
)}

      </KeyboardAvoidingView>

      {!showSOS && (
  <BottomNav
    activeTab={activeTab}
    onChange={setActiveTab}
    bottomInset={insets.bottom}
  />
)}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Bottom navigation                                                   */
/* ------------------------------------------------------------------ */

function BottomNav({
  activeTab,
  onChange,
  bottomInset,
}: {
  activeTab: Tab;
  onChange: (tab: Tab) => void;
  bottomInset: number;
}) {
  return (
    // Bottom padding = the system navigation bar's real height + a little
    // breathing room, so our tabs always sit fully above it.
    <View style={[styles.navBar, { paddingBottom: bottomInset + 8 }]} accessibilityRole="tablist">
      {TABS.map((tab) => {
        const isActive = tab.key === activeTab;
        return (
          <Pressable
            key={tab.key}
            onPress={() => onChange(tab.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={tab.label}
            style={styles.navItem}
          >
            <View style={[styles.navPill, isActive && styles.navPillActive]}>
              <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>{tab.label}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Home: the SOS button, plus only the essentials                      */
/* ------------------------------------------------------------------ */

// The location line on Home. The status itself comes from useSOS, so Home and
// the SOS screen always agree. It never says that anyone received it.
const LOCATION_STATUS = {
  inactive: { text: 'Location not active', note: 'Only used in an SOS', dot: colors.textMuted },
  available: { text: 'Location available', note: 'For your SOS', dot: colors.success },
  locating: { text: 'Getting permission or location…', note: '', dot: colors.amber },
  lastKnown: { text: 'Last known location only', note: 'For your SOS', dot: colors.amber },
  unavailable: { text: 'Location unavailable', note: 'SOS still active', dot: colors.clayText },
};

function HomeScreen({
  sos,
  contacts,
  contactsUnreadable,
  padding,
  onOpenContacts,
  onOpenSOS,
}: {
  sos: ReturnType<typeof useSOS>;
  contacts: TrustedContact[];
  contactsUnreadable: boolean;
  padding: number;
  onOpenContacts: () => void;
  onOpenSOS: () => void;
}) {
  const { width } = useWindowDimensions();
  // The SOS button is the hero of the screen: ~55% of the width, clamped
  // so it fits small phones and doesn't get huge on large ones.
  const sosSize = Math.min(Math.max(width * 0.55, 180), 240);
  const hasContacts = contacts.length > 0;

  const { status: sosStatus, pendingConfirm, sendSOS, confirmSOS, declineSOS, resend } = sos;
  const sosHasContacts = sos.alert?.contacts.length > 0;
  const locationStatus = LOCATION_STATUS[sos.locationStatus];
  const noContactsText = contactsUnreadable ? "Contacts can't be read right now" : 'No trusted contacts yet';

  // Long-press starts the SOS straight away (saved, located, tracked). The
  // SMS app opens after the 7-second "Need help?" check below: on YES, or
  // automatically when time runs out. NO cancels the SOS.
  const handleSosLongPress = async () => {
    if (pendingConfirm) return; // the check is already showing
    if (sosStatus === 'active') {
      onOpenSOS(); // already active: show its status, never start a second one
      return;
    }
    // An SOS from before a restart may have been found instead: show that one.
    if ((await sendSOS({ askFirst: true })) === 'existing') onOpenSOS();
  };

  // Seconds left, for display only. The real 7-second timer lives in useSOS,
  // so it still runs if this screen goes away. This ticker is cleaned up.
  const [secondsLeft, setSecondsLeft] = useState(0);
  useEffect(() => {
    if (!pendingConfirm) return;
    const tick = () =>
      setSecondsLeft(Math.max(0, Math.ceil((pendingConfirm.deadline - Date.now()) / 1000)));
    tick();
    const ticker = setInterval(tick, 250);
    return () => clearInterval(ticker);
  }, [pendingConfirm]);

  // Tell screen-reader users the check has started.
  useEffect(() => {
    if (pendingConfirm) {
      AccessibilityInfo.announceForAccessibility(
        'SOS started. Need help? It continues automatically in 7 seconds.',
      );
    }
  }, [pendingConfirm]);

  // When the check ends with the SOS still active (YES or time ran out), show
  // the existing SOS screen, which displays the active alert. After NO the
  // SOS has ended, so nothing is opened.
  const wasConfirming = useRef(false);
  useEffect(() => {
    if (pendingConfirm) {
      wasConfirming.current = true;
      return;
    }
    if (!wasConfirming.current) return;
    wasConfirming.current = false;
    if (sosStatus === 'active') onOpenSOS();
  }, [pendingConfirm, sosStatus, onOpenSOS]);

  return (
    <ScrollView
      contentContainerStyle={[styles.homeContent, { paddingHorizontal: padding }]}
      showsVerticalScrollIndicator={false}
    >
      {/* Header: short and quiet */}
      <View>
        <Text style={styles.greeting}>Hello, you're not alone</Text>
        <Text style={styles.brand}>SAATH</Text>
      </View>

      {/* SOS: centred, nothing competing with it */}
      <View style={styles.sosArea}>
        <Text style={styles.sosLabel}>Press and hold for help</Text>

        <View
          style={[
            styles.sosRingOuter,
            { width: sosSize + 56, height: sosSize + 56, borderRadius: (sosSize + 56) / 2 },
          ]}
        >
          <View
            style={[
              styles.sosRingInner,
              { width: sosSize + 26, height: sosSize + 26, borderRadius: (sosSize + 26) / 2 },
            ]}
          >
            <Pressable
              onLongPress={handleSosLongPress}
              delayLongPress={800} //0.8 seconds
              //For talk back only, if used
              accessibilityRole="button"
              accessibilityLabel="SOS emergency button"
              accessibilityHint="Press and hold to start an SOS alert. You can cancel it within 7 seconds."
              android_ripple={{ color: colors.clayDeep, borderless: true, radius: sosSize / 2 }}
              //press response
              style={({ pressed }) => [
                styles.sosButton,
                {
                  width: sosSize,
                  height: sosSize,
                  borderRadius: sosSize / 2,
                  backgroundColor: pressed ? colors.clayDeep : colors.clay,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <Text style={styles.sosText}>SOS</Text>
              <Text style={styles.sosSubText}>Hold</Text>
            </Pressable>
          </View>
        </View>

        {/* Temporary "Need help?" check, directly below the button (7 seconds) */}
        {pendingConfirm && (
          <View style={styles.sosConfirm}>
            <Text style={styles.sosConfirmTitle}>Need help?</Text>
            <Text
              style={styles.sosConfirmCount}
              accessibilityLabel={`${secondsLeft} seconds left, then it continues automatically`}
            >
              {secondsLeft}s
            </Text>
            <Pressable
              onPress={confirmSOS}
              accessibilityRole="button"
              accessibilityLabel="Yes, I need help"
              accessibilityHint={
                sosHasContacts ? 'Continues the SOS and opens your SMS app' : 'Continues the SOS'
              }
              style={({ pressed }) => [styles.sosConfirmYes, pressed && styles.pressed]}
            >
              <Text style={styles.sosConfirmYesText}>YES</Text>
            </Pressable>
            <Pressable
              onPress={declineSOS}
              accessibilityRole="button"
              accessibilityLabel="No, cancel the SOS"
              accessibilityHint="Stops the SOS without messaging anyone"
              style={({ pressed }) => [styles.sosConfirmNo, pressed && styles.pressed]}
            >
              <Text style={styles.sosConfirmNoText}>NO</Text>
            </Pressable>
          </View>
        )}

        {/* Stopped, but the end is not safely stored on the phone yet. */}
        {sosStatus === 'ending' && sos.ending && (
          <View style={styles.sosActive}>
            <Text style={styles.sosActiveText} accessibilityLiveRegion="polite">
              {sos.ending.failed
                ? 'SOS stopped, but not saved on this phone yet. Keep SAATH open: trying again.'
                : 'Stopping SOS…'}
            </Text>
            {sos.ending.failed && (
              <Pressable
                onPress={sos.retryEnding}
                accessibilityRole="button"
                accessibilityLabel="Try saving again"
                style={({ pressed }) => [styles.sosConfirmNo, pressed && styles.pressed]}
              >
                <Text style={styles.sosConfirmNoText}>TRY AGAIN</Text>
              </Pressable>
            )}
          </View>
        )}

        {/* An SOS is running (e.g. restored after a restart). Not shown during
            the check above, so there is only ever one SOS message here. */}
        {sosStatus === 'active' && !pendingConfirm && (
          <View style={styles.sosActive}>
            <Text style={styles.sosActiveText} accessibilityLiveRegion="polite">
              {sos.notMessaged ? 'SOS active — contacts not messaged yet' : 'SOS active'}
            </Text>
            {sos.ownerless && (
              <Text style={styles.sosActiveText}>
                Only on this phone. It cannot be uploaded without an account.
              </Text>
            )}
            {sos.earlierOpen.length > 0 && (
              <Text style={styles.sosActiveText}>
                An earlier SOS is still open. Tap VIEW SOS to see or stop it.
              </Text>
            )}
            <View style={styles.sosActiveActions}>
              <Pressable
                onPress={onOpenSOS}
                accessibilityRole="button"
                accessibilityLabel="View the active SOS"
                style={({ pressed }) => [styles.sosConfirmNo, pressed && styles.pressed]}
              >
                <Text style={styles.sosConfirmNoText}>VIEW SOS</Text>
              </Pressable>
              {sosHasContacts ? (
                !sos.preparing && (
                  <Pressable
                    onPress={resend}
                    accessibilityRole="button"
                    accessibilityLabel="Open the SOS message in your SMS app"
                    style={({ pressed }) => [styles.sosConfirmYes, pressed && styles.pressed]}
                  >
                    <Text style={styles.sosConfirmYesText}>OPEN SMS</Text>
                  </Pressable>
                )
              ) : (
                <>
                  <Pressable
                    onPress={onOpenContacts}
                    accessibilityRole="button"
                    accessibilityLabel="Add contacts"
                    style={({ pressed }) => [styles.sosConfirmNo, pressed && styles.pressed]}
                  >
                    <Text style={styles.sosConfirmNoText}>ADD CONTACTS</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => Linking.openURL('tel:112')}
                    accessibilityRole="button"
                    accessibilityLabel="Call 112"
                    style={({ pressed }) => [styles.sosConfirmYes, pressed && styles.pressed]}
                  >
                    <Text style={styles.sosConfirmYesText}>CALL 112</Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        )}

        <Text style={styles.sosFootnote}>Discreet mode · no sound or flash</Text>
      </View>

      {/* Essentials: who will be alerted, and location status */}
      <View style={styles.card}>
        <Pressable
          onPress={onOpenContacts}
          accessibilityRole="button"
          accessibilityLabel={
            hasContacts
              ? `${contacts.length} trusted contacts ready. Manage contacts.`
              : `${noContactsText}. Add a contact.`
          }
          style={({ pressed }) => [styles.statusRow, pressed && styles.pressed]}
        >
          <View style={[styles.dot, { backgroundColor: hasContacts ? colors.success : colors.amber }]} />
          <Text style={[styles.bodyStrong, styles.flex]}>
            {hasContacts
              ? `${contacts.length} trusted ${contacts.length === 1 ? 'contact' : 'contacts'} ready`
              : noContactsText}
          </Text>
          <Text style={styles.linkText}>{hasContacts ? 'Manage ›' : 'Add ›'}</Text>
        </Pressable>

        <View style={styles.statusDivider} />

        <View style={styles.statusRow}>
          <View style={[styles.dot, { backgroundColor: locationStatus.dot }]} />
          <Text style={[styles.bodyStrong, styles.flex]}>{locationStatus.text}</Text>
          <Text style={styles.cardMeta}>{locationStatus.note}</Text>
        </View>
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/* Contacts: list, add, edit and delete (same logic as before)         */
/* ------------------------------------------------------------------ */

function ContactsScreen({
  contacts,
  setContacts,
  padding,
}: {
  contacts: TrustedContact[];
  setContacts: Dispatch<SetStateAction<TrustedContact[]>>;
  padding: number;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  // Which contact's three-dot menu is open, and where to draw it.
  // null = no menu open.
  const [menu, setMenu] = useState<{ contact: TrustedContact; top: number; right: number } | null>(
    null,
  );

  // Open the menu next to the three-dot button that was tapped.
  // anchor = the button's position on screen.
  const openMenu = (contact: TrustedContact, anchor: Anchor) => {
    // Line the menu's right edge up with the button, but never closer
    // than 12 to the screen edge.
    const right = Math.max(windowWidth - (anchor.x + anchor.width), 12);

    // Open below the button if there's room, otherwise open above it,
    // so the menu is never cut off at the bottom of the screen.
    const spaceBelow = windowHeight - insets.bottom - (anchor.y + anchor.height);
    const top =
      spaceBelow >= MENU_HEIGHT + 12
        ? anchor.y + anchor.height + 4
        : anchor.y - MENU_HEIGHT - 4;

    // ...and never under the status bar at the top.
    setMenu({ contact, top: Math.max(top, insets.top + 8), right });
  };

  const closeMenu = () => setMenu(null);

  // Is the contact form showing?
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Which contact is being edited.
  // null = the form is adding a NEW contact; an id = editing that contact.
  const [editingId, setEditingId] = useState<string | null>(null);
  const isEditing = editingId !== null;

  // One piece of state per text box (these are "controlled inputs").
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [phone, setPhone] = useState('');

  // A friendly message when something in the form needs fixing.
  const [formError, setFormError] = useState('');

  const resetForm = () => {
    setName('');
    setRelation('');
    setPhone('');
    setFormError('');
  };

  // Close the form and forget which contact (if any) was being edited.
  const closeForm = () => {
    resetForm();
    setEditingId(null);
    setIsFormOpen(false);
  };

  // "+ Add": open an empty form in "add" mode.
  const startAdd = () => {
    resetForm();
    setEditingId(null);
    setIsFormOpen(true);
  };

  // "Edit" on a row: open the form pre-filled with that contact's details.
  const startEdit = (contact: TrustedContact) => {
    setName(contact.name);
    setRelation(contact.relation);
    setPhone(contact.phone);
    setFormError('');
    setEditingId(contact.id);
    setIsFormOpen(true);
  };

  const handleSave = () => {
    console.log("Save button pressed");
    const trimmedName = name.trim();
    const trimmedRelation = relation.trim();
    const trimmedPhone = phone.trim();

    // 1. Check the required fields.
    if (!trimmedName) {
      setFormError('Please enter a name.');
      return;
    }
    if (!isValidPhone(trimmedPhone)) {
      setFormError('Please enter a 10-digit phone number.');
      return;
    }

    // 2. Don't allow the same number twice (ignoring the contact being edited).
    const isDuplicate = contacts.some(
      (c) => c.id !== editingId && normalizePhone(c.phone) === normalizePhone(trimmedPhone),
    );
    if (isDuplicate) {
      setFormError('This phone number is already in your trusted contacts.');
      return;
    }

    if (isEditing) {
      // 3a. EDIT: make a new list where only the matching contact is replaced.
      //     id and avatar colour stay the same.
      setContacts(
        contacts.map((c) =>
          c.id === editingId
            ? { ...c, name: trimmedName, relation: trimmedRelation, phone: trimmedPhone }
            : c,
        ),
      );
    } else {
      // 3b. ADD: build the new contact and add it to the end of a new list.
      const newContact: TrustedContact = {
        id: Date.now().toString(), // unique enough for in-memory use
        name: trimmedName,
        relation: trimmedRelation, // optional, may be ''
        phone: trimmedPhone,
        tint: AVATAR_TINTS[contacts.length % AVATAR_TINTS.length],
      };
      setContacts([...contacts, newContact]);
      // Id and count only: never log contact names or phone numbers.
      console.log(`Contact added (id ${newContact.id}); ${contacts.length + 1} contact(s) in total`);
    }

    // 4. Clear and close the form.
    closeForm();
  };

  // "Delete" in the menu: ask first, then delete only if confirmed.
  const handleDelete = (contact: TrustedContact) => {
    Alert.alert(
      'Delete trusted contact?',
      `${contact.name} will no longer be alerted when you use SOS.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            // Keep every contact EXCEPT this one. Uses the latest list (prev)
            // because this runs later, after the user taps "Remove".
            setContacts((prev) => prev.filter((c) => c.id !== contact.id));
            // If we were editing this contact, close the form too.
            if (editingId === contact.id) {
              closeForm();
            }
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      contentContainerStyle={[styles.screenContent, { paddingHorizontal: padding }]}
      showsVerticalScrollIndicator={false}
      // Lets the first tap on "Save" work while the keyboard is open
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.screenHeaderRow}>
        <View style={styles.flex}>
          <Text style={styles.screenTitle}>Trusted contacts</Text>
          <Text style={styles.screenSubtitle}>
            {contacts.length} added · alerted when you use SOS
          </Text>
        </View>
        {!isFormOpen && contacts.length > 0 && (
          <Pressable
            onPress={startAdd}
            accessibilityRole="button"
            accessibilityLabel="Add trusted contact"
            hitSlop={8}
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
          >
            <Text style={styles.addButtonText}>+ Add</Text>
          </Pressable>
        )}
      </View>

      <View style={styles.card}>
        {/* Empty state: shown when every contact has been removed */}
        {contacts.length === 0 && !isFormOpen && (
          <View style={styles.emptyState}>
            <Text style={styles.bodyStrong}>No trusted contacts yet</Text>
            <Text style={[styles.bodyMuted, styles.centerText]}>
              Add someone you trust so SAATH knows who to alert in an emergency.
            </Text>
            <Pressable
              onPress={startAdd}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primaryButton, styles.emptyButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryButtonText}>Add your first contact</Text>
            </Pressable>
          </View>
        )}

        {contacts.map((contact, index) => (
          <View
            key={contact.id}
            style={[
              styles.contactRow,
              index < contacts.length - 1 && styles.contactDivider,
              // Softly highlight the row currently being edited
              editingId === contact.id && styles.contactRowEditing,
            ]}
          >
            <View style={[styles.avatar, { backgroundColor: contact.tint }]}>
              <Text style={styles.avatarText}>{getInitials(contact.name)}</Text>
            </View>
            {/* Name and phone get the full width; they wrap instead of being cut off */}
            <View style={styles.flex}>
              <Text style={styles.bodyStrong}>{contact.name}</Text>
              <Text style={styles.contactPhone}>{contact.phone}</Text>
              <Text style={styles.bodyMuted}>{contact.relation || 'Contact'}</Text>
            </View>
            <ContactMenuButton contact={contact} onOpen={openMenu} />
          </View>
        ))}

        {/* Contact form: shown after tapping "+ Add" or "Edit" */}
        {isFormOpen && (
          <View style={[styles.form, contacts.length === 0 && styles.formNoDivider]}>
            <Text style={styles.formTitle}>{isEditing ? 'Edit contact' : 'New contact'}</Text>

            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Name *"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              autoCapitalize="words"
              returnKeyType="next"
              accessibilityLabel="Contact name, required"
            />
            <TextInput
              value={relation}
              onChangeText={setRelation}
              placeholder="Relation (e.g. Sister) - optional"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              autoCapitalize="words"
              returnKeyType="next"
              accessibilityLabel="Relation, optional"
            />
            <TextInput
              value={phone}
              onChangeText={setPhone}
              placeholder="Phone number *"
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              keyboardType="phone-pad"
              returnKeyType="done"
              onSubmitEditing={handleSave}
              accessibilityLabel="Phone number, required"
            />

            {formError !== '' && <Text style={styles.errorText}>{formError}</Text>}

            <View style={styles.formActions}>
              <Pressable
                onPress={closeForm}
                accessibilityRole="button"
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                accessibilityRole="button"
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.primaryButtonText}>
                  {isEditing ? 'Save changes' : 'Save contact'}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Three-dot menu. A transparent Modal floats above everything, so the
          menu can't be clipped by the card or the scroll area. */}
      <Modal
        visible={menu !== null}
        transparent
        animationType="fade"
        // Cover the whole screen, so on-screen positions match exactly
        statusBarTranslucent
        navigationBarTranslucent
        // Android back button closes the menu
        onRequestClose={closeMenu}
      >
        {/* Tapping anywhere outside the menu closes it */}
        <Pressable
          style={styles.menuBackdrop}
          onPress={closeMenu}
          accessibilityRole="button"
          accessibilityLabel="Close menu"
        />
        {menu && (
          <View style={[styles.menu, { top: menu.top, right: menu.right }]}>
            <Pressable
              onPress={() => {
                const contact = menu.contact;
                closeMenu();
                startEdit(contact);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${menu.contact.name}`}
              style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
            >
              <Text style={styles.menuItemText}>Edit</Text>
            </Pressable>
            <View style={styles.menuDivider} />
            <Pressable
              onPress={() => {
                const contact = menu.contact;
                closeMenu();
                handleDelete(contact);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${menu.contact.name}`}
              style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
            >
              <Text style={styles.menuDeleteText}>Delete</Text>
            </Pressable>
          </View>
        )}
      </Modal>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/* Three-dot (⋮) menu button for one contact row                       */
/* ------------------------------------------------------------------ */

// A button's position and size on screen.
type Anchor = { x: number; y: number; width: number; height: number };

// Two items × 48 tall + padding. Used to decide whether the menu fits below.
const MENU_HEIGHT = 2 * 48 + 8;

function ContactMenuButton({
  contact,
  onOpen,
}: {
  contact: TrustedContact;
  onOpen: (contact: TrustedContact, anchor: Anchor) => void;
}) {
  // A ref is a handle to the real on-screen button, so we can ask where it is.
  const buttonRef = useRef<HostInstance>(null);

  const handlePress = () => {
    // Measure the button's position on screen, then open the menu there.
    buttonRef.current?.measureInWindow((x, y, width, height) => {
      onOpen(contact, { x, y, width, height });
    });
  };

  return (
    <Pressable
      ref={buttonRef}
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={`More options for ${contact.name}`}
      accessibilityHint="Opens edit and delete options"
      hitSlop={8}
      style={({ pressed }) => [styles.menuButton, pressed && styles.menuButtonPressed]}
    >
      {/* Three small dots stacked vertically */}
      <View style={styles.menuDot} />
      <View style={styles.menuDot} />
      <View style={styles.menuDot} />
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* History: placeholder until real alerts exist                        */
/* ------------------------------------------------------------------ */

function HistoryScreen({ padding }: { padding: number }) {
  return (
    <ScrollView contentContainerStyle={[styles.screenContent, { paddingHorizontal: padding }]}>
      <View>
        <Text style={styles.screenTitle}>Alert history</Text>
        <Text style={styles.screenSubtitle}>A record of SOS alerts you've sent</Text>
      </View>

      <View style={[styles.card, styles.emptyState]}>
        <View style={styles.statusIcon}>
          <View style={[styles.dot, styles.statusDot]} />
        </View>
        <Text style={styles.bodyStrong}>No alerts yet</Text>
        <Text style={[styles.bodyMuted, styles.centerText]}>
          When you use SOS, the time and the contacts alerted will appear here.
        </Text>
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/* Settings: read-only preview of upcoming options                     */
/* ------------------------------------------------------------------ */

const SETTINGS_PREVIEW: { label: string; value: string }[] = [
  { label: 'Discreet mode', value: 'On' },
  { label: 'Location sharing', value: 'Asks first' },
  { label: 'SOS hold time', value: '0.8 seconds' },
  { label: 'App version', value: '1.0.0 (preview)' },
];

function SettingsScreen({ padding }: { padding: number }) {
  return (
    <ScrollView contentContainerStyle={[styles.screenContent, { paddingHorizontal: padding }]}>
      <View>
        <Text style={styles.screenTitle}>Settings</Text>
        <Text style={styles.screenSubtitle}>Preview only · options can't be changed yet</Text>
      </View>

      <View style={styles.card}>
        {SETTINGS_PREVIEW.map((item, index) => (
          <View
            key={item.label}
            style={[
              styles.settingRow,
              index < SETTINGS_PREVIEW.length - 1 && styles.contactDivider,
            ]}
          >
            <Text style={[styles.bodyStrong, styles.flex]}>{item.label}</Text>
            <Text style={styles.cardMeta}>{item.value}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

// Shadows are almost invisible on a dark background, so cards use a
// subtle border instead to separate them from the page.

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    // paddingTop is set in AppContent from the real status-bar height.
  },
  flex: {
    flex: 1,
  },
  pressed: {
    opacity: 0.7,
  },
  centerText: {
    textAlign: 'center',
  },

  // Screen layouts
  homeContent: {
    // flexGrow + space-between: header at top, SOS in the middle,
    // essentials at the bottom. Still scrolls on very small phones.
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingTop: 16,
    paddingBottom: 20,
    gap: 24,
  },
  screenContent: {
    paddingTop: 16,
    paddingBottom: 32,
    gap: 16,
  },
  screenHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  screenTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
  },
  screenSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 2,
  },

  // Home header
  greeting: {
    fontSize: 14,
    color: colors.textMuted,
  },
  brand: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 4,
    color: colors.primary,
    marginTop: 2,
  },

  // SOS
  sosArea: {
    alignItems: 'center',
  },
  sosLabel: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 20,
  },
  // Two dim clay rings make the SOS button easy to find on a dark screen
  // without any glow or bright colour.
  sosRingOuter: {
    backgroundColor: '#1F1613',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosRingInner: {
    backgroundColor: colors.claySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sosText: {
    fontSize: 44,
    fontWeight: '700',
    letterSpacing: 3,
    color: '#FBF3EF',
  },
  sosSubText: {
    fontSize: 13,
    color: '#F0D9CF',
    marginTop: 2,
    letterSpacing: 1,
  },
  sosFootnote: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 20,
  },
  // Shown on Home while an SOS is running.
  sosActive: {
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.clay,
    backgroundColor: colors.surface,
  },
  sosActiveText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.clayText,
    textAlign: 'center',
  },
  sosActiveActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  // Compact "Need help?" row under the SOS button.
  sosConfirm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
    paddingVertical: 6,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sosConfirmTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  sosConfirmCount: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.clayText,
    minWidth: 22,
    fontVariant: ['tabular-nums'],
  },
  sosConfirmYes: {
    minHeight: 44,
    minWidth: 56,
    paddingHorizontal: 14,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.clay,
  },
  sosConfirmYesText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
    color: '#FBF3EF',
  },
  sosConfirmNo: {
    minHeight: 44,
    minWidth: 56,
    paddingHorizontal: 14,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  sosConfirmNoText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
    color: colors.text,
  },

  // Home essentials card
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  statusDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: 8,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },

  // Generic card + text
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardMeta: {
    fontSize: 13,
    color: colors.textMuted,
  },
  bodyStrong: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  bodyMuted: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 2,
    lineHeight: 18,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },

  // Contacts
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
  },
  contactDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  contactPhone: {
    fontSize: 14,
    color: colors.text,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  contactRowEditing: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: 12,
    marginHorizontal: -8,
    paddingHorizontal: 8,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  // Three-dot button: 40×40 tap area around three small dots
  menuButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  menuButtonPressed: {
    backgroundColor: colors.surfaceRaised,
  },
  menuDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.textMuted,
  },

  // Three-dot menu popup
  menuBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  menu: {
    position: 'absolute',
    width: 168,
    paddingVertical: 4,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  menuItem: {
    height: 48,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  menuItemPressed: {
    backgroundColor: colors.border,
  },
  menuItemText: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.text,
  },
  menuDeleteText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.clayText,
  },
  menuDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginHorizontal: 12,
  },
  addButton: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  addButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primary,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 12,
    gap: 6,
  },
  emptyButton: {
    marginTop: 8,
  },

  // Contact form
  form: {
    marginTop: 12,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: 10,
  },
  formNoDivider: {
    marginTop: 0,
    paddingTop: 0,
    borderTopWidth: 0,
  },
  formTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.text,
  },
  errorText: {
    fontSize: 13,
    color: colors.clayText,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 4,
  },
  secondaryButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMuted,
  },
  primaryButton: {
    backgroundColor: colors.primaryStrong,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.onPrimary,
  },

  // History
  statusIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  statusDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.success,
  },

  // Settings
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },

  // Bottom navigation
  navBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 8,
    // paddingBottom is set in BottomNav from the real navigation-bar height.
    paddingHorizontal: 8,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    // Tall tap area so tabs are easy to hit, even in a hurry.
    minHeight: 48,
    justifyContent: 'center',
  },
  navPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  navPillActive: {
    backgroundColor: colors.primarySoft,
  },
  navLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textMuted,
  },
  navLabelActive: {
    color: colors.primary,
    fontWeight: '700',
  },
});
