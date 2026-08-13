// Mock API server for the offline PoC.
// Real HTTP endpoints so the app gets genuine network failures (dead socket,
// real 500s, real timeouts) instead of faked rejections.
//
// Failure simulation:
//   - Stop this server (or DevTools Offline) -> fetch fails with TypeError
//   - POST /api/chaos { "failNext": 2, "status": 500 } -> next 2 requests fail
//   - Any request with ?delay=5000 -> response held for 5s (timeout testing)

import express from 'express'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const app = express()
const PORT = 4000

// Static documents (PDFs etc.) — cacheable content, unlike /api
app.use('/docs', express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), 'docs')))

app.use(express.json({ limit: '1mb' }))

// ---- chaos controls -------------------------------------------------------

let chaos = { failNext: 0, status: 500 }

app.post('/api/chaos', (req, res) => {
  chaos.failNext = Number(req.body.failNext ?? 0)
  chaos.status = Number(req.body.status ?? 500)
  console.log(`[chaos] next ${chaos.failNext} request(s) will return ${chaos.status}`)
  res.json(chaos)
})

// delay + chaos middleware for all /api routes except /api/chaos itself
app.use('/api', (req, res, next) => {
  if (req.path === '/chaos') return next()

  const delay = Number(req.query.delay ?? 0)
  const proceed = () => {
    if (chaos.failNext > 0) {
      chaos.failNext--
      console.log(`[chaos] failing ${req.method} ${req.path} with ${chaos.status} (${chaos.failNext} left)`)
      return res.status(chaos.status).json({ error: 'simulated failure' })
    }
    next()
  }
  delay > 0 ? setTimeout(proceed, delay) : proceed()
})

// ---- endpoints ------------------------------------------------------------

const store = { submissions: [], annotations: [], uploads: [] }

app.post('/api/submissions', (req, res) => {
  const record = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), data: req.body }
  store.submissions.push(record)
  console.log(`[submissions] received ${record.data.holeId ?? record.id}`)
  res.status(201).json(record)
})

app.post('/api/annotations', (req, res) => {
  const record = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), geojson: req.body }
  store.annotations.push(record)
  console.log(`[annotations] received ${record.id}`)
  res.status(201).json(record)
})

// Raw binary upload: client sends blob body + X-File-Name header.
// Responds with size + sha256 so the client can verify integrity (scenario 5).
app.post('/api/uploads', express.raw({ type: '*/*', limit: '100mb' }), (req, res) => {
  const buf = req.body
  const record = {
    id: crypto.randomUUID(),
    receivedAt: new Date().toISOString(),
    fileName: decodeURIComponent(req.get('X-File-Name') ?? 'unnamed'),
    size: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
  }
  store.uploads.push(record)
  console.log(`[uploads] ${record.fileName} — ${record.size} bytes, sha256 ${record.sha256.slice(0, 12)}…`)
  res.status(201).json(record)
})

// Inspect everything the server has received (handy for verifying sync)
app.get('/api/received', (_req, res) => res.json(store))

app.listen(PORT, () => console.log(`Mock API listening on http://localhost:${PORT}`))
