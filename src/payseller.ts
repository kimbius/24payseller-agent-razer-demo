import { verifyWith } from './verify'

export class ApiError extends Error {
  constructor(
    message: string,
    public status = 502,
    public code?: string,
    public retryAfter?: number, // 429: seconds to wait
  ) {
    super(message)
  }
}

export class PaySeller {
  private keys: string[] | null = null

  constructor(
    private opts: { apiKey?: string; baseUrl?: string } = {},
  ) {}

  private get base() {
    return this.opts.baseUrl ?? 'https://x.24payseller.com'
  }

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    // only /agent/* needs the key
    if (path.startsWith('/agent') && !this.opts.apiKey) throw new ApiError('API_KEY is not set', 500, 'NO_API_KEY')

    let res: Response
    try {
      res = await fetch(this.base + path, {
        ...init,
        signal: AbortSignal.timeout(15_000),
        headers: { 'content-type': 'application/json', 'x-api-key': this.opts.apiKey ?? '' },
      })
    } catch (e: any) {
      const timeout = e?.name === 'TimeoutError'
      throw new ApiError(timeout ? 'Upstream timed out' : 'Upstream unreachable', timeout ? 504 : 502, 'UPSTREAM_UNAVAILABLE')
    }

    const body: any = await res.json().catch(() => null)
    if (!res.ok) {
      const retry = Number(res.headers.get('retry-after'))
      throw new ApiError(body?.message ?? `Upstream error (HTTP ${res.status})`, res.status, body?.code, retry || undefined)
    }
    if (body === null) throw new ApiError('Upstream returned an invalid response', 502, 'BAD_UPSTREAM_RESPONSE')
    return body as T
  }

  async listRazerProducts() {
    return (await this.call<any[]>('/products/list')).filter((p) => p.isRazer)
  }

  checkRazer(orderId: string, productKey: string) {
    return this.call<any>(`/agent/razer/${encodeURIComponent(orderId)}?productKey=${encodeURIComponent(productKey)}`)
  }

  confirmRazer(orderId: string, webhookURL: string) {
    return this.call<any>(`/agent/razer/${encodeURIComponent(orderId)}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ webhookURL }),
    })
  }

  private async fetchKeys() {
    const { keys } = await this.call<{ keys: { public_key_pem: string }[] }>('/webhooks/signing-keys')
    return (this.keys = keys.map((k) => k.public_key_pem))
  }

  // verify against the raw body, before parsing
  async verifyWebhook(rawBody: string, signatureHeader: string) {
    if (verifyWith(rawBody, signatureHeader, this.keys ?? (await this.fetchKeys()))) return true
    return verifyWith(rawBody, signatureHeader, await this.fetchKeys()) // key may have rotated: refetch once
  }
}
