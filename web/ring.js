'use strict'
;(() => {
  const canvas = document.querySelector('canvas')
  const ctx = canvas.getContext('2d', { alpha: false })
  const motion = document.querySelector('#motion')
  const density = document.querySelector('#density')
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
    assembling = motion.checked
  function request() {
    if (!raf) raf = requestAnimationFrame(draw)
  }
  function resize() {
    D = min(2, devicePixelRatio)
    W = canvas.width = Math.floor(canvas.clientWidth * D)
    H = canvas.height = Math.floor(canvas.clientHeight * D)
    R = min(W * 0.308, H * (H / D <= 600 ? 0.165 : 0.199))
    Y = H * (H / D <= 600 ? 0.34 : W / D < 550 ? 0.393 : 0.385)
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
    const t = motion.checked ? now * 0.001 : 0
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
    const radius = R * (1 + 0.019 * sin(1.55 * t) + 0.048 * power)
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
        p.glow * (0.78 + 0.23 * roll + 0.16 * wave + 0.22 * power) * (1 - 0.6 * spread),
      )
      ctx.fillRect(x, y, size, size)
    }
    ctx.globalAlpha = 1
    if (motion.checked || assembling) request()
  }
  document.querySelector('#again').onclick = () => {
    origin = performance.now()
    assembling = true
    request()
  }
  motion.onchange = () => {
    assembling = false
    request()
  }
  density.oninput = request
  window.addEventListener('resize', resize)
  resize()
})()
