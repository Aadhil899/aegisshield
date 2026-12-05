# Aegis — personal deepfake defence

Aegis protects people against deepfakes at two moments:

- **Before you post — Shield Studio (`/shield`).** Cloaks photos, videos and voice notes so cloning models learn poorly from them, hides a robust watermark, and signs the file with a key that never leaves the device.
- **During a call — Live Detector (`/detect`).** Watches a camera, a shared Meet/Zoom/Teams tab or a video file and raises an alert within a second when the face or voice looks synthetic, with the exact suspicious seconds and face regions.
- **Afterwards — Verify (`/verify`).** Checks any file and reports `authentic`, `stripped`, `tampered` or `unprotected`.

Everything runs in the browser. No media, key or score is sent to a server.

## Getting started

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm check      # typecheck + lint + tests
```

Requires Node 20+. Camera, microphone and tab capture need a secure context (HTTPS or `localhost`).

## Architecture

| Path | Responsibility |
| --- | --- |
| `lib/config.ts` | Every threshold, limit and weight in one place. The How it works page quotes these values directly. |
| `lib/crypto` | ECDSA P-256 non-extractable keys (IndexedDB), SHA-256 hashing, manifest signing. |
| `lib/shield`, `lib/dsp` | Image SPSA cloak, psychoacoustic voice cloak, DCT image watermark, echo audio watermark. |
| `lib/provenance` | Manifest format and the verdict decision table. |
| `lib/pipeline` | Shield and verify orchestration for each media type. |
| `lib/detect` | Face landmarks, seven signals (`signals/`), confidence-weighted fusion with hysteresis, timeline, report, attack simulator. |
| `lib/workers` | Heavy analysis off the main thread. |
| `components/detect` | `useLiveDetector` hook plus the stage, risk panel, signal list, timeline and simulator UI. |

### Detection signals

Blood-flow pulse (rPPG), blink rate, face-edge blending, skin-tone consistency, lip–voice sync, voice micro-variation (jitter/shimmer) and voice bandwidth. Each returns a score *and* a confidence; fusion weights video 60% / audio 40% scaled by confidence, so immature signals barely count. Alerts use hysteresis (on above 70 for 300 ms, off below 50 for 1.5 s). The bandwidth check is skipped for band-limited call audio.

## Security

- Strict Content Security Policy with a per-request nonce, `connect-src 'self'`, and a Permissions-Policy that only allows camera, microphone and display capture on this origin (`proxy.ts`, `lib/security/csp.ts`, `next.config.mjs`).
- MediaPipe WASM and models are self-hosted under `public/` so no third-party script or model is fetched.
- Uploads are validated by size, dimensions, duration and magic bytes before decoding (`lib/media/validate.ts`).
- Signing keys are generated non-extractable; only the public key is exported.

## Testing

`pnpm test` runs 75 Vitest tests covering crypto, media validation, both watermarks (including survival after the cloak, compression and noise), the cloaks' quality bounds, verdicts, the shield/verify pipelines and every detection signal, fusion, hysteresis, timeline merging and the attack simulator.

## Limits

Cloaking raises the cost of cloning against the models it was tuned on; it is not a guarantee. Detection is evidence, not proof: poor lighting, heavy compression or a frozen connection can raise the score on a real person, and high-end offline fakes may pass. On an alert, verify through another channel before sharing money, codes or personal details.
