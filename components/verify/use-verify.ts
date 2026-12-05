'use client'

import { useCallback, useRef, useState } from 'react'
import { validateMediaFile, type MediaKind } from '@/lib/media/validate'
import { inspectMedia, type Inspection } from '@/lib/pipeline/inspect'
import { errorMessage } from '@/lib/ui/presentation'

export interface VerifiedFile {
  name: string
  inspection: Inspection
}

function kindOf(file: File): MediaKind {
  return file.type.startsWith('audio/') ? 'audio' : 'image'
}

/** Verifies dropped files one at a time; a newer file supersedes a check still in flight. */
export function useVerify() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [verified, setVerified] = useState<VerifiedFile | null>(null)
  const latestRequest = useRef(0)

  const verify = useCallback(async (file: File) => {
    const request = ++latestRequest.current
    setBusy(true)
    setError(null)
    setVerified(null)
    try {
      const validation = await validateMediaFile(file, kindOf(file))
      if (!validation.ok) throw new Error(validation.error)
      const bytes = new Uint8Array(await file.arrayBuffer())
      const inspection = await inspectMedia(bytes)
      if (request === latestRequest.current) setVerified({ name: file.name, inspection })
    } catch (err) {
      if (request === latestRequest.current) setError(errorMessage(err, 'This file could not be checked.'))
    } finally {
      if (request === latestRequest.current) setBusy(false)
    }
  }, [])

  const reset = useCallback(() => {
    latestRequest.current++
    setBusy(false)
    setError(null)
    setVerified(null)
  }, [])

  return { busy, error, verified, verify, reset }
}
