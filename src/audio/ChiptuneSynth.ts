import { SeededRng } from '../core/rng';
import {
  getTrackById,
  MODE_SCALES,
  type TrackSpec,
} from './TrackCatalog';

interface SequencedBar {
  /** 16 sixteenth-note steps for Lead (MIDI note or null for rest) */
  lead: Array<number | null>;
  /** 16 sixteenth-note steps for Arpeggio/Harmony */
  arp: Array<number | null>;
  /** 16 sixteenth-note steps for Bass */
  bass: Array<number | null>;
}

interface SynthDeck {
  gain: GainNode;
  track: TrackSpec | null;
  bars: SequencedBar[];
  stepIndex: number;
  nextStepTime: number;
  active: boolean;
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * 4-Channel Dual-Deck Procedural Web Audio JRPG Synthesizer.
 *
 * Routing:
 *   Deck A (Gain) ─┐
 *                  ├─► Master Bus ─┬─► Dry ─┐
 *   Deck B (Gain) ─┘               └─► 120ms Stereo Delay (15% wet) ─┴─► DynamicsCompressor ─► Destination
 *
 * Channels per deck:
 *   1. Lead: Square/Pulse/Triangle + 5.5Hz ±6c LFO vibrato + smooth ADSR
 *   2. Arpeggio/Harmony: Filtered Sawtooth/Triangle 16th-note broken chords
 *   3. Bass: Punchy Triangle + sub-sine blend with tight decay
 *   4. Percussion: Procedural bandpass white-noise snare/hi-hat + pitch-drop sine kick
 *
 * Supports smooth 2.0-second equal-power gain crossfades between any of the 30 tracks.
 */
export class ChiptuneSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private decks: [SynthDeck, SynthDeck] | null = null;
  private activeDeckIdx: 0 | 1 = 0;
  private schedulerTimer: number | null = null;

  private muted = true;
  private currentTrackId = 30; // Aetheria Prelude on boot
  private onTrackChange?: (track: TrackSpec) => void;

  setOnTrackChange(cb: (track: TrackSpec) => void): void {
    this.onTrackChange = cb;
  }

  isMuted(): boolean {
    return this.muted;
  }

  getCurrentTrack(): TrackSpec {
    return getTrackById(this.currentTrackId);
  }

  toggleMute(): boolean {
    if (this.muted) {
      this.unmute();
    } else {
      this.mute();
    }
    return !this.muted;
  }

  unmute(): void {
    this.ensureAudioContext();
    if (!this.ctx || !this.masterGain || !this.decks) return;

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    this.muted = false;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(0.32, now + 0.35);

    const activeDeck = this.decks[this.activeDeckIdx];
    if (!activeDeck.track) {
      const track = getTrackById(this.currentTrackId);
      this.loadTrackOntoDeck(activeDeck, track, now, 1.0);
      this.onTrackChange?.(track);
    }

    this.startScheduler();
  }

  mute(): void {
    this.muted = true;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
    }
  }

  /**
   * Crossfades to the target track ID using a 2.0-second equal-power gain curve.
   * If muted, still updates `currentTrackId` so unmuting immediately starts the right track.
   */
  transitionToTrack(trackId: number, crossfadeSec = 2.0): void {
    if (trackId === this.currentTrackId && this.decks?.[this.activeDeckIdx].track) {
      return;
    }
    const nextTrack = getTrackById(trackId);
    this.currentTrackId = nextTrack.id;

    if (this.muted || !this.ctx || !this.decks) {
      return;
    }

    const now = this.ctx.currentTime;
    const prevDeck = this.decks[this.activeDeckIdx];
    const nextIdx: 0 | 1 = this.activeDeckIdx === 0 ? 1 : 0;
    const nextDeck = this.decks[nextIdx];

    // Equal-power crossfade curves (cos / sin) over 2.0 seconds
    const steps = 24;
    const fadeOutCurve = new Float32Array(steps);
    const fadeInCurve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      fadeOutCurve[i] = Math.cos(t * Math.PI * 0.5);
      fadeInCurve[i] = Math.sin(t * Math.PI * 0.5);
    }

    prevDeck.gain.gain.cancelScheduledValues(now);
    prevDeck.gain.gain.setValueCurveAtTime(fadeOutCurve, now, crossfadeSec);

    this.loadTrackOntoDeck(nextDeck, nextTrack, now, 0.001);
    nextDeck.gain.gain.cancelScheduledValues(now);
    nextDeck.gain.gain.setValueCurveAtTime(fadeInCurve, now, crossfadeSec);

    this.activeDeckIdx = nextIdx;
    this.onTrackChange?.(nextTrack);

    // Deactivate previous deck after crossfade finishes
    const retiringDeck = prevDeck;
    window.setTimeout(() => {
      if (this.decks && this.decks[this.activeDeckIdx] !== retiringDeck) {
        retiringDeck.active = false;
      }
    }, Math.ceil(crossfadeSec * 1000) + 120);
  }

  private ensureAudioContext(): void {
    if (this.ctx) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master Compressor -> Destination
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 4.5;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.16;
    compressor.connect(ctx.destination);

    // Master Gain + Subtle 120ms Stereo Delay (15% wet) for GBA/SNES warmth
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.88;
    masterGain.connect(dryGain);
    dryGain.connect(compressor);

    const delayL = ctx.createDelay(0.5);
    delayL.delayTime.value = 0.12; // 120ms
    const delayR = ctx.createDelay(0.5);
    delayR.delayTime.value = 0.132; // slight stereo spread
    const feedback = ctx.createGain();
    feedback.gain.value = 0.2;
    const wetFilter = ctx.createBiquadFilter();
    wetFilter.type = 'lowpass';
    wetFilter.frequency.value = 2600;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.15; // 15% wet

    const merger = ctx.createChannelMerger(2);
    masterGain.connect(delayL);
    masterGain.connect(delayR);
    delayL.connect(wetFilter);
    wetFilter.connect(feedback);
    feedback.connect(delayL);
    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);
    merger.connect(wetGain);
    wetGain.connect(compressor);

    this.masterGain = masterGain;

    // Create dual crossfade decks
    const gainA = ctx.createGain();
    gainA.gain.value = 1.0;
    gainA.connect(masterGain);

    const gainB = ctx.createGain();
    gainB.gain.value = 0.0;
    gainB.connect(masterGain);

    this.decks = [
      { gain: gainA, track: null, bars: [], stepIndex: 0, nextStepTime: 0, active: false },
      { gain: gainB, track: null, bars: [], stepIndex: 0, nextStepTime: 0, active: false },
    ];

    // Procedural white-noise buffer for snare/hi-hat percussion channel
    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, sampleRate, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleRate; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  private loadTrackOntoDeck(
    deck: SynthDeck,
    track: TrackSpec,
    now: number,
    initialGain: number,
  ): void {
    deck.track = track;
    deck.bars = this.composeFourBars(track);
    deck.stepIndex = 0;
    deck.nextStepTime = now + 0.05;
    deck.active = true;
    deck.gain.gain.setValueAtTime(initialGain, now);
  }

  private startScheduler(): void {
    if (this.schedulerTimer !== null) return;
    this.schedulerTimer = window.setInterval(() => {
      if (this.muted || !this.ctx || !this.decks) return;
      const lookahead = 0.14;
      const now = this.ctx.currentTime;

      for (const deck of this.decks) {
        if (!deck.active || !deck.track) continue;
        const stepDur = 60 / deck.track.bpm / 4; // 16th-note duration

        while (deck.nextStepTime < now + lookahead) {
          this.scheduleStep(deck, deck.track, deck.stepIndex, deck.nextStepTime, stepDur);
          deck.stepIndex = (deck.stepIndex + 1) % 64; // 4 bars x 16 steps
          deck.nextStepTime += stepDur;
        }
      }
    }, 45);
  }

  /**
   * Deterministically composes a 4-bar call-and-response JRPG loop for a TrackSpec.
   */
  private composeFourBars(track: TrackSpec): SequencedBar[] {
    const rng = new SeededRng(track.seed * 7919 + 17);
    const scale = MODE_SCALES[track.mode];
    const noteAt = (deg: number, octaveOffset = 0): number => {
      const len = scale.length;
      const wrapped = ((deg % len) + len) % len;
      const octShift = Math.floor(deg / len) + octaveOffset;
      return track.rootMidi + scale[wrapped] + octShift * 12;
    };

    // Build a memorable 1-bar motif (Call) and answer motif (Response)
    const callSteps = [0, 2, 4, 6, 8, 10, 12, 14];
    const callContour = [0, 2, 4, 2, 5, 4, 2, 1].map((d) => d + (rng.chance(0.4) ? 1 : 0));
    const respContour = [4, 5, 7, 5, 4, 2, 1, 0].map((d) => d + (rng.chance(0.35) ? -1 : 0));

    const bars: SequencedBar[] = [];

    for (let bar = 0; bar < 4; bar++) {
      const chordDeg = track.progression[bar];
      const lead: Array<number | null> = new Array(16).fill(null);
      const arp: Array<number | null> = new Array(16).fill(null);
      const bass: Array<number | null> = new Array(16).fill(null);

      // 1. Lead Channel (4-bar Call-and-Response motif)
      const isCall = bar % 2 === 0;
      const contour = isCall ? callContour : respContour;
      const sparseLead = track.id === 30 || track.id === 27 || track.id === 29;

      for (let idx = 0; idx < callSteps.length; idx++) {
        const step = callSteps[idx];
        if (sparseLead && idx % 2 === 1 && rng.chance(0.55)) continue;
        if (!sparseLead && rng.chance(0.22) && idx > 0) continue;
        const octave = track.id === 29 ? 0 : 1;
        const deg = chordDeg + contour[idx];
        lead[step] = noteAt(deg, octave);
        // Occasional energetic 16th-note Sakuraba grace pickup in battle/boss tracks
        if (
          (track.category === 'battle' || track.category === 'boss') &&
          step + 1 < 16 &&
          rng.chance(0.24)
        ) {
          lead[step + 1] = noteAt(deg + 1, octave);
        }
      }

      // 2. Arpeggio / Harmony Channel (16th-note Golden Sun / FF Prelude broken chords)
      const triad = [chordDeg, chordDeg + 2, chordDeg + 4, chordDeg + 7];
      for (let s = 0; s < 16; s++) {
        if (track.arpStyle === 'harp_cascade') {
          // Iconic FF Prelude rising & falling 16th-note crystal harp
          const seq = [0, 1, 2, 3, 4, 3, 2, 1];
          const degIdx = seq[s % 8];
          const octave = s >= 8 ? 1 : 0;
          const d = chordDeg + [0, 2, 4, 7, 9][degIdx];
          arp[s] = noteAt(d, octave);
        } else if (track.arpStyle === 'golden_sun_16th') {
          const pattern = [0, 2, 1, 3, 2, 3, 1, 2];
          arp[s] = noteAt(triad[pattern[s % 8]], 0);
        } else if (track.arpStyle === 'bell_shimmer') {
          if (s % 2 === 0) {
            arp[s] = noteAt(triad[(s / 2) % 4], 1);
          }
        } else if (track.arpStyle === 'chromatic_wind') {
          const base = noteAt(triad[s % 4], 0);
          arp[s] = s % 4 === 3 ? base - 1 : base;
        } else if (track.arpStyle === 'marimba_syncopated') {
          if (s === 0 || s === 3 || s === 6 || s === 8 || s === 11 || s === 14) {
            arp[s] = noteAt(triad[s % 4], s === 6 || s === 14 ? 1 : 0);
          }
        } else if (track.arpStyle === 'glitch_scatter') {
          if (rng.chance(0.55)) {
            arp[s] = noteAt(triad[rng.int(0, 3)], rng.chance(0.5) ? 1 : 0) + (track.id === 29 ? rng.range(-0.4, 0.4) : 0);
          }
        } else {
          // sparse_pluck
          if (s === 0 || s === 3 || s === 6 || s === 8 || s === 12 || s === 14) {
            arp[s] = noteAt(triad[s % 4], 0);
          }
        }
      }

      // 3. Bass Channel
      const rootBass = noteAt(chordDeg, -1);
      const fifthBass = noteAt(chordDeg + 4, -1);
      const octBass = rootBass + 12;

      for (let s = 0; s < 16; s++) {
        if (track.bassStyle === 'driving_octaves') {
          if (s % 2 === 0) bass[s] = s % 4 === 0 ? rootBass : octBass;
        } else if (track.bassStyle === 'staccato_bounce') {
          if (s === 0 || s === 4 || s === 6 || s === 8 || s === 12 || s === 14) {
            bass[s] = s % 4 === 0 ? rootBass : fifthBass;
          }
        } else if (track.bassStyle === 'baroque_walk') {
          if (s % 4 === 0) {
            bass[s] = noteAt(chordDeg + (s / 4), -1);
          }
        } else if (track.bassStyle === 'heavy_pedal') {
          if (s === 0 || s === 6 || s === 8 || s === 10) {
            bass[s] = s === 10 ? fifthBass : rootBass;
          }
        } else if (track.bassStyle === 'sub_drone') {
          if (s === 0 || s === 8) bass[s] = rootBass;
        } else {
          // warm_root_fifth
          if (s === 0 || s === 8) bass[s] = rootBass;
          else if (s === 4 || s === 12) bass[s] = fifthBass;
        }
      }

      bars.push({ lead, arp, bass });
    }

    return bars;
  }

  private scheduleStep(
    deck: SynthDeck,
    track: TrackSpec,
    globalStep: number,
    time: number,
    stepDur: number,
  ): void {
    if (!this.ctx) return;
    const barIdx = Math.floor(globalStep / 16) % 4;
    const step = globalStep % 16;
    const bar = deck.bars[barIdx];
    if (!bar) return;

    const leadNote = bar.lead[step];
    if (leadNote !== null) {
      this.playLeadNote(deck.gain, track, leadNote, time, stepDur * 2.1);
    }

    const arpNote = bar.arp[step];
    if (arpNote !== null) {
      this.playArpNote(deck.gain, track, arpNote, time, stepDur * 1.15);
    }

    const bassNote = bar.bass[step];
    if (bassNote !== null) {
      this.playBassNote(deck.gain, track, bassNote, time, stepDur * 1.8);
    }

    this.schedulePercussion(deck.gain, track, step, time);
  }

  /** Channel 1: Lead with 5.5Hz LFO vibrato (±6 cents) & smooth ADSR */
  private playLeadNote(
    dest: AudioNode,
    track: TrackSpec,
    midi: number,
    time: number,
    duration: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();

    osc.type = track.leadWave;
    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    // Subtle LFO vibrato (5.5 Hz, ±6 cents)
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.5, time);
    lfoGain.gain.setValueAtTime(track.vibratoCents, time);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.detune);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(track.leadWave === 'square' ? 2800 : 3400, time);

    const peak = 0.16 * track.energy;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.018);
    env.gain.exponentialRampToValueAtTime(peak * 0.65, time + duration * 0.45);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);

    osc.start(time);
    lfo.start(time);
    osc.stop(time + duration + 0.03);
    lfo.stop(time + duration + 0.03);
  }

  /** Channel 2: Filtered Sawtooth/Triangle 16th-note broken chords */
  private playArpNote(
    dest: AudioNode,
    track: TrackSpec,
    midi: number,
    time: number,
    duration: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = track.arpWave;
    osc.frequency.setValueAtTime(midiToFreq(midi), time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(track.arpFilterHz, time);
    filter.Q.value = 1.4;

    const peak = (track.id === 30 ? 0.15 : 0.1) * track.energy;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);

    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  /** Channel 3: Punchy Triangle + Sub-Sine Bass blend */
  private playBassNote(
    dest: AudioNode,
    track: TrackSpec,
    midi: number,
    time: number,
    duration: number,
  ): void {
    if (!this.ctx) return;
    const freq = midiToFreq(midi);
    const tri = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    tri.type = 'triangle';
    tri.frequency.setValueAtTime(freq, time);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 0.5, time);

    const peak = 0.2 * track.energy;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    tri.connect(env);
    sub.connect(env);
    env.connect(dest);

    tri.start(time);
    sub.start(time);
    tri.stop(time + duration + 0.02);
    sub.stop(time + duration + 0.02);
  }

  /** Channel 4: Procedural white-noise snare/hat + pitch-drop sine kick */
  private schedulePercussion(
    dest: AudioNode,
    track: TrackSpec,
    step: number,
    time: number,
  ): void {
    const g = track.drumGroove;
    if (g === 'none') return;

    if (g === 'gentle_pulse') {
      if (step === 0 || step === 8) this.playKick(dest, time, 0.14);
      if (step === 4 || step === 12) this.playHat(dest, time, 0.05);
    } else if (g === 'syncopated_rainforest') {
      if (step === 0 || step === 6 || step === 10) this.playKick(dest, time, 0.16, 135);
      if (step === 3 || step === 11) this.playSnare(dest, time, 0.08, 1100);
      if (step % 2 === 1) this.playHat(dest, time, 0.045);
    } else if (g === 'frost_wind') {
      if (step === 0 || step === 8) this.playSnare(dest, time, 0.035, 900);
    } else if (g === 'sailing_breeze') {
      if (step === 0 || step === 6 || step === 8 || step === 14) this.playKick(dest, time, 0.17);
      if (step === 4 || step === 12) this.playSnare(dest, time, 0.09, 2200);
      if (step % 2 === 0) this.playHat(dest, time, 0.055);
    } else if (g === 'town_bounce') {
      if (step === 0 || step === 6 || step === 8) this.playKick(dest, time, 0.17);
      if (step === 4 || step === 12) this.playSnare(dest, time, 0.09);
      if (step % 2 === 0) this.playHat(dest, time, 0.045);
    } else if (g === 'march') {
      if (step === 0 || step === 8 || step === 10) this.playKick(dest, time, 0.2);
      if (step === 4 || step === 12 || step === 14) this.playSnare(dest, time, 0.12);
      if (step % 2 === 0) this.playHat(dest, time, 0.055);
    } else if (g === 'battle_drive') {
      if (step === 0 || step === 6 || step === 8 || step === 14) this.playKick(dest, time, 0.24);
      if (step === 4 || step === 12) this.playSnare(dest, time, 0.15);
      if (step % 2 === 0) this.playHat(dest, time, 0.06);
    } else if (g === 'double_time') {
      if (step === 0 || step === 2 || step === 6 || step === 8 || step === 10 || step === 14) {
        this.playKick(dest, time, 0.25);
      }
      if (step === 4 || step === 12) this.playSnare(dest, time, 0.16);
      this.playHat(dest, time, step % 2 === 0 ? 0.065 : 0.035);
    } else if (g === 'heavy_stomp') {
      if (step === 0 || step === 3 || step === 8) this.playKick(dest, time, 0.28);
      if (step === 4 || step === 12) this.playSnare(dest, time, 0.18, 1200);
    } else if (g === 'tribal_toms') {
      if (step === 0 || step === 3 || step === 6 || step === 10) this.playKick(dest, time, 0.21, 130);
      if (step === 4 || step === 12) this.playSnare(dest, time, 0.11, 900);
    } else if (g === 'glitch_stutter') {
      if (step === 0 || step === 7 || step === 13) this.playHat(dest, time, 0.08);
      if (step === 5 || step === 11) this.playSnare(dest, time, 0.07, 3200);
    }
  }

  private playKick(dest: AudioNode, time: number, level: number, startHz = 155): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.09);

    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);

    osc.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + 0.13);
  }

  private playSnare(dest: AudioNode, time: number, level: number, freq = 1800): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, time);
    filter.Q.value = 1.2;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.1);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(time);
    src.stop(time + 0.11);
  }

  private playHat(dest: AudioNode, time: number, level: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6200, time);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(time);
    src.stop(time + 0.045);
  }

  dispose(): void {
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    void this.ctx?.close();
    this.ctx = null;
    this.masterGain = null;
    this.decks = null;
  }
}
