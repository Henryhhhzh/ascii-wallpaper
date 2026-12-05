// Replaces the original's fixed 125 bpm beat clock with the Mac's actual audio.
// The original pulsed on every beat with
//   kick  = 1 + 0.25*exp(-beat*3)*(1.5 on the downbeat)     -> how hard the ball shoves the lines
//   pulse = 0.75 + 0.55*exp(-beat*5)*(1.6 on the downbeat)  -> how bright the red line / channel glow
// Here, spikes in loudness re-trigger those envelopes, and strong hits make the ball jump.

const BEAT_SECONDS = 0.48;
const KICK_DECAY = 3 / BEAT_SECONDS;
const PULSE_DECAY = 5 / BEAT_SECONDS;
const KICK_RANGE = 0.9;
const PULSE_RANGE = 1.1;
const GAIN_DECAY = 0.997;
const NOISE_FLOOR = 0.012;
const ONSET_JUMP = 0.12;
const ONSET_MIN_GAP = 0.18;

// Jump physics, in art pixels (the frame is 1080 tall).
const GRAVITY = 5200;
const JUMP_SPEED = 900;
const MAX_JUMP_STRENGTH = 1.5;
const LANDING_BOUNCE = 0.3;
// The currents follow the ball on a slightly loose spring, so they lag and wobble.
const FOLLOW_STIFFNESS = 140;
const FOLLOW_DAMPING = 11;

const raw = { level: 0, bass: 0, treble: 0 };
let peak = NOISE_FLOOR;

window.setAudio = (level, bass, treble) => {
  raw.level = level;
  raw.bass = bass;
  raw.treble = treble;
};

function createAudioState() {
  return {
    slow: 0, kickEnv: 0, pulseEnv: 0, lastOnset: -1,
    height: 0, velocity: 0, lift: 0, liftVelocity: 0,
  };
}

// Auto-gain: loudness divided by a slowly-falling peak, so quiet and loud songs both reach 1.
function loudness() {
  const mix = 0.65 * raw.bass + 0.35 * raw.level;
  peak = Math.max(peak * GAIN_DECAY, mix, NOISE_FLOOR);
  return Math.min(mix / peak, 1);
}

// Ball: a hit sets its upward speed, gravity pulls it back, small bounce on landing.
function stepBall(height, velocity, kick, dt) {
  const launched = Math.max(velocity, kick);
  const nextVelocity = launched - GRAVITY * dt;
  const nextHeight = height + nextVelocity * dt;
  if (nextHeight > 0) return { height: nextHeight, velocity: nextVelocity };
  const bounce = nextVelocity < -150 ? -nextVelocity * LANDING_BOUNCE : 0;
  return { height: 0, velocity: bounce };
}

// Currents: a damped spring pulling the field's lift toward the ball's height.
function stepFollow(lift, liftVelocity, target, dt) {
  const accel = FOLLOW_STIFFNESS * (target - lift) - FOLLOW_DAMPING * liftVelocity;
  const nextVelocity = liftVelocity + accel * dt;
  return { lift: lift + nextVelocity * dt, liftVelocity: nextVelocity };
}

function updateAudio(state, now, dt) {
  const loud = loudness();
  const slow = state.slow + (loud - state.slow) * Math.min(dt * 4, 1);
  const jump = Math.max(loud - slow, 0);
  const hit = Math.min(0.35 * loud + 2.2 * jump, 1);

  const isOnset = jump > ONSET_JUMP && now - state.lastOnset > ONSET_MIN_GAP;
  const kick = isOnset ? JUMP_SPEED * Math.min(0.5 + jump * 3, MAX_JUMP_STRENGTH) : 0;
  const ball = stepBall(state.height, state.velocity, kick, dt);
  const follow = stepFollow(state.lift, state.liftVelocity, ball.height, dt);

  return {
    slow,
    kickEnv: Math.max(state.kickEnv * Math.exp(-dt * KICK_DECAY), hit),
    pulseEnv: Math.max(state.pulseEnv * Math.exp(-dt * PULSE_DECAY), hit),
    lastOnset: isOnset ? now : state.lastOnset,
    ...ball,
    ...follow,
  };
}

function kickFrom(state) { return 1 + KICK_RANGE * state.kickEnv; }
function pulseFrom(state) { return 0.75 + PULSE_RANGE * state.pulseEnv; }
