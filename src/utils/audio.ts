/**
 * Rugged industrial audio & haptic feedback for field drilling operations.
 * Works even in bright sunlight where screen visibility may be reduced.
 */

// The device's sound and vibration settings. App keeps them current, so a
// caller that does not pass `enabled` follows the setting (RF-188).
const feedback = { sound: true, vibration: true };
export function setFeedback(sound: boolean, vibration: boolean): void {
  feedback.sound = sound;
  feedback.vibration = vibration;
}

// Simple Web Audio API Synthesizer
let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

/**
 * Play a high-contrast industrial start beep (e.g. when START PIPE is pressed)
 */
export function playStartPipeSound(enabled = feedback.sound): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);

    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    // Ignore audio errors
  }
}

/**
 * Play an alert tone (e.g. for Breakdown or Water Strike)
 */
export function playAlertSound(enabled = feedback.sound): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(400, now);
    osc.frequency.setValueAtTime(300, now + 0.15);

    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.35);
  } catch {
    // Ignore audio errors
  }
}

/**
 * Trigger device haptic vibration if supported and vibration is on.
 * Beeps do not vibrate by themselves; callers vibrate separately.
 */
export function triggerVibration(pattern: number[] = [40], enabled = feedback.vibration): void {
  if (!enabled) return;
  try {
    if ('vibrate' in navigator) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration error
  }
}
