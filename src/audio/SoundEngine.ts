/**
 * Zero-dependency procedural Web Audio synthesizer for Sukuna's Shrine.
 * Gracefully no-ops in headless/test environments without AudioContext.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  private cleaveOsc: OscillatorNode | null = null;
  private cleaveOsc2: OscillatorNode | null = null;
  private cleaveGain: GainNode | null = null;
  private cleavePulseTimer = 0;

  private domainDroneOsc: OscillatorNode | null = null;
  private domainDroneGain: GainNode | null = null;

  // Adaptive Procedural Battle Music
  private musicEnabled = true;
  private musicIntensity: 'normal' | 'boss' | 'clash' = 'normal';
  private musicStep = 0;
  private musicTimer = 0;
  private musicDuckTimer = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
  }

  public toggleMusic(): boolean {
    this.musicEnabled = !this.musicEnabled;
    return this.musicEnabled;
  }

  public setMusicIntensity(intensity: 'normal' | 'boss' | 'clash'): void {
    this.musicIntensity = intensity;
  }

  public duckMusicForThermobaric(durationSec = 0.35): void {
    this.musicDuckTimer = Math.max(this.musicDuckTimer, durationSec);
  }

  public updateMusic(dt: number, isPlaying: boolean): void {
    if (this.musicDuckTimer > 0) {
      this.musicDuckTimer = Math.max(0, this.musicDuckTimer - dt);
      return;
    }
    if (!isPlaying || !this.musicEnabled || this.muted) return;
    const ctx = this.canPlay();
    if (!ctx) return;

    const stepInterval = this.musicIntensity === 'clash' ? 0.19 : this.musicIntensity === 'boss' ? 0.22 : 0.25;
    this.musicTimer += dt;
    if (this.musicTimer < stepInterval) return;
    this.musicTimer -= stepInterval;

    const now = ctx.currentTime;
    const step = this.musicStep++ % 16;

    // Dark D-minor pentatonic sub-bass & koto ostinato
    const bassNotes = [73.42, 73.42, 87.31, 73.42, 65.41, 73.42, 110.0, 98.0];
    if (step % 2 === 0) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bassNotes[(step / 2) % bassNotes.length], now);
      const vol = this.musicIntensity === 'clash' ? 0.065 : this.musicIntensity === 'boss' ? 0.055 : 0.04;
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    }

    // Taiko kick pulse on beats 0, 4, 8, 12 (and faster during boss/clash)
    if (step % 4 === 0 || (this.musicIntensity !== 'normal' && step % 4 === 2)) {
      const kick = ctx.createOscillator();
      const kGain = ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(115, now);
      kick.frequency.exponentialRampToValueAtTime(36, now + 0.12);
      kGain.gain.setValueAtTime(this.musicIntensity === 'clash' ? 0.12 : 0.08, now);
      kGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
      kick.connect(kGain).connect(ctx.destination);
      kick.start(now);
      kick.stop(now + 0.15);
    }

    // Koto/synth tension pluck on Boss & Clash intensity
    if (this.musicIntensity !== 'normal' && step % 2 === 1) {
      const kotoScale = [293.66, 349.23, 440.0, 523.25, 587.33, 440.0, 329.63, 293.66];
      const pluck = ctx.createOscillator();
      const pGain = ctx.createGain();
      pluck.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now);
      pluck.frequency.setValueAtTime(kotoScale[step % kotoScale.length], now);
      pGain.gain.setValueAtTime(0.025, now);
      pGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
      pluck.connect(lp).connect(pGain).connect(ctx.destination);
      pluck.start(now);
      pluck.stop(now + 0.16);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopCleaveHold();
      this.stopDomainAmbience();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.createNoiseBuffer();
      } catch {
        this.ctx = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        /* ignore autoplay rejection until next gesture */
      });
    }
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 1.2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  private canPlay(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  public playDismantle(pitchVar = 1): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Metallic blade transient sweep
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1450 * pitchVar, now);
    osc.frequency.exponentialRampToValueAtTime(210 * pitchVar, now + 0.14);

    const oscFilter = ctx.createBiquadFilter();
    oscFilter.type = 'bandpass';
    oscFilter.frequency.setValueAtTime(2100 * pitchVar, now);
    oscFilter.Q.value = 3.2;

    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.14, now + 0.012);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(oscFilter).connect(oscGain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);

    // Filtered white-noise air slice
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(3600 * pitchVar, now);
      filter.frequency.exponentialRampToValueAtTime(680 * pitchVar, now + 0.16);
      filter.Q.value = 1.6;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      noise.connect(filter).connect(gain).connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.19);
    }
  }

  public startCleaveHold(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    this.stopCleaveHold();

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.08);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.Q.value = 4.5;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(140, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(282, now);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);

    this.cleaveOsc = osc1;
    this.cleaveOsc2 = osc2;
    this.cleaveGain = gain;
    this.cleavePulseTimer = 0;
  }

  public updateCleaveHold(progress: number, dt: number): void {
    const ctx = this.canPlay();
    if (!ctx || !this.cleaveOsc || !this.cleaveOsc2 || !this.cleaveGain) return;

    const now = ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, progress));
    this.cleaveOsc.frequency.setTargetAtTime(140 + clamped * 440, now, 0.03);
    this.cleaveOsc2.frequency.setTargetAtTime(282 + clamped * 880, now, 0.03);
    this.cleaveGain.gain.setTargetAtTime(0.06 + clamped * 0.14, now, 0.04);

    // Subtle crystalline grid-line tightening ticks
    this.cleavePulseTimer += dt;
    const interval = Math.max(0.055, 0.19 - clamped * 0.13);
    if (this.cleavePulseTimer >= interval) {
      this.cleavePulseTimer = 0;
      const tick = ctx.createOscillator();
      const tickGain = ctx.createGain();
      tick.type = 'square';
      tick.frequency.setValueAtTime(980 + clamped * 1600, now);
      tick.frequency.exponentialRampToValueAtTime(320, now + 0.035);
      tickGain.gain.setValueAtTime(0.05, now);
      tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      tick.connect(tickGain).connect(ctx.destination);
      tick.start(now);
      tick.stop(now + 0.045);
    }
  }

  public stopCleaveHold(): void {
    if (this.cleaveGain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.cleaveGain.gain.cancelScheduledValues(now);
        this.cleaveGain.gain.setTargetAtTime(0.0001, now, 0.02);
      } catch {
        /* ignore */
      }
    }
    const o1 = this.cleaveOsc;
    const o2 = this.cleaveOsc2;
    this.cleaveOsc = null;
    this.cleaveOsc2 = null;
    this.cleaveGain = null;
    if (o1 && this.ctx) {
      try {
        o1.stop(this.ctx.currentTime + 0.05);
      } catch {
        /* ignore */
      }
    }
    if (o2 && this.ctx) {
      try {
        o2.stop(this.ctx.currentTime + 0.05);
      } catch {
        /* ignore */
      }
    }
  }

  public playCleaveDetonate(intensity = 1): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const power = 0.55 + 0.45 * Math.min(1, Math.max(0, intensity));

    // Sub-bass impact drop
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118 * power + 25, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.34);
    subGain.gain.setValueAtTime(0.42 * power, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    sub.connect(subGain).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.4);

    // Multi-layered dice-shatter burst
    if (this.noiseBuffer) {
      for (let i = 0; i < 3; i++) {
        const offset = i * 0.032;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;

        const filter = ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(1100 + i * 950, now + offset);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.linearRampToValueAtTime(0.24 * power * (1 - i * 0.2), now + offset + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.22);

        src.connect(filter).connect(gain).connect(ctx.destination);
        src.start(now + offset);
        src.stop(now + offset + 0.24);
      }
    }
  }

  public playArmorResist(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(410, now + 0.09);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playDash(): void {
    const ctx = this.canPlay();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.2);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.24);
  }

  public playDomainExpansion(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Deep ominous temple bell gong partials
    const partials = [110, 165, 224, 311, 442];
    partials.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 2.4);

      const amp = 0.22 / (idx + 1);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 2.5);

      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 2.6);
    });

    this.stopDomainAmbience();
    const drone = ctx.createOscillator();
    const droneGain = ctx.createGain();
    const droneFilter = ctx.createBiquadFilter();
    drone.type = 'sawtooth';
    drone.frequency.setValueAtTime(55, now);
    droneFilter.type = 'lowpass';
    droneFilter.frequency.setValueAtTime(160, now);
    droneGain.gain.setValueAtTime(0.001, now);
    droneGain.gain.linearRampToValueAtTime(0.09, now + 0.5);
    drone.connect(droneFilter).connect(droneGain).connect(ctx.destination);
    drone.start(now);

    this.domainDroneOsc = drone;
    this.domainDroneGain = droneGain;
  }

  public stopDomainAmbience(): void {
    if (this.domainDroneGain && this.ctx) {
      try {
        this.domainDroneGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.2);
      } catch {
        /* ignore */
      }
    }
    const d = this.domainDroneOsc;
    this.domainDroneOsc = null;
    this.domainDroneGain = null;
    if (d && this.ctx) {
      try {
        d.stop(this.ctx.currentTime + 0.5);
      } catch {
        /* ignore */
      }
    }
  }

  public playDomainSlash(): void {
    const ctx = this.canPlay();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const base = 1800 + Math.random() * 2000;
    filter.frequency.setValueAtTime(base, now);
    filter.frequency.exponentialRampToValueAtTime(base * 0.35, now + 0.08);
    filter.Q.value = 2.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.1);
  }

  public playFireCharge(): void {
    const ctx = this.canPlay();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(260, now);
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.38);
    filter.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.45);
  }

  public playFireExplosion(supercharged: boolean): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const dur = supercharged ? 0.95 : 0.62;

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(supercharged ? 110 : 88, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + dur);
    subGain.gain.setValueAtTime(supercharged ? 0.52 : 0.38, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(subGain).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + dur + 0.05);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(supercharged ? 2600 : 1800, now);
      filter.frequency.exponentialRampToValueAtTime(140, now + dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.36, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(now);
      src.stop(now + dur + 0.05);
    }
  }

  public playChantBeat(stage: number): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [220, 293.66, 392];
    const f = freqs[Math.min(2, Math.max(0, stage - 1))];

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 1.4, now + 0.18);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public playWorldSlash(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Spatial tear sub-drop
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(180, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.55);
    subGain.gain.setValueAtTime(0.38, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    sub.connect(subGain).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.62);

    // High crystalline severing screech
    const hi = ctx.createOscillator();
    const hiGain = ctx.createGain();
    hi.type = 'sine';
    hi.frequency.setValueAtTime(2800, now);
    hi.frequency.exponentialRampToValueAtTime(340, now + 0.35);
    hiGain.gain.setValueAtTime(0.2, now);
    hiGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    hi.connect(hiGain).connect(ctx.destination);
    hi.start(now);
    hi.stop(now + 0.4);
  }

  public playBlackFlash(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Iconic thunder-crack snap + deep bass impact
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(150, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.42);
    subGain.gain.setValueAtTime(0.55, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    sub.connect(subGain).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.48);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(4200, now);
      filter.Q.value = 1.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.28);
    }
  }

  public playThermobaricDetonation(): void {
    this.duckMusicForThermobaric(0.35);
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Stage 1: Vacuum oxygen inhale sweep (0.00 -> 0.34s)
    if (this.noiseBuffer) {
      const inhale = ctx.createBufferSource();
      inhale.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(180, now);
      filter.frequency.exponentialRampToValueAtTime(1400, now + 0.32);
      filter.Q.value = 1.8;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.3);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      inhale.connect(filter).connect(gain).connect(ctx.destination);
      inhale.start(now);
      inhale.stop(now + 0.36);
    }

    // Stage 2: Colossal Thermobaric Sub-Bass Boom + Roar (0.34s+)
    const boomAt = now + 0.34;
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135, boomAt);
    sub.frequency.exponentialRampToValueAtTime(22, boomAt + 1.45);
    subGain.gain.setValueAtTime(0.65, boomAt);
    subGain.gain.exponentialRampToValueAtTime(0.001, boomAt + 1.55);
    sub.connect(subGain).connect(ctx.destination);
    sub.start(boomAt);
    sub.stop(boomAt + 1.6);

    if (this.noiseBuffer) {
      const roar = ctx.createBufferSource();
      roar.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2400, boomAt);
      lp.frequency.exponentialRampToValueAtTime(160, boomAt + 1.6);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.55, boomAt);
      gain.gain.exponentialRampToValueAtTime(0.001, boomAt + 1.65);
      roar.connect(lp).connect(gain).connect(ctx.destination);
      roar.start(boomAt);
      roar.stop(boomAt + 1.7);
    }
  }

  public playSimpleDomainCounter(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crisp metallic katana/Limitless draw-slash chime
    const chime = ctx.createOscillator();
    const gain = ctx.createGain();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(1760, now);
    chime.frequency.exponentialRampToValueAtTime(880, now + 0.16);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    chime.connect(gain).connect(ctx.destination);
    chime.start(now);
    chime.stop(now + 0.2);

    const hi = ctx.createOscillator();
    const hiGain = ctx.createGain();
    hi.type = 'sine';
    hi.frequency.setValueAtTime(3520, now);
    hi.frequency.exponentialRampToValueAtTime(2100, now + 0.11);
    hiGain.gain.setValueAtTime(0.14, now);
    hiGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    hi.connect(hiGain).connect(ctx.destination);
    hi.start(now);
    hi.stop(now + 0.14);
  }
}
