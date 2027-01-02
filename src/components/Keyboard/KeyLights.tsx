import { DEFAULT_HAND_LH, DEFAULT_HAND_RH } from '../../utils/handPalette'
// SPDX-License-Identifier: GPL-3.0-or-later
import { useLayoutEffect, useRef } from 'react'
import { useSurface } from '../PianoRoll/sharedSurface'
import { keyLightSpan, type LightBounds } from '../../utils/keyLayout'
import { blackKeyHeight } from './keyboardGeometry'
import { Color } from 'pixi.js'
import { useStore } from '../../store'
import { amberHex } from '../../utils/hitEffectQueue'

export type KeyLight = LightBounds & { x: number; width: number; black: boolean; color: string }

const tint = new Color()
const resolvedLights = new Map<string, number>()
export function lightRGB(color: string) {
  const css = color === 'var(--hand-lh)' ? DEFAULT_HAND_LH :
    color === 'var(--hand-rh)' ? DEFAULT_HAND_RH :
    color === 'var(--text-amber)' ? amberHex() : color
  const cached = resolvedLights.get(css)
  if (cached !== undefined) return cached
  let rgb: number
  try { rgb = tint.setValue(css.replace(/^hsl\(([\d.]+) ([\d.]+%) ([\d.]+%)\)$/, 'hsl($1,$2,$3)')).toNumber() }
  catch { rgb = 0x318aff }
  if (resolvedLights.size >= 256) resolvedLights.clear()
  resolvedLights.set(css, rgb)
  return rgb
}

// A shallow, transparent surface over the keys, updated only on changes.
// Keep the keyboard independent of the song canvas (it can float or be
// displayed with a score). The DOM retains focus, labels and touch targets.
const vertex = `#version 300 es
in vec4 aKey;
in vec2 aBounds;
flat out vec2 vBounds;
out vec2 vLocal;
flat out vec3 vColor;
void main() {
  vec2 uv=vec2(gl_VertexID&1,gl_VertexID>>1);
  vLocal=vec2(uv.x*2.-1.,uv.y);
  vBounds=aBounds;
  float x=aKey.x+vLocal.x*aKey.y*${keyLightSpan / 2};
  vColor=mod(floor(aKey.w/vec3(65536.,256.,1.)),256.)/255.;
  gl_Position=vec4(2.*x-1.,1.-2.*uv.y*aKey.z,0.,1.);
}`
const fragment = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in vec3 vColor;
flat in vec2 vBounds;
out vec4 pixel;
void main() {
  if(vLocal.y<${blackKeyHeight} && (vLocal.x<vBounds.x || vLocal.x>vBounds.y)) discard;
  float border=abs(abs(vLocal.x)-.32);
  float light=.32*exp(-border*9.)+.15*exp(-5.*vLocal.x*vLocal.x);
  float fade=1.-smoothstep(.05,1.,vLocal.y);
  vec3 highlight=mix(vColor,vec3(1.),.48*exp(-10.*vLocal.y));
  pixel=vec4(highlight,1.)*light*fade;
}`

function create(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false })
  if (!gl) return
  const program = gl.createProgram()
  if (!program) return
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)
    if (!shader) { gl.deleteProgram(program); return }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); return }
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  const data = new Float32Array(128 * 6)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW)
  const attr = gl.getAttribLocation(program, 'aKey')
  gl.enableVertexAttribArray(attr)
  gl.vertexAttribPointer(attr, 4, gl.FLOAT, false, 24, 0)
  const bounds = gl.getAttribLocation(program, 'aBounds')
  gl.enableVertexAttribArray(bounds)
  gl.vertexAttribPointer(bounds, 2, gl.FLOAT, false, 24, 16)
  gl.vertexAttribDivisor(bounds, 1)
  gl.vertexAttribDivisor(attr, 1)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  let last = 0
  return {
    draw(keys: KeyLight[]) {
      let i = 0, changed = keys.length !== last
      for (const key of keys) {
        const rgb = lightRGB(key.color)
        const h = key.black ? blackKeyHeight : 1
        changed ||= data[i] !== Math.fround(key.x) || data[i+1] !== Math.fround(key.width) ||
          data[i+2] !== Math.fround(h) || data[i+3] !== rgb ||
          data[i+4] !== Math.fround(key.left) || data[i+5] !== Math.fround(key.right)
        data[i++] = key.x
        data[i++] = key.width
        data[i++] = h
        data[i++] = rgb
        data[i++] = key.left
        data[i++] = key.right
      }
      if (!changed) return
      last = keys.length
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (!last) return
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, i)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, last)
    },
    destroy() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}

export function KeyLights({ lights }: { lights: KeyLight[] }) {
  const surface = useSurface(s => s.current)
  const docked = useStore(s => s.keyboardMode === 'docked' && !s.noteEditorActive)
  const marker = useRef<HTMLSpanElement>(null)
  const shared = docked ? surface : null
  useLayoutEffect(() => {
    if (shared) shared.keys(marker.current, lights)
  }, [shared, lights])
  useLayoutEffect(() => () => shared?.keys(null, []), [shared])
  if (docked && surface === undefined) return null
  if (shared) return <span ref={marker} data-key-lighting="webgl2" data-shared-keys=""
    aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
  return <IndependentLights lights={lights} />
}

function IndependentLights({ lights }: { lights: KeyLight[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const layer = useRef<ReturnType<typeof create>>(undefined)
  const latest = useRef(lights)
  useLayoutEffect(() => {
    const canvas = ref.current!
    const init = () => {
      layer.current = create(canvas)
      if (layer.current) {
        canvas.dataset.keyLighting = 'webgl2'
        layer.current.draw(latest.current)
      }
    }
    const lost = (e: Event) => {
      e.preventDefault()
      delete canvas.dataset.keyLighting
      layer.current = undefined
    }
    init()
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', init)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', init)
      layer.current?.destroy()
      layer.current = undefined
    }
  }, [])
  useLayoutEffect(() => {
    if (!lights.length && !latest.current.length) return
    latest.current = lights
    layer.current?.draw(lights)
  }, [lights])
  return <canvas ref={ref} width={1024} height={64} aria-hidden="true"
    style={{position:'absolute', inset:0, width:'100%', height:'100%', zIndex:3, pointerEvents:'none'}} />
}
