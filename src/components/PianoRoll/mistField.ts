// The strike line owns the colour gradient. This field only animates opacity.
export const MIST_WIDTH = 512
export const MIST_HEIGHT = 48
export const MIST_PERIOD = 15000
export const MIST_FRAMES = 450

// A repeatable sequence of staggered emissions. Each plume has its own rise
// speed, curl direction and lifetime. Wrap ages, not the entire picture.
function makePlumes() {
  let seed = 8267
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  return Array.from({ length: 320 }, (_, i) => ({
    x: (i % 40 + random()) * MIST_WIDTH / 40,
    birth: (Math.floor(i / 40) + random()) * MIST_FRAMES / 8,
    life: 78 + 54 * random(),
    height: 28 + 17 * random(),
    width: 5 + 7 * random(),
    bend: (random() < 0.5 ? -1 : 1) * (4 + 10 * random()),
    angle: 2 * Math.PI * random(),
  }))
}
const plumes = makePlumes()
const density = new Float32Array(MIST_WIDTH * MIST_HEIGHT)
const gaussian = Float32Array.from({ length: 2048 }, (_, i) => Math.exp(-((i / 640) ** 2)))
const fade = (distance: number) => gaussian[Math.min(2047, Math.floor(Math.abs(distance) * 640))]

export function paintMist(data: Uint8ClampedArray, frame: number) {
  density.fill(0)
  for (const p of plumes) {
    const age = ((frame % MIST_FRAMES + MIST_FRAMES - p.birth) % MIST_FRAMES) / p.life
    if (age >= 1) continue
    const head = age * p.height
    const tail = 5 + age * 12
    const opacity = Math.min(1, age * 7) * (1 - age * age) ** 2
    // The upper edge rolls over while the thinning tail follows from below.
    for (let h = Math.max(0, Math.floor(head - 2 * tail)); h < Math.min(MIST_HEIGHT, head + 11); h++) {
      const dy = h - head
      const roll = p.angle + h * 0.19 + age * 3
      const center = p.x + p.bend * (0.6 * Math.sin(roll) + 0.85 * age + 0.48 * fade((dy + 2) / 4))
      const radius = p.width * (0.58 + age * 0.8 + 0.26 * Math.cos(roll))
      const strength = opacity * fade(dy / (dy < 0 ? tail : 4.5))
      const filament = center + radius * 0.7 * Math.sin(roll + dy * 0.17)
      const row = (MIST_HEIGHT - 1 - h) * MIST_WIDTH
      const end = Math.ceil(center + 2.5 * radius)
      for (let x = Math.floor(center - 2.5 * radius); x <= end; x++) {
        const cloud = fade((x - center) / radius)
        const curl = fade((x - filament) / (0.32 * radius))
        density[row + (x & (MIST_WIDTH - 1))] += strength * (0.17 * cloud + 0.13 * curl)
      }
    }
  }
  // Compress overlapping plumes, preserving the note contrast in dense areas.
  for (let i = 0; i < density.length; i++) {
    const v = density[i]
    data[i * 4 + 3] = 255 * v / (1 + 1.8 * v)
  }
}
