'use strict'
;(() => {
  const canvas = document.querySelector('canvas')
  const ctx = canvas.getContext('2d', { alpha: false })
  const motion = { checked: true }
  const density = { valueAsNumber: 82 }
  motion.checked = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let seed = 2026
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const { sin, cos, PI, min, max } = Math
  const tau = 2 * PI
  const particles = Array.from({ length: 19800 }, (_, i) => {
    const strand = i % 42
    const mist = rand() < 0.31
    return {
      angle: rand() * tau,
      phase: (tau * strand) / 42,
      band: strand / 41 - 0.5,
      noise: (rand() - 0.5) * (mist ? 0.55 * rand() ** 2 + 0.04 : 0.016),
      speed: 0.054 + rand() * 0.039,
      size: 0.52 + rand() ** 3 * 1.18 + (rand() < 0.011 ? 1 : 0),
      glow: (0.18 + rand() * 0.74) * (mist ? 0.65 : 1),
      drift: rand() * tau,
      distance: rand() * 2.4 + 0.35,
      delay: rand() * 0.49,
    }
  })
  const dust = Array.from({ length: 440 }, () => [rand(), rand(), rand(), rand() * tau])
  let W,
    H,
    R,
    D,
    Y,
    raf = 0,
    prev = 0,
    power = 0,
    origin = performance.now(),
    thinking = 0,
    phase = 0,
    assembling = false
  function request() {
    if (!raf) raf = requestAnimationFrame(draw)
  }
  function resize() {
    D = min(2, devicePixelRatio)
    W = canvas.width = Math.floor(canvas.clientWidth * D)
    H = canvas.height = Math.floor(canvas.clientHeight * D)
    R = min(W * 0.307, H * 0.192)
    Y = H * (W < H ? 0.349 : 0.362)
    request()
  }
  function draw(now) {
    raf = 0
    if (now - prev < 30) {
      request()
      return
    }
    const dt = min(0.1, (now - prev) * 0.001)
    prev = now
    thinking +=
      ((document.body.dataset.phase === 'thinking' ? 1 : 0) - thinking) * (1 - Math.exp(-dt * 4))
    phase += dt * (1 + thinking * 0.92)
    const t = motion.checked ? phase : 0
    const elapsed = (now - origin) * 0.001
    assembling = assembling && elapsed < 2.4
    const volume = motion.checked ? window.fridayLevel?.() || 0 : 0
    power += (volume - power) * (1 - Math.exp(-dt * (volume > power ? 14 : 7)))
    if (!motion.checked) power = 0
    ctx.fillStyle = '#050505'
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = '#fff'
    for (const [x, y, r, k] of dust) {
      ctx.globalAlpha = (0.06 + 0.3 * r * r) * (0.75 + 0.24 * sin(0.8 * t + k))
      ctx.fillRect(x * W + 6 * D * sin(t * 0.22 + k), y * H, (0.42 + r * r) * D, (0.42 + r * r) * D)
    }
    const scale = min(1.3 * D, max(0.8 * D, R / 158))
    const radius = R * (1 + 0.019 * sin(1.55 * t) + 0.078 * power - thinking * 0.045)
    const count = (particles.length * density.valueAsNumber) / 100
    for (let i = 0; i < count; i++) {
      const p = particles[i]
      const a = p.angle + p.speed * t
      const wave = sin(3 * a - 0.81 * t + p.band * 3.9)
      const roll = cos(2 * a + 0.61 * t + p.phase)
      const fold =
        0.072 * wave + 0.054 * roll + 0.057 * p.band + 0.018 * sin(5 * a + 0.31 * t + p.phase)
      const pulse =
        power * (0.058 * sin(5 * a - 3 * t + p.band) + 0.029 * cos(8 * a + 2 * t + p.phase))
      const r = radius * (1 + fold + p.noise + pulse)
      const u = assembling ? min(1, max(0, (elapsed - p.delay) / 1.9)) : 1
      const spread = (1 - u) ** 3 * (1 + 3 * u)
      const theta = a + spread * 1.42
      const x = W * 0.5 + r * cos(theta) + R * spread * p.distance * cos(p.drift)
      const y = Y + r * sin(theta) + R * spread * p.distance * sin(p.drift)
      const size = scale * p.size
      ctx.globalAlpha = min(
        1,
        p.glow *
          (0.78 +
            0.23 * roll +
            0.16 * wave +
            0.22 * power +
            thinking * (0.17 + 0.09 * sin(2 * t))) *
          (1 - 0.6 * spread),
      )
      ctx.fillRect(x, y, size, size)
    }
    ctx.globalAlpha = 1
    if (motion.checked || assembling) request()
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
})()
