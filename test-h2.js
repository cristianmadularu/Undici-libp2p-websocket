/**
 * Reproduction: undici v8 WebSocket fails when TLS server advertises HTTP/2.
 *
 * This simulates the scenario from nodejs/undici#4966 where TLS negotiates
 * HTTP/2 but the server doesn't support RFC 8441 extended CONNECT for
 * WebSocket, causing undici v8 WebSocket to fail.
 */
import http2 from 'node:http2'
import { WebSocketServer } from 'ws'
import { createSelfSignedCert } from './certs.js'
import { WebSocket as UndiciWebSocket } from 'undici'

async function main () {
  const undiciVersion = (await import('undici/package.json', { with: { type: 'json' } })).default.version
  console.log('=== HTTP/2 + WSS WebSocket Reproduction ===\n')
  console.log('Node.js version:', process.version)
  console.log('undici version:', undiciVersion)

  // Generate self-signed cert
  const { key, cert } = createSelfSignedCert()

  // Create an HTTP/2 TLS server with HTTP/1.1 fallback (allowHTTP1: true).
  // This advertises h2 in ALPN, which triggers undici v8's HTTP/2 CONNECT
  // path for WebSocket connections.
  const server = http2.createSecureServer({
    key,
    cert,
    allowHTTP1: true
  })

  const wss = new WebSocketServer({ noServer: true })

  server.on('upgrade', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req)
    })
  })

  wss.on('connection', (ws) => {
    console.log('  [server] client connected')
    ws.on('message', (data) => {
      console.log('  [server] received:', data.toString())
      ws.send('pong')
    })
  })

  // Allow self-signed certs
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  const url = `wss://127.0.0.1:${port}`
  console.log(`\nHTTP/2 + WSS server listening on ${url}`)
  console.log('Server ALPN: h2, http/1.1 (allowHTTP1: true)\n')

  // --- Test 1: Native WebSocket ---
  console.log('--- Test 1: Native Node.js WebSocket ---')
  await testConnection('Native', globalThis.WebSocket, url)

  // --- Test 2: Undici WebSocket ---
  console.log('\n--- Test 2: Undici v' + undiciVersion + ' WebSocket ---')
  await testConnection('Undici', UndiciWebSocket, url)

  // --- Cleanup ---
  wss.close()
  server.close()
  console.log('\nDone.')
}

async function testConnection (label, WsClass, url) {
  try {
    const ws = new WsClass(url)
    ws.binaryType = 'arraybuffer'

    const result = await Promise.race([
      new Promise((resolve, reject) => {
        ws.addEventListener('open', () => {
          ws.send('ping')
        })
        ws.addEventListener('message', (evt) => {
          const data = typeof evt.data === 'string' ? evt.data : new TextDecoder().decode(evt.data)
          ws.close()
          resolve(data)
        })
        ws.addEventListener('error', (evt) => {
          reject(new Error(evt.message || 'WebSocket error'))
        })
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Timeout after 5s')), 5000)
      )
    ])

    console.log(`  ✅ ${label} WebSocket: SUCCESS (received: "${result}")`)
  } catch (err) {
    console.error(`  ❌ ${label} WebSocket: FAILED — ${err.message}`)
  }
}

main().catch(err => {
  console.error('Unhandled error:', err)
  process.exit(1)
})
