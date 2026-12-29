/** Render the private desktop, Web and client artwork from the chosen Bowline tile. */
import { globSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import ts from 'typescript'
import { packageAssetRevision, packageAssetRevisionedPath } from '../../../packages/client/modules/src/assets.ts'
import { APP_ICON_VARIANTS } from '../../web/scripts/render-app-icons.ts'
import { agentHarnessOnboarding } from './agent-harness-onboarding.ts'
import { AGENT_HARNESS } from './desktop-build-paths.mjs'

const { name } = AGENT_HARNESS
const viewBox = '150 108 816 816'
const xmlns = 'http://www.w3.org/2000/svg'

/**
 * Read the unshadowed, single-path symbol from the desktop tile.
 * @param tile Source SVG including the background and filter definitions.
 * @returns Path data in the original coordinates.
 */
export function bowlineGlyph(tile: string): string {
  const glyph = /<g id="glyph"[^>]*>\s*<path fill-rule="evenodd" d="([^"]+)"[^>]*\/>\s*<\/g>/u.exec(tile)?.[1]
  if (!glyph) throw new Error('Agent Harness: expected a single Bowline path in the desktop tile')
  return glyph.trim().replaceAll(/\s+/gu, ' ')
}

async function renderIcons(shell: string, web: string, tile: string, glyph: string): Promise<void> {
  const path = `<path d="${glyph}" fill-rule="evenodd"/>`
  writeFileSync(join(shell, 'renderer/assets/welcome-brand.svg'), `<svg xmlns="${xmlns}" viewBox="0 0 472 40">
  <style>svg { fill: #0f1115 } @media (prefers-color-scheme: dark) { svg { fill: #f9fafb } }</style>
  <svg x="143" y="4" width="32" height="32" viewBox="${viewBox}">${path}</svg>
  <text x="184" y="27" font-family="system-ui" font-size="21" font-weight="500">${name}</text>
</svg>\n`)
  for (const dark of [false, true]) {
    const file = dark ? 'favicon-dark.svg' : 'favicon.svg'
    const ink = dark ? '#f9fafb' : '#0f1115'
    writeFileSync(join(web, file), `<svg xmlns="${xmlns}" viewBox="${viewBox}" fill="${ink}">${path}</svg>\n`)
  }

  // Crop the desktop shadow. Apple and maskable launchers supply their own corner masks.
  const rounded = tile.replace(/<g transform="[^"]+">\s*<g filter="url\(#tile-shadow\)">/u, '<g transform="translate(-40 -32)"><g>')
  const square = rounded.replaceAll('rx="192"', 'rx="0"')
  if (tile === rounded || square === rounded) throw new Error('Agent Harness: unexpected Bowline tile geometry')
  for (const { file, kind, size } of APP_ICON_VARIANTS) {
    let source = kind === 'rounded' ? rounded : square
    if (kind === 'maskable') {
      source = square.replace('<g id="glyph"', '<g id="glyph" transform="translate(552 544) scale(.78) translate(-552 -544)"')
    }
    await sharp(Buffer.from(source)).resize(size, size).png().toFile(join(web, file))
  }
}

// Client bundles retain declaration names. Match whole declarations so embedded SVG changes
// cannot consume adjacent components, and reject missing or duplicate sites before sealing.
function replaceDrawings(source: string, drawings: Record<string, string>): string {
  const file = ts.createSourceFile('client.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const pending = new Map(Object.entries(drawings))
  const edits: { start: number; end: number; value: string }[] = []
  function visit(node: ts.Node): void {
    if ((ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name && ts.isIdentifier(node.name)) {
      const key = node.name.text
      if (Object.hasOwn(drawings, key)) {
        const value = pending.get(key)
        const target = ts.isVariableDeclaration(node) ? node.initializer : node
        if (!target || value === undefined) throw new Error(`Agent Harness: ambiguous artwork declaration ${key}`)
        edits.push({ start: target.getStart(file), end: target.end, value })
        pending.delete(key)
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (pending.size) throw new Error(`Agent Harness: missing artwork declarations ${[...pending.keys()].join(', ')}`)
  for (const { start, end, value } of edits.reverse()) source = source.slice(0, start) + value + source.slice(end)
  return source
}

/**
 * Preserve the public logo exports and the host's sizing, hover and reduced-motion styles.
 * @param source Local client bundle before it is written to the runtime.
 * @param owner Package owning the embedded artwork.
 * @param glyph Unfiltered Bowline path.
 * @returns Client bundle with the variant's inline artwork.
 */
export function agentHarnessDrawings(source: string, owner: 'primitives' | 'conversation' | 'chat', glyph: string): string {
  const path = JSON.stringify(glyph)
  if (owner === 'primitives') {
    return replaceDrawings(source, {
      FISH_LOGO_VIEWBOX: '{width:816,height:816}',
      FISH_LOGO_PATH: path,
      FishLogo: `function FishLogo({size=24,className}){
        const h=require("react").createElement
        return h("svg",{width:size,height:size,className,viewBox:"${viewBox}","aria-hidden":true},
          h("path",{d:FISH_LOGO_PATH,fill:"currentColor",fillRule:"evenodd"}))
      }`,
      BrandWordmark: `function BrandWordmark({size=24,className,includeMark=true}){
        const h=require("react").createElement
        return h("span",{className,"aria-hidden":true,style:{display:"inline-flex",alignItems:"center",gap:size/4,fontSize:size*.75}},
          includeMark&&h(FishLogo,{size}),${JSON.stringify(name)})
      }`,
    })
  }
  if (owner === 'conversation') {
    const hero = replaceDrawings(source, {
      HERO_SWIM_UP_PATH: path, HERO_SWIM_DOWN_PATH: path,
    })
    const framed = hero.replace(/viewBox:`0 0 \$\{[^}]+\.FISH_LOGO_VIEWBOX\.width\} \$\{[^}]+\.FISH_LOGO_VIEWBOX\.height\}`/u,
      `viewBox:"${viewBox}"`)
    if (framed === hero) throw new Error('Agent Harness: missing home logo viewBox')
    return framed
  }
  const chat = replaceDrawings(source, { REST_PATH: path })
  const still = chat.replace(/viewBox:`0 0 16 16`,fill:`none`,children:([^{}]+)\{d:REST_PATH,stroke:`currentColor`,strokeWidth:1\}/u,
    `viewBox:"${viewBox}",fill:"currentColor",children:$1{d:REST_PATH,fillRule:"evenodd"}`)
  if (still === chat) throw new Error('Agent Harness: missing reduced-motion running icon')
  return still
}

// The home renderer reads radius from red and opacity from green in 137 frames of 192 × 108 cells.
async function homeAtlas(glyph: string): Promise<Buffer> {
  const frames = Array.from({ length: 137 }, (_, index) => {
    const rise = 6 * Math.sin(Math.PI * 2 * index / 137)
    const x = (index % 12) * 192 + 50
    const y = Math.floor(index / 12) * 108 + 8 + rise
    return `<svg x="${x}" y="${y}" width="92" height="92" viewBox="${viewBox}"><use href="#bowline"/></svg>`
  })
  const atlas = `<svg xmlns="${xmlns}" width="2304" height="1296"><rect width="100%" height="100%"/>
    <defs><path id="bowline" d="${glyph}" fill="#6bff00" fill-rule="evenodd"/></defs>${frames.join('')}</svg>`
  return sharp(Buffer.from(atlas)).webp({ lossless: true }).toBuffer()
}

async function runningMask(glyph: string): Promise<Buffer> {
  const frames = Array.from({ length: 24 }, (_, index) => {
    const opacity = .75 + .25 * Math.cos(Math.PI * 2 * index / 24)
    return `<svg y="${index * 32}" width="32" height="32" viewBox="${viewBox}"><path d="${glyph}" fill-rule="evenodd" opacity="${opacity}"/></svg>`
  })
  const strip = `<svg xmlns="${xmlns}" width="32" height="768">${frames.join('')}</svg>`
  const pixels = await sharp(Buffer.from(strip)).ensureAlpha().raw().toBuffer()
  return sharp(pixels, { raw: { width: 32, height: 768, channels: 4, pageHeight: 32 } })
    .webp({ lossless: true, loop: 0, delay: frames.map(() => 60) }).toBuffer()
}

/**
 * Render the staged images and refresh their content-addressed client URLs.
 * @param shell Variant shell directory.
 * @param modules Private @deepseek-ai runtime modules.
 * @returns Resolves after all embedded artwork and references have been written.
 */
export async function prepareAgentHarnessArtwork(shell: string, modules: string): Promise<void> {
  const tile = readFileSync(join(import.meta.dirname, '../resources/agent-harness-icon.svg'), 'utf8')
  const glyph = bowlineGlyph(tile)
  await renderIcons(shell, join(modules, 'dsh-web-frontend/dist'), tile, glyph)
  for (const owner of ['primitives', 'conversation', 'chat', 'brand-official', 'settings-account'] as const) {
    const lib = join(modules, `dsh-client-ui-${owner}`, 'lib')
    const file = join(lib, 'client.js')
    let source = readFileSync(file, 'utf8')
    if (owner === 'primitives' || owner === 'conversation' || owner === 'chat') source = agentHarnessDrawings(source, owner, glyph)
    const assets = join(lib, 'assets')
    const replaceAsset = (old: string, next: string, bytes: Buffer): void => {
      const url = encodeURIComponent(old)
      if (!source.includes(url)) throw new Error(`Agent Harness: missing asset reference ${old}`)
      const revised = packageAssetRevisionedPath(next, packageAssetRevision(bytes))
      source = source.replaceAll(url, encodeURIComponent(revised))
      writeFileSync(join(assets, revised), bytes)
      unlinkSync(join(assets, old))
    }
    if (owner === 'chat' || owner === 'brand-official') {
      const [old, extra] = globSync(['running-whale@2x-*.png', 'breach-atlas-*.webp'], { cwd: assets })
      if (!old || extra) throw new Error(`Agent Harness: expected one animation in ${assets}`)
      if (owner === 'chat') replaceAsset(old, 'running-bowline.webp', await runningMask(glyph))
      else replaceAsset(old, 'bowline-atlas.webp', await homeAtlas(glyph))
    }
    if (owner === 'settings-account') {
      const illustrations = globSync('onboarding-{welcome,recharge}-*.webp', { cwd: assets })
      if (illustrations.length !== 8) throw new Error('Agent Harness: expected eight onboarding illustrations')
      for (const old of illustrations) {
        const next = old.replace(/-[0-9a-f]{12}\.webp$/u, '.webp')
        replaceAsset(old, next, await agentHarnessOnboarding(join(assets, old), glyph))
      }
    }
    writeFileSync(file, source)
  }
}
