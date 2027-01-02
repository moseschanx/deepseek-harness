/** Brand only the private staging tree, before the runtime inventory and ASAR are sealed. */

import { cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { SHIPPED_LOCALE_IDS } from '../../../scripts/shipped-locales.ts'
import { AGENT_HARNESS_HOME, AGENT_HARNESS_PATHS, INHERITED_HARNESS_PATHS } from '../src/agent-harness.ts'
import { AGENT_HARNESS, resolveDesktopBuildTarget, type DesktopTargetBuildPaths } from './desktop-build-paths.mjs'

const { name, slug } = AGENT_HARNESS
const homeDeclaration = ['const DSH_HOME_DIR_NAME = ".dsh"', `const DSH_HOME_DIR_NAME = "${AGENT_HARNESS_HOME}"`] as const

/**
 * Apply the product name to built-in UI dictionaries. Only the local build has a translated
 * sidebar label, so every shipped language must supply a replacement site.
 * @param source Bundled UI module, before any user or plugin data is loaded.
 * @param common Whether this module owns the common locale dictionaries.
 * @returns Module with the local product name in all shipped languages.
 */
export function agentHarnessCopy(source: string, common: boolean): string {
  // System Settings lists the separate permission helper by its real bundle name.
  const branded = source.replaceAll('DeepSeek Harness', name)
    .replaceAll(/\ba DSH (?=plugin|update|restart)/gu, `an ${name} `)
    .replaceAll(/\bDSH\b(?! Computer Use)/gu, name)
    .replaceAll(/(welcomeKeyDescription["']?\s*:\s*["'`][^"'`\n]*?)(?<!Agent )Harness\b/gu, `$1${name}`)
  if (!common) return branded
  const labels = /(["'`]brand\.localBuild["'`]\s*:\s*)["'`][^"'`]*["'`]/gu
  if (branded.match(labels)?.length !== SHIPPED_LOCALE_IDS.length) {
    throw new Error('Agent Harness: expected a local build label for every shipped language')
  }
  return branded.replaceAll(labels, `$1"${name}"`)
}

/** Fail packaging if upstream renamed or duplicated a storage location. */
function replaceOnce(source: string, before: string, after: string): string {
  if (source.split(before).length !== 2) throw new Error(`Agent Harness: expected one occurrence of ${before}`)
  return source.replace(before, () => after)
}

/**
 * Select the private executable and user roots before Node imports the CLI.
 * @param source POSIX Desktop launcher.
 * @returns Launcher that rejects missing homes and linked storage.
 */
export function agentHarnessLauncher(source: string): string {
  const mac = replaceOnce(source, 'MacOS/DeepSeek Harness', `MacOS/${name}`)
  const executable = replaceOnce(mac, 'Linux) executable="$resources/../deepseek-harness" ;;', `Linux) executable="$resources/../${slug}" ;;`)
  const unpacked = replaceOnce(executable, '"$resources/app.asar/dsh/', '"$resources/app/dsh/')
  const paths = AGENT_HARNESS_PATHS.map(entry => entry === '' ? '"$DSH_HOME"' : `"$DSH_HOME/${entry}"`)
  return replaceOnce(unpacked, 'ELECTRON_RUN_AS_NODE=1 exec', `case "$HOME" in
  /*) ;;
  *) echo "Agent Harness requires an absolute HOME" >&2; exit 1 ;;
esac
unset ${INHERITED_HARNESS_PATHS.join(' ')}
export DSH_HOME="$HOME/${AGENT_HARNESS_HOME}"
export DSH_AGENTS_HOME="$DSH_HOME/agents"
for location in ${paths.join(' ')}; do
  if [ -L "$location" ]; then
    echo "Agent Harness cannot use a symbolic link for private storage: $location" >&2
    exit 1
  fi
done
ELECTRON_RUN_AS_NODE=1 exec`)
}

/**
 * Keep the Windows CLI launcher on the unpacked runtime and the private Agent Harness home.
 * @param source Windows Desktop launcher.
 * @returns Launcher that clears inherited Harness paths and selects the private user root.
 */
export function agentHarnessWindowsLauncher(source: string): string {
  const executable = replaceOnce(source, 'DeepSeek Harness.exe', `${name}.exe`)
  const unpacked = replaceOnce(executable, '\\app.asar\\dsh\\', '\\app\\dsh\\')
  const unset = INHERITED_HARNESS_PATHS.map(key => `set "${key}="`).join('\r\n')
  return replaceOnce(unpacked, 'set "ELECTRON_RUN_AS_NODE=1"',
    `${unset}\r\nset "DSH_HOME=%USERPROFILE%\\${AGENT_HARNESS_HOME}"\r\nset "DSH_AGENTS_HOME=%DSH_HOME%\\agents"\r\nset "ELECTRON_RUN_AS_NODE=1"`)
}

/**
 * Keep default roots, project discovery and temporary-file cleanup private to this build.
 * @param modules Staged @deepseek-ai modules before inventory generation.
 */
export function isolateAgentHarnessModules(modules: string): void {
  const sites = [
    ['home-paths', ...homeDeclaration],
    ['skill-filesystem', 'join(projectRoot, ".dsh", "skills")', `join(projectRoot, "${AGENT_HARNESS_HOME}", "skills")`],
    ['skill-filesystem', 'join(fallbackRoot, ".dsh/skills")', `join(fallbackRoot, "${AGENT_HARNESS_HOME}/skills")`],
    ['experimental-liveshare', 'join(homedir(), ".dsh")', `join(homedir(), "${AGENT_HARNESS_HOME}")`],
    ['spill-local', 'const DEFAULT_ROOT_PREFIX = "dsh-spill-"', 'const DEFAULT_ROOT_PREFIX = "ah-spill-"'],
  ] as const
  for (const [module, before, after] of sites) {
    const file = join(modules, `dsh-${module}`, 'lib/index.js')
    writeFileSync(file, replaceOnce(readFileSync(file, 'utf8'), before, after))
  }
  // The signed helper installs a standalone copy in DeepSeek Harness's Application Support directory.
  rmSync(join(modules, 'dsh-cua-macos/native/bin'), { recursive: true, force: true })
}

/**
 * Stage the shell separately from the normal build and label its bundled workspace and launcher.
 * @param paths Mutable directories for the isolated unsigned target.
 * @returns Resolves when the shell and runtime are ready for the package inventory.
 */
export async function prepareAgentHarness(paths: DesktopTargetBuildPaths): Promise<void> {
  const shell = join(paths.root, 'shell')
  const desktop = join(import.meta.dirname, '..')
  rmSync(shell, { recursive: true, force: true })
  mkdirSync(join(shell, 'lib'), { recursive: true })
  for (const file of ['main.js', 'preload-app.cjs', 'preload-welcome.cjs']) {
    const source = readFileSync(join(desktop, 'lib', file), 'utf8')
    // Main inlines home-paths. The Host and CLI import their copy from the staged modules.
    const isolated = file === 'main.js' ? replaceOnce(source, ...homeDeclaration) : source
    writeFileSync(join(shell, 'lib', file), agentHarnessCopy(isolated, false))
  }
  cpSync(join(desktop, 'renderer'), join(shell, 'renderer'), { recursive: true })

  const modules = join(paths.dsh, 'node_modules', '@deepseek-ai')
  isolateAgentHarnessModules(modules)
  const common = 'dsh-client-locale/lib/client.js'
  // These Host modules present permission prompts, activity overlays, errors, OAuth consent
  // and CLI help. Keep model prompts and project references in other modules intact.
  const ui = globSync([
    'dsh-*/lib/client.js', 'dsh-*/locale/*.json', 'dsh-*/package.json',
    'dsh-{app-boot,client-ui-connectors,cua,cua-animations,llm-deepseek,mcp-account,mcp-client}/lib/index.js',
    'dsh-system-prompt/lib/index.js',
    'dsh-{exec-host,exec-host-ssh,plugin-manager,session-persistence-sqlite}/lib/index.js',
    'dsh-experimental-inspector/lib/worker.js',
    'dsh/lib/{bin,plugin}-*.js',
    'dsh-web-app/lib/startup.js',
  ], { cwd: modules }).map(entry => entry.replaceAll(sep, '/'))
  if (!ui.includes(common)) throw new Error('Agent Harness: missing bundled client locales')
  for (const entry of ui) {
    // These plugins describe the upstream badge and the implementation checkout.
    if (/^dsh-(?:experimental-badge-skill-bundle|skill-badge|harness-dev-context)\//u.test(entry)) continue
    const file = join(modules, entry)
    const source = readFileSync(file, 'utf8')
    // Computer Use also embeds model instructions using the short name.
    let copy = entry === 'dsh-cua/lib/index.js' ? source.replaceAll('DeepSeek Harness', name) : agentHarnessCopy(source, entry === common)
    if (entry.startsWith('dsh-client-ui-brand-official/locale/')) copy = copy.replace('DeepSeek', name).replace('ui-brand-official', name)
    if (/^dsh-(?:client-ui-(?:exec-host|shortcuts)|experimental-liveshare|timeline|exec-host(?:-ssh)?)\/lib\//u.test(entry)
      || entry.startsWith('dsh-mcp-client/locale/')) {
      copy = copy.replaceAll(/(?<!Agent )\bHarness\b/gu, name)
    }
    if (copy !== source) writeFileSync(file, copy)
  }
  const web = join(modules, 'dsh-web-frontend/dist')
  const index = join(web, 'index.html')
  writeFileSync(index, readFileSync(index, 'utf8').replace('DSH Local Build', name).replace('content="DSH"', `content="${name}"`))
  const manifest = join(web, 'manifest.webmanifest')
  const metadata = JSON.parse(readFileSync(manifest, 'utf8'))
  writeFileSync(manifest, `${JSON.stringify({ ...metadata, name, short_name: name }, null, 2)}\n`)
  const { prepareAgentHarnessArtwork } = await import('./agent-harness-artwork.ts')
  await prepareAgentHarnessArtwork(shell, modules)

  const windows = resolveDesktopBuildTarget().startsWith('win-')
  const file = windows ? 'dsh.cmd' : 'dsh'
  const source = readFileSync(join(desktop, 'cli', file), 'utf8')
  const launcher = windows ? agentHarnessWindowsLauncher(source) : agentHarnessLauncher(source)
  writeFileSync(join(paths.runtime, 'cli/bin', file), launcher)
  await prepareAgentHarnessPurge(paths)
}

const PURGE_PACKAGE = 'dsh-purge-community'

/**
 * Install the bundled purge plugin into the staged runtime. Its host patches are applied after packaging.
 * @param paths - Agent Harness target build paths.
 */
export async function prepareAgentHarnessPurge(paths: DesktopTargetBuildPaths): Promise<void> {
  const desktop = join(import.meta.dirname, '..')
  const source = join(desktop, 'resources', 'agent-harness-plugin', PURGE_PACKAGE)
  const destination = join(paths.dsh, 'node_modules', PURGE_PACKAGE)
  rmSync(destination, { recursive: true, force: true })
  cpSync(source, destination, { recursive: true })
  // Rows this bundle inserts resolve through its own dependency declarations. The
  // shipped copy has no profile node_modules entry, so declare the package itself.
  const manifestPath = join(destination, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { version?: string; dependencies?: Record<string, string> }
  manifest.dependencies = { ...manifest.dependencies, 'dsh-purge-community': manifest.version ?? '1.9.12' }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
}
