const $ = (id) => document.getElementById(id)
const sessions = new Map()

const showError = (msg) => { $('error').textContent = msg }

// returns the JSON body, or null after showing the error
async function api(path, body) {
  showError('')
  try {
    const res = await fetch(path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const json = await res.json().catch(() => null)
    if (!res.ok) {
      showError((json?.error ?? `Request failed (HTTP ${res.status})`) + (json?.retryAfter ? ` (retry in ${json.retryAfter}s)` : ''))
      return null
    }
    return json
  } catch {
    showError('Cannot reach the server')
    return null
  }
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function render() {
  const list = [...sessions.values()].reverse()
  $('sessions').innerHTML = list.length ? '' : '<div class="empty">No orders yet. Check a link to start.</div>'
  for (const s of list) {
    const el = document.createElement('div')
    el.className = 'card'
    const left = s.expiresAt ? Math.max(0, Math.round((new Date(s.expiresAt) - Date.now()) / 1000)) : null
    const code = s.failureCode || s.resultCode
    el.innerHTML = `
      <div class="head">
        <span class="badge ${esc(s.state)}">${esc(s.state)}</span>
        ${code ? `<span class="code">${esc(code)}</span>` : ''}
      </div>
      ${s.productName ? `<div class="name">${esc(s.productName)}</div>` : ''}
      ${s.linkAmount || s.price ? `<div class="amount">
        ${s.linkAmount ? `<div><small>Link amount</small><b>${esc(s.linkAmount)} ${esc(s.currency)}</b></div>` : ''}
        ${s.price ? `<div><small>Charged</small><b>${esc(s.price)}</b></div>` : ''}
        ${s.state === 'ready' && left !== null ? `<div><small>Expires in</small><b>${left}s</b></div>` : ''}
      </div>` : ''}
      <div class="link" title="${esc(s.orderId)}">${esc(s.orderId)}</div>
      <div class="actions"></div>`
    const btn = (text, fn, cls = '') => Object.assign(el.querySelector('.actions').appendChild(document.createElement('button')), { textContent: text, className: cls, onclick: fn })
    if (s.state === 'ready' && left !== 0) btn('Confirm & pay', () => api('/api/confirm', { orderId: s.orderId }), 'primary')
    // failed / expired: re-check (except LINK_REJECTED)
    if ((s.state === 'failed' && s.failureCode !== 'LINK_REJECTED') || (s.state === 'ready' && left === 0))
      btn('Re-check', () => api('/api/check', { link: s.orderId, productKey: s.productKey }))
    if (!el.querySelector('.actions').children.length) el.querySelector('.actions').remove()
    $('sessions').append(el)
  }
}

$('f').onsubmit = async (e) => {
  e.preventDefault()
  if (await api('/api/check', { link: $('link').value.trim(), productKey: $('product').value })) $('link').value = ''
}

;(async () => {
  const products = (await api('/api/products')) ?? []
  $('product').innerHTML = products.map((p) => `<option value="${esc(p.key)}">${esc(p.name)}</option>`).join('')
  for (const s of (await api('/api/sessions')) ?? []) sessions.set(s.orderId, s)
  render()
})()

const es = new EventSource('/api/events') // reconnects automatically
es.onerror = () => showError('Live updates disconnected, reconnecting...')
es.onopen = () => showError('')
es.onmessage = ({ data }) => {
  let msg
  try { msg = JSON.parse(data) } catch { return }
  const { type, data: d } = msg
  if (type === 'session') sessions.set(d.orderId, d), render()
  else {
    const li = document.createElement('li')
    li.innerHTML = `<span class="t">${esc(new Date(d.at).toLocaleTimeString())}</span><span>${esc(d.event)} <span class="ok">✓ signed</span></span><span class="d">${esc(d.detail)}</span>`
    $('log').prepend(li)
  }
}
setInterval(render, 1000) // countdown
