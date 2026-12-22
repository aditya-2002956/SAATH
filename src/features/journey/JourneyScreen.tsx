import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../../theme/colors';
import { radius, spacing } from '../../theme';
import { endJourneyCheckIn, markJourneySafe, startJourneyCheckIn, type JourneyCheckIn } from './journeyService';

const ETA_OPTIONS = [30, 60, 90, 120];

export function JourneyScreen({
  userId,
  journey,
  onBack,
  onJourneyChange,
}: {
  userId: string;
  journey: JourneyCheckIn | null;
  onBack: () => void;
  onJourneyChange: (journey: JourneyCheckIn | null) => void;
}) {
  const [destination, setDestination] = useState(journey?.destination ?? '');
  const [etaMinutes, setEtaMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const start = async () => {
    if (destination.trim().length < 2) {
      setMessage('Enter where you are heading.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const created = await startJourneyCheckIn(userId, destination, etaMinutes);
      onJourneyChange(created);
    } catch {
      setMessage('Could not save the journey on this device. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const checkIn = async () => {
    setBusy(true);
    setMessage('');
    try {
      onJourneyChange(await markJourneySafe(userId));
      setMessage('Check-in saved on this device.');
    } catch {
      setMessage('Could not save your check-in. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const end = async () => {
    setBusy(true);
    setMessage('');
    try {
      await endJourneyCheckIn(userId);
      onJourneyChange(null);
      setDestination('');
    } catch {
      setMessage('Could not end the journey check-in. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
          <Text style={styles.backText}>‹  Back to dashboard</Text>
        </Pressable>
        <Text style={styles.eyebrow}>JOURNEY MONITOR</Text>
        <Text style={styles.title}>Check in with SAATH</Text>
        <Text style={styles.subtitle}>Set an arrival time, then mark yourself safe from the dashboard during your trip.</Text>

        {journey ? (
          <View style={styles.card}>
            <View style={styles.statusHeader}>
              <View style={styles.liveDot} />
              <Text style={styles.statusText}>CHECK-IN ACTIVE</Text>
            </View>
            <Text style={styles.destination}>{journey.destination}</Text>
            <Text style={styles.meta}>Expected arrival · {formatTime(journey.expectedArrivalAt)}</Text>
            <View style={styles.divider} />
            <Text style={styles.meta}>Last check-in · {formatTime(journey.lastCheckInAt)}</Text>
            <Text style={styles.meta}>Manual check-ins · {journey.checkInCount}</Text>
            <Pressable accessibilityRole="button" disabled={busy} onPress={checkIn} style={[styles.primaryButton, busy && styles.disabled]}>
              {busy ? <ActivityIndicator color={colors.foreground} /> : <Text style={styles.primaryText}>I’m safe · check in now</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={end} style={styles.endButton}>
              <Text style={styles.endText}>End this check-in</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Start a journey check-in</Text>
            <Text style={styles.fieldLabel}>Destination</Text>
            <TextInput
              accessibilityLabel="Journey destination"
              value={destination}
              onChangeText={(value) => { setDestination(value); setMessage(''); }}
              placeholder="Where are you heading?"
              placeholderTextColor={colors.muted}
              autoCapitalize="words"
              style={styles.input}
            />
            <Text style={styles.fieldLabel}>Expected journey time</Text>
            <View style={styles.etaRow}>
              {ETA_OPTIONS.map((minutes) => {
                const selected = etaMinutes === minutes;
                return (
                  <Pressable key={minutes} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => setEtaMinutes(minutes)} style={[styles.etaButton, selected && styles.etaSelected]}>
                    <Text style={[styles.etaText, selected && styles.etaTextSelected]}>{minutes < 60 ? `${minutes} min` : `${minutes / 60} hr`}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable accessibilityRole="button" disabled={busy} onPress={start} style={[styles.primaryButton, busy && styles.disabled]}>
              {busy ? <ActivityIndicator color={colors.foreground} /> : <Text style={styles.primaryText}>Start check-in</Text>}
            </Pressable>
          </View>
        )}

        {message ? <Text accessibilityRole="alert" style={styles.message}>{message}</Text> : null}
        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>Prototype limits</Text>
          <Text style={styles.noticeBody}>This check-in is stored on this device only. It does not share your journey, track you in the background, notify trusted contacts, or escalate if you miss an arrival time.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function formatTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 28, gap: spacing.x4 },
  backButton: { alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center', paddingRight: 12 },
  backText: { color: colors.foreground, fontSize: 13, fontWeight: '600' },
  eyebrow: { color: colors.emergency, fontSize: 10, fontWeight: '700', letterSpacing: 1.4, marginTop: 8 },
  title: { color: colors.foreground, fontSize: 25, fontWeight: '700', marginTop: -8 },
  subtitle: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: -6 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, padding: spacing.x4, gap: spacing.x3, marginTop: 2 },
  cardTitle: { color: colors.foreground, fontSize: 18, fontWeight: '600' },
  fieldLabel: { color: colors.muted, fontSize: 11, fontWeight: '600', marginTop: 5 },
  input: { minHeight: 48, borderRadius: radius.input, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, color: colors.foreground, paddingHorizontal: 14, fontSize: 15 },
  etaRow: { flexDirection: 'row', gap: 7 },
  etaButton: { flex: 1, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  etaSelected: { borderColor: colors.emergency, backgroundColor: colors.emergencyHalo },
  etaText: { color: colors.muted, fontSize: 10, fontWeight: '600' },
  etaTextSelected: { color: colors.foreground },
  primaryButton: { minHeight: 48, borderRadius: radius.button, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, marginTop: 5 },
  primaryText: { color: colors.foreground, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  statusHeader: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  statusText: { color: colors.success, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  destination: { color: colors.foreground, fontSize: 21, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 12 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 2 },
  endButton: { alignItems: 'center', paddingVertical: 8 },
  endText: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  message: { color: colors.emergencyText, fontSize: 12, lineHeight: 17 },
  notice: { borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: 16, gap: 5 },
  noticeTitle: { color: colors.foreground, fontSize: 11, fontWeight: '700' },
  noticeBody: { color: colors.muted, fontSize: 10, lineHeight: 15 },
});
