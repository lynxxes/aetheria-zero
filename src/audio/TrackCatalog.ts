/**
 * Revised 30-Track Dynamic JRPG Procedural Soundtrack Catalog for AETHERIA: ZERO.
 * Inspired by Golden Sun (lush GBA arpeggios, Lighthouse harps, prog-rock basslines)
 * and Final Fantasy (baroque counterpoint, sailing themes, heroic square leads, harp preludes).
 */

export type MusicalMode =
  | 'major'
  | 'lydian'
  | 'lydian_dominant'
  | 'major_pentatonic'
  | 'mixolydian'
  | 'dorian'
  | 'phrygian'
  | 'phrygian_dominant'
  | 'harmonic_minor'
  | 'aeolian'
  | 'locrian'
  | 'diminished'
  | 'whole_tone'
  | 'microtonal';

export type DrumGroove =
  | 'none'
  | 'gentle_pulse'
  | 'town_bounce'
  | 'syncopated_rainforest'
  | 'frost_wind'
  | 'sailing_breeze'
  | 'march'
  | 'battle_drive'
  | 'double_time'
  | 'heavy_stomp'
  | 'tribal_toms'
  | 'glitch_stutter';

export type BassStyle =
  | 'warm_root_fifth'
  | 'staccato_bounce'
  | 'driving_octaves'
  | 'baroque_walk'
  | 'heavy_pedal'
  | 'sub_drone';

export type ArpStyle =
  | 'harp_cascade'
  | 'golden_sun_16th'
  | 'bell_shimmer'
  | 'chromatic_wind'
  | 'sparse_pluck'
  | 'marimba_syncopated'
  | 'glitch_scatter';

export type TrackCategory =
  | 'town'
  | 'field'
  | 'battle'
  | 'boss'
  | 'dungeon'
  | 'special';

export interface TrackSpec {
  id: number;
  title: string;
  category: TrackCategory;
  seed: number;
  bpm: number;
  rootMidi: number;
  mode: MusicalMode;
  progression: readonly [number, number, number, number];
  leadWave: OscillatorType;
  arpWave: OscillatorType;
  arpFilterHz: number;
  arpStyle: ArpStyle;
  bassStyle: BassStyle;
  drumGroove: DrumGroove;
  vibratoCents: number;
  energy: number;
}

export const MODE_SCALES: Record<MusicalMode, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  lydian_dominant: [0, 2, 4, 6, 7, 9, 10],
  major_pentatonic: [0, 2, 4, 7, 9, 12, 14],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  phrygian_dominant: [0, 1, 4, 5, 7, 8, 10],
  harmonic_minor: [0, 2, 3, 5, 7, 8, 11],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  diminished: [0, 2, 3, 5, 6, 8, 9, 11],
  whole_tone: [0, 2, 4, 6, 8, 10, 12],
  microtonal: [0, 1.4, 3.2, 5.7, 6.5, 8.8, 10.3],
};

export const TRACK_CATALOG: readonly TrackSpec[] = [
  // =========================================================================
  // A. TOWNS & SETTLEMENTS (Tracks 1–6)
  // =========================================================================
  {
    id: 1,
    title: 'Root Town Morning',
    category: 'town',
    seed: 101,
    bpm: 108,
    rootMidi: 60,
    mode: 'major',
    progression: [0, 4, 5, 3],
    leadWave: 'triangle',
    arpWave: 'triangle',
    arpFilterHz: 2400,
    arpStyle: 'harp_cascade',
    bassStyle: 'warm_root_fifth',
    drumGroove: 'gentle_pulse',
    vibratoCents: 6,
    energy: 0.72,
  },
  {
    id: 2,
    title: 'Root Town Twilight',
    category: 'town',
    seed: 202,
    bpm: 92,
    rootMidi: 57,
    mode: 'lydian',
    progression: [0, 1, 4, 0],
    leadWave: 'triangle',
    arpWave: 'sine',
    arpFilterHz: 1800,
    arpStyle: 'bell_shimmer',
    bassStyle: 'warm_root_fifth',
    drumGroove: 'none',
    vibratoCents: 5,
    energy: 0.62,
  },
  {
    id: 3,
    title: 'South Gate Breeze',
    category: 'town',
    seed: 303,
    bpm: 98,
    rootMidi: 65,
    mode: 'major_pentatonic',
    progression: [0, 3, 4, 2],
    leadWave: 'triangle',
    arpWave: 'triangle',
    arpFilterHz: 2100,
    arpStyle: 'sparse_pluck',
    bassStyle: 'warm_root_fifth',
    drumGroove: 'gentle_pulse',
    vibratoCents: 6,
    energy: 0.66,
  },
  {
    id: 4,
    title: 'Vending Lane Bustle',
    category: 'town',
    seed: 404,
    bpm: 124,
    rootMidi: 62,
    mode: 'mixolydian',
    progression: [0, 6, 3, 4],
    leadWave: 'square',
    arpWave: 'sawtooth',
    arpFilterHz: 2200,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'staccato_bounce',
    drumGroove: 'town_bounce',
    vibratoCents: 6,
    energy: 0.82,
  },
  {
    id: 5,
    title: 'Frontier Outpost',
    category: 'town',
    seed: 505,
    bpm: 104,
    rootMidi: 55,
    mode: 'dorian',
    progression: [0, 3, 6, 0],
    leadWave: 'triangle',
    arpWave: 'triangle',
    arpFilterHz: 1900,
    arpStyle: 'sparse_pluck',
    bassStyle: 'warm_root_fifth',
    drumGroove: 'gentle_pulse',
    vibratoCents: 5,
    energy: 0.68,
  },
  {
    id: 6,
    title: 'Bells of the Plaza',
    category: 'town',
    seed: 606,
    bpm: 116,
    rootMidi: 64,
    mode: 'major',
    progression: [0, 3, 4, 0],
    leadWave: 'square',
    arpWave: 'triangle',
    arpFilterHz: 3200,
    arpStyle: 'bell_shimmer',
    bassStyle: 'warm_root_fifth',
    drumGroove: 'town_bounce',
    vibratoCents: 7,
    energy: 0.85,
  },

  // =========================================================================
  // B. BIOMES, ISLANDS & MACRO-LANDMARKS (Tracks 7–14)
  // =========================================================================
  {
    id: 7,
    title: 'Verdant Overworld',
    category: 'field',
    seed: 707,
    bpm: 122,
    rootMidi: 60,
    mode: 'major',
    progression: [0, 4, 5, 3],
    leadWave: 'square',
    arpWave: 'sawtooth',
    arpFilterHz: 2300,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'driving_octaves',
    drumGroove: 'march',
    vibratoCents: 6,
    energy: 0.86,
  },
  {
    id: 8,
    title: 'Whispering Timber',
    category: 'field',
    seed: 808,
    bpm: 106,
    rootMidi: 57,
    mode: 'dorian',
    progression: [0, 3, 5, 6],
    leadWave: 'square',
    arpWave: 'triangle',
    arpFilterHz: 1700,
    arpStyle: 'harp_cascade',
    bassStyle: 'baroque_walk',
    drumGroove: 'gentle_pulse',
    vibratoCents: 7,
    energy: 0.72,
  },
  {
    id: 9,
    title: 'Emerald Canopy',
    category: 'field',
    seed: 909,
    bpm: 114,
    rootMidi: 62,
    mode: 'lydian_dominant',
    progression: [0, 1, 3, 6],
    leadWave: 'triangle',
    arpWave: 'triangle',
    arpFilterHz: 2500,
    arpStyle: 'marimba_syncopated',
    bassStyle: 'staccato_bounce',
    drumGroove: 'syncopated_rainforest',
    vibratoCents: 6,
    energy: 0.8,
  },
  {
    id: 10,
    title: 'Frostbound Drift',
    category: 'field',
    seed: 1010,
    bpm: 86,
    rootMidi: 64,
    mode: 'aeolian',
    progression: [0, 5, 6, 3],
    leadWave: 'square',
    arpWave: 'sine',
    arpFilterHz: 3400,
    arpStyle: 'bell_shimmer',
    bassStyle: 'sub_drone',
    drumGroove: 'frost_wind',
    vibratoCents: 6,
    energy: 0.64,
  },
  {
    id: 11,
    title: 'Sunlit Archipelago',
    category: 'field',
    seed: 1111,
    bpm: 118,
    rootMidi: 65,
    mode: 'major',
    progression: [0, 3, 4, 5],
    leadWave: 'square',
    arpWave: 'triangle',
    arpFilterHz: 3000,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'staccato_bounce',
    drumGroove: 'sailing_breeze',
    vibratoCents: 6,
    energy: 0.82,
  },
  {
    id: 12,
    title: 'Sunken Sanctum',
    category: 'field',
    seed: 1212,
    bpm: 94,
    rootMidi: 55,
    mode: 'dorian',
    progression: [0, 5, 3, 6],
    leadWave: 'triangle',
    arpWave: 'triangle',
    arpFilterHz: 2450,
    arpStyle: 'harp_cascade',
    bassStyle: 'heavy_pedal',
    drumGroove: 'gentle_pulse',
    vibratoCents: 7,
    energy: 0.76,
  },
  {
    id: 13,
    title: 'Iron Ridge',
    category: 'field',
    seed: 1313,
    bpm: 118,
    rootMidi: 52,
    mode: 'phrygian',
    progression: [0, 1, 6, 0],
    leadWave: 'sawtooth',
    arpWave: 'sawtooth',
    arpFilterHz: 1950,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'driving_octaves',
    drumGroove: 'tribal_toms',
    vibratoCents: 6,
    energy: 0.84,
  },
  {
    id: 14,
    title: 'Sunken Pillars',
    category: 'field',
    seed: 1414,
    bpm: 88,
    rootMidi: 55,
    mode: 'harmonic_minor',
    progression: [0, 5, 3, 4],
    leadWave: 'square',
    arpWave: 'triangle',
    arpFilterHz: 1600,
    arpStyle: 'chromatic_wind',
    bassStyle: 'baroque_walk',
    drumGroove: 'none',
    vibratoCents: 6,
    energy: 0.68,
  },

  // =========================================================================
  // C. REGULAR BATTLES & SKIRMISHES (Tracks 15–19)
  // =========================================================================
  {
    id: 15,
    title: 'First Blade',
    category: 'battle',
    seed: 1515,
    bpm: 148,
    rootMidi: 57,
    mode: 'aeolian',
    progression: [0, 5, 6, 4],
    leadWave: 'square',
    arpWave: 'sawtooth',
    arpFilterHz: 2600,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'driving_octaves',
    drumGroove: 'battle_drive',
    vibratoCents: 6,
    energy: 0.92,
  },
  {
    id: 16,
    title: 'Woodland Ambush',
    category: 'battle',
    seed: 1616,
    bpm: 156,
    rootMidi: 62,
    mode: 'dorian',
    progression: [0, 6, 3, 4],
    leadWave: 'square',
    arpWave: 'sawtooth',
    arpFilterHz: 2800,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'driving_octaves',
    drumGroove: 'battle_drive',
    vibratoCents: 6,
    energy: 0.94,
  },
  {
    id: 17,
    title: 'Frontier Clash',
    category: 'battle',
    seed: 1717,
    bpm: 164,
    rootMidi: 52,
    mode: 'harmonic_minor',
    progression: [0, 3, 5, 4],
    leadWave: 'sawtooth',
    arpWave: 'sawtooth',
    arpFilterHz: 2900,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'driving_octaves',
    drumGroove: 'double_time',
    vibratoCents: 7,
    energy: 0.96,
  },
  {
    id: 18,
    title: 'United Front',
    category: 'battle',
    seed: 1818,
    bpm: 158,
    rootMidi: 60,
    mode: 'mixolydian',
    progression: [0, 6, 3, 4],
    leadWave: 'square',
    arpWave: 'sawtooth',
    arpFilterHz: 2700,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'driving_octaves',
    drumGroove: 'march',
    vibratoCents: 6,
    energy: 0.95,
  },
  {
    id: 19,
    title: 'Last Stand',
    category: 'battle',
    seed: 1919,
    bpm: 172,
    rootMidi: 56,
    mode: 'diminished',
    progression: [0, 2, 4, 6],
    leadWave: 'square',
    arpWave: 'sawtooth',
    arpFilterHz: 3100,
    arpStyle: 'chromatic_wind',
    bassStyle: 'driving_octaves',
    drumGroove: 'double_time',
    vibratoCents: 9,
    energy: 0.98,
  },

  // =========================================================================
  // D. MVP FIELD BOSSES (Tracks 20–23)
  // =========================================================================
  {
    id: 20,
    title: 'Crown of Ooze',
    category: 'boss',
    seed: 2020,
    bpm: 144,
    rootMidi: 55,
    mode: 'phrygian_dominant',
    progression: [0, 1, 5, 4],
    leadWave: 'square',
    arpWave: 'sawtooth',
    arpFilterHz: 2400,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'staccato_bounce',
    drumGroove: 'heavy_stomp',
    vibratoCents: 7,
    energy: 0.96,
  },
  {
    id: 21,
    title: 'Howl of Silver',
    category: 'boss',
    seed: 2121,
    bpm: 168,
    rootMidi: 57,
    mode: 'aeolian',
    progression: [0, 6, 5, 4],
    leadWave: 'sawtooth',
    arpWave: 'sawtooth',
    arpFilterHz: 3200,
    arpStyle: 'golden_sun_16th',
    bassStyle: 'driving_octaves',
    drumGroove: 'double_time',
    vibratoCents: 6,
    energy: 1.0,
  },
  {
    id: 22,
    title: 'Colossus of Stone',
    category: 'boss',
    seed: 2222,
    bpm: 132,
    rootMidi: 50,
    mode: 'locrian',
    progression: [0, 1, 4, 0],
    leadWave: 'sawtooth',
    arpWave: 'square',
    arpFilterHz: 1800,
    arpStyle: 'chromatic_wind',
    bassStyle: 'heavy_pedal',
    drumGroove: 'heavy_stomp',
    vibratoCents: 5,
    energy: 0.98,
  },
  {
    id: 23,
    title: 'Requiem of the Lich',
    category: 'boss',
    seed: 2323,
    bpm: 162,
    rootMidi: 53,
    mode: 'harmonic_minor',
    progression: [0, 5, 3, 4],
    leadWave: 'square',
    arpWave: 'sawtooth',
    arpFilterHz: 2650,
    arpStyle: 'chromatic_wind',
    bassStyle: 'baroque_walk',
    drumGroove: 'double_time',
    vibratoCents: 8,
    energy: 1.0,
  },

  // =========================================================================
  // E. CHAOS GATE DUNGEONS (Tracks 24–26, Consolidated)
  // =========================================================================
  {
    id: 24,
    title: 'Gilded Crypt',
    category: 'dungeon',
    seed: 2424,
    bpm: 110,
    rootMidi: 55,
    mode: 'dorian',
    progression: [0, 3, 2, 6],
    leadWave: 'square',
    arpWave: 'triangle',
    arpFilterHz: 2600,
    arpStyle: 'bell_shimmer',
    bassStyle: 'staccato_bounce',
    drumGroove: 'gentle_pulse',
    vibratoCents: 6,
    energy: 0.78,
  },
  {
    id: 25,
    title: 'Abyssal Spire',
    category: 'dungeon',
    seed: 2525,
    bpm: 128,
    rootMidi: 52,
    mode: 'phrygian',
    progression: [0, 1, 3, 4],
    leadWave: 'sawtooth',
    arpWave: 'sawtooth',
    arpFilterHz: 2200,
    arpStyle: 'chromatic_wind',
    bassStyle: 'driving_octaves',
    drumGroove: 'tribal_toms',
    vibratoCents: 6,
    energy: 0.88,
  },
  {
    id: 26,
    title: 'Corrupted Citadel',
    category: 'dungeon',
    seed: 2626,
    bpm: 142,
    rootMidi: 56,
    mode: 'whole_tone',
    progression: [0, 2, 4, 1],
    leadWave: 'sawtooth',
    arpWave: 'square',
    arpFilterHz: 2500,
    arpStyle: 'glitch_scatter',
    bassStyle: 'driving_octaves',
    drumGroove: 'glitch_stutter',
    vibratoCents: 9,
    energy: 0.9,
  },

  // =========================================================================
  // F. LIMINAL, LEGACY & SPECIAL (Tracks 27–30)
  // =========================================================================
  {
    id: 27,
    title: 'The Chaos Gate',
    category: 'special',
    seed: 2727,
    bpm: 84,
    rootMidi: 60,
    mode: 'lydian',
    progression: [0, 1, 4, 5],
    leadWave: 'sine',
    arpWave: 'triangle',
    arpFilterHz: 2600,
    arpStyle: 'bell_shimmer',
    bassStyle: 'sub_drone',
    drumGroove: 'none',
    vibratoCents: 7,
    energy: 0.62,
  },
  {
    id: 28,
    title: 'Hall of Legends',
    category: 'special',
    seed: 2828,
    bpm: 78,
    rootMidi: 60,
    mode: 'major',
    progression: [0, 5, 3, 4],
    leadWave: 'triangle',
    arpWave: 'triangle',
    arpFilterHz: 2100,
    arpStyle: 'harp_cascade',
    bassStyle: 'warm_root_fifth',
    drumGroove: 'none',
    vibratoCents: 6,
    energy: 0.68,
  },
  {
    id: 29,
    title: 'Signal Corruption',
    category: 'special',
    seed: 2929,
    bpm: 66,
    rootMidi: 49,
    mode: 'microtonal',
    progression: [0, 3, 1, 5],
    leadWave: 'sawtooth',
    arpWave: 'square',
    arpFilterHz: 1200,
    arpStyle: 'glitch_scatter',
    bassStyle: 'sub_drone',
    drumGroove: 'glitch_stutter',
    vibratoCents: 18,
    energy: 0.65,
  },
  {
    id: 30,
    title: 'Aetheria Prelude',
    category: 'special',
    seed: 3030,
    bpm: 96,
    rootMidi: 60,
    mode: 'major',
    progression: [0, 5, 3, 4],
    leadWave: 'triangle',
    arpWave: 'triangle',
    arpFilterHz: 3400,
    arpStyle: 'harp_cascade',
    bassStyle: 'warm_root_fifth',
    drumGroove: 'none',
    vibratoCents: 5,
    energy: 0.74,
  },
];

export function getTrackById(id: number): TrackSpec {
  return TRACK_CATALOG.find((t) => t.id === id) ?? TRACK_CATALOG[0];
}
