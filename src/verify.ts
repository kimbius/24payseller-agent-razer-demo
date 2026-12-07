import { createPublicKey, verify } from 'node:crypto'

// Ed25519 check of `<t>.<rawBody>` against every v1 × every key
export function verifyWith(rawBody: string, header: string, pems: string[], nowSec = Date.now() / 1000) {
  const t = /(?:^|,)t=(\d+)/.exec(header)?.[1]
  if (!t || Math.abs(nowSec - Number(t)) > 300) return false // replay guard: 5 minutes
  const msg = Buffer.from(`${t}.${rawBody}`)
  const sigs = [...header.matchAll(/v1=([^,]+)/g)].map((m) => Buffer.from(m[1], 'base64'))
  return pems.some((pem) => {
    const key = createPublicKey(pem)
    return sigs.some((sig) => verify(null, msg, key, sig))
  })
}
