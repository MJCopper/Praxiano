export const palettes = [
  ['#101625', '#56bfda', '#efa43e'],
  ['#180e29', '#c092ff', '#ff679b'],
  ['#363461', '#ffcc46', '#4ae4c9'],
  ['#081e1b', '#56dfba', '#f1d985'],
]

// Draw in scene time so offline frames and live previews follow the same beat.
export function drawCat(ctx: CanvasRenderingContext2D, time: number, playing: boolean, color: string) {
  const scale = ctx.canvas.height / 550
  ctx.save()
  ctx.translate(
    ctx.canvas.width - (58 + (!playing ? 35 * (1 - Math.cos(time)) : 0)) * scale,
    scale * (62 - (playing ? 6 : 2) * Math.abs(Math.sin(time * 6))),
  )
  ctx.scale(scale, scale)
  ctx.strokeStyle = color
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(10, 15)
  ctx.bezierCurveTo(42, 25, 35, -10, 26 + Math.sin(time * 4) * 6, -15)
  ctx.stroke()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(0, 6, 19, 17, 0, 0, Math.PI * 2)
  ctx.moveTo(-16, -6)
  ctx.lineTo(-18, -29)
  ctx.lineTo(-6, -21)
  ctx.lineTo(6, -21)
  ctx.lineTo(18, -29)
  ctx.lineTo(16, -6)
  ctx.ellipse(0, -10, 17, 13, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#101625'
  for (const x of [-7, 7]) {
    ctx.beginPath()
    ctx.ellipse(x, -10, 2, (!playing && time % 8 > 5) || time % 4 < 0.2 ? 0.5 : 3, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}
