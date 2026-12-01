/**
 * Offline check for the Host route: URL allow-listing, JSON handling and the
 * graceful answer when the browser seam is absent. Run with node; it stubs the
 * Cordis context and the Node request/response pair.
 */
import { Readable } from 'node:stream'
import { apply } from '../index.js'

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(key, value) {
      this.headers[key] = value
    },
    end(chunk) {
      this.body += chunk ?? ''
    },
  }
}

function makeReq(method, payload) {
  const stream = Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))])
  stream.method = method
  return stream
}

let handler
const routes = []
const ctx = {
  effect: (fn) => {
    fn()
    return () => {}
  },
  webServer: {
    register: (route) => {
      routes.push(route)
      handler = route.handler
      return () => {}
    },
  },
  get: (name) => (name === 'browser' ? undefined : undefined),
}

apply(ctx)

const cases = [
  ['POST', { url: 'https://so.qq.com/iaimode' }, 200, 'browser-unavailable'],
  ['POST', { url: 'https://evil.example.com/' }, 400, 'url-not-allowed'],
  ['POST', { url: 'http://so.qq.com/' }, 400, 'url-not-allowed'],
  ['POST', { url: 'https://so.qq.com.evil.com/' }, 400, 'url-not-allowed'],
  ['POST', { url: 'file:///etc/passwd' }, 400, 'url-not-allowed'],
  ['GET', undefined, 405, 'method-not-allowed'],
]

let failures = 0
if (routes.length !== 1 || routes[0].path !== '/yuanbao-search/open') {
  console.log('FAIL route not registered')
  failures++
}

for (const [method, payload, wantStatus, wantReason] of cases) {
  const res = makeRes()
  await handler(makeReq(method, payload), res)
  const parsed = res.body ? JSON.parse(res.body) : {}
  const ok = res.statusCode === wantStatus && parsed.reason === wantReason
  if (!ok) failures++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${method} ${payload ? payload.url : '(none)'} -> ${res.statusCode} ${parsed.reason ?? ''}`)
}

// A present browser seam must be used, not bypassed.
const opened = []
const ctxWithBrowser = {
  effect: (fn) => {
    fn()
    return () => {}
  },
  webServer: { register: (route) => ((handler = route.handler), () => {}) },
  get: (name) =>
    name === 'browser'
      ? {
          open: async (label) => {
            opened.push(['open', label])
            return 'session-1'
          },
          openUrl: async (session, request) => {
            opened.push(['openUrl', session, request.url, request.newTab])
          },
        }
      : undefined,
}
handler = undefined
apply(ctxWithBrowser)
const res = makeRes()
await handler(makeReq('POST', { url: 'https://so.qq.com/iaimode/search?query=x' }), res)
const parsed = JSON.parse(res.body)
const ok = parsed.ok === true && parsed.via === 'dsh-browser' && opened.length === 2
if (!ok) failures++
console.log(`${ok ? 'ok  ' : 'FAIL'} browser seam used -> ${res.body}`)

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`)
process.exit(failures === 0 ? 0 : 1)
