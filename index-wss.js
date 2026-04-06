import { createLibp2p } from 'libp2p'
import { webSockets } from '@libp2p/websockets'
import { noise } from '@chainsafe/libp2p-noise'
import { yamux } from '@chainsafe/libp2p-yamux'
import { createSelfSignedCert } from './certs.js'

// Import undici v8.x - merely importing it breaks native WebSocket over WSS+H2
import { Agent, fetch } from 'undici'

// Allow self-signed certificates for local WSS testing
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

async function main () {
  console.log('=== libp2p + undici WebSocket Secure (WSS) Reproduction ===\n')
  console.log('Node.js version:', process.version)
  console.log('undici version:', (await import('undici/package.json', { with: { type: 'json' } })).default.version)

  // Use undici fetch so it doesn't get tree-shaken away
  console.log('Performing a dummy fetch via undici to ensure it is loaded...')
  try {
    const agent = new Agent()
    await fetch('https://example.com', { dispatcher: agent })
    console.log('undici fetch completed successfully.\n')
  } catch (err) {
    console.log(`undici fetch failed (not critical): ${err.message}\n`)
  }

  // Generate self-signed TLS certificate for WSS
  console.log('Generating self-signed TLS certificate...')
  const { key, cert } = createSelfSignedCert()
  console.log('Certificate generated.\n')

  // --- Create Listener Node with WSS ---
  console.log('Creating listener node (WSS)...')
  const listener = await createLibp2p({
    start: false,
    addresses: {
      listen: ['/ip4/127.0.0.1/tcp/0/tls/ws']
    },
    transports: [
      webSockets({
        https: {
          key,
          cert
        }
      })
    ],
    connectionEncrypters: [noise()],
    streamMuxers: [yamux()]
  })

  await listener.start()
  const listenerAddrs = listener.getMultiaddrs()
  console.log('Listener started on:', listenerAddrs.map(a => a.toString()))

  // --- Create Dialer Node ---
  console.log('\nCreating dialer node...')
  const dialer = await createLibp2p({
    start: false,
    transports: [
      webSockets()
    ],
    connectionEncrypters: [noise()],
    streamMuxers: [yamux()]
  })

  await dialer.start()
  console.log('Dialer started.')

  // --- Attempt to connect ---
  const targetAddr = listenerAddrs[0]
  console.log(`\nAttempting to connect dialer -> listener at ${targetAddr}...`)

  try {
    const connection = await dialer.dial(targetAddr, {
      signal: AbortSignal.timeout(10_000)
    })
    console.log(`\n✅ SUCCESS: Connected to ${connection.remotePeer.toString()}`)
    console.log('Connection ID:', connection.id)
  } catch (err) {
    console.error(`\n❌ FAILURE: Could not connect to listener via WSS.`)
    console.error('Error:', err.message)
    if (err.cause) {
      console.error('Cause:', err.cause.message || err.cause)
    }
    console.error('\nThis is the bug! With undici v8.x loaded, the WebSocket Secure (WSS) connection fails.')
    console.error('Try downgrading undici to v7.x to verify it works:')
    console.error('  npm install undici@7')
    console.error('  node index-wss.js')
  }

  // --- Cleanup ---
  console.log('\nStopping nodes...')
  await dialer.stop()
  await listener.stop()
  console.log('Done.')
}

main().catch(err => {
  console.error('Unhandled error:', err)
  process.exit(1)
})
