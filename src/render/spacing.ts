// Keeps units of one side from being drawn on top of each other.
// Display only: the engine lets units share a spot, and battle results must not depend on art width.

export interface Slot {
  uid: number
  /** progress towards the enemy, world units (bigger = closer to the front) */
  at: number
  /** drawn width, world units */
  width: number
  front: boolean
}

/** A unit takes the place of the one ahead only when it is clearly past it, so near-ties do not flicker. */
const PASS = 4
const MIN_AT = 12

/** Front-row fighters may stand closer: they have to look in reach of the target. */
const gap = (a: Slot, b: Slot) => ((a.width + b.width) / 2) * (a.front && b.front ? 0.6 : 0.85)

/** Place to draw each unit. `order` (front to back) is updated in place and must be kept between calls. */
export function spread(slots: Slot[], order: number[]): Map<number, number> {
  const byId = new Map(slots.map((s) => [s.uid, s]))
  const fresh = slots.filter((s) => !order.includes(s.uid)).sort((a, b) => b.at - a.at)
  const line = [...order.flatMap((id) => byId.get(id) ?? []), ...fresh]
  for (let i = 1; i < line.length; i++)
    for (let k = i; k > 0 && line[k]!.at > line[k - 1]!.at + PASS; k--) [line[k - 1], line[k]] = [line[k]!, line[k - 1]!]
  order.splice(0, order.length, ...line.map((s) => s.uid))

  const out = new Map<number, number>()
  let ahead: Slot | undefined
  for (const s of line) {
    const at = ahead ? Math.min(s.at, out.get(ahead.uid)! - gap(ahead, s)) : s.at
    out.set(s.uid, Math.max(MIN_AT, at))
    ahead = s
  }
  return out
}
