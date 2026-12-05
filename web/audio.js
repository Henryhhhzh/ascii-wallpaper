// Replaces the original's fixed 125 bpm beat clock with the Mac's actual audio.
// The original pulsed on every beat with
//   kick  = 1 + 0.25*exp(-beat*3)*(1.5 on the downbeat)     -> how hard the ball shoves the lines
//   pulse = 0.75 + 0.55*exp(-beat*5)*(1.6 on the downbeat)  -> how bright the red line / channel glow
// Here, spikes in loudness re-trigger those envelopes (same decay speeds, bigger range),
// plus an overall "energy" that pumps brightness and glow, and shockwaves on strong hits.

const BEAT_SECONDS = 0.48;
const KICK_DECAY = 3 / BEAT_SECONDS;
const PULSE_DECAY = 5 / BEAT_SECONDS;
const ENERGY_DECAY = 4;
const KICK_RANGE = 0.9;
const PULSE_RANGE = 1.1;
const GAIN_DECAY = 0.997;
const NOISE_FLOOR = 0.012;
const ONSET_JUMP = 0.12;
const ONSET_MIN_GAP = 0.18;
const MAX_SHOCKWAVES = 4;
const SHOCKWAVE_LIFETIME = 2.5;

const raw = { level: 0, bass: 0, treble: 0 };
let peak = NOISE_FLOOR;

window.setAudio = (level, bass, treble) => {
  raw.level = level;
  raw.bass = bass;
  raw.treble = treble;
};

function createAudioState() {
  return { slow: 0, kickEnv: 0, pulseEnv: 0, energy: 0, lastOnset: -1, ripples: [] };
}

// Auto-gain: loudness divided by a slowly-falling peak, so quiet and loud songs both reach 1.
function loudness() {
  const mix = 0.65 * raw.bass + 0.35 * raw.level;
  peak = Math.max(peak * GAIN_DECAY, mix, NOISE_FLOOR);
  return Math.min(mix / peak, 1);
}

function updateAudio(state, now, dt) {
  const loud = loudness();
  const slow = state.slow + (loud - state.slow) * Math.min(dt * 4, 1);
  const jump = Math.max(loud - slow, 0);
  const hit = Math.min(0.35 * loud + 2.2 * jump, 1);

  const isOnset = jump > ONSET_JUMP && now - state.lastOnset > ONSET_MIN_GAP;
  const ripples = state.ripples.filter((r) => now - r.start < SHOCKWAVE_LIFETIME);
  if (isOnset) ripples.push({ start: now, strength: Math.min(0.5 + jump * 3, 1.5) });

  return {
    slow,
    kickEnv: Math.max(state.kickEnv * Math.exp(-dt * KICK_DECAY), hit),
    pulseEnv: Math.max(state.pulseEnv * Math.exp(-dt * PULSE_DECAY), hit),
    energy: Math.max(state.energy * Math.exp(-dt * ENERGY_DECAY), hit),
    lastOnset: isOnset ? now : state.lastOnset,
    ripples: ripples.slice(-MAX_SHOCKWAVES),
  };
}

function kickFrom(state) { return 1 + KICK_RANGE * state.kickEnv; }
function pulseFrom(state) { return 0.75 + PULSE_RANGE * state.pulseEnv; }
