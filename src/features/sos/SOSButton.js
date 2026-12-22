import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme/colors';

// Member 1: reuse this on the Home dashboard.
export default function SOSButton({ onPress, label = 'SOS', hint = 'Tap to start' }) {
  return (
    <View style={styles.halo}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${hint}`}
        style={({ pressed }) => [styles.button, pressed && { opacity: 0.75 }]}
      >
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  halo: { alignSelf: 'center', padding: 12, borderRadius: 999, backgroundColor: colors.emergencyHalo },
  button: {
    width: 180, height: 180, borderRadius: 90, backgroundColor: colors.emergency,
    alignItems: 'center', justifyContent: 'center',
  },
  label: { color: colors.text, fontSize: 48, fontWeight: '700' },
  hint: { color: colors.text, fontSize: 14, fontWeight: '600' },
});
