import { StatusBar } from 'expo-status-bar';
import type { User } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  ActivityIndicator,
  Alert,
  type HostInstance,
  KeyboardAvoidingView,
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
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SOSScreen, loadContactsWithStatus } from './src/features/sos';
import { AuthScreen } from './src/features/auth/AuthScreen';
import { SafeRouteScreen } from './src/features/saferoute/SafeRouteScreen';
import { JourneyScreen } from './src/features/journey/JourneyScreen';
import { loadJourneyCheckIn, type JourneyCheckIn } from './src/features/journey/journeyService';
import { AuthProvider, useAuth } from './src/providers/AuthProvider';
import { colors as themeColors } from './src/theme/colors';
import { radius, spacing, typography } from './src/theme';
import {
  createEmergencyContact,
  removeEmergencyContact,
  updateEmergencyContact,
} from './src/features/sos/contactsService';
/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

// Backward-compatible screen aliases mapped to the shared design tokens.
const colors = {
  background: themeColors.background,
  surface: themeColors.surface,
  surfaceRaised: themeColors.surfaceRaised,
  primary: themeColors.primary,
  primaryStrong: themeColors.primary,
  primarySoft: themeColors.primarySurface,
  onPrimary: themeColors.text,
  sage: themeColors.success,
  clay: themeColors.emergency,
  clayDeep: themeColors.primaryMuted,
  claySoft: themeColors.emergencyHalo,
  clayText: themeColors.emergencyText,
  text: themeColors.text,
  textMuted: themeColors.textSecondary,
  border: themeColors.border,
  success: themeColors.success,
  amber: themeColors.warning,
};

/* ------------------------------------------------------------------ */
/* Trusted contacts                                                     */
/* ------------------------------------------------------------------ */

type TrustedContact = {
  id: string;
  name: string;
  relation: string;
  phone: string;
  tint: string; //Colour assigned to view
};

// Dark, muted avatar colours. New contacts take turns through this list.
const AVATAR_TINTS = [themeColors.primarySurface, themeColors.surfaceSecondary, themeColors.warningSurface, themeColors.surfaceCool];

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

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'home', label: 'Home', icon: '⌂' },
  { key: 'contacts', label: 'Contacts', icon: '♡' },
  { key: 'history', label: 'History', icon: '◷' },
  { key: 'settings', label: 'Settings', icon: '⚙' },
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
      <AuthProvider>
        <SessionGate />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

function SessionGate() {
  const { session, isLoading } = useAuth();
  if (isLoading) return <SessionLoadingScreen />;
  if (!session) return <AuthScreen />;
  return <AppContent key={session.user.id} user={session.user} />;
}

function SessionLoadingScreen() {
  return (
    <SafeAreaView style={styles.sessionLoading}>
      <StatusBar style="light" />
      <View style={styles.loadingBrandMark} />
      <Text style={styles.loadingBrand}>SAATH</Text>
      <Text style={styles.loadingMessage}>Preparing your safety dashboard</Text>
      <ActivityIndicator color={colors.clay} style={styles.loadingSpinner} />
    </SafeAreaView>
  );
}

function AppContent({ user }: { user: User }) {
  const { width } = useWindowDimensions();
  // Real sizes of the system bars on THIS phone, e.g. { top: 32, bottom: 48 }.
  const insets = useSafeAreaInsets();
  const horizontalPadding = width < 360 ? 16 : 20;

  // Which tab is showing. Starts on Home.
  const [activeTab, setActiveTab] = useState<Tab>('home');
  const [showSOS, setShowSOS] = useState(false);
  const [showSafeRoute, setShowSafeRoute] = useState(false);
  const [showJourney, setShowJourney] = useState(false);
  const { signOut } = useAuth();
  const [journey, setJourney] = useState<JourneyCheckIn | null>(null);
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [contactsLoaded, setContactsLoaded] = useState(false);
  const [contactsLoadFailed, setContactsLoadFailed] = useState(false);
  const [contactsAreCached, setContactsAreCached] = useState(false);
  const refreshContacts = useCallback(async () => {
    setContactsLoaded(false);
    setContactsLoadFailed(false);
    setContactsAreCached(false);
    try {
      const result = await loadContactsWithStatus();
      setContacts(result.contacts);
      setContactsAreCached(result.source === 'cache');
    } catch (error) {
      console.warn('Could not load trusted contacts:', error instanceof Error ? error.message : String(error));
      setContactsLoadFailed(true);
    } finally {
      setContactsLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refreshContacts();
  }, [refreshContacts, user.id]);

  useEffect(() => {
    let mounted = true;
    void loadJourneyCheckIn(user.id)
      .then((savedJourney) => { if (mounted) setJourney(savedJourney); })
      .catch(() => { if (mounted) setJourney(null); });
    return () => { mounted = false; };
  }, [user.id]);

  const handleJourneyPress = async () => {
    setShowJourney(true);
  };

  const displayName = String(user.user_metadata?.display_name || user.email?.split('@')[0] || 'friend');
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
) : showJourney ? (
  <JourneyScreen
    userId={user.id}
    journey={journey}
    onBack={() => setShowJourney(false)}
    onJourneyChange={setJourney}
  />
) : showSafeRoute ? (
  <SafeRouteScreen onBack={() => setShowSafeRoute(false)} />
) : (
  <>
    {activeTab === 'home' && (
      <HomeScreen
        contacts={contacts}
        contactsLoading={!contactsLoaded}
        contactsLoadFailed={contactsLoadFailed}
        contactsAreCached={contactsAreCached}
        journey={journey}
        displayName={displayName}
        padding={horizontalPadding}
        onOpenContacts={() => setActiveTab('contacts')}
        onOpenSOS={() => setShowSOS(true)}
        onOpenSafeRoute={() => setShowSafeRoute(true)}
        onOpenJourney={handleJourneyPress}
      />
    )}
    {activeTab === 'contacts' && (
      <ContactsScreen
        contacts={contacts}
        setContacts={setContacts}
        contactsLoading={!contactsLoaded}
        contactsLoadFailed={contactsLoadFailed}
        onRetry={refreshContacts}
        padding={horizontalPadding}
      />
    )}
    {activeTab === 'history' && <HistoryScreen padding={horizontalPadding} />}
    {activeTab === 'settings' && (
      <SettingsScreen
        padding={horizontalPadding}
        displayName={displayName}
        email={user.email ?? ''}
        onSignOut={signOut}
      />
    )}
  </>
)}

      </KeyboardAvoidingView>

      {!showSOS && !showSafeRoute && !showJourney && (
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
              <Text style={[styles.navIcon, isActive && styles.navLabelActive]}>{tab.icon}</Text>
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

function HomeScreen({
  contacts,
  contactsLoading,
  contactsLoadFailed,
  contactsAreCached,
  journey,
  displayName,
  padding,
  onOpenContacts,
  onOpenSOS,
  onOpenSafeRoute,
  onOpenJourney,
}: {
  contacts: TrustedContact[];
  contactsLoading: boolean;
  contactsLoadFailed: boolean;
  contactsAreCached: boolean;
  journey: JourneyCheckIn | null;
  displayName: string;
  padding: number;
  onOpenContacts: () => void;
  onOpenSOS: () => void;
  onOpenSafeRoute: () => void;
  onOpenJourney: () => void;
}) {
  const { width } = useWindowDimensions();
  // The SOS button is the hero of the screen: ~55% of the width, clamped
  // so it fits small phones and doesn't get huge on large ones.
  const sosSize = Math.min(Math.max(width * 0.55, 180), 240);
  const hasContacts = contacts.length > 0;

  return (
    <ScrollView
      contentContainerStyle={[styles.homeContent, { paddingHorizontal: padding }]}
      showsVerticalScrollIndicator={false}
    >
      {/* Header: short and quiet */}
      <View>
        <Text style={styles.greeting}>Good to see you</Text>
        <Text style={styles.greetingName}>{displayName}</Text>
        <Text style={styles.brand}>SAATH</Text>
      </View>

      {/* SOS: centred, nothing competing with it */}
      <View style={styles.sosArea}>
        <Text style={styles.sosLabel}>EMERGENCY ASSISTANCE</Text>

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
              onPress={onOpenSOS}
              accessibilityRole="button"
              accessibilityLabel="Open emergency assistance options"
              accessibilityHint="Opens the SOS screen, where you can review and confirm an alert."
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
              <Text style={styles.sosSubText}>OPEN OPTIONS</Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.sosFootnote}>Review the alert before opening your SMS app</Text>
      </View>

      {/* Essentials: who will be alerted, and location status */}
      <View style={styles.card}>
        <Pressable
          onPress={onOpenContacts}
          accessibilityRole="button"
          accessibilityLabel={contactsLoadFailed
            ? 'Trusted contacts are unavailable. Retry by opening contacts.'
            : hasContacts
              ? `${contacts.length} trusted contacts ready. Manage contacts.`
              : 'No trusted contacts yet. Add a contact.'
          }
          style={({ pressed }) => [styles.statusRow, pressed && styles.pressed]}
        >
          <View style={[styles.dot, { backgroundColor: hasContacts ? colors.success : colors.amber }]} />
          <Text style={[styles.bodyStrong, styles.flex]}>
            {contactsLoading
              ? 'Loading trusted contacts…'
              : contactsLoadFailed
              ? 'Contacts could not be loaded'
              : hasContacts
              ? `${contacts.length} trusted ${contacts.length === 1 ? 'contact' : 'contacts'} ready`
              : 'No trusted contacts yet'}
          </Text>
          <Text style={styles.linkText}>{contactsLoading ? '' : contactsLoadFailed ? 'Retry ›' : hasContacts ? 'Manage ›' : 'Add ›'}</Text>
        </Pressable>

        {contactsAreCached && (
          <Text style={styles.cacheNotice}>Showing this account’s saved contacts while offline.</Text>
        )}

        <View style={styles.statusDivider} />

        <View style={styles.statusRow}>
          <View style={[styles.dot, { backgroundColor: colors.amber }]} />
          <Text style={[styles.bodyStrong, styles.flex]}>Location not shared</Text>
          <Text style={styles.cardMeta}>Asks first</Text>
        </View>
      </View>

      <View style={styles.moreTools}>
        <Text style={styles.cardEyebrow}>MORE SAFETY TOOLS</Text>
        <FeatureStatusRow
          title="Journey check-in"
          detail={journey
            ? `To ${journey.destination} · arrival by ${new Date(journey.expectedArrivalAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
            : 'Set an arrival time and check in when you reach safety.'}
          onPress={onOpenJourney}
          statusLabel={journey ? 'CHECK IN' : 'SET UP'}
        />
        <View style={styles.statusDivider} />
        <FeatureStatusRow
          title="Safer route"
          detail="Plan a route and search nearby help in Google Maps."
          onPress={onOpenSafeRoute}
          statusLabel="OPEN"
        />
      </View>
    </ScrollView>
  );
}

function FeatureStatusRow({ title, detail, onPress, statusLabel }: { title: string; detail: string; onPress?: () => void; statusLabel?: string }) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${title}. ${onPress ? 'Open route planner.' : 'Not connected yet.'}`}
      disabled={!onPress}
      onPress={onPress}
      style={styles.featureStatusRow}
    >
      <View style={styles.featureMark} />
      <View style={styles.flex}>
        <Text style={styles.bodyStrong}>{title}</Text>
        <Text style={styles.bodyMuted}>{detail}</Text>
      </View>
      <Text style={styles.pendingLabel}>{statusLabel ?? 'PENDING'}</Text>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Contacts: list, add, edit and delete (same logic as before)         */
/* ------------------------------------------------------------------ */

function ContactsScreen({
  contacts,
  setContacts,
  contactsLoading,
  contactsLoadFailed,
  onRetry,
  padding,
}: {
  contacts: TrustedContact[];
  setContacts: Dispatch<SetStateAction<TrustedContact[]>>;
  contactsLoading: boolean;
  contactsLoadFailed: boolean;
  onRetry: () => void | Promise<void>;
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
  const [isSaving, setIsSaving] = useState(false);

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

  const handleSave = async () => {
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

    setIsSaving(true);
    try {
      let savedContact: TrustedContact;
      if (isEditing) {
        const existing = contacts.find((contact) => contact.id === editingId);
        if (!existing) throw new Error('This contact is no longer available. Refresh the list and try again.');
        savedContact = await updateEmergencyContact({
          ...existing,
          name: trimmedName,
          relation: trimmedRelation,
          phone: trimmedPhone,
        });
        setContacts((current) => current.map((contact) => contact.id === editingId ? savedContact : contact));
      } else {
        savedContact = await createEmergencyContact({
          name: trimmedName,
          relation: trimmedRelation,
          phone: trimmedPhone,
        });
        setContacts((current) => [...current, savedContact]);
      }
      closeForm();
    } catch (error) {
      console.warn('Could not save trusted contact:', error instanceof Error ? error.message : String(error));
      const detail = error instanceof Error ? error.message : '';
      setFormError(detail ? `Could not save contact: ${detail}` : 'We could not save this contact. Check your connection and try again.');
    } finally {
      setIsSaving(false);
    }
  };

  // "Delete" in the menu: ask first, then delete only if confirmed.
  const handleDelete = (contact: TrustedContact) => {
    Alert.alert(
      'Delete trusted contact?',
          `${contact.name} will be removed from the list used to prepare SOS messages.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeEmergencyContact(contact.id);
              setContacts((prev) => prev.filter((c) => c.id !== contact.id));
              if (editingId === contact.id) closeForm();
            } catch {
              Alert.alert('Contact not removed', 'We could not update your trusted contacts. Check your connection and try again.');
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
            {contacts.length} saved · used to prepare SOS messages for your review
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
      {/* A remote error must not be presented as an empty contact list. */}
      {contactsLoading && !isFormOpen && (
        <View style={[styles.card, styles.loadingContacts]}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.bodyMuted}>Loading your contacts…</Text>
        </View>
      )}

      {contactsLoadFailed && !isFormOpen && (
        <View style={styles.emptyState}>
          <Text style={styles.bodyStrong}>Contacts could not be loaded</Text>
          <Text style={[styles.bodyMuted, styles.centerText]}>Your contacts were not changed. Check your connection and retry.</Text>
          <Pressable onPress={onRetry} accessibilityRole="button" style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Try again</Text>
          </Pressable>
        </View>
      )}

      {/* Empty state: shown when every contact has been removed */}
      {contacts.length === 0 && !isFormOpen && !contactsLoadFailed && !contactsLoading && (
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
                disabled={isSaving}
                accessibilityRole="button"
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                disabled={isSaving}
                accessibilityRole="button"
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, isSaving && styles.disabled]}
              >
                <Text style={styles.primaryButtonText}>
                  {isSaving ? 'Saving…' : isEditing ? 'Save changes' : 'Save contact'}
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
/* History: show a clear next step until the incident timeline module lands */
/* ------------------------------------------------------------------ */

function HistoryScreen({ padding }: { padding: number }) {
  return (
    <ScrollView contentContainerStyle={[styles.screenContent, { paddingHorizontal: padding }]}>
      <View>
        <Text style={styles.screenTitle}>Alert history</Text>
        <Text style={styles.screenSubtitle}>Your safety activity</Text>
      </View>

      <View style={[styles.card, styles.emptyState]}>
        <View style={styles.statusIcon}>
          <Text style={styles.statusIconText}>◷</Text>
        </View>
        <Text style={styles.bodyStrong}>Activity timeline coming soon</Text>
        <Text style={[styles.bodyMuted, styles.centerText]}>
          This screen will show confirmed incident and journey updates when those modules are connected.
        </Text>
      </View>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/* Settings: account and honest app settings                            */
/* ------------------------------------------------------------------ */

const SETTINGS_PREVIEW: { label: string; value: string }[] = [
  { label: 'Location sharing', value: 'Only after you choose SOS' },
  { label: 'Contact access', value: 'Private to your account' },
];

function SettingsScreen({
  padding,
  displayName,
  email,
  onSignOut,
}: {
  padding: number;
  displayName: string;
  email: string;
  onSignOut: () => Promise<void>;
}) {
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');

  const handleSignOut = async () => {
    setSigningOut(true);
    setSignOutError('');
    try {
      await onSignOut();
    } catch (error) {
      setSignOutError(error instanceof Error && error.message.startsWith('End or cancel')
        ? error.message
        : 'Sign out did not complete. Check your connection and try again.');
      setSigningOut(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.screenContent, { paddingHorizontal: padding }]}>
      <View>
        <Text style={styles.screenTitle}>Settings</Text>
        <Text style={styles.screenSubtitle}>Account and privacy</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardEyebrow}>SIGNED IN AS</Text>
        <Text style={styles.accountName}>{displayName}</Text>
        <Text style={styles.bodyMuted}>{email}</Text>
        <View style={styles.statusDivider} />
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

      {signOutError ? <Text style={styles.errorText}>{signOutError}</Text> : null}
      <Pressable
        onPress={handleSignOut}
        disabled={signingOut}
        accessibilityRole="button"
        accessibilityState={{ disabled: signingOut }}
        style={({ pressed }) => [styles.signOutButton, pressed && styles.pressed, signingOut && styles.disabled]}
      >
        {signingOut ? <ActivityIndicator color={colors.text} /> : <Text style={styles.signOutText}>Sign out</Text>}
      </Pressable>
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

// Shadows are almost invisible on a dark background, so cards use a
// subtle border instead to separate them from the page.

const styles = StyleSheet.create({
  sessionLoading: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  loadingBrandMark: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 14,
  },
  loadingBrand: {
    color: colors.text,
    fontSize: 22,
    letterSpacing: 5,
    fontWeight: '700',
  },
  loadingMessage: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 9,
  },
  loadingSpinner: {
    marginTop: 20,
  },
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
  disabled: {
    opacity: 0.5,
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
    gap: spacing.x6,
  },
  screenContent: {
    paddingTop: 16,
    paddingBottom: 32,
    gap: spacing.x4,
  },
  screenHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  screenTitle: {
    ...typography.pageTitle,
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
  greetingName: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    color: colors.text,
    marginTop: 2,
  },
  brand: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 3,
    color: colors.textMuted,
    marginTop: 7,
  },

  // SOS
  sosArea: {
    alignItems: 'center',
  },
  sosLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.7,
    color: colors.textMuted,
    marginBottom: 16,
  },
  // Two dim clay rings make the SOS button easy to find on a dark screen
  // without any glow or bright colour.
  sosRingOuter: {
    backgroundColor: colors.claySoft,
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
    color: colors.text,
  },
  sosSubText: {
    fontSize: 13,
    color: colors.clayText,
    marginTop: 2,
    letterSpacing: 1,
  },
  sosFootnote: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 16,
    textAlign: 'center',
  },

  // Home essentials card
  statusRow: {
    minHeight: 48,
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
    color: themeColors.primaryText,
  },

  // Generic card + text
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  moreTools: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: 16,
    gap: 13,
  },
  featureStatusRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  featureMark: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pendingLabel: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  cardMeta: {
    fontSize: 13,
    color: colors.textMuted,
  },
  cacheNotice: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 8,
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
    color: themeColors.primaryText,
  },
  // Three-dot button: 40×40 tap area around three small dots
  menuButton: {
    width: 48,
    height: 48,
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
    minHeight: 48,
    paddingVertical: 10,
    borderRadius: 999,
  },
  addButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: themeColors.primaryText,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 12,
    gap: 6,
  },
  emptyButton: {
    marginTop: 8,
  },
  loadingContacts: {
    alignItems: 'center',
    padding: 24,
    gap: 12,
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
    borderRadius: radius.input,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.text,
  },
  errorText: {
    fontSize: 13,
    color: colors.clayText,
  },
  cardEyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: colors.textMuted,
  },
  accountName: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
    marginTop: 6,
  },
  signOutButton: {
    minHeight: 50,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 4,
  },
  secondaryButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.button,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMuted,
  },
  primaryButton: {
    backgroundColor: colors.primaryStrong,
    minHeight: 48,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.button,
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
  statusIconText: {
    color: colors.textMuted,
    fontSize: 21,
    fontWeight: '600',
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
    paddingTop: 4,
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
    minWidth: 64,
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  navPillActive: {
    backgroundColor: colors.primarySoft,
  },
  navLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
  },
  navIcon: {
    fontSize: 18,
    lineHeight: 21,
    color: colors.textMuted,
  },
  navLabelActive: {
    color: themeColors.primaryText,
    fontWeight: '700',
  },
});
