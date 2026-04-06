# undici v8.x breaks Node.js native WebSocket over WSS (HTTP/2)

Reproduction case for [libp2p/js-libp2p#3438](https://github.com/libp2p/js-libp2p/issues/3438) — merely importing undici v8.x in a Node.js application breaks the **native** `globalThis.WebSocket` when connecting to WSS servers that advertise HTTP/2 ALPN.

## Root Cause

**Merely `import 'undici'` (v8.x) corrupts the native Node.js WebSocket for WSS connections to HTTP/2-capable servers.**

Two conditions must be met for the bug to trigger:

1. **undici v8.x is imported** — it doesn't need to be used, just imported
2. **The WSS server advertises HTTP/2 via ALPN** — e.g. uses `http2.createSecureServer({ allowHTTP1: true })`

When both conditions are met, the native `globalThis.WebSocket` (used internally by `@libp2p/websockets`) fails to connect. Downgrading to undici v7.x resolves the issue.

Related upstream PR: [nodejs/undici#4966](https://github.com/nodejs/undici/pull/4966) — this fixed undici's **own** WebSocket class but not the side-effect on the **native** WebSocket.

## Prerequisites

- Node.js v22+ (tested with v24.12.0)

## Setup

```bash
npm install
```

## Reproduction Scripts

### Minimal (no libp2p dependency)

The cleanest reproduction — no libp2p involved, just a WSS server and WebSocket clients:

| Script | What it tests | Command |
|--------|--------------|---------|
| `test-import-only.js` | Native WebSocket + undici imported (not used) | `npm run test:import-only` |
| `test-h2.js` | Native vs undici WebSocket side-by-side | `npm run test:h2` |

```bash
# Proves just importing undici v8 breaks native WebSocket over WSS+H2
npm run test:import-only
# ❌ FAILED — WebSocket error

# Compare native and undici WebSocket side-by-side
npm run test:h2
```

### libp2p reproduction

These scripts demonstrate the same issue through libp2p's WebSocket transport:

| Script | Transport | Command |
|--------|-----------|---------|
| `index.js` | `ws://` (non-TLS) | `npm run repro:ws` |
| `index-wss.js` | `wss://` (TLS) | `npm run repro:wss` |

**Note:** The libp2p WSS listener uses `https.createServer()` (HTTP/1.1 only), so the bug may not manifest in the libp2p scripts unless the server is behind a reverse proxy or load balancer that advertises HTTP/2. The minimal scripts above (`test-h2.js`, `test-import-only.js`) use `http2.createSecureServer()` to reliably trigger the bug.

## Test Results Matrix

| # | Test | undici | Server | Result |
|---|------|--------|--------|--------|
| 1 | Native WS, no undici imported | — | HTTP/2 + WSS | **PASS** |
| 2 | Native WS, undici v8 imported | 8.0.2 | HTTP/2 + WSS | **FAIL** |
| 3 | Native WS, undici v7 imported | 7.24.7 | HTTP/2 + WSS | **PASS** |
| 4 | Undici v8 WebSocket | 8.0.0 | HTTP/2 + WSS | **FAIL** |
| 5 | Undici v8 WebSocket | 8.0.2 | HTTP/2 + WSS | **PASS** (PR #4966 fix) |
| 6 | Undici v7 WebSocket | 7.24.7 | HTTP/2 + WSS | **PASS** |

Key finding: **undici 8.0.2 fixed their own WebSocket (row 5), but broke the native Node.js WebSocket as a side-effect (row 2).** Row 1 vs row 2 proves the damage is caused by merely importing undici v8.

## Verify with undici v7

```bash
npm install undici@7
npm run test:import-only
# ✅ SUCCESS

npm run test:h2
# ✅ Both native and undici WebSocket pass
```

Switch back to undici v8 (broken):

```bash
npm install undici@8
```

## Debug Logs

```bash
# Windows (cmd)
set DEBUG=libp2p:*&& node index-wss.js

# Windows (PowerShell)
$env:DEBUG="libp2p:*"; node index-wss.js

# Linux / macOS
DEBUG="libp2p:*" node index-wss.js
```

## Environment

- **Node.js**: v24.12.0
- **libp2p**: 3.1.7
- **@libp2p/websockets**: 10.1.7
- **@chainsafe/libp2p-noise**: 17.0.0
- **@chainsafe/libp2p-yamux**: 8.0.1
- **undici (broken)**: 8.0.2
- **undici (working)**: 7.x
- **Platform**: Windows 11 64-bit / Debian Slim (node:24-slim)
