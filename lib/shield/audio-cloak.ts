import { AUDIO_SHIELD } from '@/lib/config'
import { fft, hann } from '@/lib/dsp/fft'
import { snrDb } from './metrics'

/** Approximate Bark critical-band edges in Hz. */
const BARK_EDGES = [
  0, 100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320, 2700, 3150, 3700, 4400, 5300, 6400,
  7700, 9500, 12000, 15500, 24000,
]

export interface AudioCloakOptions {
  random?: () => number
}

export interface AudioCloakResult {
  samples: Float32Array
  snrDb: number
  /** Share of the added energy that falls in the speaker-timbre focus band. */
  focusBandShare: number
}

/**
 * Psychoacoustically masked perturbation: per STFT frame, estimates a simplified
 * masking threshold from Bark-band energy and injects random-phase noise just
 * below it, concentrated in 2–7 kHz where speaker-timbre features live.
 * The original signal is preserved exactly; only the masked noise is added.
 */
export function cloakAudio(input: Float32Array, sampleRate: number, options: AudioCloakOptions = {}): AudioCloakResult {
  const random = options.random ?? Math.random
  const { fftSize: size, hop, maskingOffsetDb, injectBelowMaskDb, focusBandHz } = AUDIO_SHIELD
  const window = hann(size)
  const bins = size / 2 + 1
  const binHz = sampleRate / size
  const bandOf = new Int16Array(bins)
  for (let k = 0; k < bins; k++) {
    const hz = k * binHz
    let b = 0
    while (b < BARK_EDGES.length - 2 && hz >= BARK_EDGES[b + 1]) b++
    bandOf[k] = b
  }
  const bandCount = BARK_EDGES.length - 1
  const noiseGain = 10 ** ((maskingOffsetDb + injectBelowMaskDb) / 10)
  // Periodic Hann² summed at 75% overlap equals 1.5: normalises the synthesis.
  const olaNorm = 1.5
  const noise = new Float32Array(input.length)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const bandEnergy = new Float64Array(bandCount)
  const bandBins = new Float64Array(bandCount)
  const threshold = new Float64Array(bandCount)

  for (let start = -size + hop; start < input.length; start += hop) {
    re.fill(0)
    im.fill(0)
    for (let i = 0; i < size; i++) {
      const n = start + i
      if (n >= 0 && n < input.length) re[i] = input[n] * window[i]
    }
    fft(re, im)
    bandEnergy.fill(0)
    bandBins.fill(0)
    for (let k = 0; k < bins; k++) {
      bandEnergy[bandOf[k]] += re[k] * re[k] + im[k] * im[k]
      bandBins[bandOf[k]]++
    }
    for (let b = 0; b < bandCount; b++) {
      const own = bandBins[b] ? bandEnergy[b] / bandBins[b] : 0
      // Simple spreading: neighbouring bands mask at -6 dB.
      const left = b > 0 && bandBins[b - 1] ? (bandEnergy[b - 1] / bandBins[b - 1]) * 0.25 : 0
      const right = b < bandCount - 1 && bandBins[b + 1] ? (bandEnergy[b + 1] / bandBins[b + 1]) * 0.25 : 0
      threshold[b] = Math.max(own, left, right) * noiseGain
    }
    re.fill(0)
    im.fill(0)
    for (let k = 1; k < bins - 1; k++) {
      const hz = k * binHz
      const inFocus = hz >= focusBandHz[0] && hz <= focusBandHz[1]
      // Outside the focus band the noise is attenuated ~34 dB: speech energy there is far higher.
      const magnitude = Math.sqrt(threshold[bandOf[k]]) * (inFocus ? 1 : 0.02)
      const phase = 2 * Math.PI * random()
      re[k] = magnitude * Math.cos(phase)
      im[k] = magnitude * Math.sin(phase)
      re[size - k] = re[k]
      im[size - k] = -im[k]
    }
    fft(re, im, true)
    for (let i = 0; i < size; i++) {
      const n = start + i
      if (n >= 0 && n < input.length) noise[n] += (re[i] * window[i]) / olaNorm
    }
  }

  const samples = new Float32Array(input.length)
  for (let i = 0; i < input.length; i++) samples[i] = Math.max(-1, Math.min(1, input[i] + noise[i]))
  return { samples, snrDb: snrDb(input, samples), focusBandShare: focusShare(noise, sampleRate) }
}

function focusShare(noise: Float32Array, sampleRate: number) {
  const size = 4096
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const len = Math.min(size, noise.length)
  const offset = Math.max(0, Math.floor(noise.length / 2 - len / 2))
  for (let i = 0; i < len; i++) re[i] = noise[offset + i]
  fft(re, im)
  let total = 0
  let focus = 0
  for (let k = 1; k < size / 2; k++) {
    const e = re[k] * re[k] + im[k] * im[k]
    total += e
    const hz = (k * sampleRate) / size
    if (hz >= AUDIO_SHIELD.focusBandHz[0] && hz <= AUDIO_SHIELD.focusBandHz[1]) focus += e
  }
  return total ? focus / total : 0
}
