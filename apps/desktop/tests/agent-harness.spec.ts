/** The local Agent Harness build has no release or registration side effects. */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { SHIPPED_LOCALE_IDS } from '../../../scripts/shipped-locales.ts'
import { AGENT_HARNESS, desktopTargetBuildPaths, unpackedDesktopPaths } from '../scripts/desktop-build-paths.mjs'
import { localUnsignedPackageEnvironment, validateDesktopPackageEnvironment } from '../scripts/desktop-package-environment.mjs'
import { agentHarnessInstaller } from '../scripts/agent-harness-installer.mjs'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'
import { parseDesktopPackageInvocation } from '../scripts/package-target.ts'
import { isolateAgentHarness } from '../src/agent-harness.ts'
import { agentHarnessCopy, agentHarnessLauncher, agentHarnessWindowsLauncher, isolateAgentHarnessModules } from '../scripts/prepare-agent-harness.ts'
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
  expect(include).toContain('!define DSH_VARIANT_HOME "~/.ah"')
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
  const profile = { from: join(import.meta.dirname, '../resources/agent-harness-profile.yml'), to: 'agent-harness-profile.yml' }
  expect(releaseConfig.extraResources.map(resource => resource.to)).not.toContain(profile.to)
  expect(localConfig.extraResources).toContainEqual(profile)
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

it('refuses an ambiguous private launcher template', () => {
  const launcher = readFileSync(join(import.meta.dirname, '../cli/dsh'), 'utf8')
  expect(() => agentHarnessLauncher(launcher + launcher)).toThrow(/expected one occurrence/u)
  expect(() => agentHarnessLauncher(launcher.replace('ELECTRON_RUN_AS_NODE', 'OTHER'))).toThrow(/expected one occurrence/u)
})

it('points the bundled CLI launchers at the unpacked runtime and the Agent Harness home', () => {
  const posix = agentHarnessLauncher(readFileSync(join(import.meta.dirname, '../cli/dsh'), 'utf8'))
  expect(posix).toContain('Linux) executable="$resources/../agent-harness" ;;')
  expect(posix).toContain('"$resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"')
  expect(posix).not.toContain('app.asar')
  const windows = agentHarnessWindowsLauncher(readFileSync(join(import.meta.dirname, '../cli/dsh.cmd'), 'utf8'))
  expect(windows).toContain('"%~dp0..\\..\\..\\..\\Agent Harness.exe"')
  expect(windows).toContain('"%~dp0..\\..\\..\\app\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\cli.js"')
  expect(windows).toContain('set "DSH_HOME=%USERPROFILE%\\.ah"')
  expect(windows).toContain('set "DSH_AGENTS_HOME=%DSH_HOME%\\agents"')
  expect(windows).toContain('set "DSH_SESSION_ID="')
  expect(windows).not.toContain('app.asar')
  expect(() => agentHarnessWindowsLauncher(windows)).toThrow(/expected one occurrence/u)
})

it.skipIf(process.platform !== 'darwin')('pins the CLI home through a symlink and rejects linked profiles before execution', ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), 'agent-harness-cli-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const bin = join(root, 'Resources/runtime/cli/bin')
  const mac = join(root, 'MacOS')
  const user = join(root, 'Test user')
  const home = join(user, '.ah')
  const other = join(user, '.dsh')
  for (const directory of [bin, mac, home, other]) mkdirSync(directory, { recursive: true })
  const launcher = join(bin, 'dsh')
  const link = join(root, 'private-cli')
  writeFileSync(launcher, agentHarnessLauncher(readFileSync(join(import.meta.dirname, '../cli/dsh'), 'utf8')), { mode: 0o755 })
  symlinkSync(launcher, link)
  writeFileSync(join(mac, 'Agent Harness'), `#!/bin/sh
printf '%s\\n' "$DSH_HOME" "$DSH_AGENTS_HOME" "$DSH_PROFILE_DIR" "$DSH_WEB_URL" "$DSH_BUNDLED_SKILL_DIR" "$3"
`, { mode: 0o755 })
  const env = { HOME: user, PATH: '/usr/bin:/bin', DSH_HOME: other, DSH_AGENTS_HOME: other, DSH_PROFILE_DIR: other,
    DSH_WEB_URL: 'inherited', DSH_BUNDLED_SKILL_DIR: other }
  const run = (homePath: string) => spawnSync(link, ['argument with spaces'], { env: { ...env, HOME: homePath }, encoding: 'utf8' })
  expect(run(user)).toMatchObject({ status: 0, stdout: `${home}\n${join(home, 'agents')}\n\n\n\nargument with spaces\n` })
  const missing = run('')
  expect(missing).toMatchObject({ status: 1, stdout: '' })
  expect(missing.stderr).toMatch(/absolute HOME/u)
  symlinkSync(other, join(home, 'profiles'))
  const linked = run(user)
  expect(linked).toMatchObject({ status: 1, stdout: '' })
  expect(linked.stderr).toMatch(/symbolic link/u)
  expect(readdirSync(other)).toEqual([])
})

it('stops before reading a linked settings or profile directory and leaves user instructions alone', ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), 'agent-harness-storage-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const home = join(root, '.ah')
  const data = join(root, 'Agent Harness')
  const other = join(root, '.dsh')
  for (const path of [home, data, other]) mkdirSync(path)
  const link = (path: string) => { symlinkSync(other, path, process.platform === 'win32' ? 'junction' : 'dir') }
  for (const path of [join(home, 'profiles'), join(data, 'desktop'), join(data, 'keybindings.json')]) {
    link(path)
    expect(() => { isolateAgentHarness(root, data, {}) }).toThrow(/symbolic link/u)
    unlinkSync(path)
  }
  if (process.platform !== 'win32') symlinkSync(join(root, 'shared-instructions'), join(home, 'AGENTS.md'))
  const env: NodeJS.ProcessEnv = { DSH_HOME: other, DSH_SESSION_ID: 'foreign' }
  isolateAgentHarness(root, data, env)
  expect(env).toEqual({ DSH_HOME: home, DSH_AGENTS_HOME: join(home, 'agents') })
  expect(readdirSync(other)).toEqual([])
})

it('separates fallback homes, skill discovery and spill cleanup before the runtime inventory', ({ onTestFinished }) => {
  const root = mkdtempSync(join(tmpdir(), 'agent-harness-modules-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const file = (module: string) => join(root, `dsh-${module}`, 'lib/index.js')
  const sources = {
    'home-paths': 'const DSH_HOME_DIR_NAME = ".dsh"',
    'skill-filesystem': 'host.path.join(projectRoot, ".dsh", "skills"); join(fallbackRoot, ".dsh/skills")',
    'experimental-liveshare': 'join(homedir(), ".dsh")',
    'spill-local': 'const DEFAULT_ROOT_PREFIX = "dsh-spill-"',
  }
  for (const [module, source] of Object.entries(sources)) {
    mkdirSync(dirname(file(module)), { recursive: true })
    writeFileSync(file(module), source)
  }
  const helper = join(root, 'dsh-cua-macos/native/bin')
  mkdirSync(helper, { recursive: true })
  isolateAgentHarnessModules(root)
  for (const [module, source] of Object.entries(sources)) {
    expect(readFileSync(file(module), 'utf8')).toBe(source.replaceAll('.dsh', '.ah').replace('dsh-spill-', 'ah-spill-'))
  }
  expect(existsSync(helper)).toBe(false)
  expect(() => { isolateAgentHarnessModules(root) }).toThrow(/expected one occurrence/u)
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
