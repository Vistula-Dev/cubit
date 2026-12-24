import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'

const assets = resolve('src/renderer/src/assets')
const fonts = resolve(assets, 'fonts')

test('built-in font variants and licenses are available locally', () => {
  const mainCss = readFileSync(resolve(assets, 'main.css'), 'utf8')
  const fontCss = readFileSync(resolve(fonts, 'fonts.css'), 'utf8')
  assert.match(mainCss, /@import ['"]\.\/fonts\/fonts\.css['"]/)
  assert.doesNotMatch(mainCss + fontCss, /fonts\.(?:googleapis|gstatic)\.com/)
  const faces = [...fontCss.matchAll(/@font-face\s*\{([^}]+)\}/g)].map((match) => match[1])
  for (const [family, styles, weights, license] of [
    ['Atkinson Hyperlegible', ['normal', 'italic'], ['400', '700'], 'atkinsonhyperlegible'],
    ['Inter', ['normal', 'italic'], ['100 900'], 'inter'],
    ['JetBrains Mono', ['normal', 'italic'], ['100 800'], 'jetbrainsmono'],
    ['Joan', ['normal'], ['400'], 'joan']
  ] as const) {
    assert.match(
      readFileSync(resolve(fonts, `${license}-OFL.txt`), 'utf8'),
      /SIL OPEN FONT LICENSE/i
    )
    for (const style of styles)
      for (const weight of weights) {
        assert.ok(
          faces.some(
            (face) =>
              face.includes(`font-family: '${family}'`) &&
              face.includes(`font-style: ${style};`) &&
              face.includes(`font-weight: ${weight};`)
          ),
          `${family} ${style} ${weight}`
        )
      }
  }
  for (const face of faces) {
    assert.match(face, /font-display:\s*swap/)
    const name = face.match(/url\(['"]?\.\/([^)'"\s]+\.woff2)/)?.[1]
    assert.ok(name, 'each face has a local WOFF2 source')
    assert.equal(readFileSync(resolve(fonts, name)).subarray(0, 4).toString('ascii'), 'wOF2')
  }
})
