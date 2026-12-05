import { supabase } from '../../lib/supabase';

// Database logging. Errors are returned as false so they never block an emergency.
export async function saveAlert(alert) {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return false;
    const { error } = await supabase.from('sos_alerts').upsert({
      id: alert.id,
      user_id: data.session.user.id,
      status: alert.status,
      started_at: alert.startedAt,
      ended_at: alert.endedAt ?? null,
      latitude: alert.point?.latitude ?? null,
      longitude: alert.point?.longitude ?? null,
    });
    return !error;
  } catch (e) {
    return false;
  }
}

export async function saveLocation(alert, point, isActive) {
  try {
    const row = {
      alert_id: alert.id,
      latitude: point.latitude,
      longitude: point.longitude,
      accuracy: point.accuracy,
    };
    let { error } = await supabase.from('sos_locations').insert(row);
    // If the alert was created while offline, create it now and retry once.
    // isActive() stops a late retry from re-opening an alert that has ended.
    if (error && isActive() && (await saveAlert(alert))) {
      ({ error } = await supabase.from('sos_locations').insert(row));
    }
    return !error;
  } catch (e) {
    return false;
  }
}
