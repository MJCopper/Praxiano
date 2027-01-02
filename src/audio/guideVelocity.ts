// A channel may carry both the guide and live playing. Scale only guide
// attacks, preserving note-offs and keeping quiet attacks above MIDI zero.
export function guideVelocity(velocity: number, guide?: boolean) {
  return guide && velocity > 0 ? Math.max(1, Math.round(velocity * 0.1)) : velocity
}
