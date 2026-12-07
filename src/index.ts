import { Elysia, t } from 'elysia'
import { ApiError, PaySeller } from './payseller'
import { all, find, save, subscribe } from './store'
import { handleWebhook } from './webhook'

const PUBLIC_URL = process.env.PUBLIC_BASE_URL ?? ''
const api = new PaySeller({ apiKey: process.env.API_KEY, baseUrl: process.env.API_BASE })

if (!process.env.API_KEY) console.warn('API_KEY is not set: /agent/* calls will fail')
if (!PUBLIC_URL) console.warn('PUBLIC_BASE_URL is not set: confirm will fail')

process.on('unhandledRejection', (e) => console.error('unhandledRejection', e))

const body = {
  check: t.Object({ link: t.String({ minLength: 1 }), productKey: t.String({ minLength: 1 }) }),
  confirm: t.Object({ orderId: t.String({ minLength: 1 }) }),
}

new Elysia()
  // one error shape for everything: { error, code?, retryAfter? }
  .onError(({ code, error, set }) => {
    if (error instanceof ApiError) {
      set.status = error.status
      if (error.retryAfter) set.headers['retry-after'] = String(error.retryAfter)
      return { error: error.message, code: error.code, retryAfter: error.retryAfter }
    }
    if (code === 'VALIDATION') {
      set.status = 400
      return { error: 'Invalid request body', code: 'INVALID_REQUEST' }
    }
    if (code === 'NOT_FOUND') {
      set.status = 404
      return { error: 'Not found', code: 'NOT_FOUND' }
    }
    console.error(error)
    set.status = 500
    return { error: 'Internal server error', code: 'INTERNAL' }
  })
  .get('/', () => Bun.file('public/index.html'))
  .get('/app.js', () => Bun.file('public/app.js'))
  .get('/api/products', () => api.listRazerProducts())
  .get('/api/sessions', () => all())
  .post(
    '/api/check',
    async ({ body: { link, productKey } }) => {
      const r = await api.checkRazer(link, productKey)
      return save(link, { ...r, orderId: link, productKey })
    },
    { body: body.check },
  )
  .post(
    '/api/confirm',
    async ({ body: { orderId } }) => {
      if (!PUBLIC_URL) throw new ApiError('PUBLIC_BASE_URL is not set', 500, 'NO_PUBLIC_URL')
      if (!find(orderId)) throw new ApiError('Unknown order, check the link first', 404, 'UNKNOWN_ORDER')
      const r = await api.confirmRazer(orderId, `${PUBLIC_URL}/webhook`)
      if (!r?.order) throw new ApiError('Upstream returned an invalid response', 502, 'BAD_UPSTREAM_RESPONSE')
      return save(orderId, { state: r.order.state, transactionId: r.order.transactionId, price: r.order.price })
    },
    { body: body.confirm },
  )
  .get('/api/events', ({ request }) => {
    let off = () => {}
    const stream = new ReadableStream({
      start(c) {
        const enc = new TextEncoder()
        off = subscribe((m) => c.enqueue(enc.encode(m)))
        c.enqueue(enc.encode(': ok\n\n'))
        request.signal.addEventListener('abort', off)
      },
      cancel: () => off(),
    })
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } })
  })
  // parse: 'text' keeps the raw body for signature verification
  .post(
    '/webhook',
    async ({ body, request, set }) => {
      try {
        set.status = await handleWebhook(api, body as string, request.headers)
      } catch (e) {
        console.error('webhook failed', e)
        set.status = 500 // let the sender retry
      }
    },
    { parse: 'text' },
  )
  .listen(Number(process.env.PORT ?? 3000), ({ port }) => console.log(`http://localhost:${port}`))
