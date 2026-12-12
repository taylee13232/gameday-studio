import { describe, expect, it } from 'vitest'
import { kvDelete, kvGet, kvSet } from './db.ts'

describe('on-device key-value storage', () => {
  it('saves, reads back and deletes a value', async () => {
    await kvSet('test:a', { hello: 'world', n: 3 })
    expect(await kvGet('test:a')).toEqual({ hello: 'world', n: 3 })
    await kvDelete('test:a')
    expect(await kvGet('test:a')).toBeUndefined()
  })

  it('returns undefined for a key that was never saved', async () => {
    expect(await kvGet('test:missing')).toBeUndefined()
  })

  it('overwrites an existing value', async () => {
    await kvSet('test:b', 1)
    await kvSet('test:b', 2)
    expect(await kvGet('test:b')).toBe(2)
  })
})
