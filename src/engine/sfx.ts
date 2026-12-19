/**
 * Chiptune sound effects synthesized on the fly with the Web Audio API: no
 * audio files, just a few oscillators and a burst of noise per sound. Sounds
 * can be scheduled ahead (`delay`) so they land exactly when a blow does.
 */
export type Sound =
  | 'step'
  | 'bump'
  | 'miss'
  | 'hit'
  | 'crit'
  | 'kill'
  | 'hurt'
  | 'death'
  | 'gold'
  | 'pickup'
  | 'quaff'
  | 'alert'
  | 'spot'
  | 'stairs'
  | 'denied'
  | 'start'
  | 'select'

type Wave = OscillatorType

interface Tone {
  wave: Wave
  from: number // Hz
  to: number // Hz, slid exponentially
  dur: number // seconds
  vol: number
  at?: number // offset inside the sound
}

interface Noise {
  dur: number
  vol: number
  /** Band-pass center: low thuds to high hiss. */
  freq: number
  at?: number
}

interface Recipe {
  tones?: Tone[]
  noise?: Noise[]
  /** Random pitch spread (0.05 = ±5%) so repeats don't sound canned. */
  jitter?: number
}

/** Quick arpeggio: one `wave` note per frequency, `gap` seconds apart. */
function arp(wave: Wave, notes: number[], gap: number, dur: number, vol: number): Tone[] {
  return notes.map((f, i) => ({ wave, from: f, to: f, dur, vol, at: i * gap }))
}

const RECIPES: Record<Sound, Recipe> = {
  step: { noise: [{ dur: 0.04, vol: 0.05, freq: 900 }], jitter: 0.25 },
  bump: { tones: [{ wave: 'square', from: 120, to: 55, dur: 0.08, vol: 0.12 }], noise: [{ dur: 0.06, vol: 0.12, freq: 400 }] },
  miss: { noise: [{ dur: 0.12, vol: 0.09, freq: 2600 }], jitter: 0.15 },
  hit: {
    tones: [{ wave: 'square', from: 240, to: 80, dur: 0.1, vol: 0.14 }],
    noise: [{ dur: 0.07, vol: 0.16, freq: 1200 }],
    jitter: 0.1,
  },
  crit: {
    tones: [
      { wave: 'square', from: 300, to: 70, dur: 0.14, vol: 0.16 },
      { wave: 'triangle', from: 1320, to: 1760, dur: 0.12, vol: 0.1, at: 0.02 },
    ],
    noise: [{ dur: 0.1, vol: 0.2, freq: 1800 }],
  },
  kill: {
    tones: [{ wave: 'square', from: 360, to: 45, dur: 0.3, vol: 0.13 }],
    noise: [{ dur: 0.22, vol: 0.14, freq: 700 }],
    jitter: 0.08,
  },
  hurt: {
    tones: [{ wave: 'sawtooth', from: 190, to: 70, dur: 0.16, vol: 0.12 }],
    noise: [{ dur: 0.08, vol: 0.12, freq: 900 }],
    jitter: 0.08,
  },
  death: {
    tones: [...arp('triangle', [392, 311, 262, 196], 0.18, 0.3, 0.16), { wave: 'sawtooth', from: 98, to: 40, dur: 0.9, vol: 0.08, at: 0.72 }],
  },
  gold: { tones: arp('square', [988, 1319], 0.06, 0.1, 0.08), jitter: 0.03 },
  pickup: { tones: arp('triangle', [523, 659, 784, 1047], 0.05, 0.1, 0.12) },
  quaff: { tones: arp('sine', [440, 554, 659, 880, 740, 988], 0.05, 0.07, 0.14), jitter: 0.06 },
  alert: { tones: [{ wave: 'square', from: 660, to: 990, dur: 0.07, vol: 0.06 }], jitter: 0.1 },
  spot: { tones: arp('triangle', [659, 988], 0.09, 0.22, 0.1) },
  stairs: { tones: arp('triangle', [523, 392, 330, 262, 196], 0.1, 0.18, 0.13), noise: [{ dur: 0.4, vol: 0.05, freq: 300 }] },
  denied: { tones: [{ wave: 'square', from: 140, to: 120, dur: 0.12, vol: 0.08 }] },
  start: { tones: arp('square', [262, 330, 392, 523, 659], 0.07, 0.14, 0.08) },
  select: { tones: [{ wave: 'square', from: 880, to: 880, dur: 0.04, vol: 0.05 }] },
}

const MUTE_KEY = 'tiny-dungeon:muted'
const MASTER = 0.6

export class Sfx {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private noiseBuffer: AudioBuffer | null = null
  muted: boolean

  constructor() {
    this.muted = localStorage.getItem(MUTE_KEY) === '1'
    // Browsers only allow audio after a user gesture: start on the first one.
    const unlock = () => {
      this.unlock()
      window.removeEventListener('keydown', unlock)
      window.removeEventListener('pointerdown', unlock)
    }
    window.addEventListener('keydown', unlock)
    window.addEventListener('pointerdown', unlock)
  }

  toggle() {
    this.muted = !this.muted
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0')
    if (this.master) this.master.gain.value = this.muted ? 0 : MASTER
    return this.muted
  }

  /** Play `sound` `delay` seconds from now. Silently does nothing until audio is unlocked. */
  play(sound: Sound, delay = 0) {
    const { ctx, master } = this
    if (!ctx || !master || this.muted || ctx.state !== 'running') return
    const recipe = RECIPES[sound]
    const pitch = 1 + (Math.random() * 2 - 1) * (recipe.jitter ?? 0)
    const start = ctx.currentTime + Math.max(0, delay)
    for (const t of recipe.tones ?? []) this.tone(ctx, master, t, start, pitch)
    for (const n of recipe.noise ?? []) this.noise(ctx, master, n, start, pitch)
  }

  private unlock() {
    if (!this.ctx) {
      const ctx = new AudioContext()
      this.master = ctx.createGain()
      this.master.gain.value = this.muted ? 0 : MASTER
      this.master.connect(ctx.destination)
      // One second of white noise, reused by every hiss and thud.
      const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      this.noiseBuffer = buffer
      this.ctx = ctx
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
  }

  private tone(ctx: AudioContext, out: AudioNode, t: Tone, start: number, pitch: number) {
    const at = start + (t.at ?? 0)
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = t.wave
    osc.frequency.setValueAtTime(t.from * pitch, at)
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, t.to * pitch), at + t.dur)
    envelope(gain.gain, at, t.dur, t.vol)
    osc.connect(gain).connect(out)
    osc.start(at)
    osc.stop(at + t.dur + 0.02)
  }

  private noise(ctx: AudioContext, out: AudioNode, n: Noise, start: number, pitch: number) {
    if (!this.noiseBuffer) return
    const at = start + (n.at ?? 0)
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = n.freq * pitch
    filter.Q.value = 1.2
    const gain = ctx.createGain()
    envelope(gain.gain, at, n.dur, n.vol)
    src.connect(filter).connect(gain).connect(out)
    src.start(at, Math.random() * 0.5)
    src.stop(at + n.dur + 0.02)
  }
}

/** Near-instant attack, exponential decay: the classic blip shape. */
function envelope(param: AudioParam, at: number, dur: number, vol: number) {
  param.setValueAtTime(0.0001, at)
  param.exponentialRampToValueAtTime(vol, at + 0.005)
  param.exponentialRampToValueAtTime(0.0001, at + dur)
}
