/** The local Agent Harness build has no release or registration side effects. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SHIPPED_LOCALE_IDS } from '../../../scripts/shipped-locales.ts'
import { AGENT_HARNESS, desktopTargetBuildPaths, unpackedDesktopPaths } from '../scripts/desktop-build-paths.mjs'
import { localUnsignedPackageEnvironment, validateDesktopPackageEnvironment } from '../scripts/desktop-package-environment.mjs'
import { agentHarnessInstaller } from '../scripts/agent-harness-installer.mjs'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'
import { parseDesktopPackageInvocation } from '../scripts/package-target.ts'
import { agentHarnessCopy } from '../scripts/prepare-agent-harness.ts'
import { agentHarnessDrawings, bowlineGlyph } from '../scripts/agent-harness-artwork.ts'
import { resolveDesktopLocale } from '../src/locale.ts'

it('restricts the variant to unsigned packages', () => {
  const parse = (...args: string[]) => parseDesktopPackageInvocation(args, 'darwin', 'arm64')
  expect(parse('mac-x64', '--unsigned').agentHarness).toBe(false)
  expect(parse('mac-x64', '--unsigned', '--agent-harness').agentHarness).toBe(true)
  expect(parse('mac-arm64', '--unsigned', '--agent-harness').agentHarness).toBe(true)
  expect(() => parse('mac-x64', '--agent-harness')).toThrow(/requires --unsigned/u)
})

it.each([
  ['win-x64', 'win32', 'x64', join('win-unpacked', 'Agent Harness.exe')],
  ['win-arm64', 'win32', 'arm64', join('win-arm64-unpacked', 'Agent Harness.exe')],
  ['linux-x64', 'linux', 'x64', join('linux-unpacked', 'agent-harness')],
  ['mac-arm64', 'darwin', 'arm64', join('mac-arm64', 'Agent Harness.app', 'Contents', 'MacOS', 'Agent Harness')],
] as const)('names the %s application and its executable', (target, platform, arch, executable) => {
  const environment = { ...localUnsignedPackageEnvironment({}), DSH_DESKTOP_APP_ID: AGENT_HARNESS.appId }
  expect(() => { validateDesktopPackageEnvironment(environment, { platform, arch }, { unsigned: true }) }).not.toThrow()
  const config = createElectronBuilderConfig(environment, platform, arch)
  expect(config).toMatchObject({ productName: 'Agent Harness', protocols: [], publish: null, linux: { executableName: 'agent-harness' } })
  expect(config.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
  const { unsignedArtifacts } = desktopTargetBuildPaths(target, environment)
  expect(unpackedDesktopPaths(unsignedArtifacts, target, environment).executable).toBe(join(unsignedArtifacts, executable))
})

it('keeps DeepSeek Harness data out of the Windows uninstaller', () => {
  const include = agentHarnessInstaller('C:\\build', 'C:\\installer.nsh')
  expect(include).toContain('!define DSH_VARIANT_HOME "~/.dsh-agent-harness"')
  expect(include).toContain('!define DSH_VARIANT_CACHE "$LOCALAPPDATA\\agent-harness-updater"')
  const script = readFileSync(join(import.meta.dirname, '../installer/uninstall.nsh'), 'utf8').replaceAll('\r\n', '\n')
  const removal = script.slice(script.indexOf('!ifdef DSH_VARIANT_CACHE'))
  expect(removal.indexOf('!else')).toBeLessThan(removal.indexOf('${APP_PACKAGE_NAME}'))
  expect(script.match(/ReadEnvStr \$UnHome DSH_HOME/gu)).toHaveLength(2)
  expect(script.match(/!ifdef DSH_VARIANT_HOME\n +StrCpy \$UnHome "\$\{DSH_VARIANT_HOME\}"\n +!else\n +ReadEnvStr/gu)).toHaveLength(2)
})

it('keeps preparation, packaging and the executable used by the smoke test on the same isolated target', () => {
  const standard = localUnsignedPackageEnvironment({ DSH_DESKTOP_APP_ID: AGENT_HARNESS.appId })
  const variant = { ...standard, DSH_DESKTOP_APP_ID: AGENT_HARNESS.appId }
  const paths = desktopTargetBuildPaths('mac-x64', variant)
  expect(paths.root).toContain(join('targets', 'agent-harness-mac-x64'))
  expect(paths.root).not.toBe(desktopTargetBuildPaths('mac-x64', standard).root)
  const releaseConfig = createElectronBuilderConfig(standard, 'darwin', 'x64')
  const localConfig = createElectronBuilderConfig(variant, 'darwin', 'x64')
  expect(releaseConfig).toMatchObject({
    appId: 'com.deepseek.harness', productName: 'DeepSeek Harness', protocols: [{ schemes: ['dsh'] }],
    mac: { icon: join(import.meta.dirname, '../resources/icon-macos.png') },
  })
  expect(releaseConfig.extraMetadata.productName).toBeUndefined()
  expect(localConfig).toMatchObject({
    appId: 'com.moseschanx.agent-harness', productName: 'Agent Harness', protocols: [], publish: null,
    extraMetadata: { productName: 'Agent Harness', dshDesktopAppId: 'com.moseschanx.agent-harness' },
    directories: { output: paths.unsignedArtifacts },
    mac: { identity: null, notarize: false, icon: join(import.meta.dirname, '../resources/agent-harness-icon-macos.png') },
    artifactName: 'agent-harness-${version}-${os}-${arch}-unsigned.${ext}',
    electronFuses: { runAsNode: true, resetAdHocDarwinSignature: true },
  })
  expect(unpackedDesktopPaths(paths.unsignedArtifacts, 'mac-x64', variant).executable)
    .toBe(join(paths.unsignedArtifacts, 'mac', 'Agent Harness.app', 'Contents', 'MacOS', 'Agent Harness'))
})

it('brands all local build labels and preserves provider names', () => {
  const labels = SHIPPED_LOCALE_IDS.map(id => JSON.stringify({ 'brand.localBuild': id }))
  const source = labels.join(',') + ',"About DeepSeek Harness","DeepSeek API"'
  const result = agentHarnessCopy(source, true)
  expect(result.match(/"brand\.localBuild":"Agent Harness"/gu)).toHaveLength(labels.length)
  expect(result).toContain('"About Agent Harness","DeepSeek API"')
  expect(() => agentHarnessCopy(labels[0]!, true)).toThrow(/every shipped language/u)
})

it.each(SHIPPED_LOCALE_IDS)('brands the desktop welcome and startup errors in %s without changing placeholders', (id) => {
  const { messages } = resolveDesktopLocale(id)
  const original = JSON.stringify(messages)
  const branded = agentHarnessCopy(original, false)
  expect(messages.welcomeBrand).toBe('DeepSeek Harness')
  expect(branded).toContain('"welcomeBrand":"Agent Harness"')
  expect(branded).not.toMatch(/DeepSeek Harness|\bDSH\b|(?<!Agent )\bHarness\b/u)
  expect(branded.match(/\{\w+\}/gu)).toEqual(original.match(/\{\w+\}/gu))
  expect(branded).toContain(messages.welcomeKeyDescription.replace('Harness', 'Agent Harness'))
})

it('preserves model, provider, helper and command identities in branded messages', () => {
  const input = 'Create a DSH plugin for DeepSeek V4, deepseek-official, DSH Computer Use, DSH_HOME and dsh web'
  expect(agentHarnessCopy(input, false)).toBe(
    'Create an Agent Harness plugin for DeepSeek V4, deepseek-official, DSH Computer Use, DSH_HOME and dsh web')
  expect(agentHarnessCopy('welcomeKeyDescription: "公式のDeepSeekモデルを設定してHarnessを使い始めましょう"', false))
    .toContain('公式のDeepSeekモデルを設定してAgent Harnessを使い始めましょう')
})

it('replaces only the two logo components and their geometry with the tile symbol', () => {
  const tile = readFileSync(join(import.meta.dirname, '../resources/agent-harness-icon.svg'), 'utf8')
  const glyph = bowlineGlyph(tile)
  const source = 'const FISH_LOGO_PATH="old", FISH_LOGO_VIEWBOX={};function FishLogo(){}function BrandWordmark(){}function ProviderLogo(){}'
  const branded = agentHarnessDrawings(source, 'primitives', glyph)
  expect(branded).toContain('M339 855')
  expect(branded).toContain('Agent Harness')
  expect(branded).not.toContain('"old"')
  expect(branded).toContain('function ProviderLogo(){}')
  expect(() => bowlineGlyph('<svg/>')).toThrow(/Bowline path/u)
  expect(() => agentHarnessDrawings('', 'primitives', glyph)).toThrow(/missing artwork declarations/u)
  expect(() => agentHarnessDrawings(source + 'function FishLogo(){}', 'primitives', glyph)).toThrow(/ambiguous artwork/u)
})

it('keeps the home mark on hover and the running mark with reduced motion', () => {
  const hover = 'const HERO_SWIM_UP_PATH="up",HERO_SWIM_DOWN_PATH="down";'
  const hero = hover + 'render({viewBox:`0 0 ${ui.FISH_LOGO_VIEWBOX.width} ${ui.FISH_LOGO_VIEWBOX.height}`})'
  const still = 'const REST_PATH="tail";'
  const chat = still + 'render({viewBox:`0 0 16 16`,fill:`none`,children:jsx(`path`,{d:REST_PATH,stroke:`currentColor`,strokeWidth:1})})'
  expect(agentHarnessDrawings(hero, 'conversation', 'bowline')).toContain('HERO_SWIM_UP_PATH="bowline",HERO_SWIM_DOWN_PATH="bowline"')
  expect(agentHarnessDrawings(chat, 'chat', 'bowline')).toContain('REST_PATH="bowline";render({viewBox:"150 108 816 816",fill:"currentColor"')
  expect(() => agentHarnessDrawings(hover, 'conversation', 'bowline')).toThrow(/home logo viewBox/u)
  expect(() => agentHarnessDrawings(still, 'chat', 'bowline')).toThrow(/reduced-motion/u)
})
