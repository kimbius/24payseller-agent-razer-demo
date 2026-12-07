export type Session = {
  orderId: string
  productKey: string
  state: string // pending | ready | failed | confirmed | paid | confirming | completed | refunded
  failureCode?: string | null
  productName?: string | null
  linkAmount?: string | null
  currency?: string | null
  price?: string | null
  expiresAt?: string | null
  transactionId?: string
  resultCode?: string
}

export type LogEntry = { at: string; event: string; id: string; detail: string }

const sessions = new Map<string, Session>()
const listeners = new Set<(msg: string) => void>()

function publish(type: 'session' | 'log', data: unknown) {
  const msg = `data: ${JSON.stringify({ type, data })}\n\n`
  for (const fn of listeners) {
    try {
      fn(msg)
    } catch {
      listeners.delete(fn) // closed stream
    }
  }
}

export const subscribe = (fn: (msg: string) => void) => (listeners.add(fn), () => listeners.delete(fn))
export const all = () => [...sessions.values()]

// webhook order_id may be a bare token while we store the full link, so match by containment
export function find(id: string) {
  return all().find((s) => s.orderId === id || s.orderId.includes(id) || id.includes(s.orderId))
}

export function save(orderId: string, patch: Partial<Session> & { productKey?: string }) {
  const s = { ...(find(orderId) ?? { orderId, productKey: '', state: 'pending' }), ...patch } as Session
  sessions.set(s.orderId, s)
  publish('session', s)
  return s
}

export function byTransaction(id: string) {
  return all().find((s) => s.transactionId === id)
}

export const log = (e: Omit<LogEntry, 'at'>) => publish('log', { ...e, at: new Date().toISOString() })
