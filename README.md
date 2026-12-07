# Razer Link Example

Example of paying with a Razer order link through the 24payseller Agent API (Bun + Elysia). Order state is received via webhooks, with Ed25519 signature verification.

## Getting started

```sh
bun install
cp .env.example .env      # set API_KEY and PUBLIC_BASE_URL
cloudflared tunnel --url http://localhost:3000   # or: ngrok http 3000
bun run start
```

Open http://localhost:3000

## Flow

```mermaid
sequenceDiagram
    autonumber
    actor P as Partner (browser)
    participant A as Example app
    participant S as 24payseller API

    P->>A: Paste Razer link + pick product
    A->>S: GET /agent/razer/{orderId}?productKey=
    S-->>A: state: pending
    A-->>P: Show "pending"

    Note over S,A: Session is prepared on the 24payseller side
    S-)A: POST /webhook (razer.session.ready)
    A->>A: Verify Ed25519 signature on raw body
    A-->>S: 200 OK
    A-->>P: SSE: ready, price, expiresAt

    P->>A: Confirm & pay (before expiresAt)
    A->>S: POST /agent/razer/{orderId}/confirm + webhookURL
    S-->>A: order.state: processing
    A-->>P: Show "processing"

    S-)A: POST /webhook (order.completed)
    A->>A: Verify signature, dedupe by X-Webhook-Id
    A-->>S: 200 OK
    A-->>P: SSE: completed
```

### Session states

```mermaid
stateDiagram-v2
    [*] --> pending: check link
    pending --> ready: session ready webhook
    pending --> failed: session failed webhook
    ready --> processing: confirm, balance charged
    ready --> failed: expired
    failed --> pending: re-check unless LINK_REJECTED
    processing --> completed: order completed webhook
    processing --> failed: order failed webhook
    processing --> refunded: order refunded webhook
    completed --> [*]
    refunded --> [*]
```

### Webhook verification

```mermaid
flowchart TD
    A([Webhook request]) --> B{"Timestamp within 300s?"}
    B -- no --> X[401]
    B -- yes --> C{"Any v1 matches any public key?"}
    C -- no --> D[Refetch signing keys once]
    D --> E{Match now?}
    E -- no --> X
    E -- yes --> F
    C -- yes --> F{X-Webhook-Id seen?}
    F -- yes --> OK[200 and ignore]
    F -- no --> G[Parse JSON and update state]
    G --> H[Mark id as seen]
    H --> OK2[200]
```

## PaySeller class (`src/payseller.ts`)

```ts
const api = new PaySeller({ apiKey: process.env.API_KEY })
await api.listRazerProducts()
await api.checkRazer(link, productKey)
await api.confirmRazer(link, `${publicUrl}/webhook`)
await api.verifyWebhook(rawBody, signatureHeader) // true / false
```

Errors are thrown as `ApiError` (`status`, `code`, `retryAfter`).

## Webhook (`src/webhook.ts`)

- Verified against the **raw body** before parsing (`parse: 'text'`)
- Rejected if `t` is more than 300s off; valid if any `v1` matches any key
- Public keys come from `GET /webhooks/signing-keys` (refetched once on failure, in case of key rotation)
- Reply 2xx within 10s, dedupe by `X-Webhook-Id`, reply 200 to unknown events

## Production

The store and dedupe set are in memory; replace them with a DB/Redis. Replying 410 disables the endpoint.

## Test

```sh
bun test
```
