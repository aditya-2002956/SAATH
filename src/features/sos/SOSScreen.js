import { useState } from 'react';
import { ActivityIndicator, Alert as Popup, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SUCCESS_MS, useTimedMessage } from '../../lib/useAutoDismiss';
import { colors } from '../../theme/colors';
import { call112 } from './call112';
import SOSButton from './SOSButton';
import { useSOS } from './useSOS';

// What we really know about the SMS. Opening the SMS app is not sending, so
// this never claims that a message was sent or delivered.
function smsText({ alert, contactsStatus, preparing, pendingConfirm }) {
  if (!alert.contacts.length) {
    if (contactsStatus === 'loading') return 'Checking your emergency contacts...';
    return contactsStatus === 'unreadable'
      ? 'Your contacts could not be read from this phone. Nobody has been messaged yet.'
      : 'You have no emergency contacts. Nobody has been messaged yet.';
  }
  if (preparing) {
    return pendingConfirm
      ? 'Your contacts have not been messaged yet. The SMS app opens when the countdown ends.'
      : 'Preparing the SOS message. Your contacts have not been messaged yet.';
  }
  switch (alert.smsResult) {
    case 'sent':
      return 'Your SMS app reported the message as sent. Delivery is not confirmed.';
    case 'opened':
    case 'unknown':
      return 'The SMS app was opened. SAATH cannot tell if the message was sent: check that you pressed Send.';
    case 'cancelled':
      return 'The message was closed without sending. Your contacts have not been messaged yet.';
    case 'failed':
      return 'The SMS app could not be opened. Your contacts have not been messaged yet.';
    default:
      return 'The SMS app has not been opened. Your contacts have not been messaged yet.';
  }
}

const LOCATION_TEXT = {
  available: 'Your phone has found your location.',
  locating: 'Finding your location...',
  lastKnown: 'Only your last known location is available.',
  unavailable: 'Location is not available yet.',
};

const when = (startedAt) => new Date(startedAt).toLocaleString();

function Button({ title, onPress, kind = 'primary' }) {
  const outline = kind === 'secondary';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.btn,
        kind === 'primary' && { backgroundColor: colors.primaryStrong },
        kind === 'danger' && { backgroundColor: colors.emergency },
        outline && styles.btnOutline,
        pressed && { opacity: 0.75 },
      ]}
    >
      <Text style={[styles.btnText, outline && { color: colors.primary }]}>{title}</Text>
    </Pressable>
  );
}

// edges: the sides that must keep clear of the system bars (default: all).
/** @param {{ onBack: () => void, onOpenContacts?: () => void, edges?: import('react-native-safe-area-context').Edge[] }} props */
export default function SOSScreen({ onBack, onOpenContacts, edges }) {
  const sos = useSOS();
  const { status, alert, contacts, contactsStatus, preparing, notMessaged, ending, locationStatus } = sos;
  const { waitingUpload, ownerless, earlierOpen, stoppingEarlier } = sos;
  const { sendSOS, resend, endSOS, retryEnding, stopEarlier } = sos;
  const [confirming, setConfirming] = useState(false);
  const [earlierStopped, setEarlierStopped] = useTimedMessage(SUCCESS_MS);
  const count = contacts.length;
  const who = count === 0 ? 'emergency contacts' : count === 1 ? '1 emergency contact' : `${count} emergency contacts`;

  const stopEarlierNow = async (id) => {
    setEarlierStopped(null);
    if (await stopEarlier(id)) setEarlierStopped({ text: 'Earlier SOS stopped' });
  };

  // Stopping an earlier SOS always needs this second, deliberate step.
  const confirmStopEarlier = (open) =>
    Popup.alert(
      'Stop the earlier SOS?',
      `Started ${when(open.startedAt)}.${
        open.onThisPhone ? '' : ' It may be running on another phone.'
      } Your current SOS keeps running.`,
      [
        { text: 'Keep it open', style: 'cancel' },
        { text: 'Stop earlier SOS', style: 'destructive', onPress: () => stopEarlierNow(open.id) },
      ],
    );

  // The contacts may have been messaged, so this is not done by one tap.
  const confirmStop = () =>
    Popup.alert('Stop SOS?', "Your contacts won't be told you're safe.", [
      { text: 'Keep SOS active', style: 'cancel' },
      { text: 'Stop SOS', style: 'destructive', onPress: () => endSOS('cancelled') },
    ]);

  return (
    <SafeAreaView style={styles.screen} edges={edges}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
          <Text style={styles.title}>Emergency SOS</Text>
        </View>

        {ending && (
          <View style={styles.notice}>
            <Text style={styles.body} accessibilityLiveRegion="polite">
              {ending.failed
                ? `SOS from ${when(ending.startedAt)} is stopped but not saved. Keep SAATH open.`
                : 'Stopping SOS…'}
            </Text>
            {ending.failed && <Button title="Try saving again" kind="secondary" onPress={retryEnding} />}
          </View>
        )}

        {status === 'active' && alert ? (
          <>
            <View style={[styles.card, { borderColor: colors.emergency }]}>
              <Text style={styles.heading}>Alert active</Text>
              {alert.isEarlier && (
                <Text style={styles.body}>This is an earlier SOS that was never stopped. Stop it if you no longer need it.</Text>
              )}
              <Text style={styles.body}>Started {new Date(alert.startedAt).toLocaleTimeString()}</Text>
              <Text style={styles.body}>{smsText(sos)}</Text>
              {alert.contacts.map((c) => (
                <Text key={c.phone} style={styles.body}>• {c.name} ({c.phone})</Text>
              ))}
              <Text style={styles.body}>{LOCATION_TEXT[locationStatus]}</Text>
              {ownerless ? (
                <Text style={styles.body}>
                  This SOS is only on this phone. It is not linked to an account, so it cannot be uploaded, even if you
                  log in now.
                </Text>
              ) : (
                waitingUpload && <Text style={styles.body}>This SOS is saved on this phone, but not online yet.</Text>
              )}
            </View>
            {earlierStopped && (
              <Text style={styles.body} accessibilityLiveRegion="polite">{earlierStopped.text}</Text>
            )}
            {earlierOpen.map((open) => (
              <View key={open.id} style={styles.notice}>
                <Text style={styles.heading}>An earlier SOS is still open.</Text>
                <Text style={styles.body}>
                  {`Started ${when(open.startedAt)}.${
                    open.onThisPhone ? '' : ' It is not saved on this phone, so it may be running on another one.'
                  }${waitingUpload && !ownerless ? ' Your current SOS may not go online until this one is stopped.' : ''}`}
                </Text>
                <Button
                  title={stoppingEarlier ? 'Stopping...' : 'Stop the earlier SOS'}
                  kind="secondary"
                  onPress={() => confirmStopEarlier(open)}
                />
              </View>
            ))}
            {alert.contacts.length > 0 ? (
              <>
                {!notMessaged && <Button title="I'm safe - tell my contacts" onPress={() => endSOS('resolved')} />}
                {!preparing && (
                  <Button
                    title={notMessaged ? 'Open SOS message' : 'Open SOS message again'}
                    kind={notMessaged ? 'danger' : 'secondary'}
                    onPress={resend}
                  />
                )}
                {notMessaged ? (
                  <Button title="Stop SOS" kind="secondary" onPress={() => endSOS('cancelled')} />
                ) : (
                  <Button title="Stop without messaging" kind="secondary" onPress={confirmStop} />
                )}
              </>
            ) : (
              <>
                {onOpenContacts && <Button title="Add contacts" onPress={onOpenContacts} />}
                {contactsStatus === 'unreadable' && !preparing && (
                  <Button title="Try reading contacts again" kind="secondary" onPress={resend} />
                )}
                <Button title="Stop SOS" kind="secondary" onPress={() => endSOS('cancelled')} />
              </>
            )}
          </>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.heading}>When you send an SOS</Text>
              <Text style={styles.body}>1. An SMS alert is prepared for your {who}. You press Send.</Text>
              <Text style={styles.body}>2. It includes a map link to your location, if available.</Text>
              <Text style={styles.body}>3. You can stop the alert at any time.</Text>
            </View>
            <View style={styles.notice}>
              <Text style={styles.body}>
                This app does not contact police or an ambulance. Call 112 if you need them.
              </Text>
            </View>
            {count === 0 && onOpenContacts && (
              <Button title="Add emergency contacts" kind="secondary" onPress={onOpenContacts} />
            )}
            <View style={styles.sosArea}>
              {status === 'ready' || status === 'ending' ? (
                <>
                  <SOSButton onPress={() => setConfirming(true)} />
                  <Text style={styles.caption}>You will be asked to confirm.</Text>
                </>
              ) : (
                <>
                  <ActivityIndicator size="large" color={colors.emergency} />
                  <Text style={styles.caption}>
                    {status === 'sending' ? 'SOS activating…' : 'Loading...'}
                  </Text>
                </>
              )}
            </View>
          </>
        )}

        <Button title="Call 112" kind="secondary" onPress={call112} />
      </ScrollView>

      <Modal visible={confirming} transparent animationType="slide" onRequestClose={() => setConfirming(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title}>Send SOS?</Text>
            <Text style={styles.body}>
              {count > 0
                ? 'Press Send when your SMS app opens.'
                : 'No contacts to message. SOS will still start.'}
            </Text>
            <Button
              title="Yes, send SOS"
              kind="danger"
              onPress={() => {
                setConfirming(false);
                sendSOS();
              }}
            />
            <Button title="Cancel" kind="secondary" onPress={() => setConfirming(false)} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, padding: 24, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  back: { width: 44, height: 44, justifyContent: 'center' },
  backText: { fontSize: 36, color: colors.foreground },
  title: { fontSize: 24, fontWeight: '700', color: colors.foreground },
  card: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 8 },
  notice: { backgroundColor: colors.warningBg, borderRadius: 16, padding: 16 },
  heading: { fontSize: 16, fontWeight: '600', color: colors.foreground },
  body: { fontSize: 15, lineHeight: 22, color: colors.foreground },
  caption: { fontSize: 13, color: colors.muted, textAlign: 'center' },
  sosArea: { flexGrow: 1, justifyContent: 'flex-end', gap: 12, paddingVertical: 8 },
  btn: { minHeight: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnOutline: { borderWidth: 1, borderColor: colors.primary },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { backgroundColor: colors.background, padding: 24, paddingBottom: 40, gap: 16, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
});
