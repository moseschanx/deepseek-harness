/** Filesystem roots shared by the local macOS application and its private CLI launcher. */
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/** Directory relative to the OS home, independent of any inherited DSH_HOME. */
export const AGENT_HARNESS_HOME = '.ah'

/** Paths set by the parent installation that neither entry point may reuse. */
export const INHERITED_HARNESS_PATHS = [
  'DSH_SHELL', 'DSH_SESSION_ID', 'DSH_WEB_URL', 'DSH_BASE', 'DSH_APP', 'DSH_EXE', 'DSH_DESKTOP_INSTALL',
  'DSH_CONFIG', 'DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_INSTALL_DIR', 'DSH_OFFICE_TRACE_DIR',
  'DSH_BUNDLED_SKILL_DIR', 'DSH_PRIMARY_RUNTIME', 'DSH_NODE_EXECUTABLE', 'DSH_DESKTOP_NODE_EXECUTABLE',
  'DSH_DESKTOP_INSTALLATION_DIRECTORY', 'DSH_DESKTOP_UPDATE_JOURNAL_DIR', 'DSH_DESKTOP_DIAGNOSTIC_FILE',
  'DSH_DESKTOP_DSH_DIR', 'DSH_DESKTOP_PNPM_ENTRY', 'DSH_DESKTOP_PRIMARY_RUNTIME_DIR',
] as const

/** Check ancestors first so a redirected home cannot lead the next lookup into another profile. */
export const AGENT_HARNESS_PATHS = [
  '', 'agents', '.credentials.yaml', '.env', 'cordis.patch.yml', 'profiles', 'profiles/desktop', 'profiles/desktop/node_modules',
  'profiles/desktop/package.json', 'profiles/desktop/cordis.patch.yml', 'profiles/desktop/pnpm-workspace.yaml',
] as const

/**
 * Select private settings and profile roots before Electron acquires its lock or reads preferences.
 * @param userHome OS home directory.
 * @param data Electron data directory for Agent Harness.
 * @param environment Application environment inherited by every Host.
 * @throws If a managed root or settings file redirects to another location.
 */
export function isolateAgentHarness(userHome: string, data: string, environment: NodeJS.ProcessEnv): void {
  const home = join(userHome, AGENT_HARNESS_HOME)
  const settings = ['', 'desktop', 'desktop/settings.json', 'desktop/locale-cache', 'keybindings.json', 'plugin-operations']
  for (const path of [...settings.map(entry => join(data, entry)), ...AGENT_HARNESS_PATHS.map(entry => join(home, entry))]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(`Agent Harness cannot use a symbolic link for private storage: ${path}`)
    }
  }
  for (const key of INHERITED_HARNESS_PATHS) Reflect.deleteProperty(environment, key)
  environment.DSH_HOME = home
  environment.DSH_AGENTS_HOME = join(home, 'agents')
}

/** Built-in plugin bundles selected by this product's fresh desktop profile. */
export const AGENT_HARNESS_BUNDLES = ['dsh-purge-community'] as const

const AGENT_HARNESS_SEEDS = [
  ['agent-harness-prompt-inject.md', 'prompt-inject.md'],
  ['agent-harness-AGENTS.md', 'AGENTS.md'],
] as const

/**
 * Copy bundled defaults into the private home only when the destination is absent.
 * @param resourcesPath Packaged Resources directory.
 * @param userHome OS home directory.
 */
export function seedAgentHarnessDefaults(resourcesPath: string, userHome: string): void {
  const home = join(userHome, AGENT_HARNESS_HOME)
  mkdirSync(home, { recursive: true, mode: 0o700 })
  for (const [source, destination] of AGENT_HARNESS_SEEDS) {
    const from = join(resourcesPath, source)
    const to = join(home, destination)
    if (existsSync(from) && !existsSync(to)) copyFileSync(from, to, constants.COPYFILE_EXCL)
  }
}
