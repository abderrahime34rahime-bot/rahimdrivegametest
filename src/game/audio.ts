/**
 * Procedural Web Audio synthesizer for:
 * - Multi-layer 4-cylinder turbo engine with 6-speed gearbox & upshift callback
 * - Turbo spool whistle & blow-off valve ("psshhh / stututu")
 * - Exhaust backfire crackle pops (فرقعة الشطمة)
 * - Tire screech (صرير العجلات) on hard braking / high-speed lateral whip
 * - Doppler passing "whoosh" (صوت ووش) when weaving past traffic
 * - Dual-tone car horn / klaxon (كلاكسون)
 * - Guardrail scrape & layered crash impact
 *
 * Zero external audio assets — 100% Web Audio API.
 */
export interface AudioUpdateResult {
  upshifted: boolean;
  liftedOffHighRpm: boolean;
  newGear: number;
}

export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Engine layers
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscLow: OscillatorNode | null = null;
  private oscMid: OscillatorNode | null = null;
  private oscHarm: OscillatorNode | null = null;

  // Turbo spool whistle
  private turboGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboOsc2: OscillatorNode | null = null;
  private turboFilter: BiquadFilterNode | null = null;

  // Tire screech continuous noise + squeal harmonic
  private screechGain: GainNode | null = null;
  private screechNoise: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechTone: OscillatorNode | null = null;

  // Dual-tone car horn (klaxon)
  private hornGain: GainNode | null = null;
  private hornOscA: OscillatorNode | null = null;
  private hornOscB: OscillatorNode | null = null;
  private hornActive = false;

  private noiseBuffer: AudioBuffer | null = null;

  private volume = 0.75;
  private muted = false;
  private started = false;
  private activePlaying = false;

  // Dynamic engine state
  private currentGear = 1;
  private smoothRpm = 0.25;
  private boostPressure = 0;
  private wasPowering = false;
  private lastShiftTime = 0;
  private lastBlowOffTime = 0;
  private lastScrapeTime = 0;
  private lastWhooshTime = 0;

  public get gear(): number {
    return this.currentGear;
  }

  public setVolume(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted || !this.activePlaying ? 0 : this.volume * 0.44;
    this.masterGain.gain.setTargetAtTime(target, now, 0.055);
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.setupGraph();
      } catch {
        this.ctx = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // ignore autoplay restrictions
      });
    }
  }

  private setupGraph(): void {
    if (!this.ctx || this.started) return;
    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;
    this.masterGain.connect(ctx.destination);

    // Pre-generate 1.5s white noise buffer for blow-off, screech, whoosh, backfire & crash
    const sampleLen = Math.floor(ctx.sampleRate * 1.5);
    this.noiseBuffer = ctx.createBuffer(1, sampleLen, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < sampleLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // --- 4-layer engine chain ---
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 340;
    this.engineFilter.Q.value = 2.6;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.34;
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    // Layer 1: Sub bass cylinder punch
    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 32;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.42;
    this.oscSub.connect(subGain);
    subGain.connect(this.engineFilter);

    // Layer 2: Fundamental sawtooth roar
    this.oscLow = ctx.createOscillator();
    this.oscLow.type = 'sawtooth';
    this.oscLow.frequency.value = 64;
    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.52;
    this.oscLow.connect(lowGain);
    lowGain.connect(this.engineFilter);

    // Layer 3: Mid-range warmth
    this.oscMid = ctx.createOscillator();
    this.oscMid.type = 'triangle';
    this.oscMid.frequency.value = 128;
    const midGain = ctx.createGain();
    midGain.gain.value = 0.36;
    this.oscMid.connect(midGain);
    midGain.connect(this.engineFilter);

    // Layer 4: Raspy upper exhaust harmonic
    this.oscHarm = ctx.createOscillator();
    this.oscHarm.type = 'sawtooth';
    this.oscHarm.frequency.value = 192;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.16;
    this.oscHarm.connect(harmGain);
    harmGain.connect(this.engineFilter);

    // --- Turbocharger whistle chain ---
    this.turboFilter = ctx.createBiquadFilter();
    this.turboFilter.type = 'bandpass';
    this.turboFilter.frequency.value = 2200;
    this.turboFilter.Q.value = 3.4;

    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboFilter.connect(this.turboGain);
    this.turboGain.connect(this.masterGain);

    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 1750;
    const t1Gain = ctx.createGain();
    t1Gain.gain.value = 0.65;
    this.turboOsc.connect(t1Gain);
    t1Gain.connect(this.turboFilter);

    this.turboOsc2 = ctx.createOscillator();
    this.turboOsc2.type = 'triangle';
    this.turboOsc2.frequency.value = 3500;
    const t2Gain = ctx.createGain();
    t2Gain.gain.value = 0.24;
    this.turboOsc2.connect(t2Gain);
    t2Gain.connect(this.turboFilter);

    // --- Tire screech chain ---
    this.screechFilter = ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1950;
    this.screechFilter.Q.value = 7.5;

    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0;
    this.screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.masterGain);

    this.screechNoise = ctx.createBufferSource();
    this.screechNoise.buffer = this.noiseBuffer;
    this.screechNoise.loop = true;
    this.screechNoise.connect(this.screechFilter);

    this.screechTone = ctx.createOscillator();
    this.screechTone.type = 'sawtooth';
    this.screechTone.frequency.value = 1880;
    const stGain = ctx.createGain();
    stGain.gain.value = 0.08;
    this.screechTone.connect(stGain);
    stGain.connect(this.screechFilter);

    // --- Dual-tone Algerian car horn (klaxon) ---
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 2100;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    hornFilter.connect(this.hornGain);
    this.hornGain.connect(this.masterGain);

    this.hornOscA = ctx.createOscillator();
    this.hornOscA.type = 'sawtooth';
    this.hornOscA.frequency.value = 408;
    this.hornOscB = ctx.createOscillator();
    this.hornOscB.type = 'sawtooth';
    this.hornOscB.frequency.value = 514;
    this.hornOscA.connect(hornFilter);
    this.hornOscB.connect(hornFilter);

    this.oscSub.start();
    this.oscLow.start();
    this.oscMid.start();
    this.oscHarm.start();
    this.turboOsc.start();
    this.turboOsc2.start();
    this.screechNoise.start();
    this.screechTone.start();
    this.hornOscA.start();
    this.hornOscB.start();
    this.started = true;
  }

  public setHorn(active: boolean): void {
    this.hornActive = active;
    if (!this.ctx || !this.hornGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const target = active && !this.muted ? 0.34 : 0;
    this.hornGain.gain.setTargetAtTime(target, now, 0.015);
  }

  public update(
    dt: number,
    playing: boolean,
    speedKmh: number,
    throttling: boolean,
    braking: boolean,
    boosting: boolean,
    tireSlipIntensity: number,
  ): AudioUpdateResult {
    this.activePlaying = playing;
    const result: AudioUpdateResult = {
      upshifted: false,
      liftedOffHighRpm: false,
      newGear: this.currentGear,
    };

    if (!this.ctx || !this.started || this.ctx.state !== 'running') return result;

    this.applyMasterGain();
    if (!playing) {
      this.wasPowering = false;
      this.boostPressure = Math.max(0, this.boostPressure - dt * 2);
      this.screechGain!.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      if (!this.hornActive) {
        this.hornGain!.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      }
      return result;
    }

    const now = this.ctx.currentTime;

    // 6-speed gearbox thresholds (km/h)
    const maxSpeeds = [0, 52, 92, 134, 174, 212, 300];
    let targetGear = 1;
    for (let g = 1; g <= 6; g++) {
      if (speedKmh <= maxSpeeds[g]) {
        targetGear = g;
        break;
      }
      targetGear = 6;
    }

    if (targetGear > this.currentGear && now - this.lastShiftTime > 0.36) {
      this.lastShiftTime = now;
      result.upshifted = true;
      if (this.boostPressure > 0.42 && (throttling || boosting)) {
        this.triggerBlowOff(this.boostPressure * 0.65, true);
      }
    }
    this.currentGear = targetGear;
    result.newGear = targetGear;

    const gMin = maxSpeeds[targetGear - 1];
    const gMax = maxSpeeds[targetGear];
    const rawRatio = Math.max(
      0.18,
      Math.min(1.0, (speedKmh - gMin * 0.62) / Math.max(25, gMax - gMin * 0.62)),
    );

    const wantsPower = throttling || boosting;
    const loadBonus = wantsPower ? 0.16 : braking ? -0.11 : 0;
    const targetRpm = Math.max(0.16, Math.min(1.16, rawRatio + loadBonus));
    this.smoothRpm += (targetRpm - this.smoothRpm) * Math.min(1, dt * 8.8);

    // Slight organic cylinder flutter
    const vib = Math.sin(now * 44) * 1.1;
    const baseFreq = 46 + this.smoothRpm * 142 + (boosting ? 24 : 0) + vib;
    this.oscSub!.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.045);
    this.oscLow!.frequency.setTargetAtTime(baseFreq, now, 0.045);
    this.oscMid!.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.045);
    this.oscHarm!.frequency.setTargetAtTime(baseFreq * 3.01, now, 0.045);

    const filterTarget = (wantsPower ? 580 : 280) + this.smoothRpm * 660 + (boosting ? 260 : 0);
    this.engineFilter!.frequency.setTargetAtTime(filterTarget, now, 0.055);

    const engLevel = (wantsPower ? 0.44 : braking ? 0.2 : 0.27) + this.smoothRpm * 0.14;
    this.engineGain!.gain.setTargetAtTime(engLevel, now, 0.055);

    // Turbo spool pressure
    const boostTarget = wantsPower
      ? Math.min(1, 0.36 + (speedKmh / 215) * 0.64 + (boosting ? 0.3 : 0))
      : 0;
    this.boostPressure += (boostTarget - this.boostPressure) * Math.min(1, dt * (wantsPower ? 2.2 : 3.4));

    if (this.wasPowering && !wantsPower) {
      if (this.boostPressure > 0.3 && now - this.lastBlowOffTime > 0.42) {
        this.triggerBlowOff(this.boostPressure, false);
      }
      if (speedKmh >= 105) {
        result.liftedOffHighRpm = true;
      }
    }
    this.wasPowering = wantsPower;

    const spoolFreq = 1360 + this.boostPressure * 2700 + this.smoothRpm * 440;
    this.turboOsc!.frequency.setTargetAtTime(spoolFreq, now, 0.05);
    this.turboOsc2!.frequency.setTargetAtTime(spoolFreq * 1.91, now, 0.05);
    this.turboFilter!.frequency.setTargetAtTime(spoolFreq * 1.05, now, 0.05);
    const turboVol = this.boostPressure > 0.1 ? this.boostPressure * (boosting ? 0.21 : 0.12) : 0;
    this.turboGain!.gain.setTargetAtTime(turboVol, now, 0.05);

    // Tire screech based on braking + high-speed lateral slide
    const clampedSlip = Math.max(0, Math.min(1, tireSlipIntensity));
    const screechTarget = clampedSlip > 0.12 ? (clampedSlip - 0.12) * 0.26 : 0;
    this.screechFilter!.frequency.setTargetAtTime(1650 + clampedSlip * 720, now, 0.04);
    this.screechTone!.frequency.setTargetAtTime(1700 + clampedSlip * 640, now, 0.04);
    this.screechGain!.gain.setTargetAtTime(screechTarget, now, 0.045);

    return result;
  }

  public triggerBlowOff(strength = 0.85, shortShift = false): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.lastBlowOffTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(shortShift ? 3450 : 2950, now);
    filter.frequency.exponentialRampToValueAtTime(920, now + (shortShift ? 0.22 : 0.46));
    filter.Q.value = shortShift ? 4.4 : 3.1;

    const gain = this.ctx.createGain();
    const peak = Math.min(0.46, strength * (shortShift ? 0.25 : 0.36));
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.018);

    if (!shortShift && strength > 0.48) {
      gain.gain.setValueAtTime(peak * 0.42, now + 0.09);
      gain.gain.linearRampToValueAtTime(peak * 0.82, now + 0.14);
      gain.gain.setValueAtTime(peak * 0.28, now + 0.22);
      gain.gain.linearRampToValueAtTime(peak * 0.46, now + 0.27);
    }
    gain.gain.exponentialRampToValueAtTime(0.001, now + (shortShift ? 0.25 : 0.5));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + (shortShift ? 0.27 : 0.52));
  }

  /** Exhaust backfire crackle shot ("فرقعة الشطمة") */
  public playBackfirePop(strength = 1): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Sharp crack noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900 + Math.random() * 750, now);
    filter.frequency.exponentialRampToValueAtTime(190, now + 0.14);
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    const peak = Math.min(0.65, 0.42 * strength);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.18);

    // Exhaust tube low-end thump
    const thump = this.ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(130 + Math.random() * 45, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.12);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.35 * strength, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    thump.connect(tg);
    tg.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.14);
  }

  /** Fast Doppler passing "whoosh" when overtaking close to another car */
  public playWhoosh(intensity = 0.8): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastWhooshTime < 0.14) return;
    this.lastWhooshTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(1500, now);
    filter.frequency.exponentialRampToValueAtTime(480, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.34);

    const gain = this.ctx.createGain();
    const peak = Math.min(0.45, 0.28 * intensity + 0.12);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.065);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.38);
  }

  public playScrape(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastScrapeTime < 0.09) return;
    this.lastScrapeTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1850;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.12);
  }

  public playCrash(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.volume * 0.62, now);
    this.masterGain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);

    // Metallic crunch
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.72);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(1.0, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.84);

    // Glass/debris scatter high burst
    const src2 = this.ctx.createBufferSource();
    src2.buffer = this.noiseBuffer;
    const hf = this.ctx.createBiquadFilter();
    hf.type = 'highpass';
    hf.frequency.value = 3200;
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.45, now + 0.04);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    src2.connect(hf);
    hf.connect(g2);
    g2.connect(this.masterGain);
    src2.start(now + 0.04);
    src2.stop(now + 0.44);

    // Heavy chassis impact thud
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(120, now);
    thud.frequency.exponentialRampToValueAtTime(26, now + 0.38);
    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.88, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.44);
  }

  public dispose(): void {
    try {
      this.oscSub?.stop();
      this.oscLow?.stop();
      this.oscMid?.stop();
      this.oscHarm?.stop();
      this.turboOsc?.stop();
      this.turboOsc2?.stop();
      this.screechNoise?.stop();
      this.screechTone?.stop();
      this.hornOscA?.stop();
      this.hornOscB?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.started = false;
  }
}
