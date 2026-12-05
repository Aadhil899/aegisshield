import { IMAGE_SHIELD } from '@/lib/config'
import { hashPcm, hashPixels } from '@/lib/crypto/hash'
import type { SigningIdentity } from '@/lib/crypto/keys'
import { flattenAlpha, type PixelBuffer } from '@/lib/media/pixels'
import { setPngText } from '@/lib/media/png-chunks'
import { encodeWav, floatToPcm16 } from '@/lib/media/wav'
import { createSignedManifest, serializeManifest, watermarkIdFor, type Manifest } from '@/lib/provenance/manifest'
import { cloakAudio } from '@/lib/shield/audio-cloak'
import { embedAudioWatermark } from '@/lib/shield/audio-watermark'
import { cloakImage, type CloakProgress, type Embedder } from '@/lib/shield/image-cloak'
import { canWatermark, embedImageWatermark } from '@/lib/shield/image-watermark'
import { psnr, snrDb, ssim } from '@/lib/shield/metrics'

/** PNG iTXt keyword and WAV comment carrying the signed manifest. */
export const MANIFEST_KEY = 'aegis-manifest'

export interface ImageShieldInput {
  image: PixelBuffer
  epsilon?: number
  embedder?: Embedder | null
  identity: SigningIdentity
  /** Lossless PNG encoder (canvas in the browser, a stub in tests). */
  encodePng: (image: PixelBuffer) => Promise<Uint8Array<ArrayBuffer>>
  onProgress?: (progress: CloakProgress) => void
  signal?: AbortSignal
  random?: () => number
}

export interface ImageShieldResult {
  original: PixelBuffer
  protectedImage: PixelBuffer
  file: Uint8Array<ArrayBuffer>
  manifest: Manifest
  quality: { psnr: number; ssim: number }
  /** Embedding cosine between original and cloaked copy; null when the model-free cloak ran. */
  embeddingCosine: number | null
  watermarked: boolean
}

/**
 * Cloak → watermark → fingerprint → sign → stamp. The watermark is applied last
 * so the cloak cannot weaken it, and the hash covers the exact pixels shipped.
 */
export async function shieldImage({
  image,
  epsilon = IMAGE_SHIELD.defaultEpsilon,
  embedder = null,
  identity,
  encodePng,
  onProgress,
  signal,
  random,
}: ImageShieldInput): Promise<ImageShieldResult> {
  const original = flattenAlpha(image)
  const id = crypto.randomUUID()
  const watermarkId = await watermarkIdFor(id)

  const cloak = await cloakImage(original, { epsilon, embedder, onProgress, signal, random })
  signal?.throwIfAborted()

  const watermarked = canWatermark(cloak.image)
  const protectedImage = watermarked ? embedImageWatermark(cloak.image, watermarkId) : cloak.image

  const manifest = await createSignedManifest(
    {
      id,
      kind: 'image',
      contentHash: await hashPixels(protectedImage),
      cloak: { method: 'jnd-spsa-embedding', epsilon, iterations: cloak.iterationsRun },
      media: { width: protectedImage.width, height: protectedImage.height },
    },
    identity,
  )
  const png = await encodePng(protectedImage)

  return {
    original,
    protectedImage,
    file: setPngText(png, MANIFEST_KEY, serializeManifest(manifest)),
    manifest,
    quality: { psnr: psnr(original, protectedImage), ssim: ssim(original, protectedImage) },
    embeddingCosine: cloak.cosine,
    watermarked,
  }
}

export interface AudioShieldInput {
  samples: Float32Array
  sampleRate: number
  identity: SigningIdentity
  random?: () => number
}

export interface AudioShieldResult {
  original: Float32Array
  protectedSamples: Float32Array
  file: Uint8Array<ArrayBuffer>
  manifest: Manifest
  quality: { snrDb: number; focusBandShare: number }
}

/** Masked timbre noise → echo watermark → 16-bit PCM fingerprint → sign → WAV comment. */
export async function shieldAudio({ samples, sampleRate, identity, random }: AudioShieldInput): Promise<AudioShieldResult> {
  const id = crypto.randomUUID()
  const cloak = cloakAudio(samples, sampleRate, { random })
  const protectedSamples = embedAudioWatermark(cloak.samples, sampleRate, await watermarkIdFor(id))
  const pcm = floatToPcm16(protectedSamples)

  const manifest = await createSignedManifest(
    {
      id,
      kind: 'audio',
      contentHash: await hashPcm(pcm),
      cloak: { method: 'psychoacoustic-band-noise', epsilon: 0, iterations: 0 },
      media: { sampleRate, durationSec: Math.round((samples.length / sampleRate) * 100) / 100 },
    },
    identity,
  )

  return {
    original: samples,
    protectedSamples,
    file: encodeWav(pcm, sampleRate, serializeManifest(manifest)),
    manifest,
    quality: { snrDb: snrDb(samples, protectedSamples), focusBandShare: cloak.focusBandShare },
  }
}
