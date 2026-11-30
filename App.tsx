import { StatusBar } from 'expo-status-bar';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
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

//To get Initials for Display Picture - round
const getInitials = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function App() {
  const { width } = useWindowDimensions();
  // Scale the SOS button with screen width, clamped for small and large phones - almost half but not more than specified
  const sosSize = Math.min(Math.max(width * 0.48, 160), 220);
  const horizontalPadding = width < 360 ? 16 : 20;

  // UI-only placeholder. Real SOS behaviour comes in a later milestone.
  const handleSosPreview = () => {
    Alert.alert(
      'SOS preview',
      'Emergency alerts are not connected yet. In a future version, holding this button will notify your trusted contacts.',
    );
  };

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.greeting}>Hello, you're not alone</Text>
            <Text style={styles.brand}>SAATH</Text>
            <Text style={styles.tagline}>Together, wherever you go.</Text>
          </View>
          <View style={styles.logoBadge} accessibilityElementsHidden importantForAccessibility="no">
            <View style={styles.logoInner} />
          </View>
        </View>

        {/* SOS */}
        <View style={styles.sosCard}>
          <Text style={styles.sosLabel}>Need help?</Text>
          <Text style={styles.sosHint}>Press and hold to alert your trusted circle</Text>

          <View
            style={[
              styles.sosRingOuter,
              { width: sosSize + 48, height: sosSize + 48, borderRadius: (sosSize + 48) / 2 },
            ]}
          >
            <View
              style={[
                styles.sosRingInner,
                { width: sosSize + 22, height: sosSize + 22, borderRadius: (sosSize + 22) / 2 },
              ]}
            >
              <Pressable
                onLongPress={handleSosPreview}
                delayLongPress={800}  //0.8 seconds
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

        {/* Location status */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>Current location</Text>
            <View style={[styles.pill, { backgroundColor: colors.claySoft }]}>
              <View style={[styles.dot, { backgroundColor: colors.amber }]} />
              <Text style={[styles.pillText, { color: colors.clayDeep }]}>Not shared</Text>
            </View>
          </View>
          <View style={styles.locationRow}>
            <View style={styles.locationIcon}>
              <View style={styles.locationPin} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.bodyStrong}>Location access not enabled</Text>
              <Text style={styles.bodyMuted}>
                SAATH will ask for permission before sharing your location with trusted contacts.
              </Text>
            </View>
          </View>
        </View>

        {/* Trusted contacts */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle}>Trusted contacts</Text>
            <Text style={styles.cardMeta}>{SAMPLE_CONTACTS.length} added</Text>
          </View>
          {SAMPLE_CONTACTS.map((contact, index) => (
            <View
              key={contact.id}
              style={[
                styles.contactRow,
                index < SAMPLE_CONTACTS.length - 1 && styles.contactDivider,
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
                  {contact.relation} · {contact.phone}
                </Text>
              </View>
              <View style={[styles.dot, { backgroundColor: colors.success }]} />
            </View>
          ))}
        </View>

        {/* Alert status */}
        <View style={[styles.card, styles.statusCard]}>
          <View style={styles.statusIcon}>
            <View style={[styles.dot, styles.statusDot]} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.bodyStrong}>No active alerts</Text>
            <Text style={styles.bodyMuted}>You're all set. Your circle is ready if you need them.</Text>
          </View>
        </View>
      </ScrollView>
    </View>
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
  scrollContent: {
    paddingTop: 16,
    paddingBottom: 40,
    gap: 16,
  },
  flex: {
    flex: 1,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  headerText: {
    flex: 1,
    paddingRight: 12,
  },
  greeting: {
    fontSize: 14,
    color: colors.textMuted,
  },
  brand: {
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: 4,
    color: colors.primary,
    marginTop: 2,
  },
  tagline: {
    fontSize: 14,
    color: colors.textMuted,
    marginTop: 2,
  },
  logoBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoInner: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 3,
    borderColor: colors.primary,
  },

  // SOS
  sosCard: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  sosLabel: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text,
  },
  sosHint: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 4,
    marginBottom: 20,
    textAlign: 'center',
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
    fontSize: 40,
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
    marginTop: 18,
  },

  // Generic card
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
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
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    gap: 6,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },

  // Location
  locationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  locationIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationPin: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 3,
    borderColor: colors.primary,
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

  // Alert status
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.primarySoft,
    borderColor: colors.primarySoft,
  },
  statusIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.success,
  },
});
