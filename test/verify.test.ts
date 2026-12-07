import { expect, test } from 'bun:test'
import { generateKeyPairSync, sign } from 'node:crypto'
import { verifyWith } from '../src/verify'

const pair = () => generateKeyPairSync('ed25519')
const pem = (k: any) => k.export({ type: 'spki', format: 'pem' }) as string
const now = 1_764_212_400
const body = '{"transactionId":"abc"}'
const sig = (priv: any, t: number, b = body) => sign(null, Buffer.from(`${t}.${b}`), priv).toString('base64')

test('valid signature', () => {
  const { publicKey, privateKey } = pair()
  expect(verifyWith(body, `t=${now},v1=${sig(privateKey, now)}`, [pem(publicKey)], now)).toBe(true)
})

test('tampered body', () => {
  const { publicKey, privateKey } = pair()
  expect(verifyWith(body + ' ', `t=${now},v1=${sig(privateKey, now)}`, [pem(publicKey)], now)).toBe(false)
})

test('timestamp older than 300s', () => {
  const { publicKey, privateKey } = pair()
  expect(verifyWith(body, `t=${now},v1=${sig(privateKey, now)}`, [pem(publicKey)], now + 301)).toBe(false)
})

test('multiple v1 during key rotation', () => {
  const old = pair(), next = pair()
  const header = `t=${now},v1=${sig(old.privateKey, now)},v1=${sig(next.privateKey, now)}`
  expect(verifyWith(body, header, [pem(next.publicKey)], now)).toBe(true)
})
