// Schedule complete per-sentence PCM buffers against the Web Audio clock so playback never stutters mid-sentence.
function player(ctx, meter, signal, onCaption) {
  const nodes = new Set()
  let until = 0
  signal.addEventListener(
    'abort',
    () => {
      for (const node of nodes) {
        try {
          node.stop()
        } catch {}
      }
      nodes.clear()
    },
    { once: true },
  )
  return {
    async enqueue(response, text) {
      const rate = Number(response.headers.get('X-Rate'))
      if (rate !== 48000) throw Error('rate')
      const parts = []
      let totalBytes = 0
      for await (const bytes of response.body) {
        signal.throwIfAborted()
        if (!bytes.length) continue
        parts.push(bytes)
        totalBytes += bytes.length
      }
      if (!totalBytes || totalBytes % 2) throw Error('truncated')
      const merged = new Uint8Array(totalBytes)
      let pos = 0
      for (const p of parts) {
        merged.set(p, pos)
        pos += p.length
      }
      const count = totalBytes / 2
      const pcm = new DataView(merged.buffer)
      // Trim only leading silence (up to 320 ms), keeping 35 ms for soft consonants.
      let start = 0
      const maxSkip = Math.min(count, Math.floor(rate * 0.32))
      while (start < maxSkip && Math.abs(pcm.getInt16(start * 2, true)) < 64) start++
      start = Math.max(0, start - Math.ceil(rate * 0.035))
      // Trim trailing silence to tighten sentence-to-sentence pacing.
      let end = count
      const minEnd = Math.min(count, start + Math.floor(rate * 0.12))
      while (end > minEnd && Math.abs(pcm.getInt16((end - 1) * 2, true)) < 64) end--
      end = Math.min(count, end + Math.ceil(rate * 0.045))
      const length = end - start
      if (length <= 0) throw Error('empty')

      const buffer = ctx.createBuffer(1, length, rate)
      const floats = buffer.getChannelData(0)
      for (let i = 0; i < length; i++) floats[i] = pcm.getInt16((start + i) * 2, true) / 32768

      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(meter)
      nodes.add(node)
      node.onended = () => {
        nodes.delete(node)
        node.disconnect()
      }

      const startAt = Math.max(ctx.currentTime + 0.04, until ? until + 0.06 : ctx.currentTime + 0.06)
      function cue() {
        if (signal.aborted) return
        if (ctx.currentTime + 0.03 >= startAt) onCaption(text)
        else requestAnimationFrame(cue)
      }
      cue()
      node.start(startAt)
      until = startAt + buffer.duration
    },
    async drain() {
      while (nodes.size) {
        signal.throwIfAborted()
        await new Promise((r) => setTimeout(r, 35))
      }
    },
  }
}
