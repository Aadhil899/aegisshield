import { hashPcm, hashPixels } from '@/lib/crypto/hash'
import type { PixelBuffer } from '@/lib/media/pixels'
import { getPngText, isPng } from '@/lib/media/png-chunks'
import { sniffMime } from '@/lib/media/validate'
import { decodeWav, floatToPcm16 } from '@/lib/media/wav'
import { decideVerdict, type VerificationResult } from '@/lib/provenance/verdict'
import { detectAudioWatermark } from '@/lib/shield/audio-watermark'
import { detectImageWatermark } from '@/lib/shield/image-watermark'
import { MANIFEST_KEY } from './shield'

export interface VerifyDecoders {
  decodeImage: (bytes: Uint8Array<ArrayBuffer>) => Promise<PixelBuffer>
  decodeAudio: (bytes: Uint8Array<ArrayBuffer>) => Promise<{ samples: Float32Array; sampleRate: number }>
}

export interface FileVerification extends VerificationResult {
  kind: 'image' | 'audio'
}

/**
 * Checks a file against all three provenance layers. Containers that cannot
 * carry a stamp (JPEG, MP3, …) still get a watermark scan, so a re-encoded
 * copy of a protected original is reported as "stripped" rather than unknown.
 */
export async function verifyMediaBytes(bytes: Uint8Array<ArrayBuffer>, decoders: VerifyDecoders): Promise<FileVerification> {
  const mime = sniffMime(bytes.subarray(0, 16))
  if (!mime) throw new Error('Unsupported file type. Use a PNG, JPEG, WebP, WAV, MP3, M4A, OGG, FLAC or WebM file.')

  if (mime.startsWith('image/')) {
    const image = await decoders.decodeImage(bytes)
    const result = await decideVerdict({
      manifestText: isPng(bytes) ? getPngText(bytes, MANIFEST_KEY) : null,
      contentHash: await hashPixels(image),
      watermark: detectImageWatermark(image),
    })
    return { ...result, kind: 'image' }
  }

  if (mime === 'audio/wav') {
    const wav = decodeWav(bytes)
    const result = await decideVerdict({
      manifestText: wav.comment,
      contentHash: await hashPcm(wav.pcmBytes),
      watermark: detectAudioWatermark(wav.samples, wav.sampleRate),
    })
    return { ...result, kind: 'audio' }
  }

  if (mime.startsWith('audio/') || mime === 'video/webm') {
    const { samples, sampleRate } = await decoders.decodeAudio(bytes)
    const result = await decideVerdict({
      manifestText: null,
      contentHash: await hashPcm(floatToPcm16(samples)),
      watermark: detectAudioWatermark(samples, sampleRate),
    })
    return { ...result, kind: 'audio' }
  }

  throw new Error('Video files are checked live in the detector. Upload an image or audio file here.')
}
