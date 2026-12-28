import { describe, expect, it } from 'vitest'
import { spread, type Slot } from '../src/render/spacing'

const slot = (uid: number, at: number, front = false): Slot => ({ uid, at, width: 20, front })

describe('spread', () => {
  it('leaves units alone when they have room', () => {
    expect([...spread([slot(1, 160, true), slot(2, 100)], [])]).toEqual([[1, 160], [2, 100]])
  })

  it('separates units on the same spot, backwards only', () => {
    const at = spread([slot(1, 100), slot(2, 100), slot(3, 100)], [])
    expect([1, 2, 3].map((id) => at.get(id))).toEqual([100, 83, 66])
  })

  it('lets front-row units stand closer than back-row units', () => {
    expect(spread([slot(1, 160, true), slot(2, 160, true)], []).get(2)).toBe(148)
  })

  it('keeps the order on near-ties and swaps after a clear pass', () => {
    const order: number[] = []
    spread([slot(1, 100), slot(2, 90)], order)
    spread([slot(1, 100), slot(2, 103)], order)
    expect(order).toEqual([1, 2])
    spread([slot(1, 100), slot(2, 110)], order)
    expect(order).toEqual([2, 1])
  })

  it('forgets units that are gone', () => {
    const order = [1, 2]
    expect(spread([slot(2, 100)], order).get(2)).toBe(100)
    expect(order).toEqual([2])
  })
})
