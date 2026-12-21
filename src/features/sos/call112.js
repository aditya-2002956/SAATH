import { Alert, Linking } from 'react-native';

// Opens the phone's dialler with 112 filled in. The user must press Call.
export function call112() {
  Linking.openURL('tel:112').catch(() => {
    Alert.alert('Could not open the dialler', 'Dial 112 yourself.');
  });
}
