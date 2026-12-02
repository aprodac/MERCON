/**
 * One place for every haptic cue in both mobile apps.
 *
 * Call the cue by what happened, not by how it should feel, so the whole app
 * stays consistent:
 *
 *   haptics.tap()        a normal button press
 *   haptics.select()     a choice changed: tab, chip, toggle, segment, picker tick
 *   haptics.press()      a weighty action started: Start trip, Arrived, shutter, long-press
 *   haptics.heavy()      a serious action: SOS, cancel, delete confirm
 *   haptics.success()    something was saved / completed
 *   haptics.warning()    attention needed: late, delay reported, offline, permission off
 *   haptics.error()      something failed: save failed, wrong password, upload error
 *   haptics.refresh()    pull-to-refresh engaged
 *   haptics.notify()     a push/in-app notification arrived while the app is open
 *
 * Every cue is fire-and-forget and never throws: web, simulators and phones
 * without a haptic engine just do nothing. iOS and Android both respect the
 * phone's own "system haptics / touch vibration" setting.
 */
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

const enabled = Platform.OS === 'ios' || Platform.OS === 'android';

// Two cues landing in the same instant (a button tap followed by the
// "saved" success a few ms later on a fast network) feel like a stutter.
// Light cues are dropped if anything fired in the last MIN_GAP_MS; the
// notification cues (success / warning / error) always win.
const MIN_GAP_MS = 60;
let lastAt = 0;

function fire(run: () => Promise<void>, priority = false) {
  if (!enabled) return;
  const now = Date.now();
  if (!priority && now - lastAt < MIN_GAP_MS) return;
  lastAt = now;
  try {
    run().catch(() => {});
  } catch {
    // Native module missing (old dev client / Expo Go without it) — ignore.
  }
}

export const haptics = {
  tap: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  select: () => fire(() => Haptics.selectionAsync()),
  press: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  heavy: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), true),
  success: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), true),
  warning: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning), true),
  error: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error), true),
  refresh: () => fire(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft)),
  notify: () => fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), true),
};

export type HapticCue = keyof typeof haptics;

/** Wrap a pull-to-refresh handler so the pull gives a soft bump. */
export function withRefreshHaptic<A extends unknown[], R>(fn: (...args: A) => R) {
  return (...args: A): R => {
    haptics.refresh();
    return fn(...args);
  };
}

/** Wrap a press handler with a cue (default `tap`). */
export function withHaptic<A extends unknown[], R>(fn: ((...args: A) => R) | undefined, cue: HapticCue = 'tap') {
  return (...args: A): R | undefined => {
    haptics[cue]();
    return fn?.(...args);
  };
}
