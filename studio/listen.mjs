import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

let worker
function boot() {
  const home = homedir()
  const proc = spawn(
    fileURLToPath(new URL('../data/studio-pcm/bin/python', import.meta.url)),
    ['-I', '-B', '-u', fileURLToPath(new URL('listen.py', import.meta.url))],
    {
      env: {
        HOME: home,
        PATH: '/usr/bin:/bin',
        LANG: 'en_US.UTF-8',
        HF_HUB_OFFLINE: '1',
        PYTHONNOUSERSITE: '1',
      },
    },
  )
  const lines = createInterface({ input: proc.stdout })
  const w = (worker = { proc, lines })
  proc.stderr.resume()
  const close = () => {
    if (worker === w) worker = null
    lines.close()
  }
  proc.once('error', close)
  proc.once('exit', close)
  proc.stdin.on('error', close)
  return w
}
export function stopListener() {
  worker?.proc.kill()
  worker = null
}
export function transcribe(pcm, signal) {
  signal.throwIfAborted()
  const w = worker ?? boot()
  if (w.busy) throw Error('busy')
  w.busy = true
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(fail, 25000)
    function clean() {
      clearTimeout(timeout)
      w.lines.off('line', result)
      w.lines.off('close', fail)
      signal.removeEventListener('abort', fail)
      w.busy = false
    }
    function fail() {
      clean()
      if (worker === w) stopListener()
      reject(Error('transcription unavailable'))
    }
    function result(line) {
      try {
        const { text } = JSON.parse(line)
        if (typeof text !== 'string') return fail()
        clean()
        resolve(text)
      } catch {
        fail()
      }
    }
    w.lines.once('line', result)
    w.lines.once('close', fail)
    signal.addEventListener('abort', fail, { once: true })
    w.proc.stdin.write(pcm.toString('base64') + '\n', (err) => {
      if (err) fail()
    })
  })
}
export async function recognize(req, res, signal) {
  if (req.headers['content-type'] !== 'application/octet-stream') {
    res.writeHead(415)
    return res.end()
  }
  const parts = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 32000 * 31) {
      res.writeHead(413)
      return res.end()
    }
    parts.push(chunk)
  }
  if (bytes < 6400 || bytes % 2) {
    res.writeHead(400)
    return res.end()
  }
  const text = await transcribe(Buffer.concat(parts), signal)
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({ text }))
}
