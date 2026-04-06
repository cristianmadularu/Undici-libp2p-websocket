/**
 * Regression test: Does merely importing undici v8 break the native WebSocket
 * when connecting to an HTTP/2-capable WSS server?
 */
import http2 from 'node:http2'
import { WebSocketServer } from 'ws'
import { createSelfSignedCert } from './certs.js'

// JUST import undici — don't use it at all
import 'undici'

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

async function main () {
  const undiciVersion = (await import('undici/package.json', { with: { type: 'json' } })).default.version
  console.log('=== Regression Test: Native WebSocket WITH undici imported ===\n')
  console.log('Node.js version:', process.version)
  console.log('undici version:', undiciVersion, '(imported but NOT used)')

  const { key, cert } = createSelfSignedCert()

  const server = http2.createSecureServer({ key, cert, allowHTTP1: true })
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

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const url = `wss://127.0.0.1:${port}`
  console.log(`Server listening on ${url}\n`)

  console.log('--- Native WebSocket (undici imported but NOT used) ---')
  try {
    const ws = new WebSocket(url)
    ws.binaryType = 'arraybuffer'

    const result = await Promise.race([
      new Promise((resolve, reject) => {
        ws.addEventListener('open', () => ws.send('ping'))
        ws.addEventListener('message', (evt) => {
          const data = typeof evt.data === 'string' ? evt.data : new TextDecoder().decode(evt.data)
          ws.close()
          resolve(data)
        })
        ws.addEventListener('error', (evt) => reject(new Error(evt.message || 'WebSocket error')))
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout 5s')), 5000))
    ])

    console.log(`  ✅ SUCCESS (received: "${result}")`)
  } catch (err) {
    console.error(`  ❌ FAILED — ${err.message}`)
    console.error('\n  ^^ This proves that merely importing undici v8 breaks')
    console.error('     the native Node.js WebSocket over WSS (HTTP/2 server).')
  }

  wss.close()
  server.close()
}

main().catch(err => { console.error(err); process.exit(1) })
