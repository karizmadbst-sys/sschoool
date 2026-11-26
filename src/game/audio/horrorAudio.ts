export interface SpatialPos {
  x: number;
  y: number;
  z: number;
}

interface SpatialOptions {
  refDist?: number;
  maxDist?: number;
  rolloff?: number;
  reverbMix?: number;
  baseCutoffHz?: number;
}

export class HorrorAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private horrorBusGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbReturnGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private elevatorMotorOsc: OscillatorNode | null = null;
  private elevatorMotorGain: GainNode | null = null;
  private elevatorHumOsc: OscillatorNode | null = null;
  private elevatorHumGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private paused = false;
  private initialized = false;
  private lastHeartbeatAt = 0;
  private lastSlitherAt = 0;
  private lastSnakeBreathAt = 0;
  private lastHideBreathAt = 0;
  private activeVoiceEnds: number[] = [];

  // Listener coordinates & basis (updated zero-alloc per frame)
  private listenerX = 0;
  private listenerY = 1.65;
  private listenerZ = 42;
  private listenerFwdX = 0;
  private listenerFwdY = 0;
  private listenerFwdZ = -1;
  private listenerRightX = 1;
  private listenerRightY = 0;
  private listenerRightZ = 0;

  private canAllocateVoice(durationSec: number, priority = false): boolean {
    if (!this.ctx || this.muted) return false;
    const now = this.ctx.currentTime;
    let write = 0;
    for (let i = 0; i < this.activeVoiceEnds.length; i++) {
      if (this.activeVoiceEnds[i] > now) {
        this.activeVoiceEnds[write++] = this.activeVoiceEnds[i];
      }
    }
    this.activeVoiceEnds.length = write;
    const cap = priority ? 26 : 16;
    if (write >= cap) return false;
    this.activeVoiceEnds.push(now + Math.max(0.08, durationSec));
    return true;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.68, this.ctx.currentTime, 0.05);
    }
    if (mute) {
      this.silenceAmbient();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public silenceAmbient(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.droneGain) {
      this.droneGain.gain.setTargetAtTime(0, t, 0.05);
    }
    if (this.elevatorMotorGain) {
      this.elevatorMotorGain.gain.setTargetAtTime(0, t, 0.05);
    }
    if (this.elevatorHumGain) {
      this.elevatorHumGain.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  public stopActiveChaseAudio(): void {
    this.silenceAmbient();
    if (!this.ctx || !this.horrorBusGain) return;
    const t = this.ctx.currentTime;
    this.horrorBusGain.gain.setTargetAtTime(0, t, 0.045);
  }

  public setPausedState(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.silenceAmbient();
    } else if (this.ctx && this.horrorBusGain) {
      this.horrorBusGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.04);
    }
  }

  public updateListener(
    posX: number,
    posY: number,
    posZ: number,
    fwdX: number,
    fwdY: number,
    fwdZ: number,
    rightX: number,
    rightY: number,
    rightZ: number
  ): void {
    this.listenerX = posX;
    this.listenerY = posY;
    this.listenerZ = posZ;
    this.listenerFwdX = fwdX;
    this.listenerFwdY = fwdY;
    this.listenerFwdZ = fwdZ;
    this.listenerRightX = rightX;
    this.listenerRightY = rightY;
    this.listenerRightZ = rightZ;
  }

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.68;

    this.horrorBusGain = this.ctx.createGain();
    this.horrorBusGain.gain.value = this.paused ? 0 : 1.0;
    this.horrorBusGain.connect(this.masterGain);

    // Clean mastering safety limiter to prevent digital clipping when horror cues layer
    if (typeof this.ctx.createDynamicsCompressor === 'function') {
      this.masterCompressor = this.ctx.createDynamicsCompressor();
      this.masterCompressor.threshold.value = -8;
      this.masterCompressor.knee.value = 12;
      this.masterCompressor.ratio.value = 6;
      this.masterCompressor.attack.value = 0.004;
      this.masterCompressor.release.value = 0.16;
      this.masterGain.connect(this.masterCompressor);
      this.masterCompressor.connect(this.ctx.destination);
    } else {
      this.masterGain.connect(this.ctx.destination);
    }

    // Pre-generate 2.2 seconds of white noise
    const length = Math.floor(this.ctx.sampleRate * 2.2);
    this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Procedural stereo school corridor/atrium impulse response for realistic interior reverb
    try {
      const irLen = Math.floor(this.ctx.sampleRate * 1.4);
      const irBuffer = this.ctx.createBuffer(2, irLen, this.ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const chData = irBuffer.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          const tSec = i / this.ctx.sampleRate;
          const env = Math.exp(-tSec * 3.6);
          const raw = (Math.random() * 2 - 1) * env;
          // One-pole lowpass so concrete hallways sound natural and hollow without fizzy hiss
          lp = lp * 0.78 + raw * 0.22;
          chData[i] = lp * 0.42;
        }
        // Distinct wall/ceiling/floor early reflections
        const taps = ch === 0 ? [0.014, 0.031, 0.052, 0.079] : [0.017, 0.029, 0.058, 0.084];
        for (let tIdx = 0; tIdx < taps.length; tIdx++) {
          const sampleIdx = Math.min(irLen - 1, Math.floor(taps[tIdx] * this.ctx.sampleRate));
          chData[sampleIdx] += (tIdx % 2 === 0 ? 1 : -1) * (0.24 / (tIdx + 1));
        }
      }
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = irBuffer;
      this.reverbReturnGain = this.ctx.createGain();
      this.reverbReturnGain.gain.value = 0.24;
      this.reverbNode.connect(this.reverbReturnGain);
      this.reverbReturnGain.connect(this.horrorBusGain);
    } catch {
      this.reverbNode = null;
      this.reverbReturnGain = null;
    }

    // Pure harmonic-free sub-bass tension pulse (silent at rest; only fades in softly when the serpent is near)
    this.droneOsc = this.ctx.createOscillator();
    this.droneOsc.type = 'sine';
    this.droneOsc.frequency.value = 42;

    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0;

    this.droneOsc.connect(this.droneGain);
    this.droneGain.connect(this.horrorBusGain);
    this.droneOsc.start();

    // Dual-layer elevator hoist motor + mechanical shaft hum (modulated smoothly during travel)
    this.elevatorMotorOsc = this.ctx.createOscillator();
    this.elevatorMotorOsc.type = 'triangle';
    this.elevatorMotorOsc.frequency.value = 52;
    const motorFilter = this.ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 155;
    this.elevatorMotorGain = this.ctx.createGain();
    this.elevatorMotorGain.gain.value = 0;
    this.elevatorMotorOsc.connect(motorFilter);
    motorFilter.connect(this.elevatorMotorGain);
    this.elevatorMotorGain.connect(this.masterGain);
    this.elevatorMotorOsc.start();

    this.elevatorHumOsc = this.ctx.createOscillator();
    this.elevatorHumOsc.type = 'triangle';
    this.elevatorHumOsc.frequency.value = 104;
    const humFilter = this.ctx.createBiquadFilter();
    humFilter.type = 'bandpass';
    humFilter.frequency.value = 132;
    humFilter.Q.value = 2.0;
    this.elevatorHumGain = this.ctx.createGain();
    this.elevatorHumGain.gain.value = 0;
    this.elevatorHumOsc.connect(humFilter);
    humFilter.connect(this.elevatorHumGain);
    this.elevatorHumGain.connect(this.masterGain);
    this.elevatorHumOsc.start();

    this.initialized = true;
  }

  /**
   * Computes true 3D attenuation, floor-difference occlusion lowpass, stereo azimuth pan,
   * and reverb wet send. Returns false if emitter is beyond maxDist (skip node creation).
   */
  private createSpatialBus(
    worldPos: SpatialPos,
    opts: SpatialOptions = {}
  ): { input: AudioNode; gainFactor: number } | null {
    if (!this.ctx || !this.masterGain) return null;
    const refDist = opts.refDist ?? 3.5;
    const maxDist = opts.maxDist ?? 42;
    const rolloff = opts.rolloff ?? 1.15;
    const baseReverb = opts.reverbMix ?? 0.48;
    const baseCutoff = opts.baseCutoffHz ?? 6800;

    const dx = worldPos.x - this.listenerX;
    const dy = worldPos.y - this.listenerY;
    const dz = worldPos.z - this.listenerZ;
    const dist = Math.hypot(dx, dy, dz);
    if (dist >= maxDist) return null;

    // Distance rolloff + smooth tail fade to zero at maxDist
    const inv = refDist / (refDist + rolloff * Math.max(0, dist - refDist));
    const edgeT = Math.max(0, Math.min(1, (dist / maxDist - 0.72) / 0.28));
    const edgeFade = 1 - edgeT * edgeT * (3 - 2 * edgeT);
    const gainFactor = Math.max(0, Math.min(1, inv * edgeFade));
    if (gainFactor < 0.015) return null;
    if (!this.canAllocateVoice(0.85, false)) return null;

    // Floor occlusion & air absorption lowpass
    const floorDiff = Math.abs(dy);
    const invDist = dist > 0.05 ? 1 / dist : 0;
    const dotFwd =
      dist > 0.2
        ? (dx * this.listenerFwdX + dy * this.listenerFwdY + dz * this.listenerFwdZ) * invDist
        : 1;
    const behindFactor = dotFwd < 0 ? 0.68 : 1.0;
    const distFactor = 1 / (1 + dist * 0.075);
    const floorFactor = floorDiff >= 3.2 ? Math.max(0.22, 1 - floorDiff * 0.085) : 1.0;
    const cutoffHz = Math.max(360, baseCutoff * distFactor * floorFactor * behindFactor);

    const occFilter = this.ctx.createBiquadFilter();
    occFilter.type = 'lowpass';
    occFilter.frequency.value = cutoffHz;

    const distGain = this.ctx.createGain();
    distGain.gain.value = gainFactor;
    occFilter.connect(distGain);

    const pan =
      dist > 0.2
        ? Math.max(
            -1,
            Math.min(
              1,
              (dx * this.listenerRightX + dy * this.listenerRightY + dz * this.listenerRightZ) *
                invDist
            )
          )
        : 0;

    this.connectWithPan(distGain, pan);

    // Distant & off-floor sounds sit naturally in the concrete school reverb without overloading
    if (this.reverbNode) {
      const wetScale = Math.min(
        0.68,
        baseReverb * 0.72 + Math.min(0.28, dist * 0.01) + (floorDiff >= 3.2 ? 0.14 : 0)
      );
      const wetGain = this.ctx.createGain();
      wetGain.gain.value = wetScale;
      distGain.connect(wetGain);
      wetGain.connect(this.reverbNode);
    }

    return { input: occFilter, gainFactor };
  }

  public playFootstep(sprinting: boolean, crouching: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = crouching ? 320 : sprinting ? 780 : 520;
    filter.Q.value = 1.8;

    const gain = this.ctx.createGain();
    const vol = crouching ? 0.045 : sprinting ? 0.16 : 0.095;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t + (sprinting ? 0.11 : 0.14));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    if (this.reverbNode && sprinting) {
      const wet = this.ctx.createGain();
      wet.gain.value = 0.18;
      gain.connect(wet);
      wet.connect(this.reverbNode);
    }

    src.start(t);
    src.stop(t + 0.16);
  }

  public playFlashlightClick(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.035);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  public playDoor(opening: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 135 : 185, t);
    osc.frequency.exponentialRampToValueAtTime(opening ? 190 : 95, t + 0.28);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 440;
    filter.Q.value = 6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    if (this.reverbNode) {
      const wet = this.ctx.createGain();
      wet.gain.value = 0.25;
      gain.connect(wet);
      wet.connect(this.reverbNode);
    }
    osc.start(t);
    osc.stop(t + 0.34);
  }

  public playLockerDoor(opening: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;

    const latch = this.ctx.createOscillator();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(opening ? 520 : 280, t);
    latch.frequency.exponentialRampToValueAtTime(opening ? 210 : 88, t + 0.11);

    const latchGain = this.ctx.createGain();
    latchGain.gain.setValueAtTime(0.16, t);
    latchGain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    latch.connect(latchGain);
    latchGain.connect(this.masterGain);
    latch.start(t);
    latch.stop(t + 0.14);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(opening ? 950 : 620, t);
    filter.frequency.linearRampToValueAtTime(opening ? 640 : 380, t + 0.24);
    filter.Q.value = 3.2;

    const swingGain = this.ctx.createGain();
    swingGain.gain.setValueAtTime(0.001, t + 0.02);
    swingGain.gain.linearRampToValueAtTime(0.09, t + 0.06);
    swingGain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);

    src.connect(filter);
    filter.connect(swingGain);
    swingGain.connect(this.masterGain);
    src.start(t + 0.02);
    src.stop(t + 0.3);
  }

  public playLockerClank(): void {
    this.playLockerDoor(false);
  }

  public playKeycardPickup(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 987.77].forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gain = this.ctx.createGain();
      const start = t + idx * 0.065;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.32);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.35);
    });
  }

  public playElevatorButton(floorDigit = 1): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const click = this.ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1180, t);
    click.frequency.exponentialRampToValueAtTime(340, t + 0.03);
    const clickGain = this.ctx.createGain();
    clickGain.gain.setValueAtTime(0.14, t);
    clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    click.connect(clickGain);
    clickGain.connect(this.masterGain);
    click.start(t);
    click.stop(t + 0.045);

    const tone = this.ctx.createOscillator();
    tone.type = 'sine';
    tone.frequency.value = 540 + floorDigit * 85;
    const toneGain = this.ctx.createGain();
    toneGain.gain.setValueAtTime(0.001, t + 0.01);
    toneGain.gain.linearRampToValueAtTime(0.075, t + 0.03);
    toneGain.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
    tone.connect(toneGain);
    toneGain.connect(this.masterGain);
    tone.start(t + 0.01);
    tone.stop(t + 0.19);
  }

  public playElevatorDoor(opening: boolean, insideCabin = true): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const volScale = insideCabin ? 1.0 : 0.42;

    // Slow heavy steel door slide & geared rail friction (~1.55s)
    const railSrc = this.ctx.createBufferSource();
    railSrc.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(opening ? 240 : 410, t);
    filter.frequency.linearRampToValueAtTime(opening ? 460 : 190, t + 1.42);
    filter.Q.value = 3.1;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.13 * volScale, t + 0.16);
    gain.gain.linearRampToValueAtTime(0.095 * volScale, t + 1.25);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.56);
    railSrc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    if (this.reverbNode) {
      const wet = this.ctx.createGain();
      wet.gain.value = 0.28;
      gain.connect(wet);
      wet.connect(this.reverbNode);
    }
    railSrc.start(t);
    railSrc.stop(t + 1.6);

    // Subtle hydraulic actuator hum underneath
    const servo = this.ctx.createOscillator();
    servo.type = 'sawtooth';
    servo.frequency.setValueAtTime(opening ? 76 : 94, t);
    servo.frequency.linearRampToValueAtTime(opening ? 104 : 62, t + 1.4);
    const servoFilter = this.ctx.createBiquadFilter();
    servoFilter.type = 'lowpass';
    servoFilter.frequency.value = 185;
    const servoGain = this.ctx.createGain();
    servoGain.gain.setValueAtTime(0.001, t);
    servoGain.gain.linearRampToValueAtTime(0.055 * volScale, t + 0.14);
    servoGain.gain.exponentialRampToValueAtTime(0.001, t + 1.48);
    servo.connect(servoFilter);
    servoFilter.connect(servoGain);
    servoGain.connect(this.masterGain);
    servo.start(t);
    servo.stop(t + 1.52);

    // Heavy solenoid latch release / locking slam
    const clunkAt = opening ? t + 0.04 : t + 1.42;
    const clunk = this.ctx.createOscillator();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(142, clunkAt);
    clunk.frequency.exponentialRampToValueAtTime(42, clunkAt + 0.15);
    const clunkGain = this.ctx.createGain();
    clunkGain.gain.setValueAtTime(0.19 * volScale, clunkAt);
    clunkGain.gain.exponentialRampToValueAtTime(0.001, clunkAt + 0.17);
    clunk.connect(clunkGain);
    clunkGain.connect(this.masterGain);
    clunk.start(clunkAt);
    clunk.stop(clunkAt + 0.19);
  }

  public playElevatorChime(floor: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const notes = floor === 3 ? [740, 987.77] : floor === 2 ? [622.25, 830.61] : [554.37, 740];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t + idx * 0.2;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.72);
      osc.connect(gain);
      gain.connect(this.masterGain);
      if (this.reverbNode) {
        const wet = this.ctx.createGain();
        wet.gain.value = 0.34;
        gain.connect(wet);
        wet.connect(this.reverbNode);
      }
      osc.start(start);
      osc.stop(start + 0.76);
    });
  }

  public updateElevatorMotor(
    active: boolean,
    speedFrac: number,
    insideCabin: boolean,
    stalled = false
  ): void {
    if (
      !this.ctx ||
      !this.elevatorMotorOsc ||
      !this.elevatorMotorGain ||
      !this.elevatorHumOsc ||
      !this.elevatorHumGain
    ) {
      return;
    }
    const t = this.ctx.currentTime;
    const off = !active || stalled || this.muted;
    const targetGain = off ? 0 : (insideCabin ? 0.135 : 0.036) * Math.max(0.25, speedFrac);
    const targetFreq = 44 + speedFrac * 42;
    this.elevatorMotorGain.gain.setTargetAtTime(targetGain, t, 0.1);
    this.elevatorMotorOsc.frequency.setTargetAtTime(targetFreq, t, 0.1);

    const humGain = off ? 0 : (insideCabin ? 0.042 : 0.012) * Math.max(0.2, speedFrac);
    this.elevatorHumGain.gain.setTargetAtTime(humGain, t, 0.12);
    this.elevatorHumOsc.frequency.setTargetAtTime(92 + speedFrac * 36, t, 0.12);
  }

  public playElevatorCableCreak(worldPos: SpatialPos, tension = 0.8): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(worldPos, {
      refDist: 3.0,
      maxDist: 30,
      rolloff: 1.0,
      reverbMix: 0.62,
      baseCutoffHz: 3400,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Strained steel cable groan
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = 110 + Math.random() * 55;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.linearRampToValueAtTime(base * 0.68, t + 0.42);
    osc.frequency.linearRampToValueAtTime(base * 1.18, t + 0.95);

    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 340 + Math.random() * 140;
    filt.Q.value = 7.5;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11 * tension, t + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.05);

    osc.connect(filt);
    filt.connect(gain);
    gain.connect(bus.input);
    osc.start(t);
    osc.stop(t + 1.08);
  }

  public playElevatorBrakeClunk(insideCabin: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const scale = insideCabin ? 1.0 : 0.4;

    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(118, t);
    thud.frequency.exponentialRampToValueAtTime(28, t + 0.24);
    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.32 * scale, t);
    thudGain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(t);
    thud.stop(t + 0.3);

    const clang = this.ctx.createBufferSource();
    clang.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620, t);
    bp.frequency.exponentialRampToValueAtTime(180, t + 0.35);
    bp.Q.value = 4.2;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.18 * scale, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    clang.connect(bp);
    bp.connect(cg);
    cg.connect(this.masterGain);
    if (this.reverbNode) {
      const wet = this.ctx.createGain();
      wet.gain.value = 0.45;
      cg.connect(wet);
      wet.connect(this.reverbNode);
    }
    clang.start(t);
    clang.stop(t + 0.4);
  }

  public playElevatorPowerOutage(insideCabin: boolean, recovering: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const scale = insideCabin ? 1.0 : 0.35;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    if (!recovering) {
      osc.frequency.setValueAtTime(240, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.55);
    } else {
      osc.frequency.setValueAtTime(55, t);
      osc.frequency.exponentialRampToValueAtTime(195, t + 0.48);
    }
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14 * scale, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.62);

    // Relay/starter spark snap
    const snap = this.ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.16 * scale, t + (recovering ? 0.06 : 0));
    sg.gain.exponentialRampToValueAtTime(0.001, t + (recovering ? 0.16 : 0.09));
    snap.connect(hp);
    hp.connect(sg);
    sg.connect(this.masterGain);
    snap.start(t);
    snap.stop(t + 0.22);
  }

  // ---------------------------------------------------------------------------
  // 3D DISTANT HORROR SOUNDSCAPE (Spatialized with school reverb & floor occlusion)
  // ---------------------------------------------------------------------------
  public playDistantMetallicBang(pos: SpatialPos, intensity = 0.85): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 5,
      maxDist: 48,
      rolloff: 1.0,
      reverbMix: 0.78,
      baseCutoffHz: 5200,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Clanging metallic pipe / locker impact partials
    [245, 412, 695].forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * (0.94 + Math.random() * 0.12), t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.86, t + 0.9);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime((0.16 / (idx + 1)) * intensity, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.95 - idx * 0.18);
      osc.connect(g);
      g.connect(bus.input);
      osc.start(t);
      osc.stop(t + 1.0);
    });

    const hit = this.ctx.createBufferSource();
    hit.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(880, t);
    bp.frequency.exponentialRampToValueAtTime(220, t + 0.28);
    bp.Q.value = 3.0;
    const hg = this.ctx.createGain();
    hg.gain.setValueAtTime(0.24 * intensity, t);
    hg.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    hit.connect(bp);
    bp.connect(hg);
    hg.connect(bus.input);
    hit.start(t);
    hit.stop(t + 0.35);
  }

  public playDistantFootsteps(pos: SpatialPos, stepCount = 4): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 4,
      maxDist: 36,
      rolloff: 1.15,
      reverbMix: 0.68,
      baseCutoffHz: 1800,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    for (let i = 0; i < stepCount; i++) {
      const at = t + i * (0.42 + Math.random() * 0.08);
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 520 + Math.random() * 160;
      const g = this.ctx.createGain();
      const fade = 1 - i * 0.12;
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime(0.16 * fade, at + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.15);
      src.connect(filt);
      filt.connect(g);
      g.connect(bus.input);
      src.start(at);
      src.stop(at + 0.18);
    }
  }

  /**
   * Spatially moving running footsteps in a distant corridor: each stride allocates
   * its own 3D SpatialBus along startPos -> endPos so the runner audibly moves past or away.
   */
  public playDistantRunningFootsteps(
    startPos: SpatialPos,
    endPos: SpatialPos,
    stepCount = 8,
    stepIntervalSec = 0.235,
    intensity = 1.0
  ): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.paused || stepCount < 1) return;
    const t = this.ctx.currentTime;
    const volBoost = Math.max(0.5, Math.min(1.8, intensity));

    for (let i = 0; i < stepCount; i++) {
      const frac = stepCount === 1 ? 0 : i / (stepCount - 1);
      const stepPos: SpatialPos = {
        x: startPos.x + (endPos.x - startPos.x) * frac,
        y: startPos.y + (endPos.y - startPos.y) * frac,
        z: startPos.z + (endPos.z - startPos.z) * frac,
      };
      const bus = this.createSpatialBus(stepPos, {
        refDist: 4.5,
        maxDist: 42,
        rolloff: 1.04,
        reverbMix: 0.72,
        baseCutoffHz: 2600,
      });
      if (!bus) continue;

      const jitter = (i % 2 === 0 ? -0.012 : 0.012) + (Math.random() - 0.5) * 0.014;
      const at = Math.max(t, t + i * stepIntervalSec + jitter);
      const ampScale = (0.88 + (i % 2) * 0.12) * volBoost;

      // Crisp running heel impact
      const heel = this.ctx.createOscillator();
      heel.type = 'triangle';
      heel.frequency.setValueAtTime(124 + Math.random() * 18, at);
      heel.frequency.exponentialRampToValueAtTime(46, at + 0.065);
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.001, at);
      hg.gain.linearRampToValueAtTime(0.15 * ampScale, at + 0.008);
      hg.gain.exponentialRampToValueAtTime(0.001, at + 0.085);
      heel.connect(hg);
      hg.connect(bus.input);
      heel.start(at);
      heel.stop(at + 0.095);

      // Quick terrazzo sole scuff
      const scuff = this.ctx.createBufferSource();
      scuff.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 820 + (i % 2) * 140 + Math.random() * 90;
      bp.Q.value = 1.9;
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.001, at);
      sg.gain.linearRampToValueAtTime(0.12 * ampScale, at + 0.012);
      sg.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
      scuff.connect(bp);
      bp.connect(sg);
      sg.connect(bus.input);
      scuff.start(at);
      scuff.stop(at + 0.11);
    }
  }

  public playCorridorWhisper(pos: SpatialPos): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 3.5,
      maxDist: 28,
      rolloff: 1.1,
      reverbMix: 0.9,
      baseCutoffHz: 3600,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Two breathy formant sweeps resembling quiet disembodied whispers in an empty hallway
    [0, 0.52].forEach((offset, idx) => {
      if (!this.ctx || !this.noiseBuffer) return;
      const at = t + offset;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const f1 = this.ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(idx === 0 ? 1150 : 1480, at);
      f1.frequency.linearRampToValueAtTime(idx === 0 ? 780 : 940, at + 0.58);
      f1.Q.value = 6.5;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime(0.09, at + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.65);

      src.connect(f1);
      f1.connect(g);
      g.connect(bus.input);
      src.start(at);
      src.stop(at + 0.68);
    });
  }

  public playDistantSerpentGrowl(pos: SpatialPos, intensity = 0.85): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 6,
      maxDist: 56,
      rolloff: 0.9,
      reverbMix: 0.85,
      baseCutoffHz: 2600,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(62, t);
    osc.frequency.linearRampToValueAtTime(41, t + 1.35);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(320, t);
    lp.frequency.linearRampToValueAtTime(140, t + 1.35);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.24 * intensity, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.45);
    osc.connect(lp);
    lp.connect(g);
    g.connect(bus.input);
    osc.start(t);
    osc.stop(t + 1.5);

    const rasp = this.ctx.createBufferSource();
    rasp.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(640, t);
    bp.frequency.linearRampToValueAtTime(360, t + 1.2);
    bp.Q.value = 3.4;
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.001, t + 0.08);
    rg.gain.linearRampToValueAtTime(0.11 * intensity, t + 0.35);
    rg.gain.exponentialRampToValueAtTime(0.001, t + 1.3);
    rasp.connect(bp);
    bp.connect(rg);
    rg.connect(bus.input);
    rasp.start(t + 0.08);
    rasp.stop(t + 1.35);
  }

  public playClassroomNoise(pos: SpatialPos): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 4,
      maxDist: 38,
      rolloff: 1.1,
      reverbMix: 0.72,
      baseCutoffHz: 3200,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Wooden desk/chair scrape across tile floor
    const scrape = this.ctx.createOscillator();
    scrape.type = 'sawtooth';
    scrape.frequency.setValueAtTime(165, t);
    scrape.frequency.linearRampToValueAtTime(220, t + 0.22);
    scrape.frequency.linearRampToValueAtTime(135, t + 0.52);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 390;
    bp.Q.value = 5.0;

    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.001, t);
    sg.gain.linearRampToValueAtTime(0.14, t + 0.06);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
    scrape.connect(bp);
    bp.connect(sg);
    sg.connect(bus.input);
    scrape.start(t);
    scrape.stop(t + 0.62);

    // Subtle double wood knock afterwards
    [0.68, 0.86].forEach((off) => {
      if (!this.ctx) return;
      const at = t + off;
      const knock = this.ctx.createOscillator();
      knock.type = 'triangle';
      knock.frequency.setValueAtTime(210, at);
      knock.frequency.exponentialRampToValueAtTime(75, at + 0.08);
      const kg = this.ctx.createGain();
      kg.gain.setValueAtTime(0.12, at);
      kg.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
      knock.connect(kg);
      kg.connect(bus.input);
      knock.start(at);
      knock.stop(at + 0.12);
    });
  }

  public playPipeCreak(pos: SpatialPos): void {
    if (!this.ctx || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 3.5,
      maxDist: 32,
      rolloff: 1.1,
      reverbMix: 0.68,
      baseCutoffHz: 4000,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const startF = 290 + Math.random() * 140;
    osc.frequency.setValueAtTime(startF, t);
    osc.frequency.linearRampToValueAtTime(startF * 0.84, t + 0.45);
    osc.frequency.linearRampToValueAtTime(startF * 0.96, t + 0.85);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.085, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
    osc.connect(g);
    g.connect(bus.input);
    osc.start(t);
    osc.stop(t + 0.98);
  }

  public playElectricalBuzz(pos: SpatialPos, breakerTrip = false): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 3.5,
      maxDist: 30,
      rolloff: 1.1,
      reverbMix: 0.5,
      baseCutoffHz: 4600,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // 120Hz fluorescent ballast buzz
    const buzz = this.ctx.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.value = 120;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620;
    bp.Q.value = 2.8;
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.001, t);
    bg.gain.linearRampToValueAtTime(0.095, t + 0.04);
    bg.gain.setValueAtTime(0.075, t + (breakerTrip ? 0.32 : 0.48));
    bg.gain.exponentialRampToValueAtTime(0.001, t + (breakerTrip ? 0.44 : 0.72));
    buzz.connect(bp);
    bp.connect(bg);
    bg.connect(bus.input);
    buzz.start(t);
    buzz.stop(t + 0.75);

    // High-frequency spark crackle / breaker snap
    const snap = this.ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2200;
    const sg = this.ctx.createGain();
    const snapAt = breakerTrip ? t + 0.34 : t + 0.06;
    sg.gain.setValueAtTime(0.14, snapAt);
    sg.gain.exponentialRampToValueAtTime(0.001, snapAt + 0.08);
    snap.connect(hp);
    hp.connect(sg);
    sg.connect(bus.input);
    snap.start(snapAt);
    snap.stop(snapAt + 0.1);
  }

  /**
   * Realistic two-wire electrical short-circuit sound:
   * sudden high-voltage contact snap, irregular electrical spark crackles,
   * brief 60/120Hz shorted-mains buzz, and ceiling breaker trip clunk.
   */
  public playElectricalShortCircuit(pos: SpatialPos, intensity = 1.0): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.paused) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 7,
      maxDist: 54,
      rolloff: 0.85,
      reverbMix: 0.62,
      baseCutoffHz: 5600,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;
    const scale = Math.max(0.6, Math.min(1.6, intensity));

    // 1. Initial live-wire contact arc snap (sharp metallic spark transient, not an explosion)
    const snapOsc = this.ctx.createOscillator();
    snapOsc.type = 'triangle';
    snapOsc.frequency.setValueAtTime(980 * (intensity > 1.05 ? 1.12 : 1.0), t);
    snapOsc.frequency.exponentialRampToValueAtTime(190, t + 0.028);
    const snapGain = this.ctx.createGain();
    snapGain.gain.setValueAtTime(0.28 * scale, t);
    snapGain.gain.exponentialRampToValueAtTime(0.001, t + 0.036);
    snapOsc.connect(snapGain);
    snapGain.connect(bus.input);
    snapOsc.start(t);
    snapOsc.stop(t + 0.042);

    // 2. Irregular clustered micro-arc crackles (resembling two bare wires touching & sputtering)
    const sparkOffsets =
      intensity > 1.05
        ? [0.0, 0.028, 0.062, 0.098, 0.145, 0.21, 0.28, 0.36, 0.44, 0.51]
        : [0.0, 0.032, 0.058, 0.105, 0.145, 0.21, 0.275, 0.34];
    for (let i = 0; i < sparkOffsets.length; i++) {
      const at = t + sparkOffsets[i] + Math.random() * 0.012;
      const dur = 0.016 + (i % 3) * 0.008;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 + ((i * 530) % 2100), at);
      bp.Q.value = 3.2;

      const g = this.ctx.createGain();
      const peak = (i < 4 ? 0.22 - i * 0.025 : 0.13 - (i - 4) * 0.015) * scale;
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime(Math.max(0.04, peak), at + 0.002);
      g.gain.exponentialRampToValueAtTime(0.001, at + dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(bus.input);
      src.start(at, (i * 0.17) % 1.4, dur + 0.02);
      src.stop(at + dur + 0.01);
    }

    // 3. Brief 120Hz / 240Hz shorted transformer & ballast buzz with arc sputter
    const buzz120 = this.ctx.createOscillator();
    buzz120.type = 'sawtooth';
    buzz120.frequency.setValueAtTime(120, t + 0.01);
    buzz120.frequency.linearRampToValueAtTime(114, t + 0.36);
    buzz120.frequency.exponentialRampToValueAtTime(52, t + 0.78);

    const buzz60 = this.ctx.createOscillator();
    buzz60.type = 'triangle';
    buzz60.frequency.setValueAtTime(60, t + 0.01);
    buzz60.frequency.exponentialRampToValueAtTime(34, t + 0.78);

    const buzzFilter = this.ctx.createBiquadFilter();
    buzzFilter.type = 'bandpass';
    buzzFilter.frequency.setValueAtTime(720, t + 0.01);
    buzzFilter.frequency.exponentialRampToValueAtTime(210, t + 0.78);
    buzzFilter.Q.value = 2.2;

    const buzzGain = this.ctx.createGain();
    buzzGain.gain.setValueAtTime(0.001, t + 0.01);
    buzzGain.gain.linearRampToValueAtTime(0.14 * scale, t + 0.04);
    buzzGain.gain.setValueAtTime(0.11 * scale, t + 0.24);
    buzzGain.gain.exponentialRampToValueAtTime(0.001, t + 0.82);

    buzz120.connect(buzzFilter);
    buzz60.connect(buzzFilter);
    buzzFilter.connect(buzzGain);
    buzzGain.connect(bus.input);
    buzz120.start(t + 0.01);
    buzz60.start(t + 0.01);
    buzz120.stop(t + 0.85);
    buzz60.stop(t + 0.85);

    // 4. Heavy electrical relay / panel breaker trip clunk
    const tripAt = t + (intensity > 1.05 ? 0.38 : 0.26);
    const clunk = this.ctx.createOscillator();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(148, tripAt);
    clunk.frequency.exponentialRampToValueAtTime(42, tripAt + 0.12);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, tripAt);
    cg.gain.linearRampToValueAtTime(0.24 * scale, tripAt + 0.008);
    cg.gain.exponentialRampToValueAtTime(0.001, tripAt + 0.16);
    clunk.connect(cg);
    cg.connect(bus.input);
    clunk.start(tripAt);
    clunk.stop(tripAt + 0.18);
  }

  public playElectricalPowerCut(pos: SpatialPos): void {
    this.playElectricalShortCircuit(pos);
  }

  public playElectricalPowerRestore(pos: SpatialPos): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 8,
      maxDist: 55,
      rolloff: 0.78,
      reverbMix: 0.55,
      baseCutoffHz: 3000,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Crisp breaker re-engage click
    const click = this.ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(220, t);
    click.frequency.exponentialRampToValueAtTime(72, t + 0.075);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.14, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    click.connect(cg);
    cg.connect(bus.input);
    click.start(t);
    click.stop(t + 0.10);

    // Subtle smooth ballast warm-up hum that cleanly fades away
    const hum = this.ctx.createOscillator();
    hum.type = 'triangle';
    hum.frequency.setValueAtTime(64, t + 0.05);
    hum.frequency.linearRampToValueAtTime(120, t + 0.52);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 340;
    bp.Q.value = 1.8;
    const hg = this.ctx.createGain();
    hg.gain.setValueAtTime(0.001, t + 0.05);
    hg.gain.linearRampToValueAtTime(0.085, t + 0.25);
    hg.gain.exponentialRampToValueAtTime(0.001, t + 0.82);
    hum.connect(bp);
    bp.connect(hg);
    hg.connect(bus.input);
    hum.start(t + 0.05);
    hum.stop(t + 0.86);
  }

  /**
   * Distant, eerie alley-cat cry/yowl inside the darkened abandoned school.
   * Dual vocal-tract formants with subtle vibrato, attenuated smoothly at distance.
   */
  public playDistantCatCry(pos: SpatialPos, intensity = 0.85): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 6.5,
      maxDist: 52,
      rolloff: 0.9,
      reverbMix: 0.78,
      baseCutoffHz: 3200,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;
    const dur = 0.96;

    // Harmonic vocal source with feline plaintive rise-hold-fall contour + subtle vibrato
    const carrier = this.ctx.createOscillator();
    carrier.type = 'sawtooth';
    carrier.frequency.setValueAtTime(495, t);
    carrier.frequency.linearRampToValueAtTime(685, t + 0.22);
    carrier.frequency.linearRampToValueAtTime(640, t + 0.52);
    carrier.frequency.exponentialRampToValueAtTime(415, t + dur);

    const vib = this.ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.value = 6.4;
    const vibDepth = this.ctx.createGain();
    vibDepth.gain.setValueAtTime(4, t);
    vibDepth.gain.linearRampToValueAtTime(14, t + 0.35);
    vibDepth.gain.linearRampToValueAtTime(6, t + dur);
    vib.connect(vibDepth);
    vibDepth.connect(carrier.frequency);

    // Primary oral-cavity formant ("ee -> aa -> ow")
    const f1 = this.ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(920, t);
    f1.frequency.linearRampToValueAtTime(1380, t + 0.24);
    f1.frequency.linearRampToValueAtTime(790, t + dur);
    f1.Q.value = 4.8;

    // Secondary nasal resonance for authentic feline timbre
    const f2 = this.ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(2150, t);
    f2.frequency.linearRampToValueAtTime(1750, t + dur);
    f2.Q.value = 5.5;

    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.001, t);
    g1.gain.linearRampToValueAtTime(0.078 * intensity, t + 0.14);
    g1.gain.setValueAtTime(0.068 * intensity, t + 0.48);
    g1.gain.exponentialRampToValueAtTime(0.001, t + dur);

    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.001, t);
    g2.gain.linearRampToValueAtTime(0.028 * intensity, t + 0.16);
    g2.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.92);

    carrier.connect(f1);
    f1.connect(g1);
    g1.connect(bus.input);

    carrier.connect(f2);
    f2.connect(g2);
    g2.connect(bus.input);

    // Soft breathy rasp
    const breath = this.ctx.createBufferSource();
    breath.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, t);
    bp.Q.value = 3.2;
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.001, t);
    bg.gain.linearRampToValueAtTime(0.016 * intensity, t + 0.18);
    bg.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.85);
    breath.connect(bp);
    bp.connect(bg);
    bg.connect(bus.input);

    vib.start(t);
    carrier.start(t);
    breath.start(t);
    vib.stop(t + dur + 0.05);
    carrier.stop(t + dur + 0.05);
    breath.stop(t + dur + 0.05);
  }

  public playDistantDoorCreak(pos: SpatialPos, slamming = false): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 4,
      maxDist: 40,
      rolloff: 1.05,
      reverbMix: 0.76,
      baseCutoffHz: 3400,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    const creak = this.ctx.createOscillator();
    creak.type = 'sawtooth';
    creak.frequency.setValueAtTime(160, t);
    creak.frequency.linearRampToValueAtTime(235, t + 0.36);
    creak.frequency.linearRampToValueAtTime(128, t + 0.68);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 510;
    bp.Q.value = 7.2;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.001, t);
    cg.gain.linearRampToValueAtTime(0.11, t + 0.08);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
    creak.connect(bp);
    bp.connect(cg);
    cg.connect(bus.input);
    creak.start(t);
    creak.stop(t + 0.75);

    if (slamming) {
      const slamAt = t + 0.54;
      const slam = this.ctx.createOscillator();
      slam.type = 'triangle';
      slam.frequency.setValueAtTime(98, slamAt);
      slam.frequency.exponentialRampToValueAtTime(34, slamAt + 0.22);
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.28, slamAt);
      sg.gain.exponentialRampToValueAtTime(0.001, slamAt + 0.26);
      slam.connect(sg);
      sg.connect(bus.input);
      slam.start(slamAt);
      slam.stop(slamAt + 0.28);
    }
  }

  public playWallHeavyImpact(pos: SpatialPos, intensity = 0.9): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 5,
      maxDist: 44,
      rolloff: 0.95,
      reverbMix: 0.72,
      baseCutoffHz: 1800,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Massive structural sub-bass thump as if something enormous slammed behind the wall
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(68, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 0.45);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.001, t);
    sg.gain.linearRampToValueAtTime(0.45 * intensity, t + 0.016);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
    sub.connect(sg);
    sg.connect(bus.input);
    sub.start(t);
    sub.stop(t + 0.56);

    const rattle = this.ctx.createBufferSource();
    rattle.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(110, t + 0.4);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.24 * intensity, t);
    rg.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    rattle.connect(lp);
    lp.connect(rg);
    rg.connect(bus.input);
    rattle.start(t);
    rattle.stop(t + 0.45);
  }

  public playDistantScream(
    pos: SpatialPos,
    variant: 'unique_shriek' | 'trapped_cry' | 'muffled_plea' = 'unique_shriek',
    intensity = 1.0
  ): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.paused) return;
    const scale = Math.max(0.5, Math.min(1.65, intensity));
    const bus = this.createSpatialBus(pos, {
      refDist: 7.5,
      maxDist: 66,
      rolloff: 0.82,
      reverbMix: 0.94,
      baseCutoffHz: variant === 'muffled_plea' ? 1400 : 3600,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    if (variant === 'unique_shriek') {
      // One-shot haunting echoing human shriek + faint corridor echo tail
      [0, 0.42].forEach((echoOff, echoIdx) => {
        if (!this.ctx) return;
        const amp = (echoIdx === 0 ? 1.0 : 0.34) * scale;
        [512, 795, 1180].forEach((baseF, idx) => {
          if (!this.ctx) return;
          const at = t + echoOff;
          const osc = this.ctx.createOscillator();
          osc.type = idx === 2 ? 'triangle' : 'sawtooth';
          osc.frequency.setValueAtTime(baseF * 0.84, at);
          osc.frequency.linearRampToValueAtTime(baseF * 1.18, at + 0.19);
          osc.frequency.exponentialRampToValueAtTime(baseF * 0.52, at + 1.68);

          const formant = this.ctx.createBiquadFilter();
          formant.type = 'bandpass';
          formant.frequency.setValueAtTime(1060 + idx * 380, at);
          formant.frequency.linearRampToValueAtTime(610 + idx * 190, at + 1.58);
          formant.Q.value = 5.6;

          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.001, at);
          g.gain.linearRampToValueAtTime((idx === 0 ? 0.145 : idx === 1 ? 0.082 : 0.04) * amp, at + 0.12);
          g.gain.exponentialRampToValueAtTime(0.001, at + 1.75);

          osc.connect(formant);
          formant.connect(g);
          g.connect(bus.input);
          osc.start(at);
          osc.stop(at + 1.8);
        });
      });
      return;
    }

    // Trapped desperate voice cries / muffled pleas behind walls or closed classrooms
    const bursts = variant === 'trapped_cry' ? [0, 0.72] : [0, 0.58];
    bursts.forEach((off, bIdx) => {
      if (!this.ctx || !this.noiseBuffer) return;
      const at = t + off;
      const baseF = variant === 'trapped_cry' ? (bIdx === 0 ? 410 : 355) : 290;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(baseF * 0.92, at);
      osc.frequency.linearRampToValueAtTime(baseF * 1.09, at + 0.16);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.68, at + 0.52);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(variant === 'trapped_cry' ? 920 : 620, at);
      bp.frequency.linearRampToValueAtTime(520, at + 0.5);
      bp.Q.value = 4.6;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime((variant === 'trapped_cry' ? 0.125 : 0.095) * scale, at + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.56);
      osc.connect(bp);
      bp.connect(g);
      g.connect(bus.input);
      osc.start(at);
      osc.stop(at + 0.6);
    });
  }

  public playDraggingSound(pos: SpatialPos): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 4.5,
      maxDist: 38,
      rolloff: 1.05,
      reverbMix: 0.72,
      baseCutoffHz: 2200,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Two slow heavy floor-drag pulls (wet cloth/metal scraping concrete)
    [0, 1.05].forEach((off, idx) => {
      if (!this.ctx || !this.noiseBuffer) return;
      const at = t + off;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(240 + idx * 40, at);
      bp.frequency.linearRampToValueAtTime(420, at + 0.35);
      bp.frequency.linearRampToValueAtTime(175, at + 0.88);
      bp.Q.value = 2.4;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime(0.18, at + 0.16);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.92);

      src.connect(bp);
      bp.connect(g);
      g.connect(bus.input);
      src.start(at);
      src.stop(at + 0.96);
    });
  }

  public playDistantFallingDebris(pos: SpatialPos): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 4,
      maxDist: 36,
      rolloff: 1.08,
      reverbMix: 0.74,
      baseCutoffHz: 4200,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Scattered plaster & ceiling grit cascade
    [0, 0.11, 0.24, 0.42].forEach((off, idx) => {
      if (!this.ctx || !this.noiseBuffer) return;
      const at = t + off;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1250 - idx * 170, at);
      bp.Q.value = 2.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime(idx === 1 ? 0.22 : 0.14, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      src.connect(bp);
      bp.connect(g);
      g.connect(bus.input);
      src.start(at);
      src.stop(at + 0.24);
    });
  }

  public playDarkBreathing(pos: SpatialPos, intensity = 1.0): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || this.paused) return;
    const scale = Math.max(0.6, Math.min(1.6, intensity));
    const bus = this.createSpatialBus(pos, {
      refDist: 2.8,
      maxDist: 22,
      rolloff: 1.2,
      reverbMix: 0.58,
      baseCutoffHz: 2500,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Uncanny slow rasp inhale + exhale right in the dark near the player
    [0, 0.78].forEach((off, idx) => {
      if (!this.ctx || !this.noiseBuffer) return;
      const at = t + off;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(idx === 0 ? 480 : 390, at);
      bp.frequency.linearRampToValueAtTime(idx === 0 ? 610 : 280, at + 0.56);
      bp.Q.value = 3.2;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime((idx === 0 ? 0.11 : 0.13) * scale, at + 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.68);

      src.connect(bp);
      bp.connect(g);
      g.connect(bus.input);
      src.start(at);
      src.stop(at + 0.72);
    });
  }

  public playScratchingSound(pos: SpatialPos): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 3.5,
      maxDist: 28,
      rolloff: 1.15,
      reverbMix: 0.64,
      baseCutoffHz: 5400,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // 3 irregular rapid claw/nail scrapes along plaster or metal
    for (let i = 0; i < 3; i++) {
      const at = t + i * (0.21 + Math.random() * 0.08);
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1650 + i * 260, at);
      bp.frequency.linearRampToValueAtTime(980, at + 0.16);
      bp.Q.value = 5.4;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, at);
      g.gain.linearRampToValueAtTime(0.16, at + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.18);

      src.connect(bp);
      bp.connect(g);
      g.connect(bus.input);
      src.start(at);
      src.stop(at + 0.2);
    }
  }

  public playUnnaturalGroan(pos: SpatialPos): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 5,
      maxDist: 44,
      rolloff: 1.0,
      reverbMix: 0.84,
      baseCutoffHz: 1400,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(74, t);
    osc.frequency.linearRampToValueAtTime(52, t + 0.9);
    osc.frequency.linearRampToValueAtTime(42, t + 1.75);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, t);
    lp.frequency.linearRampToValueAtTime(115, t + 1.75);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.85);

    osc.connect(lp);
    lp.connect(g);
    g.connect(bus.input);
    osc.start(t);
    osc.stop(t + 1.9);
  }

  public playFallingObjectImpact(pos: SpatialPos, isChair = true): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 3.5,
      maxDist: 34,
      rolloff: 1.1,
      reverbMix: 0.72,
      baseCutoffHz: 4600,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Initial wooden/object tip clatter + main floor slam + subtle settle bounce
    const hits = isChair ? [0.06, 0.28, 0.42] : [0.02, 0.16];
    hits.forEach((off, idx) => {
      if (!this.ctx || !this.noiseBuffer) return;
      const at = t + off;
      const thud = this.ctx.createOscillator();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(idx === 1 ? 145 : 210, at);
      thud.frequency.exponentialRampToValueAtTime(48, at + 0.14);

      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(idx === 1 ? 0.32 : 0.18, at);
      tg.gain.exponentialRampToValueAtTime(0.001, at + 0.17);
      thud.connect(tg);
      tg.connect(bus.input);
      thud.start(at);
      thud.stop(at + 0.19);

      const clatter = this.ctx.createBufferSource();
      clatter.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = idx === 1 ? 680 : 1050;
      bp.Q.value = 2.6;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(idx === 1 ? 0.24 : 0.12, at);
      cg.gain.exponentialRampToValueAtTime(0.001, at + 0.18);
      clatter.connect(bp);
      bp.connect(cg);
      cg.connect(bus.input);
      clatter.start(at);
      clatter.stop(at + 0.2);
    });
  }

  public playVentilationNoise(pos: SpatialPos): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 3.5,
      maxDist: 30,
      rolloff: 1.12,
      reverbMix: 0.65,
      baseCutoffHz: 3800,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    // Hollow metallic duct draft
    const draft = this.ctx.createBufferSource();
    draft.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(280, t);
    bp.frequency.linearRampToValueAtTime(460, t + 0.45);
    bp.frequency.linearRampToValueAtTime(220, t + 1.05);
    bp.Q.value = 4.2;

    const dg = this.ctx.createGain();
    dg.gain.setValueAtTime(0.001, t);
    dg.gain.linearRampToValueAtTime(0.14, t + 0.18);
    dg.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    draft.connect(bp);
    bp.connect(dg);
    dg.connect(bus.input);
    draft.start(t);
    draft.stop(t + 1.15);

    // Light sheet-metal duct rattle tap
    const tap = this.ctx.createOscillator();
    tap.type = 'triangle';
    tap.frequency.setValueAtTime(340, t + 0.24);
    tap.frequency.exponentialRampToValueAtTime(140, t + 0.36);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.12, t + 0.24);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    tap.connect(tg);
    tg.connect(bus.input);
    tap.start(t + 0.24);
    tap.stop(t + 0.4);
  }

  public playWaterDrip(pos: SpatialPos): void {
    if (!this.ctx || this.muted) return;
    const bus = this.createSpatialBus(pos, {
      refDist: 2.8,
      maxDist: 22,
      rolloff: 1.2,
      reverbMix: 0.78,
      baseCutoffHz: 4800,
    });
    if (!bus) return;
    const t = this.ctx.currentTime;

    const drop = this.ctx.createOscillator();
    drop.type = 'sine';
    const f0 = 960 + Math.random() * 260;
    drop.frequency.setValueAtTime(f0, t);
    drop.frequency.exponentialRampToValueAtTime(f0 * 1.48, t + 0.055);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    drop.connect(g);
    g.connect(bus.input);
    drop.start(t);
    drop.stop(t + 0.11);
  }

  public playDistantThunder(pos?: SpatialPos): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const targetInput: AudioNode = pos
      ? this.createSpatialBus(pos, {
          refDist: 10,
          maxDist: 90,
          rolloff: 0.7,
          reverbMix: 0.72,
          baseCutoffHz: 850,
        })?.input ?? this.masterGain
      : this.masterGain;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220, t);
    lp.frequency.exponentialRampToValueAtTime(68, t + 2.0);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.25);
    g.gain.linearRampToValueAtTime(0.15, t + 0.85);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.15);

    src.connect(lp);
    lp.connect(g);
    g.connect(targetInput);
    src.start(t);
    src.stop(t + 2.2);
  }

  public playSnakeHiss(intensity = 0.8): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3200, t);
    filter.frequency.linearRampToValueAtTime(2100, t + 0.65);
    filter.Q.value = 3.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.24 * intensity, t + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.72);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    if (this.reverbNode) {
      const wet = this.ctx.createGain();
      wet.gain.value = 0.25;
      gain.connect(wet);
      wet.connect(this.reverbNode);
    }
    src.start(t);
    src.stop(t + 0.75);
  }

  public playAlertSting(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    [110, 116.54, 233.08].forEach((freq) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, t);
      filter.frequency.exponentialRampToValueAtTime(280, t + 0.9);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.95);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.0);
    });
  }

  public playGazeSting(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(78, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.55);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, t);
    filter.frequency.exponentialRampToValueAtTime(140, t + 0.55);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.58);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  public prepareCaptureAudio(): void {
    this.silenceAmbient();
    if (!this.ctx || !this.horrorBusGain) return;
    const t = this.ctx.currentTime;
    this.horrorBusGain.gain.cancelScheduledValues(t);
    this.horrorBusGain.gain.setTargetAtTime(this.paused ? 0 : 1.0, t, 0.03);
  }

  public playCaptureCue(
    cue:
      | 'grab_impact'
      | 'rear_hiss'
      | 'closeup_breath'
      | 'jaw_unhinge'
      | 'strike_lunge'
      | 'jaw_snap'
      | 'swallow_breath'
      | 'gulp'
      | 'final_hiss',
    gulpIdx = 0
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (!this.canAllocateVoice(1.2, true)) return;
    const t = this.ctx.currentTime;

    if (cue === 'grab_impact') {
      // Sudden physical grab slam & panicked air jolt as Phase 1 initiates
      const hit = this.ctx.createOscillator();
      hit.type = 'triangle';
      hit.frequency.setValueAtTime(142, t);
      hit.frequency.exponentialRampToValueAtTime(30, t + 0.26);
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.001, t);
      hg.gain.linearRampToValueAtTime(0.48, t + 0.012);
      hg.gain.exponentialRampToValueAtTime(0.001, t + 0.30);
      hit.connect(hg);
      hg.connect(this.masterGain);
      hit.start(t);
      hit.stop(t + 0.32);

      const jolt = this.ctx.createBufferSource();
      jolt.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(980, t);
      bp.frequency.exponentialRampToValueAtTime(210, t + 0.28);
      bp.Q.value = 1.5;
      const jg = this.ctx.createGain();
      jg.gain.setValueAtTime(0.001, t);
      jg.gain.linearRampToValueAtTime(0.34, t + 0.014);
      jg.gain.exponentialRampToValueAtTime(0.001, t + 0.30);
      jolt.connect(bp);
      bp.connect(jg);
      jg.connect(this.masterGain);
      jolt.start(t);
      jolt.stop(t + 0.32);
      return;
    }

    if (cue === 'rear_hiss') {
      // Threatening deep chest growl + fierce predatory hiss as the serpent rears up
      this.playSnakeHiss(1.35);
      const sub = this.ctx.createOscillator();
      sub.type = 'sawtooth';
      sub.frequency.setValueAtTime(94, t);
      sub.frequency.linearRampToValueAtTime(50, t + 1.15);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(350, t);
      lp.frequency.exponentialRampToValueAtTime(140, t + 1.15);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.34, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
      sub.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      sub.start(t);
      sub.stop(t + 1.25);
      return;
    }

    if (cue === 'closeup_breath') {
      // Heavy close-range serpentine inhalation & low throat rasp right in front of camera
      const breath = this.ctx.createBufferSource();
      breath.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, t);
      bp.frequency.linearRampToValueAtTime(310, t + 0.85);
      bp.Q.value = 2.4;
      const bg = this.ctx.createGain();
      bg.gain.setValueAtTime(0.001, t);
      bg.gain.linearRampToValueAtTime(0.28, t + 0.22);
      bg.gain.exponentialRampToValueAtTime(0.001, t + 0.92);
      breath.connect(bp);
      bp.connect(bg);
      bg.connect(this.masterGain);
      breath.start(t);
      breath.stop(t + 0.95);

      const sub = this.ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(54, t);
      sub.frequency.linearRampToValueAtTime(42, t + 0.85);
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.001, t);
      sg.gain.linearRampToValueAtTime(0.22, t + 0.18);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.90);
      sub.connect(sg);
      sg.connect(this.masterGain);
      sub.start(t);
      sub.stop(t + 0.94);
      return;
    }

    if (cue === 'jaw_unhinge') {
      // Dislocating ligament creak + deep predatory growl undertone + wet saliva parting hiss
      const creak = this.ctx.createOscillator();
      creak.type = 'sawtooth';
      creak.frequency.setValueAtTime(155, t);
      creak.frequency.linearRampToValueAtTime(98, t + 0.55);
      const cbp = this.ctx.createBiquadFilter();
      cbp.type = 'bandpass';
      cbp.frequency.setValueAtTime(420, t);
      cbp.frequency.linearRampToValueAtTime(240, t + 0.65);
      cbp.Q.value = 4.4;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.001, t);
      cg.gain.linearRampToValueAtTime(0.24, t + 0.08);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
      creak.connect(cbp);
      cbp.connect(cg);
      cg.connect(this.masterGain);
      creak.start(t);
      creak.stop(t + 0.76);

      // Deep predatory growling throat vibration while jaws widen in close-up
      const growl = this.ctx.createOscillator();
      growl.type = 'sawtooth';
      growl.frequency.setValueAtTime(64, t + 0.10);
      growl.frequency.linearRampToValueAtTime(42, t + 1.22);
      const glp = this.ctx.createBiquadFilter();
      glp.type = 'lowpass';
      glp.frequency.setValueAtTime(260, t + 0.10);
      glp.frequency.linearRampToValueAtTime(165, t + 1.22);
      const gg = this.ctx.createGain();
      gg.gain.setValueAtTime(0.001, t + 0.10);
      gg.gain.linearRampToValueAtTime(0.27, t + 0.36);
      gg.gain.exponentialRampToValueAtTime(0.001, t + 1.28);
      growl.connect(glp);
      glp.connect(gg);
      gg.connect(this.masterGain);
      growl.start(t + 0.10);
      growl.stop(t + 1.32);

      // Wet mucus / saliva parting squelch + airy open-gullet hiss
      const wet = this.ctx.createBufferSource();
      wet.buffer = this.noiseBuffer;
      const wbp = this.ctx.createBiquadFilter();
      wbp.type = 'bandpass';
      wbp.frequency.setValueAtTime(760, t + 0.14);
      wbp.frequency.linearRampToValueAtTime(2400, t + 0.52);
      wbp.frequency.linearRampToValueAtTime(1250, t + 1.18);
      wbp.Q.value = 3.1;
      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.001, t + 0.12);
      wg.gain.linearRampToValueAtTime(0.28, t + 0.36);
      wg.gain.exponentialRampToValueAtTime(0.001, t + 1.26);
      wet.connect(wbp);
      wbp.connect(wg);
      wg.connect(this.masterGain);
      wet.start(t + 0.12);
      wet.stop(t + 1.30);
      return;
    }

    if (cue === 'strike_lunge') {
      // Explosive air rush + deep predator roar on the forward lunge
      const rush = this.ctx.createBufferSource();
      rush.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(340, t);
      bp.frequency.exponentialRampToValueAtTime(1950, t + 0.24);
      bp.frequency.exponentialRampToValueAtTime(420, t + 0.72);
      bp.Q.value = 1.3;
      const rg = this.ctx.createGain();
      rg.gain.setValueAtTime(0.001, t);
      rg.gain.linearRampToValueAtTime(0.42, t + 0.14);
      rg.gain.exponentialRampToValueAtTime(0.001, t + 0.76);
      rush.connect(bp);
      bp.connect(rg);
      rg.connect(this.masterGain);
      rush.start(t);
      rush.stop(t + 0.78);

      const roar = this.ctx.createOscillator();
      roar.type = 'sawtooth';
      roar.frequency.setValueAtTime(78, t);
      roar.frequency.linearRampToValueAtTime(118, t + 0.2);
      roar.frequency.exponentialRampToValueAtTime(48, t + 0.75);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.001, t);
      og.gain.linearRampToValueAtTime(0.32, t + 0.08);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.78);
      roar.connect(lp);
      lp.connect(og);
      og.connect(this.masterGain);
      roar.start(t);
      roar.stop(t + 0.8);
      return;
    }

    if (cue === 'jaw_snap') {
      // Violent bone-heavy jaw slam + wet crunch
      const slam = this.ctx.createOscillator();
      slam.type = 'triangle';
      slam.frequency.setValueAtTime(160, t);
      slam.frequency.exponentialRampToValueAtTime(34, t + 0.26);
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.001, t);
      sg.gain.linearRampToValueAtTime(0.5, t + 0.015);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      slam.connect(sg);
      sg.connect(this.masterGain);
      slam.start(t);
      slam.stop(t + 0.36);

      const snap = this.ctx.createBufferSource();
      snap.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1150, t);
      bp.frequency.exponentialRampToValueAtTime(170, t + 0.28);
      bp.Q.value = 1.6;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, t);
      ng.gain.linearRampToValueAtTime(0.46, t + 0.012);
      ng.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      snap.connect(bp);
      bp.connect(ng);
      ng.connect(this.masterGain);
      snap.start(t);
      snap.stop(t + 0.38);
      return;
    }

    if (cue === 'swallow_breath') {
      // Wet heavy serpentine exhalation & throat rumble inside the darkened gullet
      const exhale = this.ctx.createBufferSource();
      exhale.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(420, t);
      bp.frequency.linearRampToValueAtTime(210, t + 0.62);
      bp.Q.value = 2.2;
      const eg = this.ctx.createGain();
      eg.gain.setValueAtTime(0.001, t);
      eg.gain.linearRampToValueAtTime(0.26, t + 0.14);
      eg.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
      exhale.connect(bp);
      bp.connect(eg);
      eg.connect(this.masterGain);
      exhale.start(t);
      exhale.stop(t + 0.72);

      const rumble = this.ctx.createOscillator();
      rumble.type = 'sawtooth';
      rumble.frequency.setValueAtTime(48, t);
      rumble.frequency.linearRampToValueAtTime(34, t + 0.65);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 160;
      const rg = this.ctx.createGain();
      rg.gain.setValueAtTime(0.001, t);
      rg.gain.linearRampToValueAtTime(0.22, t + 0.12);
      rg.gain.exponentialRampToValueAtTime(0.001, t + 0.68);
      rumble.connect(lp);
      lp.connect(rg);
      rg.connect(this.masterGain);
      rumble.start(t);
      rumble.stop(t + 0.70);
      return;
    }

    if (cue === 'final_hiss') {
      // Chilling drawn-out final serpent hiss reverberating into blackness
      const hiss = this.ctx.createBufferSource();
      hiss.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2800, t);
      hp.frequency.exponentialRampToValueAtTime(900, t + 0.95);
      hp.Q.value = 2.6;
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.001, t);
      hg.gain.linearRampToValueAtTime(0.28, t + 0.08);
      hg.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
      hiss.connect(hp);
      hp.connect(hg);
      hg.connect(this.masterGain);
      if (this.reverbNode) {
        const wet = this.ctx.createGain();
        wet.gain.value = 0.42;
        hg.connect(wet);
        wet.connect(this.reverbNode);
      }
      hiss.start(t);
      hiss.stop(t + 1.05);
      return;
    }

    // cue === 'gulp': Visceral wet throat contraction & deep peristaltic swallow pulse
    const peakFreq = gulpIdx === 0 ? 132 : gulpIdx === 1 ? 104 : 82;
    const peakGain = gulpIdx === 0 ? 0.44 : gulpIdx === 1 ? 0.38 : 0.32;
    const gulp = this.ctx.createOscillator();
    gulp.type = 'sine';
    gulp.frequency.setValueAtTime(peakFreq, t);
    gulp.frequency.exponentialRampToValueAtTime(28, t + 0.42);
    const gg = this.ctx.createGain();
    gg.gain.setValueAtTime(0.001, t);
    gg.gain.linearRampToValueAtTime(peakGain, t + 0.045);
    gg.gain.exponentialRampToValueAtTime(0.001, t + 0.46);
    gulp.connect(gg);
    gg.connect(this.masterGain);
    gulp.start(t);
    gulp.stop(t + 0.48);

    const wet = this.ctx.createBufferSource();
    wet.buffer = this.noiseBuffer;
    const wbp = this.ctx.createBiquadFilter();
    wbp.type = 'bandpass';
    wbp.frequency.setValueAtTime(620 - gulpIdx * 110, t);
    wbp.frequency.exponentialRampToValueAtTime(210, t + 0.38);
    wbp.Q.value = 2.8;
    const wg = this.ctx.createGain();
    wg.gain.setValueAtTime(0.001, t);
    wg.gain.linearRampToValueAtTime(0.24, t + 0.05);
    wg.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    wet.connect(wbp);
    wbp.connect(wg);
    wg.connect(this.masterGain);
    wet.start(t);
    wet.stop(t + 0.44);
  }

  public playEscapeVictory(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    this.silenceAmbient();
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const gain = this.ctx.createGain();
      const start = t + idx * 0.09;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.13, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 1.35);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 1.4);
    });
  }

  public updateProximity(
    proximity: number,
    isChasing: boolean,
    nowMs: number,
    isHiding = false,
    pan = 0
  ): void {
    if (!this.ctx || !this.masterGain || this.muted || this.paused) return;

    if (this.droneGain) {
      // Clean sine sub-pressure only rises gently when the giant snake is genuinely close; zero continuous buzz at rest
      const proxFactor = Math.max(0, (proximity - 0.25) / 0.75);
      const targetDrone = proxFactor * 0.038 + (isChasing && proximity > 0.25 ? 0.015 : 0);
      this.droneGain.gain.setTargetAtTime(targetDrone, this.ctx.currentTime, 0.18);
    }

    if (proximity > 0.24) {
      const interval = isChasing ? 390 : 880 - proximity * 460;
      if (nowMs - this.lastHeartbeatAt > interval) {
        this.lastHeartbeatAt = nowMs;
        this.triggerHeartbeat(0.08 + proximity * 0.22);
      }
    }

    if (proximity > 0.18) {
      const slitherInterval = Math.max(320, 740 - proximity * 360);
      if (nowMs - this.lastSlitherAt > slitherInterval) {
        this.lastSlitherAt = nowMs;
        this.triggerSlither(0.03 + proximity * 0.14, pan);
      }
    }

    if (proximity > 0.32) {
      const breathInterval = Math.max(900, 1750 - proximity * 700);
      if (nowMs - this.lastSnakeBreathAt > breathInterval) {
        this.lastSnakeBreathAt = nowMs;
        this.triggerSnakeBreath(0.04 + proximity * 0.14, pan);
      }
    }

    if (isHiding) {
      const hideInterval = 2350 - proximity * 950;
      if (nowMs - this.lastHideBreathAt > hideInterval) {
        this.lastHideBreathAt = nowMs;
        this.triggerHideBreath(0.032 + proximity * 0.045);
      }
    }
  }

  public playCountdownPulse(urgency: number): void {
    if (!this.ctx || !this.horrorBusGain || this.muted || this.paused) return;
    const u = Math.max(0, Math.min(1, urgency));
    const t = this.ctx.currentTime;

    // Escalating visceral dread pulse + faint metallic tick as countdown nears 0
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(52 + u * 26, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.16);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.001, t);
    sg.gain.linearRampToValueAtTime(0.09 + u * 0.15, t + 0.015);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    sub.connect(sg);
    sg.connect(this.horrorBusGain);
    sub.start(t);
    sub.stop(t + 0.21);

    if (u > 0.38) {
      const tick = this.ctx.createOscillator();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(640 + u * 340, t);
      tick.frequency.exponentialRampToValueAtTime(260, t + 0.045);
      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(0.001, t);
      tg.gain.linearRampToValueAtTime(0.03 + u * 0.06, t + 0.005);
      tg.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      tick.connect(tg);
      tg.connect(this.horrorBusGain);
      tick.start(t);
      tick.stop(t + 0.065);
    }
  }

  /**
   * 5-second Terrifying Key Collection Event:
   * - Realistic heavy panicked inhaling & exhaling cycles (~5s)
   * - Terrifying human scream from very far away (~65-85m down dark halls)
   * - Rapid running footsteps right beside the player (~5s)
   */
  public playKeyCollectionHorrorSequence(
    playerPos: SpatialPos,
    rightVec: SpatialPos,
    forwardVec: SpatialPos,
    farScreamPos: SpatialPos
  ): void {
    if (!this.ctx || !this.horrorBusGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const dest = this.horrorBusGain;

    // 1. Heavy realistic breathing: 4 full inhale + exhale cycles spanning ~4.95s
    if (this.canAllocateVoice(5.0, true)) {
      const breathSrc = this.ctx.createBufferSource();
      breathSrc.buffer = this.noiseBuffer;
      breathSrc.loop = true;

      const breathFilter = this.ctx.createBiquadFilter();
      breathFilter.type = 'bandpass';
      breathFilter.Q.value = 2.1;

      const breathFormant = this.ctx.createBiquadFilter();
      breathFormant.type = 'peaking';
      breathFormant.frequency.value = 920;
      breathFormant.Q.value = 1.6;
      breathFormant.gain.value = 4.5;

      const breathGain = this.ctx.createGain();
      breathGain.gain.setValueAtTime(0.001, t);

      // Subtle vocal cord rasp on panicked exhales
      const throatOsc = this.ctx.createOscillator();
      throatOsc.type = 'sawtooth';
      throatOsc.frequency.value = 112;
      const throatFilter = this.ctx.createBiquadFilter();
      throatFilter.type = 'bandpass';
      throatFilter.frequency.value = 260;
      throatFilter.Q.value = 2.4;
      const throatGain = this.ctx.createGain();
      throatGain.gain.setValueAtTime(0.0001, t);

      const cycleDur = 1.22;
      for (let c = 0; c < 4; c++) {
        const cs = t + 0.04 + c * cycleDur;
        const inhaleStart = cs;
        const inhalePeak = cs + 0.28;
        const inhaleEnd = cs + 0.56;
        const exhaleStart = cs + 0.62;
        const exhalePeak = cs + 0.84;
        const exhaleEnd = cs + 1.16;
        const intensity = 0.92 + (c === 1 || c === 2 ? 0.14 : 0);

        // Inhale: sharp nasal/mouth air draw rising in pitch
        breathFilter.frequency.setValueAtTime(380, inhaleStart);
        breathFilter.frequency.linearRampToValueAtTime(740, inhalePeak);
        breathFilter.frequency.linearRampToValueAtTime(520, inhaleEnd);
        breathGain.gain.setValueAtTime(0.002, inhaleStart);
        breathGain.gain.linearRampToValueAtTime(0.24 * intensity, inhalePeak);
        breathGain.gain.exponentialRampToValueAtTime(0.015, inhaleEnd);

        // Exhale: heavy open-mouth trembling gasp falling in pitch
        breathFilter.frequency.setValueAtTime(560, exhaleStart);
        breathFilter.frequency.exponentialRampToValueAtTime(215, exhaleEnd);
        breathGain.gain.setValueAtTime(0.012, exhaleStart);
        breathGain.gain.linearRampToValueAtTime(0.32 * intensity, exhalePeak);
        breathGain.gain.exponentialRampToValueAtTime(0.004, exhaleEnd);

        // Soft panicked vocal-fold tremor on exhale
        throatOsc.frequency.setValueAtTime(126 - c * 4, exhaleStart);
        throatOsc.frequency.linearRampToValueAtTime(92, exhaleEnd);
        throatGain.gain.setValueAtTime(0.0005, exhaleStart);
        throatGain.gain.linearRampToValueAtTime(0.036 * intensity, exhalePeak);
        throatGain.gain.exponentialRampToValueAtTime(0.0005, exhaleEnd);
      }

      breathSrc.connect(breathFilter);
      breathFilter.connect(breathFormant);
      breathFormant.connect(breathGain);
      breathGain.connect(dest);

      throatOsc.connect(throatFilter);
      throatFilter.connect(throatGain);
      throatGain.connect(dest);

      breathSrc.start(t);
      breathSrc.stop(t + 5.05);
      throatOsc.start(t);
      throatOsc.stop(t + 5.05);
    }

    // 2. Terrifying human scream from VERY FAR AWAY (~65-85m echoing through school halls)
    if (this.canAllocateVoice(3.8, true)) {
      const screamBus = this.createSpatialBus(farScreamPos, {
        refDist: 9.0,
        maxDist: 175.0,
        rolloff: 0.62,
        reverbMix: 0.96,
        baseCutoffHz: 3400,
      });
      const screamOut = screamBus ? screamBus.input : dest;
      const startAt = t + 0.35;

      const shriek1 = this.ctx.createOscillator();
      shriek1.type = 'sawtooth';
      shriek1.frequency.setValueAtTime(640, startAt);
      shriek1.frequency.exponentialRampToValueAtTime(1060, startAt + 0.24);
      shriek1.frequency.linearRampToValueAtTime(920, startAt + 1.05);
      shriek1.frequency.exponentialRampToValueAtTime(340, startAt + 2.85);

      const shriek2 = this.ctx.createOscillator();
      shriek2.type = 'triangle';
      shriek2.frequency.setValueAtTime(672, startAt);
      shriek2.frequency.exponentialRampToValueAtTime(1115, startAt + 0.26);
      shriek2.frequency.exponentialRampToValueAtTime(368, startAt + 2.85);

      // Vibrato wobble for panicked human vocal strain
      const vib = this.ctx.createOscillator();
      vib.frequency.value = 17;
      const vibGain = this.ctx.createGain();
      vibGain.gain.value = 26;
      vib.connect(vibGain);
      vibGain.connect(shriek1.frequency);

      const breathyCry = this.ctx.createBufferSource();
      breathyCry.buffer = this.noiseBuffer;
      breathyCry.loop = true;
      const cryBp = this.ctx.createBiquadFilter();
      cryBp.type = 'bandpass';
      cryBp.frequency.setValueAtTime(1280, startAt);
      cryBp.frequency.exponentialRampToValueAtTime(520, startAt + 2.7);
      cryBp.Q.value = 3.2;

      const sFilter = this.ctx.createBiquadFilter();
      sFilter.type = 'bandpass';
      sFilter.frequency.setValueAtTime(1150, startAt);
      sFilter.frequency.linearRampToValueAtTime(720, startAt + 2.8);
      sFilter.Q.value = 2.0;

      const sGain = this.ctx.createGain();
      const baseScale = screamBus ? 0.56 : 0.085;
      sGain.gain.setValueAtTime(0.001, startAt);
      sGain.gain.linearRampToValueAtTime(baseScale, startAt + 0.16);
      sGain.gain.setValueAtTime(baseScale * 0.9, startAt + 1.1);
      sGain.gain.exponentialRampToValueAtTime(0.001, startAt + 3.05);

      shriek1.connect(sFilter);
      shriek2.connect(sFilter);
      breathyCry.connect(cryBp);
      cryBp.connect(sGain);
      sFilter.connect(sGain);
      sGain.connect(screamOut);

      if (this.reverbNode) {
        const farEcho = this.ctx.createGain();
        farEcho.gain.value = 0.72;
        sGain.connect(farEcho);
        farEcho.connect(this.reverbNode);
      }

      vib.start(startAt);
      shriek1.start(startAt);
      shriek2.start(startAt);
      breathyCry.start(startAt);
      vib.stop(startAt + 3.1);
      shriek1.stop(startAt + 3.1);
      shriek2.stop(startAt + 3.1);
      breathyCry.stop(startAt + 3.1);
    }

    // 3. Rapid running footsteps RIGHT BESIDE the player (~4.85s, sweeping closely along left/right flank)
    if (this.canAllocateVoice(5.0, true)) {
      const sideSign = Math.random() < 0.5 ? 1 : -1;
      // Estimate initial stereo azimuth beside player
      const besideX = playerPos.x + rightVec.x * sideSign * 2.0 + forwardVec.x * 0.4;
      const besideZ = playerPos.z + rightVec.z * sideSign * 2.0 + forwardVec.z * 0.4;
      const dx = besideX - this.listenerX;
      const dz = besideZ - this.listenerZ;
      const inv = 1 / Math.max(0.4, Math.hypot(dx, dz));
      const panVal = Math.max(
        -0.92,
        Math.min(0.92, (dx * this.listenerRightX + dz * this.listenerRightZ) * inv)
      );

      const runnerBus = this.ctx.createGain();
      runnerBus.gain.value = 1.0;
      const panner =
        typeof this.ctx.createStereoPanner === 'function' ? this.ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.setValueAtTime(panVal * 0.95, t);
        panner.pan.linearRampToValueAtTime(-panVal * 0.85, t + 4.85);
        runnerBus.connect(panner);
        panner.connect(dest);
      } else {
        runnerBus.connect(dest);
      }
      if (this.reverbNode) {
        const wet = this.ctx.createGain();
        wet.gain.value = 0.24;
        runnerBus.connect(wet);
        wet.connect(this.reverbNode);
      }

      const stepCount = 26;
      for (let i = 0; i < stepCount; i++) {
        const stepTime = t + 0.12 + i * 0.18 + (i % 2 === 0 ? 0 : 0.015);
        // Sprinting curve: rushes right past the player's shoulder around i=10..18
        const arc = Math.sin((i / (stepCount - 1)) * Math.PI);
        const vol = 0.14 + arc * 0.28;

        const thud = this.ctx.createOscillator();
        thud.type = 'triangle';
        thud.frequency.setValueAtTime(118 + (i % 3) * 14, stepTime);
        thud.frequency.exponentialRampToValueAtTime(38, stepTime + 0.085);
        const tg = this.ctx.createGain();
        tg.gain.setValueAtTime(0.001, stepTime);
        tg.gain.linearRampToValueAtTime(vol, stepTime + 0.01);
        tg.gain.exponentialRampToValueAtTime(0.001, stepTime + 0.095);
        thud.connect(tg);
        tg.connect(runnerBus);
        thud.start(stepTime);
        thud.stop(stepTime + 0.105);

        const scrape = this.ctx.createBufferSource();
        scrape.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1100 + (i % 4) * 180;
        bp.Q.value = 1.6;
        const sg = this.ctx.createGain();
        sg.gain.setValueAtTime(0.001, stepTime);
        sg.gain.linearRampToValueAtTime(vol * 0.72, stepTime + 0.008);
        sg.gain.exponentialRampToValueAtTime(0.001, stepTime + 0.075);
        scrape.connect(bp);
        bp.connect(sg);
        sg.connect(runnerBus);
        scrape.start(stepTime);
        scrape.stop(stepTime + 0.085);
      }
    }
  }

  /** Final Key 3 Extreme Chase Dread Horn */
  public playFinalChaseHorn(): void {
    if (!this.ctx || !this.horrorBusGain || this.muted || this.paused) return;
    if (!this.canAllocateVoice(2.4, true)) return;
    const t = this.ctx.currentTime;
    [55, 58.3].forEach((freq, idx) => {
      if (!this.ctx || !this.horrorBusGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq * 1.15, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.85, t + 2.1);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420, t);
      lp.frequency.exponentialRampToValueAtTime(160, t + 2.1);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.horrorBusGain);
      osc.start(t);
      osc.stop(t + 2.25);
    });
  }

  private connectWithPan(node: AudioNode, pan: number): void {
    if (!this.ctx || !this.masterGain) return;
    const dest = this.horrorBusGain ?? this.masterGain;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(dest);
    } else {
      node.connect(dest);
    }
  }

  private triggerHeartbeat(volume: number): void {
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    [0, 0.14].forEach((offset, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(idx === 0 ? 64 : 52, t + offset);
      osc.frequency.exponentialRampToValueAtTime(30, t + offset + 0.11);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t + offset);
      gain.gain.linearRampToValueAtTime(volume * (idx === 0 ? 1 : 0.72), t + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.12);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t + offset);
      osc.stop(t + offset + 0.14);
    });
  }

  private triggerSlither(volume: number, pan: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950, t);
    filter.frequency.linearRampToValueAtTime(1750, t + 0.24);
    filter.Q.value = 3.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);

    src.connect(filter);
    filter.connect(gain);
    this.connectWithPan(gain, pan);
    src.start(t);
    src.stop(t + 0.38);
  }

  private triggerSnakeBreath(volume: number, pan: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340, t);
    filter.frequency.linearRampToValueAtTime(210, t + 0.68);
    filter.Q.value = 2.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.72);

    src.connect(filter);
    filter.connect(gain);
    this.connectWithPan(gain, pan);
    src.start(t);
    src.stop(t + 0.75);
  }

  private triggerHideBreath(volume: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, t);
    filter.frequency.linearRampToValueAtTime(480, t + 0.45);
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.52);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.54);
  }

  public dispose(): void {
    if (this.droneOsc) {
      try {
        this.droneOsc.stop();
      } catch {
        // ignore
      }
    }
    if (this.elevatorMotorOsc) {
      try {
        this.elevatorMotorOsc.stop();
      } catch {
        // ignore
      }
    }
    if (this.elevatorHumOsc) {
      try {
        this.elevatorHumOsc.stop();
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
