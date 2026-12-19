// Synthesized subtle Web Audio API chimes (zero external audio dependencies)
let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, startOffset, duration, volume = 0.045, type = 'sine') {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playChime(kind, muted = false) {
  if (muted) return;
  try {
    switch (kind) {
      case 'cart':
        playTone(523.25, 0, 0.12, 0.045);
        playTone(659.25, 0.06, 0.14, 0.04);
        break;
      case 'wishlist':
        playTone(698.46, 0, 0.11, 0.035);
        playTone(880, 0.055, 0.16, 0.035);
        break;
      case 'otp':
        playTone(587.33, 0, 0.1, 0.04);
        playTone(783.99, 0.07, 0.12, 0.04);
        playTone(1046.5, 0.14, 0.22, 0.038);
        break;
      case 'success':
        playTone(523.25, 0, 0.13, 0.045);
        playTone(659.25, 0.08, 0.13, 0.045);
        playTone(783.99, 0.16, 0.28, 0.045);
        break;
      case 'refund':
        playTone(659.25, 0, 0.14, 0.04);
        playTone(523.25, 0.1, 0.18, 0.038);
        playTone(783.99, 0.22, 0.22, 0.035);
        break;
      case 'mic':
        playTone(740, 0, 0.09, 0.035);
        break;
      case 'error':
        playTone(260, 0, 0.16, 0.04, 'triangle');
        playTone(220, 0.1, 0.18, 0.035, 'triangle');
        break;
      default:
        playTone(520, 0, 0.1, 0.03);
    }
  } catch {
    // Audio playback safely ignored if browser blocks autoplay
  }
}
