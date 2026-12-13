// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildZip, crc32, safeName } from '../src/lib/zip.ts'

describe('ZIP export', () => {
  it('computes the standard CRC-32', () => {
    expect((crc32(new TextEncoder().encode('123456789')) ^ 0xffffffff) >>> 0).toBe(0xcbf43926)
  })

  it('writes a ZIP that the system unzip tool accepts, with exact contents and UTF-8 names', async () => {
    const photo = new Uint8Array(70_000).map((_, i) => (i * 31) % 256)
    const zip = await buildZip([
      { name: '01 Game action/01 IMG_0001.jpg', data: new Blob([photo]) },
      { name: '01 Game action/caption.txt', data: 'A win for Westbrook Hawks 🙌\n\n#GoHawks' },
      { name: 'Célébrations/caption.txt', data: 'Ça va' },
      { name: 'captions.txt', data: '' },
    ])
    const dir = mkdtempSync(join(tmpdir(), 'gds-zip-'))
    const file = join(dir, 'export.zip')
    writeFileSync(file, new Uint8Array(await zip.arrayBuffer()))

    const test = execFileSync('unzip', ['-t', file], { encoding: 'utf8' })
    expect(test).toMatch(/No errors detected/)
    // macOS's command-line unzip ignores the UTF-8 name flag; Python's zipfile (like Finder and Windows) follows it.
    execFileSync('python3', ['-I', '-c', 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', file, join(dir, 'out')])
    expect(new Uint8Array(readFileSync(join(dir, 'out', '01 Game action', '01 IMG_0001.jpg')))).toEqual(photo)
    expect(readFileSync(join(dir, 'out', '01 Game action', 'caption.txt'), 'utf8')).toBe('A win for Westbrook Hawks 🙌\n\n#GoHawks')
    expect(readFileSync(join(dir, 'out', 'Célébrations', 'caption.txt'), 'utf8')).toBe('Ça va')
    expect(readFileSync(join(dir, 'out', 'captions.txt'), 'utf8')).toBe('')
  })

  it('makes names safe for every operating system', () => {
    expect(safeName('Hawks vs. Pioneers: 11/14')).toBe('Hawks vs. Pioneers- 11-14')
    expect(safeName('../../etc/passwd')).toBe('etc-passwd')
    expect(safeName('   ')).toBe('file')
    expect(safeName('a'.repeat(200))).toHaveLength(80)
  })
})
