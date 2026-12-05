import * as SMS from 'expo-sms';

// Opens the phone's SMS app with everything filled in. The user must press Send.
// result is 'sent', 'cancelled' or 'unknown' (Android always reports 'unknown').
export async function openSms(contacts, message) {
  if (!(await SMS.isAvailableAsync())) {
    throw new Error('This device cannot send SMS.');
  }
  const { result } = await SMS.sendSMSAsync(contacts.map((c) => c.phone), message);
  return result;
}
