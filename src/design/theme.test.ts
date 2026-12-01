import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { themeVariables, uiTheme } from './theme'

const srcRoot = resolve(process.cwd(), 'src')
const rawColor = /#[0-9a-f]{3,8}\b|rgba?\(/i
const spacingValue = /(?:padding|margin|gap)[a-z-]*\s*:\s*([^;}]*)/g
const pixelValue = /(?<![\w.-])(\d+(?:\.\d+)?)px/g

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? filesUnder(path) : [path]
  })
}

describe('interface theme', () => {
  it('exposes semantic CSS variables for every token', () => {
    const variables = themeVariables()
    const tokenCount = Object.values(uiTheme).reduce(
      (count, group) => count + Object.keys(group).length,
      0
    )

    expect(Object.keys(variables)).toHaveLength(tokenCount)
    expect(variables['--color-surface-base']).toBe(uiTheme.color.surfaceBase)
    expect(variables['--font-family-ui']).toBe(uiTheme.fontFamily.ui)
    expect(variables['--motion-duration-enter']).toBe(uiTheme.motion.durationEnter)
  })

  it('uses only colour variables the theme defines', () => {
    const defined = new Set(Object.keys(themeVariables()))
    const sources = filesUnder(srcRoot).filter(path => /\.(css|tsx?)$/.test(path))
    const unknown = sources.flatMap(path =>
      [...readFileSync(path, 'utf8').matchAll(/var\((--color-[\w-]+)/g)]
        .filter(([, name]) => !defined.has(name))
        .map(([, name]) => `${relative(srcRoot, path)}: ${name}`)
    )
    expect(unknown).toEqual([])
  })

  it('keeps raw presentation colors out of styles and map painters', () => {
    const cssFiles = filesUnder(srcRoot).filter(path => path.endsWith('.css'))
    const canvasFiles = [
      'maps/MapPanel.tsx',
      'maps/color.ts',
      'maps/cartesian/drawCartesian.ts',
      'maps/semantic/drawSemantic.ts',
      'maps/shape.ts'
    ].map(path => join(srcRoot, path))

    const violations = [...cssFiles, ...canvasFiles].flatMap(path =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          rawColor.test(line)
            ? [`${relative(srcRoot, path)}:${index + 1}`]
            : []
        )
    )

    expect(violations).toEqual([])
  })

  // 4–32px spacing belongs on the --space-* scale. Sub-4px nudges, negative
  // offsets, calc(), and larger layout offsets stay raw, as does any line
  // marked with a `/* raw: reason */` comment.
  it('keeps 4–32px spacing on the space tokens', () => {
    const cssFiles = filesUnder(srcRoot).filter(path => path.endsWith('.css'))
    const violations = cssFiles.flatMap(path =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) => {
          if (line.includes('/* raw:')) return []
          const offScale = [...line.matchAll(spacingValue)]
            .filter(([, value]) => !value.includes('calc('))
            .some(([, value]) => [...value.matchAll(pixelValue)]
              .some(([, px]) => Number(px) >= 4 && Number(px) <= 32))
          return offScale ? [`${relative(srcRoot, path)}:${index + 1}`] : []
        })
    )

    expect(violations).toEqual([])
  })
})
