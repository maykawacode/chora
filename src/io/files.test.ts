// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { pickFile, pseudoPath } from './files'

describe('browser file selection', () => {
  it('distinguishes files with identical names', () => {
    expect(pseudoPath('study.chora')).not.toBe(pseudoPath('study.chora'))
  })

  it('returns a file directly and resolves cancellation without reading data', async () => {
    const file = new File(['study'], 'study.chora')
    const click = vi.spyOn(HTMLInputElement.prototype, 'click')
    try {
      click.mockImplementationOnce(function (this: HTMLInputElement) {
        Object.defineProperty(this, 'files', { value: [file] })
        this.dispatchEvent(new Event('change'))
      })
      await expect(pickFile('.chora')).resolves.toBe(file)
      click.mockImplementationOnce(function (this: HTMLInputElement) {
        this.dispatchEvent(new Event('cancel'))
      })
      await expect(pickFile('.chora')).resolves.toBeNull()
    } finally {
      click.mockRestore()
    }
  })
})
