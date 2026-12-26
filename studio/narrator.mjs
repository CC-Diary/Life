import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

const home = homedir()
let worker
let queue = Promise.resolve()
const prefetched = new Map()

export function warm() {
  if (worker) return worker
  const proc = spawn(
    fileURLToPath(new URL('../data/studio-pcm/bin/python', import.meta.url)),
    ['-I', '-B', '-u', fileURLToPath(new URL('narrator.py', import.meta.url))],
    {
      env: {
        HOME: home,
        PATH: '/usr/bin:/bin',
        LANG: 'en_US.UTF-8',
        HF_HUB_OFFLINE: '1',
        PYTORCH_ENABLE_MPS_FALLBACK: '1',
        PYTHONNOUSERSITE: '1',
      },
    },
  )
  const lines = createInterface({ input: proc.stdout })
  const w = (worker = { proc, lines })
  const close = () => {
    if (worker === w) worker = null
    lines.close()
  }
  proc.once('error', close)
  proc.once('exit', close)
  proc.stderr.resume()
  proc.stdin.on('error', close)
  w.ready = new Promise((resolve) => {
    const timer = setTimeout(() => {
      proc.kill()
      resolve(false)
    }, 90000)
    lines.once('line', (s) => {
      clearTimeout(timer)
      w.rate = Number(s.split(' ')[1])
      resolve(s.startsWith('ready ') && Number.isInteger(w.rate) && w.rate > 0)
    })
    lines.once('close', () => {
      clearTimeout(timer)
      resolve(false)
    })
  })
  return w
}

export function stopWorker() {
  for (const job of prefetched.values()) job.cancelled = true
  prefetched.clear()
  worker?.proc.kill()
  worker = null
}

function runOnWorker(text, job) {
  const run = async () => {
    if (job.cancelled) throw Error('cancelled')
    const w = warm()
    if (!(await w.ready) || w !== worker) throw Error('unavailable')
    if (job.cancelled) throw Error('cancelled')
    job.rate = w.rate
    const startedAt = Date.now()
    let firstMs = null
    await new Promise((resolve, reject) => {
      const timer = setTimeout(fail, 55000)
      function clean() {
        clearTimeout(timer)
        w.lines.off('line', frame)
        w.lines.off('close', fail)
      }
      function fail() {
        clean()
        if (w === worker) stopWorker()
        reject(Error('voice'))
      }
      function frame(line) {
        if (job.cancelled) {
          // Keep draining this sentence quietly so the persistent worker stays in sync.
          if (line.startsWith('end ') || line === 'error') {
            clean()
            resolve()
          }
          return
        }
        if (line.startsWith('end ')) {
          clean()
          if (!job.chunks.length) return reject(Error('empty'))
          const totalMs = Date.now() - startedAt
          console.log(
            `[studio] voice ok chars=${text.length} firstMs=${firstMs ?? totalMs} totalMs=${totalMs} prefetched=${job.prefetched ? 1 : 0}`,
          )
          resolve()
          return
        }
        if (line === 'error') return fail()
        const buf = Buffer.from(line, 'base64')
        if (firstMs === null) firstMs = Date.now() - startedAt
        job.chunks.push(buf)
        job.onChunk?.(buf)
      }
      w.lines.on('line', frame)
      w.lines.once('close', fail)
      w.proc.stdin.write(JSON.stringify(text) + '\n', (err) => {
        if (err) fail()
      })
    })
  }
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  return next
}

export function prefetchVoice(id, text) {
  if (!id || !text || prefetched.has(id)) return
  if (prefetched.size >= 16) {
    const oldest = prefetched.keys().next().value
    const oldJob = prefetched.get(oldest)
    if (oldJob) oldJob.cancelled = true
    prefetched.delete(oldest)
  }
  const job = {
    id,
    rate: 48000,
    chunks: [],
    done: false,
    error: null,
    cancelled: false,
    prefetched: true,
    onChunk: null,
  }
  prefetched.set(id, job)
  job.promise = runOnWorker(text, job)
    .then(() => {
      job.done = true
    })
    .catch((err) => {
      job.error = err
      job.done = true
    })
}

export function cancelPrefetch(ids) {
  for (const id of ids) {
    const job = prefetched.get(id)
    if (job) {
      job.cancelled = true
      prefetched.delete(id)
    }
  }
}

export async function streamVoice(text, signal, res, id = null) {
  signal.throwIfAborted()
  let job = id ? prefetched.get(id) : null
  if (job) {
    prefetched.delete(id)
  } else {
    job = {
      id,
      rate: 48000,
      chunks: [],
      done: false,
      error: null,
      cancelled: false,
      prefetched: false,
      onChunk: null,
    }
    job.promise = runOnWorker(text, job)
      .then(() => {
        job.done = true
      })
      .catch((err) => {
        job.error = err
        job.done = true
      })
  }

  const writeChunk = (buf) => {
    if (signal.aborted) return
    if (!res.headersSent) {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'X-Rate': String(job.rate || 48000),
      })
    }
    res.write(buf)
  }

  const onAbort = () => {
    job.cancelled = true
    job.onChunk = null
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    let sent = 0
    while (sent < job.chunks.length) {
      writeChunk(job.chunks[sent++])
    }
    if (!job.done) {
      job.onChunk = (buf) => {
        sent++
        writeChunk(buf)
      }
      await job.promise
      job.onChunk = null
      while (sent < job.chunks.length) {
        writeChunk(job.chunks[sent++])
      }
    }
    signal.throwIfAborted()
    if (job.error) throw job.error
    if (!res.headersSent) throw Error('empty')
    res.end()
  } finally {
    signal.removeEventListener('abort', onAbort)
    job.onChunk = null
  }
}
