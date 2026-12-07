
import { supabase } from '../../lib/supabase';

// Save an SOS alert to Supabase.
export async function saveAlert(alert) {
  try {
    const { data, error: sessionError } = await supabase.auth.getSession();

    if (sessionError) {
      console.error('Session error:', sessionError.message);
      return false;
    }

    if (!data.session) {
      console.log('SOS alert not saved: user is not logged in yet.');
      return false;
    }

    const { error } = await supabase.from('sos_alerts').upsert({
      id: alert.id,
      user_id: data.session.user.id,
      status: alert.status,
      started_at: alert.startedAt,
      ended_at: alert.endedAt ?? null,
      latitude: alert.point?.latitude ?? null,
      longitude: alert.point?.longitude ?? null,
    });

    if (error) {
      console.error('Could not save SOS alert:', error.message);
      return false;
    }

    return true;
  } catch (error) {
    console.error('Unexpected SOS alert error:', error);
    return false;
  }
}

// Save GPS location updates to Supabase.
export async function saveLocation(alert, point, isActive) {
  try {
    const row = {
      alert_id: alert.id,
      latitude: point.latitude,
      longitude: point.longitude,
      accuracy: point.accuracy,
    };

    const { error } = await supabase.from('sos_locations').insert(row);

    if (error) {
      console.error('Could not save location:', error.message);

      if (isActive() && (await saveAlert(alert))) {
        const { error: retryError } = await supabase
          .from('sos_locations')
          .insert(row);

        if (retryError) {
          console.error('Location retry failed:', retryError.message);
          return false;
        }

        return true;
      }

      return false;
    }

    return true;
  } catch (error) {
    console.error('Unexpected location error:', error);
    return false;
  }
}
