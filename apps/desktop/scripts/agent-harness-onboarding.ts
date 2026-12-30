/** Brand the product screenshots embedded in the onboarding illustrations. */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import sharp from 'sharp'
import { AGENT_HARNESS } from './desktop-build-paths.mjs'

// Pixel positions belong to these exact illustration revisions. A new export can move either mark.
const illustrations = new Map<string, { left: number; top: number; hero?: number }>([
  ['onboarding-welcome-8bee260fc9a4.webp', { left: 1174, top: 240, hero: 2526 }],
  ['onboarding-welcome-dark-1bdaf68d0d0a.webp', { left: 1176, top: 240, hero: 2527 }],
  ['onboarding-welcome-zh-9a237747664d.webp', { left: 1177, top: 239, hero: 2588 }],
  ['onboarding-welcome-zh-dark-6c914dc6013e.webp', { left: 1163, top: 239, hero: 2574 }],
  ['onboarding-recharge-9a85d64a2d3b.webp', { left: 153, top: 174 }],
  ['onboarding-recharge-dark-9878e7197bac.webp', { left: 153, top: 174 }],
  ['onboarding-recharge-zh-aec6cd5fc265.webp', { left: 153, top: 174 }],
  ['onboarding-recharge-zh-dark-5289932ad3f8.webp', { left: 153, top: 174 }],
])

/**
 * Keep the localized example UI and replace its sidebar wordmark and new session symbol.
 * @param file Revisioned WebP in the private staging tree.
 * @param glyph Bowline path data in the source SVG coordinates.
 * @returns Lossless WebP bytes. An unfamiliar illustration rejects packaging until its positions are reviewed.
 */
export async function agentHarnessOnboarding(file: string, glyph: string): Promise<Buffer> {
  const filename = basename(file)
  const artwork = illustrations.get(filename)
  if (!artwork) throw new Error(`Agent Harness: verify the logo positions in the new onboarding illustration ${filename}`)
  // From memory: sharp keeps a file it opened by name locked on Windows, and the caller replaces this one.
  const { data, info } = await sharp(readFileSync(file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const ink = filename.includes('-dark-') ? '#f9fafb' : '#0f1115'

  async function paintMark(left: number, top: number, width: number, height: number, size: number, label = '') {
    // Replace the original pixels, including the translucent sidebar behind the lettering.
    const start = (top * info.width + left) * info.channels
    const background = data.toString('hex', start, start + info.channels)
    const input = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" fill="${ink}">
  <rect width="100%" height="100%" fill="#${background}"/>
  <svg x="5" y="4" width="${size}" height="${height - 8}" viewBox="160 175 800 685">
    <path d="${glyph}" fill-rule="evenodd"/>
  </svg>
  ${label}
</svg>`)
    const pixels = await sharp(input).ensureAlpha().raw().toBuffer()
    const stride = width * info.channels
    for (let y = 0; y < height; y++) {
      pixels.copy(data, start + y * info.width * info.channels, y * stride, (y + 1) * stride)
    }
  }
  const name = `<text x="64" y="38" font-family="Helvetica Neue, Arial, sans-serif" font-size="38" font-weight="600">${AGENT_HARNESS.name}</text>`
  await paintMark(artwork.left - 5, artwork.top - 8, 365, 52, 47, name)
  if (artwork.hero !== undefined) await paintMark(artwork.hero - 5, 811, 77, 64, 67)
  return sharp(data, { raw: info }).webp({ lossless: true, effort: 0 }).toBuffer()
}
