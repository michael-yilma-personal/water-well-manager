import assert from 'node:assert/strict';
import test from 'node:test';
import { playAlertSound, playStartPipeSound, setFeedback, triggerVibration } from './audio';

// RF-188: the sound and vibration settings are obeyed. A fake device counts
// tones started and vibrations; the audio context is cached, so it is shared.
const device = { tones: 0, vibrations: 0 };
const node = () => ({
  frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
  gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
  connect() {}, start() { device.tones++; }, stop() {},
});
class FakeAudioContext {
  state = 'running'; currentTime = 0; destination = {};
  createOscillator = node; createGain = node; resume() {}
}
Object.assign(globalThis, { window: { AudioContext: FakeAudioContext } });
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { vibrate: () => { device.vibrations++; return true; } },
});
const reset = () => Object.assign(device, { tones: 0, vibrations: 0 });

test('triggerVibration vibrates only when vibration is on', () => {
  reset();
  triggerVibration([40], false);
  assert.equal(device.vibrations, 0);
  triggerVibration([40], true);
  assert.equal(device.vibrations, 1);
});

test('with sound off the start and alert beeps play nothing', (t) => {
  reset();
  playStartPipeSound(false);
  playAlertSound(false);
  assert.deepEqual(device, { tones: 0, vibrations: 0 });
  // The app calls with no argument: the stored settings decide (RF-195).
  setFeedback(false, false);
  t.after(() => setFeedback(true, true));
  playStartPipeSound();
  playAlertSound();
  triggerVibration([12]);
  assert.deepEqual(device, { tones: 0, vibrations: 0 });
  playStartPipeSound(true); // proves the fake would have heard a beep
  assert.equal(device.tones, 1);
});

test('a beep does not vibrate by itself: vibration has its own setting', () => {
  reset();
  playStartPipeSound(true);
  playAlertSound(true);
  assert.equal(device.tones, 2);
  assert.equal(device.vibrations, 0);
});
