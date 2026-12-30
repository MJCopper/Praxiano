import {
  BoxGeometry,
  CylinderGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three'
import { suggestFingering } from '../../practice/suggestFingering'
import type { ParsedNote } from '../../types'
import { isBlackKey } from '../../utils/midiParser'

type Key = { pitch: number; x: number; width: number }
type Target = { pitch: number; finger: number; start: number; end: number }
const axis = new Vector3(0, 1, 0)
const smooth = (n: number) => {
  const x = Math.max(0, Math.min(1, n))
  return x * x * (3 - 2 * x)
}

export function pianoModel(
  width: number,
  height: number,
  keys: Key[],
  notes: ParsedNote[],
  tilt: number,
  colors: string[],
  hands: boolean,
  venue = 0,
  cartoon = false,
) {
  // World units span the keyboard. Back of the white keys is z=0.
  const renderer = new WebGLRenderer({ alpha: true, antialias: true })
  renderer.setSize(width, height, false)
  const scene = new Scene()
  const camera = new OrthographicCamera(-0.5, 0.5, (0.78 * height) / width, (-0.22 * height) / width, 0.01, 10)
  const angle = 0.24 + tilt * 0.8
  const depth = (0.195 * height) / width / Math.cos(angle)
  const light = new DirectionalLight(0xfff6ed, 2.15)
  light.position.set(-0.4, 1, 0.3)
  scene.add(light, new HemisphereLight(0xffffff, 0x8090b0, 1.5))
  const box = new BoxGeometry(1, 1, 1)
  const ball = new SphereGeometry(1, 14, 10)
  const bone = new CylinderGeometry(0.85, 1, 1, 10)
  const paint = (color: string) => new MeshStandardMaterial({ color, roughness: 0.48 })
  const white = paint(cartoon ? '#fff3ab' : '#f3f1ee'),
    black = paint(cartoon ? '#492874' : '#181928'),
    orange = paint('#ff902c')
  const keyMeshes = keys.map((k) => {
    const dark = isBlackKey(k.pitch)
    const mesh = new Mesh(box, dark ? black : white)
    const len = depth * (dark ? 0.59 : 1)
    mesh.scale.set(k.width * 0.96, dark ? 0.014 : 0.018, len)
    mesh.position.set(k.x + k.width / 2 - 0.5, dark ? 0.008 : -0.009, len / 2)
    scene.add(mesh)
    return { mesh, dark, k, len }
  })
  // Transparent peripheral scenery leaves the falling notes legible.
  const scenery: Mesh[] = []
  if (venue) {
    const paints = colors.slice(1).map(
      (color) =>
        new MeshStandardMaterial({
          color,
          transparent: true,
          opacity: 0.38,
          emissive: color,
          emissiveIntensity: 0.25,
        }),
    )
    for (let i = 0; i < 48; i++) {
      const mesh = new Mesh(venue === 1 ? box : ball, paints[i % 2])
      if (venue === 1) {
        const d = i / 48
        mesh.scale.set(0.013, 0.024 + 0.045 * (i % 5), 0.018)
        mesh.position.set((i % 2 ? 1 : -1) * (0.49 - d * 0.12), -0.03, -d * 0.44)
      } else {
        mesh.scale.setScalar(0.001 + (i % 4) * 0.0007)
        mesh.position.set(((i * 0.618) % 1) - 0.5, 0, -0.55 * ((i * 0.372) % 1))
      }
      scene.add(mesh)
      scenery.push(mesh)
    }
  }
  const players = hands
    ? (['L', 'R'] as const).map((side, i) => {
        const part = notes.filter((n) => (n.hand ?? (n.midi < 60 ? 'L' : 'R')) === side)
        const guesses = suggestFingering(
          part.map((n) => ({ midi: n.midi, time: n.time, dur: n.duration, finger: n.finger })),
          side,
        )
        const targets: Target[] = part.map((n, j) => ({
          pitch: n.midi,
          finger: n.finger ?? guesses[j] ?? 3,
          start: n.time,
          end: n.time + n.duration,
        }))
        const material = paint(colors[i + 1])
        function piece(geometry: typeof ball | typeof bone) {
          const mesh = new Mesh(geometry, material)
          scene.add(mesh)
          return mesh
        }
        const palm = piece(ball)
        palm.scale.set(0.04, cartoon ? 0.022 : 0.013, 0.03)
        const fingers = Array.from({ length: 5 }, () => ({
          tip: piece(ball),
          joint: piece(ball),
          base: piece(bone),
          end: piece(bone),
        }))
        let cursor = 0,
          center = 0,
          shown = false
        const held = new Set<Target>()
        const direction = i ? 1 : -1
        const unit = keys.find((k) => !isBlackKey(k.pitch))!.width
        const x = (p: number) => keyMeshes[p - keys[0].pitch].mesh.position.x
        function segment(mesh: Mesh, a: Vector3, b: Vector3, r: number) {
          const v = b.clone().sub(a)
          mesh.scale.set(r, v.length(), r)
          mesh.quaternion.setFromUnitVectors(axis, v.normalize())
          mesh.position.lerpVectors(a, b, 0.5)
        }
        return (time: number, dt: number) => {
          while (cursor < targets.length && targets[cursor].start <= time + 0.18) held.add(targets[cursor++])
          const active = new Map<number, Target>()
          for (const n of held) {
            if (n.end + 0.18 < time) {
              held.delete(n)
              continue
            }
            const prior = active.get(n.finger)
            if (!prior || prior.end < time || n.start <= time) active.set(n.finger, n)
          }
          palm.visible = !!active.size
          for (const f of fingers) for (const mesh of Object.values(f)) mesh.visible = palm.visible
          if (!active.size) {
            shown = false
            return
          }
          let aim = 0
          for (const n of active.values()) aim += x(n.pitch) - (n.finger - 3) * direction * unit
          aim /= active.size
          center = shown ? center + (aim - center) * (1 - Math.exp(-dt * 24)) : aim
          shown = true
          palm.position.set(center, 0.036, depth * 1.04)
          fingers.forEach(({ tip, joint, base, end }, j) => {
            const target = active.get(j + 1)
            const offset = (j - 2) * unit * direction
            const root = new Vector3(center + offset * 0.74, 0.036, depth * (j === 0 ? 1.04 : 0.95))
            const rest = new Vector3(center + offset, 0.032, depth * [0.83, 0.64, 0.58, 0.64, 0.74][j])
            if (target) {
              const dark = isBlackKey(target.pitch)
              const press = smooth((time - target.start + 0.16) / 0.16) * smooth((target.end + 0.16 - time) / 0.16)
              rest.lerp(new Vector3(x(target.pitch), dark ? 0.016 : 0.002, depth * (dark ? 0.51 : 0.76)), press)
            }
            tip.position.copy(rest)
            tip.scale.setScalar(cartoon ? 0.008 : 0.0056)
            joint.position.lerpVectors(root, rest, 0.49)
            const reach = root.distanceTo(rest)
            joint.position.y += (j === 0 ? 0.004 : 0.011) * Math.max(0.2, 1.4 - reach / depth)
            if (j === 0) joint.position.x -= direction * 0.004
            joint.scale.setScalar(0.006)
            segment(base, root, joint.position, 0.0065)
            segment(end, joint.position, rest, 0.0057)
          })
        }
      })
    : []
  let last = 0
  return {
    draw(ctx: CanvasRenderingContext2D, time: number, pan: number, zoom: number, active: Set<number>) {
      if (renderer.getContext().isContextLost()) throw Error('WebGL context lost')
      camera.left = -0.5 / zoom
      camera.right = 0.5 / zoom
      camera.position.set(pan, Math.cos(angle), Math.sin(angle))
      camera.lookAt(pan, 0, 0)
      camera.updateProjectionMatrix()
      for (const { mesh, dark, k, len } of keyMeshes) {
        const down = active.has(k.pitch)
        mesh.material = down ? orange : dark ? black : white
        mesh.rotation.x = down ? 0.006 / len : 0
        mesh.position.y = (dark ? 0.008 : -0.009) - (down ? 0.003 : 0)
      }
      if (venue) {
        light.intensity = 2.15 + Math.min(1.2, active.size * 0.22)
        scenery.forEach((mesh, i) => {
          const pulse = 0.5 + 0.5 * Math.sin(time * 3 + i)
          if (venue === 1) mesh.scale.y = 0.012 + (0.018 + 0.012 * Math.min(5, active.size)) * pulse
          else mesh.scale.setScalar(0.001 + 0.002 * pulse + 0.0003 * active.size)
        })
      }
      for (const move of players) move(time, time - last)
      last = time
      renderer.render(scene, camera)
      ctx.drawImage(renderer.domElement, 0, 0)
    },
    dispose() {
      const materials = new Set<MeshStandardMaterial>([white, black, orange])
      scene.traverse((child) => {
        if (child instanceof Mesh) materials.add(child.material)
      })
      materials.forEach((m) => m.dispose())
      for (const g of [box, ball, bone]) g.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
