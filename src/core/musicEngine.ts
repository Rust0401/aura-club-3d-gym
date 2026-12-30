import type { MusicStyle } from './types';

type PlayableStyle = Exclude<MusicStyle, 'off' | 'local'>;

interface StyleConfig {
  bpm: number;
  swing: number; // Fraction of a 16th-note step applied to odd 16th steps (0..0.38)
  delayWet: number; // Stereo delay return level tuned per genre
}

interface BeatImpulse {
  time: number;
  strength: number;
}

interface BassStep {
  midi: number;
  dur: number; // Duration in 16th-note steps
  vel?: number;
  pop?: boolean; // Funk octave pop / brighter filter snap
  slideTo?: number; // Phonk 808 portamento target MIDI note
}

interface MelodyStep {
  midi: number;
  dur: number; // Duration in 16th-note steps
  vel?: number;
  pan?: number;
}

interface StabStep {
  chord: readonly number[];
  dur: number;
  vel?: number;
}

const STYLE_CONFIGS: Record<PlayableStyle, StyleConfig> = {
  zen: { bpm: 68, swing: 0.0, delayWet: 0.44 },
  funk: { bpm: 114, swing: 0.24, delayWet: 0.22 },
  house: { bpm: 122, swing: 0.1, delayWet: 0.36 },
  phonk: { bpm: 132, swing: 0.04, delayWet: 0.26 },
  lofi: { bpm: 82, swing: 0.3, delayWet: 0.34 }
};

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.12;
const PATTERN_LENGTH = 64; // 4 bars x 16 sixteenth-note steps

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createSaturationCurve(drive: number, samples = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples);
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

/**
 * Safely disconnects temporary per-voice Web Audio nodes once their source finishes,
 * preventing any node/memory leaks across hours of continuous playback.
 */
function autoRelease(source: AudioScheduledSourceNode, nodes: readonly AudioNode[]): void {
  source.onended = () => {
    for (let i = 0; i < nodes.length; i++) {
      try {
        nodes[i].disconnect();
      } catch {
        // Node already disconnected
      }
    }
  };
}

// ---------------------------------------------------------------------------
// 4-Bar (64-Step) Musical Arrangements & Harmonic Voicings
// ---------------------------------------------------------------------------

// 1. ZEN (68 BPM · Dmaj9 -> Bm9 -> Gmaj9 -> A13sus4)
const ZEN_CHORDS: readonly (readonly number[])[] = [
  [50, 57, 61, 64, 66], // Bar 0: Dmaj9  (D3, A3, C#4, E4, F#4)
  [47, 54, 57, 61, 62], // Bar 1: Bm9    (B2, F#3, A3, C#4, D4)
  [55, 59, 62, 66, 69], // Bar 2: Gmaj9  (G3, B3, D4, F#4, A4)
  [45, 52, 55, 62, 66] //  Bar 3: A13sus4 (A2, E3, G3, D4, F#4)
];
const ZEN_SUB_ROOTS: readonly number[] = [38, 35, 43, 33]; // D2, B1, G2, A1

const ZEN_RHODES_PATTERN: Readonly<Record<number, MelodyStep>> = {
  // Bar 0 (Dmaj9)
  0: { midi: 66, dur: 4, vel: 0.72, pan: -0.22 }, // F#4
  3: { midi: 69, dur: 3, vel: 0.62, pan: 0.18 }, // A4
  6: { midi: 73, dur: 4, vel: 0.78, pan: -0.32 }, // C#5
  10: { midi: 76, dur: 4, vel: 0.68, pan: 0.28 }, // E5
  13: { midi: 74, dur: 3, vel: 0.56, pan: 0.05 }, // D5
  // Bar 1 (Bm9)
  16: { midi: 73, dur: 4, vel: 0.74, pan: -0.25 }, // C#5
  19: { midi: 69, dur: 3, vel: 0.6, pan: 0.24 }, // A4
  22: { midi: 74, dur: 4, vel: 0.76, pan: -0.18 }, // D5
  26: { midi: 78, dur: 4, vel: 0.66, pan: 0.34 }, // F#5
  30: { midi: 76, dur: 2, vel: 0.52, pan: -0.08 }, // E5
  // Bar 2 (Gmaj9)
  32: { midi: 71, dur: 4, vel: 0.72, pan: -0.28 }, // B4
  35: { midi: 74, dur: 3, vel: 0.62, pan: 0.22 }, // D5
  38: { midi: 78, dur: 4, vel: 0.8, pan: -0.2 }, // F#5
  42: { midi: 81, dur: 4, vel: 0.68, pan: 0.32 }, // A5
  45: { midi: 76, dur: 3, vel: 0.55, pan: 0.06 }, // E5
  // Bar 3 (A13sus4)
  48: { midi: 74, dur: 4, vel: 0.72, pan: -0.24 }, // D5
  51: { midi: 71, dur: 3, vel: 0.6, pan: 0.22 }, // B4
  54: { midi: 73, dur: 4, vel: 0.75, pan: -0.16 }, // C#5 (gentle resolution pull)
  58: { midi: 69, dur: 4, vel: 0.64, pan: 0.26 }, // A4
  62: { midi: 64, dur: 2, vel: 0.5, pan: -0.05 } // E4
};

const ZEN_CHIMES: Readonly<Record<number, number>> = {
  8: 86, // D6
  24: 81, // A5
  40: 83, // B5
  54: 88, // E6
  60: 78 // F#5
};

// 2. FUNK (114 BPM · E9 Dorian -> A13 -> E9/D9 -> B7#9 turnaround)
const FUNK_E9: readonly number[] = [62, 66, 68, 71]; // D4, F#4, G#4, B4
const FUNK_A13: readonly number[] = [61, 66, 67, 71]; // C#4, F#4, G4, B4
const FUNK_D9: readonly number[] = [60, 64, 66, 69]; // C4, E4, F#4, A4
const FUNK_B7SHARP9: readonly number[] = [63, 66, 69, 74]; // D#4, F#4, A4, D5

const FUNK_KICKS = new Set<number>([
  0, 7, 10, 14, // Bar 0
  16, 23, 26, // Bar 1
  32, 39, 42, 46, // Bar 2
  48, 55, 58, 62 // Bar 3
]);

const FUNK_SNARE_ACCENTS = new Set<number>([4, 12, 20, 28, 36, 44, 52, 60]);
const FUNK_SNARE_GHOSTS = new Set<number>([9, 15, 25, 31, 41, 47, 57, 61, 63]);
const FUNK_OPEN_HATS = new Set<number>([6, 14, 22, 30, 38, 46, 54, 62]);

const FUNK_BASS_PATTERN: Readonly<Record<number, BassStep>> = {
  // Bar 0: E9 Dorian slap-bass pocket
  0: { midi: 28, dur: 2, vel: 1.0 }, // E1 thumb
  3: { midi: 40, dur: 1, vel: 0.92, pop: true }, // E2 octave pop
  5: { midi: 31, dur: 1, vel: 0.72 }, // G1 chromatic pickup
  6: { midi: 32, dur: 1, vel: 0.78 }, // G#1
  7: { midi: 33, dur: 2, vel: 0.88 }, // A1
  10: { midi: 38, dur: 1, vel: 0.95, pop: true }, // D2 pop
  12: { midi: 40, dur: 1, vel: 0.9, pop: true }, // E2 pop
  14: { midi: 38, dur: 1, vel: 0.78 }, // D2
  15: { midi: 35, dur: 1, vel: 0.82 }, // B1 walk into A1
  // Bar 1: A13 funk bounce
  16: { midi: 33, dur: 2, vel: 1.0 }, // A1 thumb
  19: { midi: 45, dur: 1, vel: 0.92, pop: true }, // A2 pop
  22: { midi: 31, dur: 1, vel: 0.76 }, // G1
  23: { midi: 33, dur: 1, vel: 0.86 }, // A1
  26: { midi: 37, dur: 2, vel: 0.84 }, // C#2
  28: { midi: 40, dur: 1, vel: 0.92, pop: true }, // E2 pop
  30: { midi: 43, dur: 1, vel: 0.94, pop: true }, // G2 pop
  31: { midi: 42, dur: 1, vel: 0.76 }, // F#2 pickup
  // Bar 2: E9 -> chromatic walk to B7#9
  32: { midi: 28, dur: 2, vel: 1.0 }, // E1 thumb
  35: { midi: 40, dur: 1, vel: 0.94, pop: true }, // E2 pop
  38: { midi: 31, dur: 1, vel: 0.76 }, // G1
  39: { midi: 33, dur: 2, vel: 0.86 }, // A1
  42: { midi: 35, dur: 1, vel: 0.84 }, // B1
  44: { midi: 38, dur: 1, vel: 0.92, pop: true }, // D2 pop
  46: { midi: 33, dur: 1, vel: 0.82 }, // A1
  47: { midi: 34, dur: 1, vel: 0.88 }, // A#1 chromatic approach to B1
  // Bar 3: B7#9 turnaround
  48: { midi: 35, dur: 2, vel: 1.0 }, // B1 thumb
  51: { midi: 47, dur: 1, vel: 0.95, pop: true }, // B2 pop
  54: { midi: 33, dur: 1, vel: 0.8 }, // A1
  55: { midi: 30, dur: 2, vel: 0.86 }, // F#1
  58: { midi: 33, dur: 1, vel: 0.84 }, // A1
  60: { midi: 35, dur: 1, vel: 0.9 }, // B1
  62: { midi: 38, dur: 1, vel: 0.95, pop: true }, // D2 pop
  63: { midi: 39, dur: 1, vel: 0.88 } // D#2 snap back to E1
};

const FUNK_STABS: Readonly<Record<number, StabStep>> = {
  // Bar 0: E9
  0: { chord: FUNK_E9, dur: 1.6, vel: 0.85 },
  6: { chord: FUNK_E9, dur: 1.3, vel: 0.92 },
  11: { chord: FUNK_E9, dur: 1.2, vel: 0.78 },
  14: { chord: FUNK_E9, dur: 1.4, vel: 0.88 },
  // Bar 1: A13
  18: { chord: FUNK_A13, dur: 1.5, vel: 0.9 },
  22: { chord: FUNK_A13, dur: 1.2, vel: 0.82 },
  27: { chord: FUNK_A13, dur: 1.4, vel: 0.86 },
  30: { chord: FUNK_A13, dur: 1.5, vel: 0.94 },
  // Bar 2: E9 with funky D9 passing stab
  32: { chord: FUNK_E9, dur: 1.6, vel: 0.85 },
  38: { chord: FUNK_E9, dur: 1.3, vel: 0.92 },
  43: { chord: FUNK_E9, dur: 1.2, vel: 0.8 },
  46: { chord: FUNK_D9, dur: 1.6, vel: 0.96 },
  // Bar 3: B7#9 turnaround hits
  48: { chord: FUNK_B7SHARP9, dur: 1.6, vel: 0.92 },
  51: { chord: FUNK_B7SHARP9, dur: 1.1, vel: 0.8 },
  54: { chord: FUNK_B7SHARP9, dur: 1.4, vel: 0.95 },
  58: { chord: FUNK_B7SHARP9, dur: 1.2, vel: 0.85 },
  62: { chord: FUNK_B7SHARP9, dur: 1.7, vel: 1.0 }
};

// 3. HOUSE (122 BPM · Am9 -> Fmaj9 -> Dm9 -> Em7 · Luxury Club Deep House)
const HOUSE_CHORDS: readonly (readonly number[])[] = [
  [57, 60, 64, 67, 71], // Bar 0: Am9   (A3, C4, E4, G4, B4)
  [53, 57, 60, 64, 67], // Bar 1: Fmaj9 (F3, A3, C4, E4, G4)
  [50, 53, 57, 60, 64], // Bar 2: Dm9   (D3, F3, A3, C4, E4)
  [52, 55, 59, 62, 67] //  Bar 3: Em7   (E3, G3, B3, D4, G4)
];

const HOUSE_CHORD_STAB_STEPS = new Set<number>([0, 3, 6, 10, 14]);

const HOUSE_BASS_PATTERN: Readonly<Record<number, BassStep>> = {
  // Bar 0: Am9
  2: { midi: 33, dur: 2, vel: 0.95 }, // A1
  6: { midi: 33, dur: 2, vel: 0.88 },
  10: { midi: 40, dur: 1.5, vel: 0.9 }, // E2
  11: { midi: 36, dur: 1.5, vel: 0.82 }, // C2
  14: { midi: 31, dur: 2, vel: 0.92 }, // G1 pickup into F1
  // Bar 1: Fmaj9
  18: { midi: 29, dur: 2, vel: 0.96 }, // F1
  22: { midi: 29, dur: 2, vel: 0.88 },
  26: { midi: 36, dur: 1.5, vel: 0.9 }, // C2
  27: { midi: 33, dur: 1.5, vel: 0.82 }, // A1
  30: { midi: 41, dur: 2, vel: 0.9 }, // F2 octave lift
  // Bar 2: Dm9
  34: { midi: 38, dur: 2, vel: 0.95 }, // D2
  38: { midi: 38, dur: 2, vel: 0.88 },
  42: { midi: 33, dur: 1.5, vel: 0.88 }, // A1
  43: { midi: 36, dur: 1.5, vel: 0.84 }, // C2
  46: { midi: 38, dur: 2, vel: 0.9 }, // D2
  // Bar 3: Em7
  50: { midi: 40, dur: 2, vel: 0.94 }, // E2
  54: { midi: 28, dur: 2, vel: 0.98 }, // E1 deep sub drop
  58: { midi: 35, dur: 1.5, vel: 0.88 }, // B1
  59: { midi: 38, dur: 1.5, vel: 0.84 }, // D2
  62: { midi: 31, dur: 2, vel: 0.92 } // G1 leading back to A1
};

const HOUSE_SPARKLES: Readonly<Record<number, MelodyStep>> = {
  6: { midi: 76, dur: 2, vel: 0.55, pan: 0.3 }, // E5
  14: { midi: 79, dur: 2, vel: 0.6, pan: -0.25 }, // G5
  22: { midi: 76, dur: 2, vel: 0.55, pan: 0.25 }, // E5
  30: { midi: 72, dur: 2, vel: 0.58, pan: -0.3 }, // C5
  38: { midi: 74, dur: 2, vel: 0.56, pan: 0.28 }, // D5
  46: { midi: 76, dur: 2, vel: 0.6, pan: -0.22 }, // E5
  54: { midi: 79, dur: 2, vel: 0.62, pan: 0.32 }, // G5
  62: { midi: 83, dur: 2, vel: 0.54, pan: -0.28 } // B5
};

// 4. PHONK (132 BPM · Cm -> Ab -> Fm -> G7 · PR-Lifting Adrenaline)
const PHONK_KICKS = new Set<number>([
  0, 4, 8, 10, 12, // Bar 0
  16, 20, 24, 26, 28, 30, // Bar 1
  32, 36, 40, 42, 44, // Bar 2
  48, 52, 56, 58, 60, 62 // Bar 3
]);
const PHONK_SNARES = new Set<number>([4, 12, 20, 28, 36, 44, 52, 60]);
const PHONK_HAT_ROLLS = new Set<number>([14, 15, 29, 30, 31, 46, 47, 61, 62, 63]);

const PHONK_808_PATTERN: Readonly<Record<number, BassStep>> = {
  // Bar 0: Cm
  0: { midi: 36, dur: 5, vel: 1.0 }, // C2
  6: { midi: 36, dur: 3.5, vel: 0.92 },
  10: { midi: 39, dur: 2, vel: 0.9, slideTo: 43 }, // Eb2 -> G2 slide
  12: { midi: 36, dur: 4, vel: 0.96 },
  // Bar 1: Ab
  16: { midi: 32, dur: 5, vel: 1.0 }, // Ab1
  22: { midi: 32, dur: 3.5, vel: 0.92 },
  26: { midi: 32, dur: 2, vel: 0.9, slideTo: 44 }, // Ab1 -> Ab2 octave slide
  28: { midi: 32, dur: 4, vel: 0.95 },
  // Bar 2: Fm
  32: { midi: 29, dur: 5, vel: 1.0 }, // F1
  38: { midi: 29, dur: 3.5, vel: 0.92 },
  42: { midi: 41, dur: 2, vel: 0.92, slideTo: 36 }, // F2 -> C2 slide
  44: { midi: 29, dur: 4, vel: 0.95 },
  // Bar 3: G7
  48: { midi: 31, dur: 4.5, vel: 1.0 }, // G1
  54: { midi: 31, dur: 3.5, vel: 0.94 },
  58: { midi: 43, dur: 2, vel: 0.94, slideTo: 35 }, // G2 -> B1 slide
  60: { midi: 31, dur: 4, vel: 1.0 }
};

const PHONK_COWBELL_RIFF: Readonly<Record<number, MelodyStep>> = {
  // Bar 0: Cm iconic hook
  0: { midi: 79, dur: 2, vel: 0.95 }, // G5
  2: { midi: 79, dur: 1.5, vel: 0.78 }, // G5
  4: { midi: 75, dur: 2, vel: 0.88 }, // Eb5
  6: { midi: 77, dur: 2, vel: 0.92 }, // F5
  8: { midi: 79, dur: 2, vel: 0.96 }, // G5
  10: { midi: 82, dur: 2, vel: 1.0 }, // Bb5
  12: { midi: 79, dur: 2, vel: 0.9 }, // G5
  14: { midi: 77, dur: 1.8, vel: 0.84 }, // F5
  // Bar 1: Ab
  16: { midi: 80, dur: 2, vel: 0.96 }, // Ab5
  18: { midi: 79, dur: 1.5, vel: 0.82 }, // G5
  20: { midi: 75, dur: 2, vel: 0.9 }, // Eb5
  22: { midi: 72, dur: 2, vel: 0.86 }, // C5
  24: { midi: 75, dur: 2, vel: 0.92 }, // Eb5
  26: { midi: 77, dur: 2, vel: 0.94 }, // F5
  28: { midi: 79, dur: 2, vel: 0.96 }, // G5
  30: { midi: 75, dur: 1.8, vel: 0.82 }, // Eb5
  // Bar 2: Fm
  32: { midi: 77, dur: 2, vel: 0.96 }, // F5
  34: { midi: 77, dur: 1.5, vel: 0.8 }, // F5
  36: { midi: 80, dur: 2, vel: 0.94 }, // Ab5
  38: { midi: 79, dur: 2, vel: 0.9 }, // G5
  40: { midi: 77, dur: 2, vel: 0.92 }, // F5
  42: { midi: 75, dur: 2, vel: 0.88 }, // Eb5
  44: { midi: 72, dur: 2, vel: 0.92 }, // C5
  46: { midi: 74, dur: 1.8, vel: 0.85 }, // D5
  // Bar 3: G7 harmonic-minor tension
  48: { midi: 79, dur: 2, vel: 0.96 }, // G5
  50: { midi: 77, dur: 1.5, vel: 0.84 }, // F5
  52: { midi: 74, dur: 2, vel: 0.9 }, // D5
  54: { midi: 71, dur: 2, vel: 0.92 }, // B4
  56: { midi: 74, dur: 2, vel: 0.92 }, // D5
  58: { midi: 77, dur: 2, vel: 0.94 }, // F5
  60: { midi: 79, dur: 2, vel: 0.98 }, // G5
  62: { midi: 83, dur: 1.8, vel: 1.0 } // B5 leading snap to C
};

const PHONK_PULSE_ROOTS: readonly number[] = [48, 44, 41, 43]; // C3, Ab2, F2, G2

// 5. LO-FI (82 BPM · Bbmaj7 -> Gm9 -> Cm9 -> F13 · Midnight Jazz Swing)
const LOFI_CHORDS: readonly (readonly number[])[] = [
  [58, 62, 65, 69, 72], // Bar 0: Bbmaj9 (Bb3, D4, F4, A4, C5)
  [55, 58, 62, 65, 69], // Bar 1: Gm9    (G3, Bb3, D4, F4, A4)
  [60, 63, 67, 70, 74], // Bar 2: Cm9    (C4, Eb4, G4, Bb4, D5)
  [57, 62, 63, 67, 72] //  Bar 3: F13    (A3, D4, Eb4, G4, C5 — lush rootless jazz voicing)
];

const LOFI_KICKS = new Set<number>([0, 7, 10, 16, 22, 26, 32, 39, 42, 48, 54, 58, 61]);
const LOFI_SNARES = new Set<number>([4, 12, 20, 28, 36, 44, 52, 60]);
const LOFI_BRUSH_GHOSTS = new Set<number>([15, 31, 47, 63]);

const LOFI_BASS_PATTERN: Readonly<Record<number, BassStep>> = {
  // Bar 0: Bbmaj7
  0: { midi: 34, dur: 6, vel: 0.95 }, // Bb1
  8: { midi: 41, dur: 4, vel: 0.8 }, // F2
  12: { midi: 38, dur: 2, vel: 0.72 }, // D2
  14: { midi: 33, dur: 2, vel: 0.76 }, // A1 walking down to G1
  // Bar 1: Gm9
  16: { midi: 31, dur: 6, vel: 0.95 }, // G1
  24: { midi: 38, dur: 4, vel: 0.8 }, // D2
  28: { midi: 34, dur: 2, vel: 0.74 }, // Bb1
  30: { midi: 35, dur: 2, vel: 0.78 }, // B1 chromatic walk to C2
  // Bar 2: Cm9
  32: { midi: 36, dur: 6, vel: 0.95 }, // C2
  40: { midi: 43, dur: 4, vel: 0.82 }, // G2
  44: { midi: 39, dur: 2, vel: 0.74 }, // Eb2
  46: { midi: 30, dur: 2, vel: 0.76 }, // Gb1 tritone slide into F1
  // Bar 3: F13
  48: { midi: 29, dur: 6, vel: 0.96 }, // F1
  56: { midi: 36, dur: 4, vel: 0.82 }, // C2
  60: { midi: 33, dur: 2, vel: 0.76 }, // A1
  62: { midi: 33, dur: 2, vel: 0.74 } // A1 leading up to Bb1
};

const LOFI_LEAD_LICKS: Readonly<Record<number, MelodyStep>> = {
  6: { midi: 77, dur: 3, vel: 0.56, pan: 0.22 }, // F5
  10: { midi: 74, dur: 4, vel: 0.52, pan: -0.18 }, // D5
  22: { midi: 72, dur: 3, vel: 0.54, pan: 0.26 }, // C5
  26: { midi: 69, dur: 4, vel: 0.5, pan: -0.22 }, // A4
  38: { midi: 75, dur: 3, vel: 0.56, pan: 0.2 }, // Eb5
  42: { midi: 74, dur: 2, vel: 0.48, pan: -0.14 }, // D5
  45: { midi: 70, dur: 3, vel: 0.52, pan: 0.16 }, // Bb4
  54: { midi: 72, dur: 3, vel: 0.54, pan: -0.24 }, // C5
  58: { midi: 69, dur: 2, vel: 0.48, pan: 0.2 }, // A4
  61: { midi: 67, dur: 3, vel: 0.46, pan: -0.12 } // G4
};

/**
 * 100% offline Web Audio API real-time groove sequencer & polyphonic synthesizer
 * for AURA CLUB. Produces 5 distinct 4-bar evolving arrangements with zero clicks,
 * zero node leaks, and phase-locked real-time beat energy for 3D speaker animation.
 */
export class MusicEngine {
  private ctx: AudioContext | null = null;
  private style: MusicStyle = 'off';
  private volume = 0.72;
  private muted = false;

  // Persistent master signal chain (created once per AudioContext)
  private masterGain: GainNode | null = null;
  private masterNodes: AudioNode[] = [];

  // Persistent stereo staggered delay send (0.28s L / 0.42s R, 0.32 LPF feedback)
  private delayInput: GainNode | null = null;
  private delayReturn: GainNode | null = null;

  // Per-session voice routing buses (crossfaded cleanly on style change / mute)
  private sessionBus: GainNode | null = null;
  private sessionDelaySend: GainNode | null = null;

  // Optional cozy vinyl crackle loop (active only during 'lofi')
  private vinylSource: AudioBufferSourceNode | null = null;
  private vinylGain: GainNode | null = null;

  // Reusable pre-generated AudioBuffers & saturation curves (once per AudioContext)
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private vinylNoiseBuffer: AudioBuffer | null = null;
  private readonly warmDriveCurve: Float32Array<ArrayBuffer> = createSaturationCurve(2.4);
  private readonly heavy808Curve: Float32Array<ArrayBuffer> = createSaturationCurve(4.6);

  // Sample-accurate lookahead scheduler state
  private schedulerTimer: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private loopCount = 0;

  // Phase-locked beat/accent energy tracking for 3D speakers
  private beatImpulses: BeatImpulse[] = [];
  private lastBeatImpulseTime = -10;
  private beatEnergy = 0;

  // -------------------------------------------------------------------------
  // Public API (matches src/core/audio.ts verbatim)
  // -------------------------------------------------------------------------

  public setStyle(style: MusicStyle, ctx: AudioContext | null): void {
    const prevStyle = this.style;
    this.style = style;

    if (style === 'off' || style === 'local') {
      this.stopScheduler();
      this.stopVinylTexture(0.09);
      this.retireSessionBus(0.09);
      this.clearBeatEnergy();
      if (this.ctx && this.masterGain) {
        this.rampGain(this.masterGain.gain, 0, 0.11);
      }
      return;
    }

    // Remember requested style even if AudioContext isn't ready yet (e.g. muted)
    if (!ctx) {
      this.stopScheduler();
      this.stopVinylTexture(0.06);
      this.retireSessionBus(0.06);
      return;
    }

    const ctxChanged = this.ctx !== ctx;
    if (ctxChanged || !this.masterGain) {
      this.initAudioGraph(ctx);
    }

    if (this.muted) {
      this.stopScheduler();
      this.stopVinylTexture(0.05);
      this.retireSessionBus(0.05);
      return;
    }

    // Already actively playing this exact style on this context — keep groove uninterrupted
    if (!ctxChanged && prevStyle === style && this.schedulerTimer !== null && this.sessionBus) {
      this.applyMasterGain(0.06);
      this.updateDelayReturn(style, 0.08);
      return;
    }

    this.startStyleSession(style);
  }

  public getStyle(): MusicStyle {
    return this.style;
  }

  public setVolume(v: number): void {
    this.volume = clamp(Number.isFinite(v) ? v : 0.72, 0, 1);
    if (this.ctx && this.masterGain && !this.muted && this.style !== 'off' && this.style !== 'local') {
      this.applyMasterGain(0.045);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;

    if (muted) {
      this.stopScheduler();
      this.stopVinylTexture(0.06);
      this.retireSessionBus(0.06);
      this.clearBeatEnergy();
      if (this.ctx && this.masterGain) {
        this.rampGain(this.masterGain.gain, 0, 0.065);
      }
      return;
    }

    // Unmuted while a playable style & context already exist -> resume cleanly
    if (this.style !== 'off' && this.style !== 'local' && this.ctx) {
      if (!this.masterGain) {
        this.initAudioGraph(this.ctx);
      }
      if (this.schedulerTimer === null) {
        this.startStyleSession(this.style);
      } else {
        this.applyMasterGain(0.075);
      }
    }
  }

  public getBeatEnergy(): number {
    if (this.muted || this.style === 'off' || !this.ctx || this.ctx.state !== 'running') {
      this.beatEnergy = 0;
      return 0;
    }

    const now = this.ctx.currentTime;
    let peak = 0;

    // Evaluate all triggered impulses (time <= now) and prune decayed entries
    let writeIdx = 0;
    for (let i = 0; i < this.beatImpulses.length; i++) {
      const imp = this.beatImpulses[i];
      const dt = now - imp.time;
      if (dt > 1.4) {
        continue; // Decayed below 0.0001
      }
      this.beatImpulses[writeIdx++] = imp;
      if (dt >= 0) {
        const val = imp.strength * Math.exp(-dt * 7);
        if (val > peak) {
          peak = val;
        }
      }
    }
    this.beatImpulses.length = writeIdx;

    // Fallback check against last triggered beat timestamp
    if (this.lastBeatImpulseTime <= now && now - this.lastBeatImpulseTime <= 1.4) {
      const fallback = Math.exp(-(now - this.lastBeatImpulseTime) * 7) * 0.15;
      if (fallback > peak) peak = fallback;
    }

    this.beatEnergy = clamp(peak, 0, 1);
    return this.beatEnergy;
  }

  // -------------------------------------------------------------------------
  // Audio Graph, Delay Network & Pre-Generated Noise Buffers
  // -------------------------------------------------------------------------

  private initAudioGraph(ctx: AudioContext): void {
    this.stopScheduler();
    this.stopVinylTexture(0.02);
    this.retireSessionBus(0.02);

    // Cleanly disconnect any prior AudioContext master/delay nodes
    for (let i = 0; i < this.masterNodes.length; i++) {
      try {
        this.masterNodes[i].disconnect();
      } catch {
        // Already disconnected
      }
    }
    this.masterNodes = [];

    this.ctx = ctx;

    // Master Gain -> Glue Compressor (-16 dB, 3.5:1) -> Warm Master Lowpass (11 kHz) -> Destination
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0, ctx.currentTime);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, ctx.currentTime);
    compressor.knee.setValueAtTime(12, ctx.currentTime);
    compressor.ratio.setValueAtTime(3.5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.008, ctx.currentTime);
    compressor.release.setValueAtTime(0.16, ctx.currentTime);

    const masterFilter = ctx.createBiquadFilter();
    masterFilter.type = 'lowpass';
    masterFilter.frequency.setValueAtTime(11000, ctx.currentTime);
    masterFilter.Q.setValueAtTime(0.55, ctx.currentTime);

    masterGain.connect(compressor);
    compressor.connect(masterFilter);
    masterFilter.connect(ctx.destination);

    // Dedicated Stereo Staggered Delay Send (L: 0.28s, R: 0.42s, LPF feedback: 0.32)
    const delayInput = ctx.createGain();
    delayInput.gain.setValueAtTime(1.0, ctx.currentTime);

    const delayReturn = ctx.createGain();
    delayReturn.gain.setValueAtTime(0.3, ctx.currentTime);

    const delayL = ctx.createDelay(1.0);
    delayL.delayTime.setValueAtTime(0.28, ctx.currentTime);
    const lpfL = ctx.createBiquadFilter();
    lpfL.type = 'lowpass';
    lpfL.frequency.setValueAtTime(2600, ctx.currentTime);
    lpfL.Q.setValueAtTime(0.65, ctx.currentTime);
    const fbL = ctx.createGain();
    fbL.gain.setValueAtTime(0.32, ctx.currentTime);
    const panL = ctx.createStereoPanner();
    panL.pan.setValueAtTime(-0.68, ctx.currentTime);

    const delayR = ctx.createDelay(1.0);
    delayR.delayTime.setValueAtTime(0.42, ctx.currentTime);
    const lpfR = ctx.createBiquadFilter();
    lpfR.type = 'lowpass';
    lpfR.frequency.setValueAtTime(2400, ctx.currentTime);
    lpfR.Q.setValueAtTime(0.65, ctx.currentTime);
    const fbR = ctx.createGain();
    fbR.gain.setValueAtTime(0.32, ctx.currentTime);
    const panR = ctx.createStereoPanner();
    panR.pan.setValueAtTime(0.68, ctx.currentTime);

    delayInput.connect(delayL);
    delayL.connect(lpfL);
    lpfL.connect(fbL);
    fbL.connect(delayL);
    lpfL.connect(panL);
    panL.connect(delayReturn);

    delayInput.connect(delayR);
    delayR.connect(lpfR);
    lpfR.connect(fbR);
    fbR.connect(delayR);
    lpfR.connect(panR);
    panR.connect(delayReturn);

    delayReturn.connect(masterGain);

    this.masterGain = masterGain;
    this.delayInput = delayInput;
    this.delayReturn = delayReturn;
    this.masterNodes = [
      masterGain,
      compressor,
      masterFilter,
      delayInput,
      delayReturn,
      delayL,
      lpfL,
      fbL,
      panL,
      delayR,
      lpfR,
      fbR,
      panR
    ];

    this.buildNoiseBuffers(ctx);
  }

  private buildNoiseBuffers(ctx: AudioContext): void {
    const sr = ctx.sampleRate;

    // 1. White noise buffer (2.0s) for crisp snares, claps, hi-hats
    const whiteLen = Math.floor(sr * 2.0);
    const whiteBuf = ctx.createBuffer(1, whiteLen, sr);
    const whiteData = whiteBuf.getChannelData(0);
    for (let i = 0; i < whiteLen; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = whiteBuf;

    // 2. Pink noise buffer (2.5s, Paul Kellet filter) for warm jazz brushes
    const pinkLen = Math.floor(sr * 2.5);
    const pinkBuf = ctx.createBuffer(1, pinkLen, sr);
    const pinkData = pinkBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < pinkLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      pinkData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    this.pinkNoiseBuffer = pinkBuf;

    // 3. Cozy warm vinyl dust & soft crackle buffer (4.0s) for Lo-Fi mode
    const vinylLen = Math.floor(sr * 4.0);
    const vinylBuf = ctx.createBuffer(1, vinylLen, sr);
    const vinylData = vinylBuf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < vinylLen; i++) {
      const basePink = pinkData[i % pinkLen] * 0.24;
      let dust = 0;
      const r = Math.random();
      if (r < 0.00055) {
        // Occasional warm micro-crackle impulse
        dust = (Math.random() * 2 - 1) * (0.28 + Math.random() * 0.42);
      } else if (r < 0.0022) {
        dust = (Math.random() * 2 - 1) * 0.09;
      }
      // Subtle 1-pole smoothing so dust feels analog & never harsh
      lp = lp * 0.45 + (basePink + dust) * 0.55;
      vinylData[i] = lp;
    }
    this.vinylNoiseBuffer = vinylBuf;
  }

  private volumeToGain(v: number): number {
    if (v <= 0.0001) return 0;
    return Math.pow(clamp(v, 0, 1), 1.35) * 0.62;
  }

  private rampGain(param: AudioParam, target: number, durationSec: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = Math.max(0.01, durationSec);
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + dur);
  }

  private applyMasterGain(rampSec: number): void {
    if (!this.masterGain) return;
    const target = this.muted || this.style === 'off' ? 0 : this.volumeToGain(this.volume);
    this.rampGain(this.masterGain.gain, target, rampSec);
  }

  private updateDelayReturn(style: PlayableStyle, rampSec: number): void {
    if (!this.delayReturn) return;
    this.rampGain(this.delayReturn.gain, STYLE_CONFIGS[style].delayWet, rampSec);
  }

  private retireSessionBus(fadeSec: number): void {
    const oldBus = this.sessionBus;
    const oldDelaySend = this.sessionDelaySend;
    this.sessionBus = null;
    this.sessionDelaySend = null;

    if (!oldBus && !oldDelaySend) return;

    if (this.ctx) {
      const now = this.ctx.currentTime;
      const dur = Math.max(0.02, fadeSec);
      if (oldBus) {
        oldBus.gain.cancelScheduledValues(now);
        oldBus.gain.setValueAtTime(oldBus.gain.value, now);
        oldBus.gain.linearRampToValueAtTime(0, now + dur);
      }
      if (oldDelaySend) {
        oldDelaySend.gain.cancelScheduledValues(now);
        oldDelaySend.gain.setValueAtTime(oldDelaySend.gain.value, now);
        oldDelaySend.gain.linearRampToValueAtTime(0, now + dur);
      }
    }

    const cleanupDelayMs = Math.ceil(fadeSec * 1000) + 60;
    window.setTimeout(() => {
      try {
        oldBus?.disconnect();
      } catch {
        // Ignore
      }
      try {
        oldDelaySend?.disconnect();
      } catch {
        // Ignore
      }
    }, cleanupDelayMs);
  }

  private startStyleSession(style: PlayableStyle): void {
    if (!this.ctx || !this.masterGain || !this.delayInput) return;

    this.stopScheduler();
    this.stopVinylTexture(0.08);
    this.retireSessionBus(0.085);
    this.clearBeatEnergy();

    const now = this.ctx.currentTime;

    // Fresh per-style voice & delay send buses with anti-click fade-in
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(0, now);
    bus.gain.linearRampToValueAtTime(1.0, now + 0.045);
    bus.connect(this.masterGain);

    const delaySend = this.ctx.createGain();
    delaySend.gain.setValueAtTime(0, now);
    delaySend.gain.linearRampToValueAtTime(1.0, now + 0.045);
    delaySend.connect(this.delayInput);

    this.sessionBus = bus;
    this.sessionDelaySend = delaySend;

    this.updateDelayReturn(style, 0.08);
    this.applyMasterGain(0.08);

    if (style === 'lofi') {
      this.startVinylTexture();
    }

    this.stepIndex = 0;
    this.loopCount = 0;
    this.nextStepTime = now + 0.05;

    // Schedule first batch right away for instant response, then maintain 25ms lookahead
    this.scheduleLoop();
    this.schedulerTimer = window.setInterval(() => {
      this.scheduleLoop();
    }, LOOKAHEAD_MS);
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private startVinylTexture(): void {
    if (!this.ctx || !this.vinylNoiseBuffer || !this.sessionBus) return;
    this.stopVinylTexture(0.04);

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.vinylNoiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2150, now);
    filter.Q.setValueAtTime(0.55, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.45);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sessionBus);
    autoRelease(src, [src, filter, gain]);
    src.start(now);

    this.vinylSource = src;
    this.vinylGain = gain;
  }

  private stopVinylTexture(fadeSec: number): void {
    const src = this.vinylSource;
    const gain = this.vinylGain;
    this.vinylSource = null;
    this.vinylGain = null;

    if (!src) return;
    if (this.ctx && gain) {
      const now = this.ctx.currentTime;
      const dur = Math.max(0.02, fadeSec);
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + dur);
      try {
        src.stop(now + dur + 0.02);
      } catch {
        // Already stopped
      }
    } else {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    }
  }

  private clearBeatEnergy(): void {
    this.beatImpulses.length = 0;
    this.lastBeatImpulseTime = -10;
    this.beatEnergy = 0;
  }

  private emitBeatImpulse(time: number, strength: number): void {
    this.beatImpulses.push({ time, strength: clamp(strength, 0, 1) });
    if (time > this.lastBeatImpulseTime) {
      this.lastBeatImpulseTime = time;
    }
    if (this.beatImpulses.length > 24) {
      this.beatImpulses.splice(0, this.beatImpulses.length - 16);
    }
  }

  // -------------------------------------------------------------------------
  // Sample-Accurate Lookahead Sequencer Loop
  // -------------------------------------------------------------------------

  private scheduleLoop(): void {
    if (!this.ctx || this.muted || this.style === 'off' || this.style === 'local' || !this.sessionBus) return;
    if (this.ctx.state === 'suspended') {
      return;
    }

    const now = this.ctx.currentTime;
    // Recover gracefully if the browser tab was background-throttled
    if (this.nextStepTime < now - 0.16) {
      this.nextStepTime = now + 0.04;
    }

    const cfg = STYLE_CONFIGS[this.style];
    const baseStepSec = 60 / cfg.bpm / 4;

    while (this.nextStepTime < now + SCHEDULE_AHEAD_SEC) {
      const swingOffset = this.stepIndex % 2 === 1 ? baseStepSec * cfg.swing : 0;
      const stepTime = this.nextStepTime + swingOffset;

      this.scheduleStep(this.style, this.stepIndex, stepTime, baseStepSec);

      this.nextStepTime += baseStepSec;
      this.stepIndex = (this.stepIndex + 1) % PATTERN_LENGTH;
      if (this.stepIndex === 0) {
        this.loopCount++;
      }
    }
  }

  private scheduleStep(style: PlayableStyle, step: number, t: number, stepSec: number): void {
    switch (style) {
      case 'zen':
        this.scheduleZenStep(step, t, stepSec);
        break;
      case 'funk':
        this.scheduleFunkStep(step, t, stepSec);
        break;
      case 'house':
        this.scheduleHouseStep(step, t, stepSec);
        break;
      case 'phonk':
        this.schedulePhonkStep(step, t, stepSec);
        break;
      case 'lofi':
        this.scheduleLofiStep(step, t, stepSec);
        break;
    }
  }

  // -------------------------------------------------------------------------
  // 1. ZEN Arrangement (68 BPM · Dmaj9 -> Bm9 -> Gmaj9 -> A13sus4)
  // -------------------------------------------------------------------------

  private scheduleZenStep(step: number, t: number, stepSec: number): void {
    const bar = Math.floor(step / 16);
    const barStep = step % 16;

    // Lush analog poly-pad blooming smoothly at each bar boundary
    if (barStep === 0) {
      this.playWarmPad(t, ZEN_CHORDS[bar], stepSec * 16.5, 0.25);
      this.playSubPulse(t, ZEN_SUB_ROOTS[bar], stepSec * 7.5, 0.24);
      this.emitBeatImpulse(t, 0.54);
    } else if (barStep === 8) {
      // Gentle mid-bar breathing sub pulse
      this.playSubPulse(t, ZEN_SUB_ROOTS[bar] + 7, stepSec * 5.5, 0.14);
      this.emitBeatImpulse(t, 0.3);
    }

    // Glassy FM Rhodes syncopated arpeggio
    const rhodes = ZEN_RHODES_PATTERN[step];
    if (rhodes) {
      // Subtle B-cycle octave/harmony shimmer on odd loops for long-form evolution
      const pitch =
        this.loopCount % 2 === 1 && (step === 10 || step === 42) ? rhodes.midi + 12 : rhodes.midi;
      this.playRhodesNote(t, pitch, rhodes.dur * stepSec * 1.6, rhodes.vel ?? 0.7, rhodes.pan ?? 0, 0.52);
      if (barStep === 6 || barStep === 10) {
        this.emitBeatImpulse(t, 0.24);
      }
    }

    // Airy pentatonic chime overtones
    const chime = ZEN_CHIMES[step];
    if (chime !== undefined && (this.loopCount % 2 === 0 || step !== 24)) {
      this.playZenChime(t, chime, stepSec * 9, 0.12);
    }
  }

  // -------------------------------------------------------------------------
  // 2. FUNK Arrangement (114 BPM · E9 Dorian -> A13 -> E9 -> B7#9)
  // -------------------------------------------------------------------------

  private scheduleFunkStep(step: number, t: number, stepSec: number): void {
    const barStep = step % 16;

    // Punchy analog funk kick
    if (FUNK_KICKS.has(step)) {
      const isOne = barStep === 0;
      this.playFunkKick(t, isOne ? 1.0 : 0.84);
      this.emitBeatImpulse(t, isOne ? 1.0 : 0.8);
    }

    // Snappy funk snare backbeat + subtle ghost notes
    if (FUNK_SNARE_ACCENTS.has(step)) {
      this.playFunkSnare(t, 0.96, false);
      this.emitBeatImpulse(t, 0.62);
    } else if (FUNK_SNARE_GHOSTS.has(step)) {
      const vel = step >= 61 ? 0.52 : 0.26; // Extra crisp turnaround ghost fill on bar 3
      this.playFunkSnare(t, vel, true);
    }

    // 16th-note funky closed / open hi-hat groove
    const isOpenHat = FUNK_OPEN_HATS.has(step);
    if (isOpenHat) {
      this.playHiHat(t, true, 0.52, stepSec * 1.05);
    } else {
      const accent = barStep % 4 === 0 ? 0.42 : barStep % 2 === 0 ? 0.26 : 0.16;
      this.playHiHat(t, false, accent, 0.045);
    }

    // Syncopated E-Dorian Slap / FM Funk Bassline
    const bass = FUNK_BASS_PATTERN[step];
    if (bass) {
      this.playSlapBass(t, bass.midi, bass.dur * stepSec * 0.95, bass.vel ?? 0.9, bass.pop ?? false);
    }

    // Auto-Wah Clavinet / Funk Brass Stabs
    const stab = FUNK_STABS[step];
    if (stab) {
      this.playFunkStab(t, stab.chord, stab.dur * stepSec, stab.vel ?? 0.88);
      if (!FUNK_KICKS.has(step) && !FUNK_SNARE_ACCENTS.has(step)) {
        this.emitBeatImpulse(t, 0.42);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. HOUSE Arrangement (122 BPM · Am9 -> Fmaj9 -> Dm9 -> Em7)
  // -------------------------------------------------------------------------

  private scheduleHouseStep(step: number, t: number, stepSec: number): void {
    const bar = Math.floor(step / 16);
    const barStep = step % 16;

    // Solid four-on-the-floor deep warm club kick
    if (barStep % 4 === 0) {
      this.playHouseKick(t, barStep === 0 ? 1.0 : 0.94);
      this.emitBeatImpulse(t, 1.0);
    } else if (step === 62 && this.loopCount % 2 === 1) {
      // Turnaround pickup ghost kick every 8 bars
      this.playHouseKick(t, 0.65);
      this.emitBeatImpulse(t, 0.72);
    }

    // Layered club handclap on beats 2 & 4
    if (barStep === 4 || barStep === 12) {
      this.playClap(t, 0.78);
      this.emitBeatImpulse(t, 0.6);
    }

    // Iconic offbeat open hi-hat on every '&' step + silky 16th shaker
    if (barStep % 4 === 2) {
      this.playHiHat(t, true, 0.48, stepSec * 1.45);
    } else if (barStep % 2 === 1) {
      this.playHiHat(t, false, 0.16, 0.036);
    }

    // Deep warm syncopated rolling sub-bass
    const bass = HOUSE_BASS_PATTERN[step];
    if (bass) {
      this.playHouseBass(t, bass.midi, bass.dur * stepSec * 0.95, bass.vel ?? 0.92);
    }

    // Lush filtered Rhodes/organ club chords pumping with sidechain-style bloom
    if (HOUSE_CHORD_STAB_STEPS.has(barStep)) {
      const chord = HOUSE_CHORDS[bar];
      const durSteps = barStep === 0 ? 2.6 : barStep === 6 || barStep === 14 ? 2.0 : 1.5;
      const vel = barStep === 0 ? 0.62 : 0.82;
      this.playHouseChord(t, chord, durSteps * stepSec, vel, barStep === 0);
    }

    // Subtle shimmering Rhodes top sparkle on alternate bars/loops
    const sparkle = HOUSE_SPARKLES[step];
    if (sparkle && (this.loopCount % 2 === 1 || bar % 2 === 1)) {
      this.playRhodesNote(
        t,
        sparkle.midi,
        sparkle.dur * stepSec * 1.5,
        sparkle.vel ?? 0.55,
        sparkle.pan ?? 0,
        0.55
      );
    }
  }

  // -------------------------------------------------------------------------
  // 4. PHONK Arrangement (132 BPM · Cm -> Ab -> Fm -> G7)
  // -------------------------------------------------------------------------

  private schedulePhonkStep(step: number, t: number, stepSec: number): void {
    const bar = Math.floor(step / 16);
    const barStep = step % 16;

    // Aggressive punchy trap kick
    if (PHONK_KICKS.has(step)) {
      const strong = barStep % 4 === 0;
      this.playTrapKick(t, strong ? 1.0 : 0.84);
      this.emitBeatImpulse(t, strong ? 1.0 : 0.82);
    }

    // Crisp snappy trap snare on beats 2 & 4
    if (PHONK_SNARES.has(step)) {
      this.playTrapSnare(t, 0.96);
      this.emitBeatImpulse(t, 0.64);
    }

    // Rapid 16th hi-hats + adrenaline 32nd-note trap hi-hat rolls
    if (PHONK_HAT_ROLLS.has(step)) {
      const subStep = stepSec * 0.5;
      this.playHiHat(t, false, 0.34, 0.032, 8600);
      this.playHiHat(t + subStep, false, 0.28, 0.03, 9400);
      // Occasional 3-hit buzz roll right before bar 0 drop
      if (step === 63) {
        this.playHiHat(t + stepSec * 0.25, false, 0.24, 0.025, 10200);
      }
    } else if (barStep === 14 && this.loopCount % 2 === 0) {
      this.playHiHat(t, true, 0.36, stepSec * 1.1, 7800);
    } else {
      const vel = barStep % 2 === 0 ? 0.34 : 0.2;
      this.playHiHat(t, false, vel, 0.035, 8400);
    }

    // Heavy saturated 808 sub-bass with pitch slides
    const sub = PHONK_808_PATTERN[step];
    if (sub) {
      this.play808Bass(t, sub.midi, sub.dur * stepSec * 0.95, sub.vel ?? 0.95, sub.slideTo);
    }

    // Iconic melodic 808 cowbell lead hook (dual detuned squares at 1 : 1.48 ratio)
    const cow = PHONK_COWBELL_RIFF[step];
    if (cow) {
      // Shift final pickup note up slightly on odd loops for subtle hype variation
      const midi = this.loopCount % 2 === 1 && step === 62 ? 84 : cow.midi;
      this.playPhonkCowbell(t, midi, cow.dur * stepSec * 1.1, cow.vel ?? 0.9);
      if (!PHONK_KICKS.has(step) && !PHONK_SNARES.has(step)) {
        this.emitBeatImpulse(t, 0.45);
      }
    }

    // Dark rhythmic low sawtooth synth pulse on offbeat 8th-note steps
    if (barStep % 2 === 1) {
      const pulseMidi = PHONK_PULSE_ROOTS[bar];
      this.playDarkPulse(t, pulseMidi, stepSec * 0.85, barStep % 4 === 3 ? 0.26 : 0.18);
    }
  }

  // -------------------------------------------------------------------------
  // 5. LO-FI Arrangement (82 BPM · Bbmaj7 -> Gm9 -> Cm9 -> F13)
  // -------------------------------------------------------------------------

  private scheduleLofiStep(step: number, t: number, stepSec: number): void {
    const bar = Math.floor(step / 16);
    const barStep = step % 16;

    // Soft low-passed dusty boom-bap kick
    if (LOFI_KICKS.has(step)) {
      const isDownbeat = barStep === 0;
      this.playLofiKick(t, isDownbeat ? 0.95 : 0.74);
      this.emitBeatImpulse(t, isDownbeat ? 0.92 : 0.68);
    }

    // Warm brushed jazz snare (micro-laid-back +8ms pocket!)
    if (LOFI_SNARES.has(step)) {
      this.playBrushSnare(t + 0.008, 0.82);
      this.emitBeatImpulse(t, 0.56);
    } else if (LOFI_BRUSH_GHOSTS.has(step)) {
      this.playBrushSnare(t + 0.006, 0.3);
    }

    // Swung dusty mellow hi-hat (every 8th + occasional soft 16th)
    if (barStep % 2 === 0) {
      this.playLofiHat(t, barStep % 4 === 2 ? 0.28 : 0.2, barStep === 14);
    } else if (barStep === 7 || barStep === 15) {
      this.playLofiHat(t, 0.12, false);
    }

    // Walking / root-fifth warm sine jazz bass
    const bass = LOFI_BASS_PATTERN[step];
    if (bass) {
      this.playLofiBass(t, bass.midi, bass.dur * stepSec * 0.94, bass.vel ?? 0.85);
    }

    // Soulful rolled detuned Rhodes 7th/9th chords with subtle tape warmth
    if (barStep === 0) {
      this.playLofiRhodesChord(t, LOFI_CHORDS[bar], stepSec * 9.5, 0.62);
    } else if (barStep === 10) {
      // Gentle syncopated Rhodes comping re-voicing
      this.playLofiRhodesChord(t, LOFI_CHORDS[bar], stepSec * 5.2, 0.44);
    }

    // Sparse midnight jazz Rhodes melody licks
    const lick = LOFI_LEAD_LICKS[step];
    if (lick && (this.loopCount % 2 === 0 || bar >= 2)) {
      this.playRhodesNote(t + 0.01, lick.midi, lick.dur * stepSec * 1.45, lick.vel ?? 0.5, lick.pan ?? 0, 0.42, 2400);
    }
  }

  // -------------------------------------------------------------------------
  // Synthesized Instrument Voices (Zero-Leak Auto-Released Subgraphs)
  // -------------------------------------------------------------------------

  /** Zen: Lush detuned dual-oscillator analog poly-pad with slow sweeping LPF (350-1100 Hz) */
  private playWarmPad(t: number, chord: readonly number[], duration: number, level: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    const delaySend = this.sessionDelaySend;
    if (!ctx || !bus || !delaySend) return;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.35, t);
    filter.frequency.setValueAtTime(350, t);
    filter.frequency.exponentialRampToValueAtTime(1100, t + duration * 0.48);
    filter.frequency.exponentialRampToValueAtTime(400, t + duration + 1.2);

    const env = ctx.createGain();
    const peak = level / Math.sqrt(chord.length);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + Math.min(1.15, duration * 0.35));
    env.gain.setValueAtTime(peak * 0.92, t + duration * 0.78);
    env.gain.linearRampToValueAtTime(0.0001, t + duration + 1.35);

    const sendGain = ctx.createGain();
    sendGain.gain.setValueAtTime(0.32, t);

    filter.connect(env);
    env.connect(bus);
    env.connect(sendGain);
    sendGain.connect(delaySend);

    const stopTime = t + duration + 1.45;
    const allNodes: AudioNode[] = [filter, env, sendGain];
    let lastOsc: OscillatorNode | null = null;

    for (let i = 0; i < chord.length; i++) {
      const freq = midiToFreq(chord[i]);

      const oscTri = ctx.createOscillator();
      oscTri.type = 'triangle';
      oscTri.frequency.setValueAtTime(freq, t);
      oscTri.detune.setValueAtTime(-5.5 + i * 0.8, t);

      const oscSin = ctx.createOscillator();
      oscSin.type = 'sine';
      oscSin.frequency.setValueAtTime(freq, t);
      oscSin.detune.setValueAtTime(5.5 - i * 0.6, t);

      oscTri.connect(filter);
      oscSin.connect(filter);
      oscTri.start(t);
      oscSin.start(t);
      oscTri.stop(stopTime);
      oscSin.stop(stopTime);

      allNodes.push(oscTri, oscSin);
      lastOsc = oscSin;
    }

    if (lastOsc) {
      autoRelease(lastOsc, allNodes);
    }
  }

  /** Zen / House / Lo-Fi: Glassy FM Rhodes electric piano (carrier sine + fast-decay 2x modulator) */
  private playRhodesNote(
    t: number,
    midi: number,
    duration: number,
    vel: number,
    pan: number,
    delayAmount: number,
    cutoffHz = 4600
  ): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    const delaySend = this.sessionDelaySend;
    if (!ctx || !bus || !delaySend) return;

    const freq = midiToFreq(midi);

    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, t);

    // Classic Rhodes tine bell: 2x modulator decaying quickly from bright glassy chime to warm sine
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2.0, t);
    mod.detune.setValueAtTime(2.5, t);

    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(Math.max(1, freq * 1.45 * vel), t);
    modGain.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.08), t + 0.22);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, t);
    filter.Q.setValueAtTime(0.6, t);

    const env = ctx.createGain();
    const peak = Math.max(0.0005, 0.21 * vel);
    const decayMid = Math.max(0.04, Math.min(0.45, duration * 0.4));
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.012);
    env.gain.exponentialRampToValueAtTime(peak * 0.38, t + decayMid);
    env.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(decayMid + 0.05, duration + 0.25));

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(pan, -0.75, 0.75), t);

    const sendGain = ctx.createGain();
    sendGain.gain.setValueAtTime(delayAmount, t);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(filter);
    filter.connect(env);
    env.connect(panner);
    panner.connect(bus);
    panner.connect(sendGain);
    sendGain.connect(delaySend);

    const stopTime = t + duration + 0.32;
    carrier.start(t);
    mod.start(t);
    carrier.stop(stopTime);
    mod.stop(stopTime);

    autoRelease(carrier, [carrier, mod, modGain, filter, env, panner, sendGain]);
  }

  /** Zen: Airy crystalline pentatonic overtone chime */
  private playZenChime(t: number, midi: number, duration: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    const delaySend = this.sessionDelaySend;
    if (!ctx || !bus || !delaySend) return;

    const freq = midiToFreq(midi);
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, t);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.003, t);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.24, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vel, t + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime((Math.sin(midi * 1.7) * 0.55), t);

    const sendGain = ctx.createGain();
    sendGain.gain.setValueAtTime(0.7, t);

    osc1.connect(env);
    osc2.connect(g2);
    g2.connect(env);
    env.connect(panner);
    panner.connect(bus);
    panner.connect(sendGain);
    sendGain.connect(delaySend);

    const stopTime = t + duration + 0.08;
    osc1.start(t);
    osc2.start(t);
    osc1.stop(stopTime);
    osc2.stop(stopTime);

    autoRelease(osc1, [osc1, osc2, g2, env, panner, sendGain]);
  }

  /** Zen: Ultra-gentle low-passed warm sub bass pulse */
  private playSubPulse(t: number, midi: number, duration: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiToFreq(midi), t);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(175, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vel, t + Math.min(0.45, duration * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(lpf);
    lpf.connect(env);
    env.connect(bus);

    const stopTime = t + duration + 0.06;
    osc.start(t);
    osc.stop(stopTime);

    autoRelease(osc, [osc, lpf, env]);
  }

  /** Funk: Tight punchy analog kick (140 -> 48 Hz body + crisp beater click transient) */
  private playFunkKick(t: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(140, t);
    body.frequency.exponentialRampToValueAtTime(48, t + 0.072);

    const bodyEnv = ctx.createGain();
    bodyEnv.gain.setValueAtTime(0.0001, t);
    bodyEnv.gain.linearRampToValueAtTime(0.68 * vel, t + 0.004);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);

    const click = ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(980, t);
    click.frequency.exponentialRampToValueAtTime(170, t + 0.015);

    const clickEnv = ctx.createGain();
    clickEnv.gain.setValueAtTime(0.22 * vel, t);
    clickEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);

    body.connect(bodyEnv);
    bodyEnv.connect(bus);
    click.connect(clickEnv);
    clickEnv.connect(bus);

    body.start(t);
    click.start(t);
    body.stop(t + 0.25);
    click.stop(t + 0.03);

    autoRelease(body, [body, bodyEnv, click, clickEnv]);
  }

  /** Funk: Snappy funk snare (195 Hz woody body + crisp bandpass noise + ghost note support) */
  private playFunkSnare(t: number, vel: number, isGhost: boolean): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus || !this.whiteNoiseBuffer) return;

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(isGhost ? 210 : 225, t);
    body.frequency.exponentialRampToValueAtTime(195, t + 0.045);

    const bodyEnv = ctx.createGain();
    bodyEnv.gain.setValueAtTime(0.32 * vel, t);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, t + (isGhost ? 0.065 : 0.12));

    const noise = ctx.createBufferSource();
    noise.buffer = this.whiteNoiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isGhost ? 2600 : 2200, t);
    bp.Q.setValueAtTime(1.15, t);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(950, t);

    const noiseEnv = ctx.createGain();
    const dur = isGhost ? 0.065 : 0.145;
    noiseEnv.gain.setValueAtTime(0.42 * vel, t);
    noiseEnv.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    body.connect(bodyEnv);
    bodyEnv.connect(bus);

    noise.connect(hp);
    hp.connect(bp);
    bp.connect(noiseEnv);
    noiseEnv.connect(bus);

    body.start(t);
    body.stop(t + (isGhost ? 0.075 : 0.14));
    noise.start(t, Math.random() * 1.2, dur + 0.035);

    autoRelease(noise, [body, bodyEnv, noise, hp, bp, noiseEnv]);
  }

  /** Shared crisp closed/open hi-hat voice with clean choke duration */
  private playHiHat(t: number, open: boolean, vel: number, dur: number, hpFreq = 7200): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus || !this.whiteNoiseBuffer) return;

    const noise = ctx.createBufferSource();
    noise.buffer = this.whiteNoiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(hpFreq, t);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(open ? 9600 : 10400, t);
    bp.Q.setValueAtTime(0.9, t);

    const env = ctx.createGain();
    const peak = (open ? 0.24 : 0.2) * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(open ? 0.22 : 0.14, t);

    noise.connect(hp);
    hp.connect(bp);
    bp.connect(env);
    env.connect(panner);
    panner.connect(bus);

    noise.start(t, Math.random() * 1.4, dur + 0.025);
    autoRelease(noise, [noise, hp, bp, env, panner]);
  }

  /** Funk: Slap / FM Bassline with resonant bandpass-lowpass filter pluck (1800 -> 260 Hz) */
  private playSlapBass(t: number, midi: number, dur: number, vel: number, isPop: boolean): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const freq = midiToFreq(midi);

    // Sawtooth core + warm sub-sine body
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(freq, t);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, t);

    // Short FM metallic slap/pop transient on attack
    const fmMod = ctx.createOscillator();
    fmMod.type = 'triangle';
    fmMod.frequency.setValueAtTime(freq * (isPop ? 4.0 : 3.0), t);
    const fmGain = ctx.createGain();
    fmGain.gain.setValueAtTime(freq * (isPop ? 2.6 : 1.5) * vel, t);
    fmGain.gain.exponentialRampToValueAtTime(0.5, t + 0.042);
    fmMod.connect(fmGain);
    fmGain.connect(saw.frequency);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(isPop ? 0.35 : 0.65, t);

    const drive = ctx.createWaveShaper();
    drive.curve = this.warmDriveCurve;
    drive.oversample = '2x';

    // Resonant lowpass filter pluck: 1800 -> 260 Hz (2400 -> 340 Hz on octave pops!)
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(isPop ? 4.8 : 3.8, t);
    lpf.frequency.setValueAtTime(isPop ? 2450 : 1800, t);
    lpf.frequency.exponentialRampToValueAtTime(isPop ? 340 : 260, t + Math.min(0.13, dur * 0.75));

    // Parallel midrange resonant slap bite (bandpass sweep)
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(2.6, t);
    bp.frequency.setValueAtTime(isPop ? 2100 : 1450, t);
    bp.frequency.exponentialRampToValueAtTime(320, t + 0.1);
    const bpGain = ctx.createGain();
    bpGain.gain.setValueAtTime(isPop ? 0.48 : 0.28, t);

    const env = ctx.createGain();
    const peak = 0.42 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.005);
    env.gain.exponentialRampToValueAtTime(peak * 0.55, t + Math.max(0.05, dur * 0.55));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.045);

    saw.connect(drive);
    sub.connect(subGain);
    subGain.connect(drive);
    drive.connect(lpf);
    drive.connect(bp);
    lpf.connect(env);
    bp.connect(bpGain);
    bpGain.connect(env);
    env.connect(bus);

    const stopTime = t + dur + 0.065;
    saw.start(t);
    sub.start(t);
    fmMod.start(t);
    saw.stop(stopTime);
    sub.stop(stopTime);
    fmMod.stop(t + 0.06);

    autoRelease(saw, [saw, sub, fmMod, fmGain, subGain, drive, lpf, bp, bpGain, env]);
  }

  /** Funk: Auto-Wah Clavinet / Funk Brass chord stab (resonant bandpass 450 -> 2400 -> 600 Hz) */
  private playFunkStab(t: number, chord: readonly number[], dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    const delaySend = this.sessionDelaySend;
    if (!ctx || !bus || !delaySend) return;

    const sum = ctx.createGain();
    sum.gain.setValueAtTime(1 / Math.sqrt(chord.length), t);

    // Classic Mutron Auto-Wah resonant bandpass sweep: 450 -> 2400 -> 600 Hz
    const wah = ctx.createBiquadFilter();
    wah.type = 'bandpass';
    wah.Q.setValueAtTime(3.4, t);
    wah.frequency.setValueAtTime(450, t);
    wah.frequency.exponentialRampToValueAtTime(2400, t + 0.038);
    wah.frequency.exponentialRampToValueAtTime(600, t + Math.max(0.14, dur));

    // Warm clav body support so stabs stay punchy
    const bodyLpf = ctx.createBiquadFilter();
    bodyLpf.type = 'lowpass';
    bodyLpf.frequency.setValueAtTime(1850, t);
    bodyLpf.frequency.exponentialRampToValueAtTime(520, t + Math.max(0.14, dur));
    const bodyMix = ctx.createGain();
    bodyMix.gain.setValueAtTime(0.32, t);

    const env = ctx.createGain();
    const peak = 0.28 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.008);
    env.gain.exponentialRampToValueAtTime(peak * 0.42, t + dur * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(-0.24, t);

    const sendGain = ctx.createGain();
    sendGain.gain.setValueAtTime(0.24, t);

    sum.connect(wah);
    wah.connect(env);
    sum.connect(bodyLpf);
    bodyLpf.connect(bodyMix);
    bodyMix.connect(env);
    env.connect(panner);
    panner.connect(bus);
    panner.connect(sendGain);
    sendGain.connect(delaySend);

    const stopTime = t + dur + 0.085;
    const nodes: AudioNode[] = [sum, wah, bodyLpf, bodyMix, env, panner, sendGain];
    let lastOsc: OscillatorNode | null = null;

    for (let i = 0; i < chord.length; i++) {
      const freq = midiToFreq(chord[i]);
      const oscSaw = ctx.createOscillator();
      oscSaw.type = 'sawtooth';
      oscSaw.frequency.setValueAtTime(freq, t);
      oscSaw.detune.setValueAtTime(i % 2 === 0 ? -4 : 4, t);

      const oscSq = ctx.createOscillator();
      oscSq.type = 'square';
      oscSq.frequency.setValueAtTime(freq, t);
      oscSq.detune.setValueAtTime(i % 2 === 0 ? 5 : -5, t);
      const sqGain = ctx.createGain();
      sqGain.gain.setValueAtTime(0.45, t);

      oscSaw.connect(sum);
      oscSq.connect(sqGain);
      sqGain.connect(sum);

      oscSaw.start(t);
      oscSq.start(t);
      oscSaw.stop(stopTime);
      oscSq.stop(stopTime);

      nodes.push(oscSaw, oscSq, sqGain);
      lastOsc = oscSaw;
    }

    if (lastOsc) {
      autoRelease(lastOsc, nodes);
    }
  }

  /** House: Four-on-the-floor deep warm luxury club kick */
  private playHouseKick(t: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(124, t);
    body.frequency.exponentialRampToValueAtTime(46, t + 0.068);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.74 * vel, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

    const click = ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(580, t);
    click.frequency.exponentialRampToValueAtTime(125, t + 0.014);
    const clickEnv = ctx.createGain();
    clickEnv.gain.setValueAtTime(0.16 * vel, t);
    clickEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);

    body.connect(env);
    env.connect(bus);
    click.connect(clickEnv);
    clickEnv.connect(bus);

    body.start(t);
    click.start(t);
    body.stop(t + 0.31);
    click.stop(t + 0.028);

    autoRelease(body, [body, env, click, clickEnv]);
  }

  /** House: Layered 3-tap club handclap */
  private playClap(t: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    const delaySend = this.sessionDelaySend;
    if (!ctx || !bus || !delaySend || !this.whiteNoiseBuffer) return;

    const noise = ctx.createBufferSource();
    noise.buffer = this.whiteNoiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, t);
    bp.Q.setValueAtTime(1.1, t);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(700, t);

    const env = ctx.createGain();
    const peak = 0.34 * vel;
    // 3 micro-flam handclap bursts + smooth tail
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak * 0.85, t + 0.003);
    env.gain.exponentialRampToValueAtTime(peak * 0.2, t + 0.011);
    env.gain.linearRampToValueAtTime(peak, t + 0.013);
    env.gain.exponentialRampToValueAtTime(peak * 0.25, t + 0.023);
    env.gain.linearRampToValueAtTime(peak * 0.95, t + 0.026);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);

    const sendGain = ctx.createGain();
    sendGain.gain.setValueAtTime(0.18, t);

    noise.connect(hp);
    hp.connect(bp);
    bp.connect(env);
    env.connect(bus);
    env.connect(sendGain);
    sendGain.connect(delaySend);

    noise.start(t, Math.random() * 1.1, 0.22);
    autoRelease(noise, [noise, hp, bp, env, sendGain]);
  }

  /** House: Deep warm syncopated rolling sub-bass */
  private playHouseBass(t: number, midi: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const freq = midiToFreq(midi);

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, t);

    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(freq, t);
    const sawGain = ctx.createGain();
    sawGain.gain.setValueAtTime(0.45, t);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(1.8, t);
    lpf.frequency.setValueAtTime(480, t);
    lpf.frequency.exponentialRampToValueAtTime(155, t + Math.min(0.18, dur * 0.8));

    const env = ctx.createGain();
    const peak = 0.44 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.009);
    env.gain.exponentialRampToValueAtTime(peak * 0.62, t + dur * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);

    sub.connect(lpf);
    saw.connect(sawGain);
    sawGain.connect(lpf);
    lpf.connect(env);
    env.connect(bus);

    const stopTime = t + dur + 0.07;
    sub.start(t);
    saw.start(t);
    sub.stop(stopTime);
    saw.stop(stopTime);

    autoRelease(sub, [sub, saw, sawGain, lpf, env]);
  }

  /** House: Warm filtered Rhodes / deep organ stab chords with sidechain-style envelope bloom */
  private playHouseChord(
    t: number,
    chord: readonly number[],
    dur: number,
    vel: number,
    sidechainDuck: boolean
  ): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    const delaySend = this.sessionDelaySend;
    if (!ctx || !bus || !delaySend) return;

    const sum = ctx.createGain();
    sum.gain.setValueAtTime(1 / Math.sqrt(chord.length), t);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(1.6, t);
    lpf.frequency.setValueAtTime(480, t);
    lpf.frequency.exponentialRampToValueAtTime(1750, t + (sidechainDuck ? 0.11 : 0.028));
    lpf.frequency.exponentialRampToValueAtTime(520, t + dur + 0.14);

    const env = ctx.createGain();
    const peak = 0.25 * vel;
    env.gain.setValueAtTime(0.0001, t);
    if (sidechainDuck) {
      // Sidechain pump bloom: dips briefly under the kick then swells warmly
      env.gain.linearRampToValueAtTime(peak * 0.22, t + 0.045);
      env.gain.linearRampToValueAtTime(peak, t + 0.14);
    } else {
      env.gain.linearRampToValueAtTime(peak, t + 0.012);
    }
    env.gain.exponentialRampToValueAtTime(peak * 0.35, t + dur);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.22);

    const sendGain = ctx.createGain();
    sendGain.gain.setValueAtTime(0.45, t);

    sum.connect(lpf);
    lpf.connect(env);
    env.connect(bus);
    env.connect(sendGain);
    sendGain.connect(delaySend);

    const stopTime = t + dur + 0.26;
    const nodes: AudioNode[] = [sum, lpf, env, sendGain];
    let lastOsc: OscillatorNode | null = null;

    for (let i = 0; i < chord.length; i++) {
      const freq = midiToFreq(chord[i]);

      const tri = ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.setValueAtTime(freq, t);
      tri.detune.setValueAtTime(i % 2 === 0 ? -4.5 : 4.5, t);

      const harm = ctx.createOscillator();
      harm.type = 'sine';
      harm.frequency.setValueAtTime(freq * 2, t);
      const harmGain = ctx.createGain();
      harmGain.gain.setValueAtTime(0.24, t);

      tri.connect(sum);
      harm.connect(harmGain);
      harmGain.connect(sum);

      tri.start(t);
      harm.start(t);
      tri.stop(stopTime);
      harm.stop(stopTime);

      nodes.push(tri, harm, harmGain);
      lastOsc = tri;
    }

    if (lastOsc) {
      autoRelease(lastOsc, nodes);
    }
  }

  /** Phonk: Aggressive punchy trap kick */
  private playTrapKick(t: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.055);

    const drive = ctx.createWaveShaper();
    drive.curve = this.warmDriveCurve;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.72 * vel, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);

    osc.connect(drive);
    drive.connect(env);
    env.connect(bus);

    osc.start(t);
    osc.stop(t + 0.22);

    autoRelease(osc, [osc, drive, env]);
  }

  /** Phonk: Crisp snappy trap snare */
  private playTrapSnare(t: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus || !this.whiteNoiseBuffer) return;

    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(240, t);
    body.frequency.exponentialRampToValueAtTime(155, t + 0.055);
    const bodyEnv = ctx.createGain();
    bodyEnv.gain.setValueAtTime(0.34 * vel, t);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);

    const noise = ctx.createBufferSource();
    noise.buffer = this.whiteNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1300, t);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2800, t);
    bp.Q.setValueAtTime(0.85, t);

    const noiseEnv = ctx.createGain();
    noiseEnv.gain.setValueAtTime(0.46 * vel, t);
    noiseEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);

    body.connect(bodyEnv);
    bodyEnv.connect(bus);
    noise.connect(hp);
    hp.connect(bp);
    bp.connect(noiseEnv);
    noiseEnv.connect(bus);

    body.start(t);
    body.stop(t + 0.12);
    noise.start(t, Math.random() * 1.1, 0.19);

    autoRelease(noise, [body, bodyEnv, noise, hp, bp, noiseEnv]);
  }

  /** Phonk: Heavy saturated 808 sub bass with warm overdrive WaveShaper & optional pitch slide */
  private play808Bass(t: number, midi: number, dur: number, vel: number, slideToMidi?: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const startFreq = midiToFreq(midi);

    const slideStart = t + Math.max(0.04, Math.min(0.09, dur * 0.35));
    const slideEnd = t + Math.max(slideStart - t + 0.04, dur * 0.88);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq * 1.8, t);
    osc.frequency.exponentialRampToValueAtTime(startFreq, t + 0.032);
    if (slideToMidi !== undefined) {
      const targetFreq = midiToFreq(slideToMidi);
      osc.frequency.setValueAtTime(startFreq, slideStart);
      osc.frequency.exponentialRampToValueAtTime(targetFreq, slideEnd);
    }

    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(startFreq, t);
    if (slideToMidi !== undefined) {
      const targetFreq = midiToFreq(slideToMidi);
      tri.frequency.setValueAtTime(startFreq, slideStart);
      tri.frequency.exponentialRampToValueAtTime(targetFreq, slideEnd);
    }
    const triGain = ctx.createGain();
    triGain.gain.setValueAtTime(0.28, t);

    const drive = ctx.createWaveShaper();
    drive.curve = this.heavy808Curve;
    drive.oversample = '2x';

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(480, t);
    lpf.Q.setValueAtTime(1.1, t);

    const env = ctx.createGain();
    const peak = 0.48 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.008);
    env.gain.setValueAtTime(peak * 0.86, t + dur * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);

    osc.connect(drive);
    tri.connect(triGain);
    triGain.connect(drive);
    drive.connect(lpf);
    lpf.connect(env);
    env.connect(bus);

    const stopTime = t + dur + 0.085;
    osc.start(t);
    tri.start(t);
    osc.stop(stopTime);
    tri.stop(stopTime);

    autoRelease(osc, [osc, tri, triGain, drive, lpf, env]);
  }

  /** Phonk: Iconic melodic 808 cowbell (dual detuned squares at 1 : 1.48 metallic ratio + resonant BP) */
  private playPhonkCowbell(t: number, midi: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    const delaySend = this.sessionDelaySend;
    if (!ctx || !bus || !delaySend) return;

    const baseFreq = midiToFreq(midi);

    const sq1 = ctx.createOscillator();
    sq1.type = 'square';
    sq1.frequency.setValueAtTime(baseFreq, t);
    sq1.detune.setValueAtTime(-4, t);

    const sq2 = ctx.createOscillator();
    sq2.type = 'square';
    sq2.frequency.setValueAtTime(baseFreq * 1.48, t);
    sq2.detune.setValueAtTime(4, t);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(baseFreq * 1.32, t);
    bp.Q.setValueAtTime(3.1, t);

    const drive = ctx.createWaveShaper();
    drive.curve = this.warmDriveCurve;

    const env = ctx.createGain();
    const peak = 0.27 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.003);
    env.gain.exponentialRampToValueAtTime(peak * 0.24, t + 0.065);
    env.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.16, dur));

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(0.08, t);

    const sendGain = ctx.createGain();
    sendGain.gain.setValueAtTime(0.28, t);

    sq1.connect(bp);
    sq2.connect(bp);
    bp.connect(drive);
    drive.connect(env);
    env.connect(panner);
    panner.connect(bus);
    panner.connect(sendGain);
    sendGain.connect(delaySend);

    const stopTime = t + Math.max(0.18, dur) + 0.04;
    sq1.start(t);
    sq2.start(t);
    sq1.stop(stopTime);
    sq2.stop(stopTime);

    autoRelease(sq1, [sq1, sq2, bp, drive, env, panner, sendGain]);
  }

  /** Phonk: Dark rhythmic low sawtooth synth pulse */
  private playDarkPulse(t: number, midi: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const freq = midiToFreq(midi);
    const s1 = ctx.createOscillator();
    s1.type = 'sawtooth';
    s1.frequency.setValueAtTime(freq, t);
    s1.detune.setValueAtTime(-9, t);

    const s2 = ctx.createOscillator();
    s2.type = 'sawtooth';
    s2.frequency.setValueAtTime(freq, t);
    s2.detune.setValueAtTime(9, t);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.setValueAtTime(2.0, t);
    lpf.frequency.setValueAtTime(980, t);
    lpf.frequency.exponentialRampToValueAtTime(210, t + dur);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(vel, t + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.03);

    s1.connect(lpf);
    s2.connect(lpf);
    lpf.connect(env);
    env.connect(bus);

    const stopTime = t + dur + 0.05;
    s1.start(t);
    s2.start(t);
    s1.stop(stopTime);
    s2.stop(stopTime);

    autoRelease(s1, [s1, s2, lpf, env]);
  }

  /** Lo-Fi: Soft low-passed dusty boom-bap kick */
  private playLofiKick(t: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(102, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.088);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(260, t);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.64 * vel, t + 0.007);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);

    osc.connect(lpf);
    lpf.connect(env);
    env.connect(bus);

    osc.start(t);
    osc.stop(t + 0.28);

    autoRelease(osc, [osc, lpf, env]);
  }

  /** Lo-Fi: Warm brushed jazz snare (pink noise + soft woody shell) */
  private playBrushSnare(t: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus || !this.pinkNoiseBuffer) return;

    const noise = ctx.createBufferSource();
    noise.buffer = this.pinkNoiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1250, t);
    bp.Q.setValueAtTime(0.75, t);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(3400, t);

    const noiseEnv = ctx.createGain();
    noiseEnv.gain.setValueAtTime(0.0001, t);
    noiseEnv.gain.linearRampToValueAtTime(0.36 * vel, t + 0.012);
    noiseEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);

    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(182, t);
    body.frequency.exponentialRampToValueAtTime(142, t + 0.06);
    const bodyEnv = ctx.createGain();
    bodyEnv.gain.setValueAtTime(0.14 * vel, t);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

    noise.connect(bp);
    bp.connect(lpf);
    lpf.connect(noiseEnv);
    noiseEnv.connect(bus);

    body.connect(bodyEnv);
    bodyEnv.connect(bus);

    body.start(t);
    body.stop(t + 0.1);
    noise.start(t, Math.random() * 1.4, 0.22);

    autoRelease(noise, [noise, bp, lpf, noiseEnv, body, bodyEnv]);
  }

  /** Lo-Fi: Mellow low-passed dusty hi-hat */
  private playLofiHat(t: number, vel: number, open: boolean): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus || !this.pinkNoiseBuffer) return;

    const noise = ctx.createBufferSource();
    noise.buffer = this.pinkNoiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3600, t);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(6200, t);

    const dur = open ? 0.15 : 0.055;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.2 * vel, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(-0.18, t);

    noise.connect(hp);
    hp.connect(lpf);
    lpf.connect(env);
    env.connect(panner);
    panner.connect(bus);

    noise.start(t, Math.random() * 1.5, dur + 0.025);
    autoRelease(noise, [noise, hp, lpf, env, panner]);
  }

  /** Lo-Fi: Mellow walking / root-fifth warm sine jazz bass */
  private playLofiBass(t: number, midi: number, dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    if (!ctx || !bus) return;

    const freq = midiToFreq(midi);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);

    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(freq, t);
    const triGain = ctx.createGain();
    triGain.gain.setValueAtTime(0.26, t);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(260, t);

    const env = ctx.createGain();
    const peak = 0.44 * vel;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.022);
    env.gain.exponentialRampToValueAtTime(peak * 0.58, t + dur * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.09);

    osc.connect(lpf);
    tri.connect(triGain);
    triGain.connect(lpf);
    lpf.connect(env);
    env.connect(bus);

    const stopTime = t + dur + 0.12;
    osc.start(t);
    tri.start(t);
    osc.stop(stopTime);
    tri.stop(stopTime);

    autoRelease(osc, [osc, tri, triGain, lpf, env]);
  }

  /** Lo-Fi: Soulful rolled detuned Rhodes 7th/9th chord with analog tape pitch warmth */
  private playLofiRhodesChord(t: number, chord: readonly number[], dur: number, vel: number): void {
    const ctx = this.ctx;
    const bus = this.sessionBus;
    const delaySend = this.sessionDelaySend;
    if (!ctx || !bus || !delaySend) return;

    const sum = ctx.createGain();
    sum.gain.setValueAtTime(1 / Math.sqrt(chord.length), t);

    // Subtle analog tape wow/flutter pitch LFO
    const wowLfo = ctx.createOscillator();
    wowLfo.type = 'sine';
    wowLfo.frequency.setValueAtTime(0.72, t);
    const wowDepth = ctx.createGain();
    wowDepth.gain.setValueAtTime(6.5, t); // +-6.5 cents cozy tape drift
    wowLfo.connect(wowDepth);

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(2200, t);
    lpf.frequency.exponentialRampToValueAtTime(980, t + dur);
    lpf.Q.setValueAtTime(0.85, t);

    const sendGain = ctx.createGain();
    sendGain.gain.setValueAtTime(0.38, t);

    sum.connect(lpf);
    lpf.connect(bus);
    lpf.connect(sendGain);
    sendGain.connect(delaySend);

    const nodes: AudioNode[] = [sum, wowLfo, wowDepth, lpf, sendGain];
    const maxRoll = (chord.length - 1) * 0.016;
    const lfoStopTime = t + maxRoll + dur + 0.35;

    for (let i = 0; i < chord.length; i++) {
      const noteStart = t + i * 0.016; // Humanized upward jazz piano roll
      const freq = midiToFreq(chord[i]);

      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, noteStart);
      carrier.detune.setValueAtTime((i % 2 === 0 ? -4 : 4) + (Math.random() * 4 - 2), noteStart);
      wowDepth.connect(carrier.detune);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 2.0, noteStart);
      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(Math.max(1, freq * 0.85 * vel), noteStart);
      modGain.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.06), noteStart + 0.2);

      const noteEnv = ctx.createGain();
      const peak = Math.max(0.0005, 0.24 * vel);
      noteEnv.gain.setValueAtTime(0.0001, noteStart);
      noteEnv.gain.linearRampToValueAtTime(peak, noteStart + 0.018);
      noteEnv.gain.exponentialRampToValueAtTime(peak * 0.42, noteStart + dur * 0.55);
      noteEnv.gain.exponentialRampToValueAtTime(0.0001, noteStart + dur + 0.25);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(noteEnv);
      noteEnv.connect(sum);

      const noteStop = noteStart + dur + 0.3;
      carrier.start(noteStart);
      mod.start(noteStart);
      carrier.stop(noteStop);
      mod.stop(noteStop);

      nodes.push(carrier, mod, modGain, noteEnv);
    }

    wowLfo.start(t);
    wowLfo.stop(lfoStopTime);

    autoRelease(wowLfo, nodes);
  }
}
