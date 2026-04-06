import selfsigned from 'selfsigned'

/**
 * Generate a self-signed TLS certificate for local WSS testing.
 * Returns { key, cert } as PEM strings.
 */
export function createSelfSignedCert () {
  const attrs = [{ name: 'commonName', value: 'localhost' }]
  const pems = selfsigned.generate(attrs, {
    days: 1,
    keySize: 2048,
    algorithm: 'sha256'
  })
  return { key: pems.private, cert: pems.cert }
}
