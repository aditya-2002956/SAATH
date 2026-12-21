import AsyncStorage from '@react-native-async-storage/async-storage';

// Location points of an SOS that is not in the database yet. They are kept on
// the phone, each list under its own alert id together with the alert's owner,
// and uploaded with their real time once the alert itself has been saved.
// Nothing exported from here ever throws.

const PREFIX = 'saath.sosPendingPoints.';
const BACKUP_PREFIX = 'saath.sosUnreadablePoints.';
const MAX_POINTS = 4000; // per SOS; about 16 hours of tracking
const BATCH = 100;

const fresh = new Map(); // alert id -> { owner, points } not stored yet

/** @type {Promise<unknown>} */
let work = Promise.resolve();
/**
 * Storage changes run one at a time.
 * @template T
 * @param {() => Promise<T>} job
 * @returns {Promise<T>}
 */
function inOrder(job) {
  const run = work.then(job);
  work = run.catch(() => {});
  return run;
}

const warn = (what, id, error) =>
  console.warn(`[SOS] ${what} (alert ${id})`, error?.code ?? '', error?.message ?? '');

// Throws if storage can't be read, so an unreadable list is never replaced.
async function read(id) {
  const json = await AsyncStorage.getItem(PREFIX + id);
  if (!json) return { owner: null, points: [] };
  try {
    const saved = JSON.parse(json);
    if (typeof saved?.owner === 'string' && Array.isArray(saved.points)) return saved;
  } catch (e) {
    // damaged; handled below
  }
  await AsyncStorage.setItem(`${BACKUP_PREFIX}${id}.${Date.now()}`, json);
  await AsyncStorage.removeItem(PREFIX + id);
  warn('waiting location points were damaged; the original was kept', id);
  return { owner: null, points: [] };
}

async function storeFresh(id) {
  const added = fresh.get(id);
  if (!added) return;
  const saved = await read(id);
  let points = [...saved.points, ...added.points];
  if (points.length > MAX_POINTS) {
    // Keep the whole route, less detailed, rather than dropping one end of it.
    warn('very many waiting location points; keeping every second one', id);
    const last = points.length - 1;
    points = points.filter((_, i) => i % 2 === 0 || i === last);
  }
  const count = added.points.length;
  await AsyncStorage.setItem(PREFIX + id, JSON.stringify({ owner: added.owner, points }));
  added.points.splice(0, count);
  if (!added.points.length) fresh.delete(id);
}

// Keep a point until its alert is in the database. If storing fails it stays
// in memory and is stored with the next one.
export async function queuePoint(id, owner, point) {
  const added = fresh.get(id) ?? { owner, points: [] };
  added.points.push({ ...point, recorded_at: new Date().toISOString() });
  fresh.set(id, added);
  try {
    await inOrder(() => storeFresh(id));
  } catch (e) {
    warn('a waiting location point could not be stored on the phone yet', id, e);
  }
}

const time = (point) => new Date(point.recorded_at).getTime();

async function uploadOne(supabase, id, canUpload) {
  for (;;) {
    const { owner, points } = await inOrder(async () => {
      await storeFresh(id);
      return read(id);
    });
    if (!points.length || !(await canUpload(id, owner))) return null;
    const batch = points.slice(0, BATCH);
    // A lost connection can hide that an earlier try did arrive: skip those.
    const { data, error: readError } = await supabase
      .from('sos_locations')
      .select('recorded_at')
      .eq('alert_id', id)
      .in('recorded_at', batch.map((point) => point.recorded_at));
    if (readError) return readError;
    const arrived = new Set((data ?? []).map(time));
    const rows = batch
      .filter((point) => !arrived.has(time(point)))
      .map((point) => ({ alert_id: id, ...point }));
    if (rows.length) {
      const { error } = await supabase.from('sos_locations').insert(rows);
      if (error) return error;
    }
    const done = new Set(batch.map(time));
    await inOrder(async () => {
      const now = await read(id);
      const left = now.points.filter((point) => !done.has(time(point)));
      if (left.length) await AsyncStorage.setItem(PREFIX + id, JSON.stringify({ ...now, points: left }));
      else await AsyncStorage.removeItem(PREFIX + id);
    });
  }
}

async function uploadAll(supabase, canUpload) {
  let problem = null;
  try {
    const keys = await AsyncStorage.getAllKeys();
    const stored = keys.filter((key) => key.startsWith(PREFIX)).map((key) => key.slice(PREFIX.length));
    for (const id of new Set([...stored, ...fresh.keys()])) {
      const error = await uploadOne(supabase, id, canUpload).catch((e) => e);
      if (error) {
        warn('waiting location points not uploaded; kept on the phone', id, error);
        problem = error;
      }
    }
  } catch (e) {
    problem = e;
  }
  return problem;
}

/** @type {Promise<any> | null} */
let uploading = null;
let again = false;

// Upload what canUpload(id, owner) allows. Points are removed from the phone
// only after the database accepted them. Resolves to the last error, or null.
export function uploadPoints(supabase, canUpload) {
  if (uploading) {
    again = true; // something may have become uploadable meanwhile
    return uploading;
  }
  uploading = (async () => {
    let problem;
    do {
      again = false;
      problem = await uploadAll(supabase, canUpload);
    } while (again && !problem);
    uploading = null;
    return problem;
  })();
  return uploading;
}
