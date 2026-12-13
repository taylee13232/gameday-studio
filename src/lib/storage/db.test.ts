import { describe, expect, it } from 'vitest'
import { deleteAllLocalData, kvDelete, kvGet, kvGetMany, kvSet, kvWrite, storeBlobsAsBytesForTests } from './db.ts'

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

  it('deletes everything with "delete all data"', async () => {
    await kvSet('session:v1', { team: 'x' })
    await kvSet('photo:a:original', new Blob(['x']))
    await kvSet('ai:access:v1', 'some-code-123456')
    localStorage.setItem('k', 'v')
    await deleteAllLocalData()
    expect(await kvGet('session:v1')).toBeUndefined()
    expect(await kvGet('photo:a:original')).toBeUndefined()
    expect(await kvGet('ai:access:v1')).toBeUndefined()
    expect(localStorage.getItem('k')).toBeNull()
  })

  it('stores photos as bytes in browsers that can’t store Blobs (Safari Private Browsing), and reads them back as Blobs', async () => {
    storeBlobsAsBytesForTests(true)
    try {
      await kvWrite({ set: [['photo:x:original', new Blob(['jpeg-bytes'], { type: 'image/jpeg' })], ['photos:index', [{ id: 'x' }]]] })
      const back = await kvGet<Blob>('photo:x:original')
      expect(back).toBeInstanceOf(Blob)
      expect(back?.type).toBe('image/jpeg')
      expect(await back?.text()).toBe('jpeg-bytes')
      const [many] = await kvGetMany<Blob>(['photo:x:original'])
      expect(await many?.text()).toBe('jpeg-bytes')
      expect(await kvGet('photos:index')).toEqual([{ id: 'x' }])
    } finally {
      storeBlobsAsBytesForTests(false)
    }
  })
})
