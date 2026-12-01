class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private getCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    if (this.muted || typeof window === 'undefined') return;
    const ctx = this.getCtx();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      // Silent 1-sample warm-up buffer to unlock mobile/Chrome autoplay for opponent turns
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore unlock failures on restricted browsers
    }
  }

  playTone(freq: number, duration = 0.09, type: OscillatorType = 'sine', volume = 0.08, delay = 0) {
    const ctx = this.getCtx();
    if (!ctx) return;
    try {
      const startAt = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(volume, startAt);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + duration);
    } catch {
      // Ignore Web Audio autoplay restrictions
    }
  }

  move() {
    this.playTone(540, 0.065, 'triangle', 0.085);
  }

  // Ludo King wooden/marimba step pop (slightly ascending pitch per hop)
  ludoStep(stepIndex = 0) {
    const baseFreq = 480 + (stepIndex % 6) * 48;
    this.playTone(baseFreq, 0.06, 'triangle', 0.095);
    this.playTone(baseFreq * 1.5, 0.04, 'sine', 0.045, 0.012);
  }

  // Ludo King plastic cup dice rattle (clear and crisp for both player & opponent rolls)
  dice() {
    const clicks = [310, 440, 360, 560, 480, 660];
    clicks.forEach((freq, i) => {
      this.playTone(freq, 0.052, 'triangle', 0.085, i * 0.045);
    });
  }

  ludoDeploy() {
    this.playTone(523, 0.08, 'triangle', 0.09, 0);
    this.playTone(784, 0.11, 'sine', 0.08, 0.07);
  }

  ludoCapture() {
    this.playTone(620, 0.08, 'sawtooth', 0.06, 0);
    this.playTone(420, 0.1, 'triangle', 0.08, 0.07);
    this.playTone(260, 0.18, 'triangle', 0.09, 0.15);
  }

  ludoSafeHome() {
    [523, 659, 784, 1046].forEach((f, idx) => {
      this.playTone(f, 0.12, 'triangle', 0.09, idx * 0.065);
    });
  }

  ludoTick() {
    this.playTone(880, 0.045, 'sine', 0.05);
  }

  pickup() {
    this.playTone(680, 0.08, 'sine', 0.08);
    this.playTone(920, 0.1, 'sine', 0.07, 0.055);
  }

  win() {
    [523, 659, 784, 1046].forEach((f, idx) => {
      this.playTone(f, 0.16, 'triangle', 0.09, idx * 0.09);
    });
  }

  error() {
    this.playTone(190, 0.14, 'sawtooth', 0.05);
  }
}

export const soundFx = new SoundEngine();
