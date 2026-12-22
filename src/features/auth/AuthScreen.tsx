import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors as themeColors } from '../../theme/colors';
import { radius, spacing } from '../../theme';
import { StatusBar } from 'expo-status-bar';
import { useAuth } from '../../providers/AuthProvider';

type ScreenMode = 'signIn' | 'signUp' | 'forgot';

function getErrorMessage(error: unknown) {
  const details = typeof error === 'object' && error !== null
    ? error as { message?: unknown; status?: unknown; code?: unknown }
    : undefined;
  const rawMessage = error instanceof Error
    ? error.message
    : typeof details?.message === 'string'
      ? details.message
      : '';
  const message = rawMessage.toLowerCase();
  const status = typeof details?.status === 'number' ? details.status : undefined;
  if (message.includes('invalid login') || message.includes('invalid_credentials')) {
    return 'That email or password did not match. Check your details and try again.';
  }
  if (message.includes('email not confirmed') || message.includes('email_not_confirmed')) {
    return 'Confirm your email from the message Supabase sent, then try signing in again.';
  }
  if (message.includes('already registered') || message.includes('user already registered')) {
    return 'An account already uses that email. Try signing in or resetting your password.';
  }
  if (message.includes('invalid api key') || message.includes('invalid api_key')) {
    return 'Supabase rejected the app key. Recheck the publishable key in .env and restart Expo.';
  }
  if (message.includes('password should be at least')) {
    return 'Choose a longer password and try again.';
  }
  if (message.includes('rate limit') || message.includes('too many requests')) {
    return 'There have been several attempts. Wait a little and try again.';
  }
  if (message.includes('network') || message.includes('fetch')) {
    return 'SAATH could not reach the sign-in service. Check your connection and try again.';
  }
  if (status === 400 || status === 401) {
    return 'Sign-in was rejected. If this is your first time, choose Create an account; otherwise check your password or reset it.';
  }
  if (status && status >= 500) {
    return 'Supabase sign-in is temporarily unavailable. Please try again shortly.';
  }
  if (rawMessage) {
    return `Sign-in failed: ${rawMessage}`;
  }
  return 'We could not complete that request. Check your connection and try again.';
}

export function AuthScreen() {
  const { isConfigured, signIn, signUp, resetPassword } = useAuth();
  const [mode, setMode] = useState<ScreenMode>('signIn');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const changeMode = (next: ScreenMode) => {
    setMode(next);
    setError('');
    setNotice('');
    setPassword('');
    setConfirmPassword('');
  };

  const submit = async () => {
    setError('');
    setNotice('');
    const cleanEmail = email.trim();
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

    if (!isConfigured) {
      setError('The team Supabase project is not configured on this device yet. Add the approved values from .env.example to a local .env file, then restart Expo.');
      return;
    }
    if (mode === 'signUp' && displayName.trim().length < 2) {
      setError('Enter your name so SAATH can greet you.');
      return;
    }
    if (!validEmail) {
      setError('Enter a valid email address.');
      return;
    }
    if (mode !== 'forgot' && password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }
    if (mode === 'signUp' && password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }

    setPending(true);
    try {
      if (mode === 'signIn') {
        await signIn(cleanEmail, password);
      } else if (mode === 'signUp') {
        const confirmationRequired = await signUp(displayName.trim(), cleanEmail, password);
        if (confirmationRequired) {
          setNotice('Your account request is ready. Check your email for the confirmation link, then return here to sign in.');
          setMode('signIn');
          setPassword('');
          setConfirmPassword('');
        }
      } else {
        await resetPassword(cleanEmail);
        setNotice('If an account uses that email, a password reset link is on its way.');
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setPending(false);
    }
  };

  const title = mode === 'signIn' ? 'Welcome back' : mode === 'signUp' ? 'Create your account' : 'Reset your password';
  const subtitle = mode === 'signIn'
    ? 'Sign in to reach your trusted contacts and safety tools.'
    : mode === 'signUp'
      ? 'Set up your private SAATH account.'
      : 'We’ll send a reset link if an account uses that email.';
  const buttonLabel = mode === 'signIn' ? 'Sign in' : mode === 'signUp' ? 'Create account' : 'Send reset link';

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brandBlock}>
            <View style={styles.brandMark} accessibilityElementsHidden>
              <View style={styles.markLine} />
              <View style={[styles.markLine, styles.markLineShort]} />
            </View>
            <Text style={styles.brand}>SAATH</Text>
            <Text style={styles.tagline}>Safety · Awareness · Assistance · Trusted Help</Text>
          </View>

          <View style={styles.formCard}>
            <Text style={styles.eyebrow}>YOUR SAFETY COMPANION</Text>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>

            {!isConfigured && (
              <View style={styles.setupNotice}>
                <Text style={styles.noticeTitle}>Connection setup needed</Text>
                <Text style={styles.noticeText}>The app is ready, but the shared Supabase URL and publishable key have not been added to this device.</Text>
              </View>
            )}

            {mode === 'signUp' && (
              <Field
                label="Name"
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="How should we greet you?"
                autoCapitalize="words"
                autoComplete="name"
                editable={!pending}
                returnKeyType="next"
              />
            )}

            <Field
              label="Email address"
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              editable={!pending}
              returnKeyType={mode === 'forgot' ? 'send' : 'next'}
              onSubmitEditing={mode === 'forgot' ? submit : undefined}
            />

            {mode !== 'forgot' && (
              <Field
                label="Password"
                value={password}
                onChangeText={setPassword}
                placeholder={mode === 'signUp' ? 'At least 8 characters' : 'Enter your password'}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoComplete={mode === 'signUp' ? 'new-password' : 'current-password'}
                textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
                editable={!pending}
                rightLabel={showPassword ? 'Hide' : 'Show'}
                onRightPress={() => setShowPassword((visible) => !visible)}
              />
            )}

            {mode === 'signUp' && (
              <Field
                label="Confirm password"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Enter it again"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
                editable={!pending}
                returnKeyType="done"
                onSubmitEditing={submit}
              />
            )}

            {error ? (
              <View style={styles.errorBox} accessibilityRole="alert">
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
            {notice ? (
              <View style={styles.noticeBox} accessibilityRole="alert">
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: pending }}
              disabled={pending}
              onPress={submit}
              style={({ pressed }) => [styles.primaryButton, pressed && !pending && styles.pressed, pending && styles.disabled]}
            >
              {pending ? <ActivityIndicator color={colors.textPrimary} /> : <Text style={styles.primaryButtonText}>{buttonLabel}</Text>}
            </Pressable>

            {mode === 'signIn' && (
              <Pressable onPress={() => changeMode('forgot')} hitSlop={8} style={styles.forgotLink}>
                <Text style={styles.linkText}>Forgot password?</Text>
              </Pressable>
            )}
          </View>

          <View style={styles.footer}>
            {mode === 'signIn' ? (
              <Text style={styles.footerText}>New to SAATH? <Text onPress={() => changeMode('signUp')} style={styles.linkText}>Create an account</Text></Text>
            ) : (
              <Text style={styles.footerText}>Already have an account? <Text onPress={() => changeMode('signIn')} style={styles.linkText}>Sign in</Text></Text>
            )}
            <Text style={styles.privacyNote}>Your location is not shared until you choose to use a feature that needs it.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({
  label,
  rightLabel,
  onRightPress,
  ...inputProps
}: React.ComponentProps<typeof TextInput> & {
  label: string;
  rightLabel?: string;
  onRightPress?: () => void;
}) {
  return (
    <View style={styles.fieldBlock}>
      <View style={styles.fieldLabelRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        {rightLabel && onRightPress ? (
          <Pressable accessibilityRole="button" onPress={onRightPress} hitSlop={8} style={styles.fieldActionButton}>
            <Text style={styles.fieldAction}>{rightLabel}</Text>
          </Pressable>
        ) : null}
      </View>
      <TextInput
        {...inputProps}
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        selectionColor={colors.primaryRed}
        accessibilityLabel={label}
        onSubmitEditing={inputProps.onSubmitEditing}
      />
    </View>
  );
}

const colors = {
  background: themeColors.background,
  surface: themeColors.surface,
  surfaceRaised: themeColors.surfaceSecondary,
  primaryRed: themeColors.primary,
  primaryText: themeColors.primaryText,
  emergencyText: themeColors.emergencyText,
  deepRed: themeColors.primaryMuted,
  textPrimary: themeColors.text,
  textSecondary: themeColors.textSecondary,
  textMuted: themeColors.textSecondary,
  border: themeColors.border,
  dangerSoft: themeColors.primarySurface,
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: colors.background },
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: spacing.x6, paddingTop: spacing.x6, paddingBottom: spacing.x8 },
  brandBlock: { alignItems: 'center', marginBottom: 30 },
  brandMark: { width: 38, height: 38, borderRadius: 13, backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, justifyContent: 'center', paddingHorizontal: 9, gap: 4, marginBottom: 12 },
  markLine: { height: 2, borderRadius: 2, backgroundColor: colors.primaryRed },
  markLineShort: { width: '65%' },
  brand: { color: colors.textPrimary, fontSize: 29, letterSpacing: 6, fontWeight: '700' },
  tagline: { color: colors.textMuted, fontSize: 10, letterSpacing: 1.1, marginTop: 8, textAlign: 'center' },
  formCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, padding: spacing.x6, gap: spacing.x4 },
  eyebrow: { color: colors.primaryRed, fontSize: 10, fontWeight: '700', letterSpacing: 1.5 },
  title: { color: colors.textPrimary, fontSize: 25, fontWeight: '700', marginTop: -8 },
  subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 21, marginTop: -8 },
  fieldBlock: { gap: 8 },
  fieldLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fieldActionButton: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  fieldAction: { color: colors.primaryText, fontSize: 12, fontWeight: '600' },
  input: { minHeight: 50, paddingHorizontal: 14, borderRadius: radius.input, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised, color: colors.textPrimary, fontSize: 15 },
  primaryButton: { minHeight: 52, borderRadius: radius.button, backgroundColor: colors.primaryRed, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  primaryButtonText: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  forgotLink: { alignSelf: 'center', minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
  linkText: { color: colors.primaryText, fontWeight: '700' },
  footer: { alignItems: 'center', gap: 16, marginTop: 22 },
  footerText: { color: colors.textSecondary, fontSize: 13, textAlign: 'center' },
  privacyNote: { color: colors.textMuted, fontSize: 11, lineHeight: 16, textAlign: 'center', maxWidth: 300 },
  errorBox: { backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.deepRed, padding: 12, borderRadius: 11 },
  errorText: { color: colors.emergencyText, fontSize: 13, lineHeight: 18 },
  setupNotice: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, padding: 12, borderRadius: 11, gap: 5 },
  noticeBox: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, padding: 12, borderRadius: 11 },
  noticeTitle: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
  noticeText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
});
