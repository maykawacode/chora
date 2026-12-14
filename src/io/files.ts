// Each choice has its own identity, even when two files share a name.
let counter = 0

export function pseudoPath(name: string): string {
  return `browser:/${++counter}/${name}`
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.addEventListener('cancel', () => resolve(null))
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null))
    input.click()
  })
}
