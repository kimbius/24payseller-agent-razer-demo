import { byTransaction, find, log, save } from './store'
import type { PaySeller } from './payseller'

const seen = new Set<string>() // dedupe by X-Webhook-Id (use a DB/Redis in production)

export async function handleWebhook(api: PaySeller, raw: string, h: Headers) {
  if (!(await api.verifyWebhook(raw, h.get('x-webhook-signature') ?? ''))) return 401

  const id = h.get('x-webhook-id') ?? ''
  const event = h.get('x-webhook-event') ?? ''
  if (seen.has(id)) return 200 // duplicate retry

  let body: any
  try {
    body = JSON.parse(raw)
  } catch {
    return 400
  }
  const data = body.data ?? body // per-order webhookURL sends the body directly; account endpoints send an envelope
  log({ event, id, detail: data.order_id ?? data.transactionId ?? '' })

  switch (event) {
    case 'razer.session.ready':
    case 'razer.session.failed':
      if (find(data.order_id))
        save(data.order_id, {
          state: data.state,
          failureCode: data.failure_code,
          productName: data.product_name,
          linkAmount: data.link_amount,
          currency: data.currency,
          price: data.price,
        })
      break
    case 'order.completed':
    case 'order.failed':
    case 'order.refunded': {
      const s = byTransaction(data.transactionId)
      if (s) save(s.orderId, { state: data.state, resultCode: data.result_code })
      break
    }
  }
  // mark only after success so a failed attempt is processed on retry
  seen.add(id)
  if (seen.size > 10_000) seen.delete(seen.values().next().value!)
  return 200 // unknown events: always 200
}
