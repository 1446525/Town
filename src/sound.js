// The game's sounds, made with the Web Audio API — no audio files to load.
//
// A browser only lets sound start after a tap or a key press, so the audio
// device is opened on the first gesture and every sound is skipped until then.

let context = null;
let master = null;
let noiseBuffer = null;

function unlock() {
  if (!context) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    context = new Audio();
    master = context.createGain();
    master.gain.value = 0.55;
    master.connect(context.destination);
  }
  if (context.state === 'suspended') context.resume().catch(() => {});
}

/// Opens the audio on the first tap or key press of the game.
export function startAudio() {
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

function whiteNoise() {
  if (noiseBuffer) return noiseBuffer;
  const length = Math.floor(context.sampleRate);
  noiseBuffer = context.createBuffer(1, length, context.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return noiseBuffer;
}

/// A soft footstep on the pavement: a muffled thud of filtered noise.
export function footstep() {
  if (!context || !master || context.state !== 'running') return;
  const now = context.currentTime;
  const source = context.createBufferSource();
  source.buffer = whiteNoise();
  source.playbackRate.value = 0.9 + Math.random() * 0.2;

  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 220 + Math.random() * 60;
  filter.Q.value = 1.1;

  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.35, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  source.start(now, Math.random() * 0.5, 0.2);
  source.stop(now + 0.2);
}

/// A whoosh: noise sweeping up and back down, like a swing flying past.
export function whoosh() {
  if (!context || !master || context.state !== 'running') return;
  const now = context.currentTime;
  const source = context.createBufferSource();
  source.buffer = whiteNoise();
  source.loop = true;

  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.4;
  filter.frequency.setValueAtTime(280, now);
  filter.frequency.exponentialRampToValueAtTime(1400, now + 0.28);
  filter.frequency.exponentialRampToValueAtTime(320, now + 0.62);

  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.5, now + 0.22);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  source.start(now);
  source.stop(now + 0.7);
}

/// A cheerful chime: a little rising run of bells with a bright overtone,
/// ringing out and fading away.
export function chime() {
  if (!context || !master || context.state !== 'running') return;
  const now = context.currentTime;
  const notes = [784, 1046.5, 1318.5, 1568];
  notes.forEach((frequency, index) => {
    const at = now + index * 0.09;
    const bell = context.createOscillator();
    bell.type = 'sine';
    bell.frequency.value = frequency;

    const overtone = context.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.value = frequency * 2.01;

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.22, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.1);

    const overGain = context.createGain();
    overGain.gain.setValueAtTime(0.0001, at);
    overGain.gain.exponentialRampToValueAtTime(0.06, at + 0.01);
    overGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);

    bell.connect(gain);
    gain.connect(master);
    overtone.connect(overGain);
    overGain.connect(master);

    bell.start(at);
    overtone.start(at);
    bell.stop(at + 1.2);
    overtone.stop(at + 0.6);
  });
}

/// Closes the audio device when the scene goes away.
export function stopAudio() {
  window.removeEventListener('pointerdown', unlock);
  window.removeEventListener('keydown', unlock);
  if (context) {
    context.close().catch(() => {});
    context = null;
    master = null;
    noiseBuffer = null;
  }
}
