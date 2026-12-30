// Audio transport can distinguish a Wait step from a manual seek.
let moving = false
export const isPracticeStepMove = () => moving

export function duringPracticeStepMove(move: () => void): void {
  moving = true
  try { move() }
  finally { moving = false }
}
