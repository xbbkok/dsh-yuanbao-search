/**
 * Host half of the Yuanbao Search bundle.
 *
 * The panel itself is browser-side. This half exists for one reason: some
 * Yuanbao flows (official-account search, sign-in, the verification page) cannot
 * work inside a cross-site iframe, because `SameSite=Lax` session cookies are
 * withheld from cross-site subrequests and the verification state never sticks.
 * Those flows need a top-level page.
 *
 * So this half offers one guarded operation: open a so.qq.com address in the
 * Harness's own real browser (`ctx.browser`), which is a top-level window with a
 * persistent cookie jar that the human can take over. It never reads, stores or
 * forwards credentials, and it only accepts so.qq.com URLs.
 */
export const name = 'yuanbao-search'

export const inject = ['webServer']

const ALLOWED_HOSTS = new Set(['so.qq.com', 'www.so.qq.com'])

/** Only the Yuanbao origin may be opened through this route. */
function allowedTarget(raw) {
  try {
    const url = new URL(String(raw))
    if (url.protocol !== 'https:') return undefined
    if (!ALLOWED_HOSTS.has(url.hostname)) return undefined
    return url.toString()
  } catch {
    return undefined
  }
}

async function readJson(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? JSON.parse(text) : {}
}

function send(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', Buffer.byteLength(body))
  res.end(body)
}

export function apply(ctx) {
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: '/yuanbao-search/open',
      handler: async (req, res) => {
        if (req.method !== 'POST') {
          send(res, 405, { ok: false, reason: 'method-not-allowed' })
          return
        }

        let payload
        try {
          payload = await readJson(req)
        } catch {
          send(res, 400, { ok: false, reason: 'invalid-json' })
          return
        }

        const target = allowedTarget(payload && payload.url)
        if (!target) {
          send(res, 400, { ok: false, reason: 'url-not-allowed' })
          return
        }

        const browser = ctx.get('browser')
        if (!browser || typeof browser.open !== 'function' || typeof browser.openUrl !== 'function') {
          // The caller falls back to the system browser.
          send(res, 200, { ok: false, reason: 'browser-unavailable' })
          return
        }

        try {
          const session = await browser.open('yuanbao-search')
          await browser.openUrl(session, { url: target, newTab: true })
          send(res, 200, { ok: true, via: 'dsh-browser', url: target })
        } catch (error) {
          send(res, 200, {
            ok: false,
            reason: 'browser-failed',
            detail: String(error && error.message ? error.message : error),
          })
        }
      },
    }),
  )
}
