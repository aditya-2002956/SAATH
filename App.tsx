import { StatusBar } from 'expo-status-bar';
import { useState, type Dispatch, type SetStateAction } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

// Muted, calm palette: deep teal for trust, sage for reassurance,
// warm sand backgrounds for comfort, and a soft clay for the SOS action
// so it stands out without feeling alarming.
const colors = {
  background: '#F5F1EA',
  surface: '#FFFDF9',
  primary: '#2F5D62',
  primarySoft: '#DCE8E4',
  sage: '#8FB3A7',
  clay: '#B9705A',
  clayDeep: '#9C5A47',
  claySoft: '#F1DED6',
  text: '#26323A',
  textMuted: '#6B7680',
  border: '#E7E0D5',
  success: '#5F8F6F',
  amber: '#C49A4A',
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
  { id: '1', name: 'Priya Sharma', relation: 'Sister', phone: '+91 98765 43210', tint: '#DCE8E4' },
  { id: '2', name: 'Meera Iyer', relation: 'Best friend', phone: '+91 91234 56780', tint: '#E8E1F0' },
  { id: '3', name: 'Rohan Verma', relation: 'Flatmate', phone: '+91 99887 76655', tint: '#F3E7D3' },
];

// Soft avatar colours. New contacts take turns through this list.
const AVATAR_TINTS = ['#DCE8E4', '#E8E1F0', '#F3E7D3', '#E1E9F0'];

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

export default function App() {
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 360 ? 16 : 20;

  // Which tab is showing. Starts on Home.
  const [activeTab, setActiveTab] = useState<Tab>('home');

  // The contacts list lives HERE (not inside the Contacts screen) so it
  // survives switching tabs, and so Home can show how many contacts exist.
  // Lives only in memory for now, so it resets when the app reloads.
  const [contacts, setContacts] = useState<TrustedContact[]>(SAMPLE_CONTACTS);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />

      {/* Screen area: everything above the bottom navigation */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {activeTab === 'home' && (
          <HomeScreen
            contacts={contacts}
            padding={horizontalPadding}
            onOpenContacts={() => setActiveTab('contacts')}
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
      </KeyboardAvoidingView>

      <BottomNav activeTab={activeTab} onChange={setActiveTab} />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Bottom navigation                                                   */
/* ------------------------------------------------------------------ */

function BottomNav({ activeTab, onChange }: { activeTab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <View style={styles.navBar} accessibilityRole="tablist">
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

function HomeScreen({
  contacts,
  padding,
  onOpenContacts,
}: {
  contacts: TrustedContact[];
  padding: number;
  onOpenContacts: () => void;
}) {
  const { width } = useWindowDimensions();
  // The SOS button is the hero of the screen: ~55% of the width, clamped
  // so it fits small phones and doesn't get huge on large ones.
  const sosSize = Math.min(Math.max(width * 0.55, 180), 240);
  const hasContacts = contacts.length > 0;

  // UI-only placeholder. Real SOS behaviour comes in a later milestone.
  const handleSosPreview = () => {
    Alert.alert(
      'SOS preview',
      'Emergency alerts are not connected yet. In a future version, holding this button will notify your trusted contacts.',
    );
  };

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
              onLongPress={handleSosPreview}
              delayLongPress={800} //0.8 seconds
              //For talk back only, if used
              accessibilityRole="button"
              accessibilityLabel="SOS emergency button"
              accessibilityHint="Press and hold to send an emergency alert. Not active in this preview."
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
              : 'No trusted contacts yet. Add a contact.'
          }
          style={({ pressed }) => [styles.statusRow, pressed && styles.pressed]}
        >
          <View style={[styles.dot, { backgroundColor: hasContacts ? colors.success : colors.amber }]} />
          <Text style={[styles.bodyStrong, styles.flex]}>
            {hasContacts
              ? `${contacts.length} trusted ${contacts.length === 1 ? 'contact' : 'contacts'} ready`
              : 'No trusted contacts yet'}
          </Text>
          <Text style={styles.linkText}>{hasContacts ? 'Manage ›' : 'Add ›'}</Text>
        </Pressable>

        <View style={styles.statusDivider} />

        <View style={styles.statusRow}>
          <View style={[styles.dot, { backgroundColor: colors.amber }]} />
          <Text style={[styles.bodyStrong, styles.flex]}>Location not shared</Text>
          <Text style={styles.cardMeta}>Asks first</Text>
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
    }

    // 4. Clear and close the form.
    closeForm();
  };

  // "Remove" on a row: ask first, then delete only if confirmed.
  const handleDelete = (contact: TrustedContact) => {
    Alert.alert(
      'Remove trusted contact?',
      `${contact.name} will no longer be alerted when you use SOS.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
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
            <View style={styles.flex}>
              <Text style={styles.bodyStrong} numberOfLines={1}>
                {contact.name}
              </Text>
              <Text style={styles.bodyMuted} numberOfLines={1}>
                {contact.relation || 'Contact'} · {contact.phone}
              </Text>
            </View>
            <View style={styles.rowActions}>
              <Pressable
                onPress={() => startEdit(contact)}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${contact.name}`}
                hitSlop={6}
                style={({ pressed }) => [styles.rowActionButton, pressed && styles.pressed]}
              >
                <Text style={styles.rowEditText}>Edit</Text>
              </Pressable>
              <Pressable
                onPress={() => handleDelete(contact)}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${contact.name}`}
                hitSlop={6}
                style={({ pressed }) => [styles.rowActionButton, pressed && styles.pressed]}
              >
                <Text style={styles.rowRemoveText}>Remove</Text>
              </Pressable>
            </View>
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
    </ScrollView>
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

const cardShadow = Platform.select({
  android: { elevation: 2 },
  default: {
    shadowColor: '#2F3B3D',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    // Android draws edge-to-edge, so keep content clear of the status bar.
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 24) : 48,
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
  sosRingOuter: {
    backgroundColor: '#F7EAE4',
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
    ...Platform.select({
      android: { elevation: 6 },
      default: {
        shadowColor: colors.clayDeep,
        shadowOpacity: 0.3,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
      },
    }),
  },
  sosText: {
    fontSize: 44,
    fontWeight: '700',
    letterSpacing: 3,
    color: '#FFF8F3',
  },
  sosSubText: {
    fontSize: 13,
    color: '#FBE9E1',
    marginTop: 2,
    letterSpacing: 1,
  },
  sosFootnote: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 20,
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
    ...cardShadow,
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
  contactRowEditing: {
    backgroundColor: colors.background,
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
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  rowActionButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  rowEditText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  rowRemoveText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.clayDeep,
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
    color: colors.clayDeep,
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
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFDF9',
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
    // Room for the phone's own navigation bar / gesture line below the app.
    // Fixed value for now; see notes on safe-area handling.
    paddingBottom: 28,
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
