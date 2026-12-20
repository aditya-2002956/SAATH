import { useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../../theme/colors';
import SOSButton from './SOSButton';
import { useSOS } from './useSOS';

function Button({ title, onPress, kind = 'primary' }) {
  const outline = kind === 'secondary';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.btn,
        kind === 'primary' && { backgroundColor: colors.primary },
        kind === 'danger' && { backgroundColor: colors.emergency },
        outline && styles.btnOutline,
        pressed && { opacity: 0.75 },
      ]}
    >
      <Text style={[styles.btnText, outline && { color: colors.primary }]}>{title}</Text>
    </Pressable>
  );
}

export default function SOSScreen({ onBack, onOpenContacts }) {
  const { status, alert, contacts, sendSOS, resend, endSOS } = useSOS();
  const [confirming, setConfirming] = useState(false);
  const count = contacts.length;
  const who = count === 0 ? 'emergency contacts' : count === 1 ? '1 emergency contact' : `${count} emergency contacts`;

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable onPress={onBack} hitSlop={12} accessibilityLabel="Back" style={styles.back}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
          <Text style={styles.title}>Emergency SOS</Text>
        </View>

        {status === 'active' && alert ? (
          <>
            <View style={[styles.card, { borderColor: colors.emergency }]}>
              <Text style={styles.heading}>Alert active</Text>
              <Text style={styles.body}>Started {new Date(alert.startedAt).toLocaleTimeString()}</Text>
              <Text style={styles.body}>
                {alert.smsResult === 'sent'
                  ? 'SMS sent.'
                  : alert.smsResult === 'failed'
                  ? 'The SMS app could not be opened. Your contacts have not been messaged.'
                  : 'Check your SMS app: the message goes only after you press Send.'}
              </Text>
              {alert.contacts.map((c) => (
                <Text key={c.phone} style={styles.body}>• {c.name} ({c.phone})</Text>
              ))}
              {!alert.point && <Text style={styles.body}>Location was not available.</Text>}
            </View>
            <Button title="I'm safe - tell my contacts" onPress={() => endSOS('resolved')} />
            <Button title="Open SOS message again" kind="secondary" onPress={resend} />
            <Button title="Stop without messaging" kind="secondary" onPress={() => endSOS('cancelled')} />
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
              {status === 'ready' ? (
                <>
                  <SOSButton onPress={() => setConfirming(true)} />
                  <Text style={styles.caption}>You will be asked to confirm.</Text>
                </>
              ) : (
                <>
                  <ActivityIndicator size="large" color={colors.emergency} />
                  <Text style={styles.caption}>
                    {status === 'sending' ? 'Getting your location...' : 'Loading...'}
                  </Text>
                </>
              )}
            </View>
          </>
        )}

        <Button title="Call 112" kind="secondary" onPress={() => Linking.openURL('tel:112')} />
      </ScrollView>

      <Modal visible={confirming} transparent animationType="slide" onRequestClose={() => setConfirming(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title}>Send SOS?</Text>
            <Text style={styles.body}>Your SMS app will open with the alert ready. Press Send there.</Text>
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
