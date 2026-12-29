/** Brand only the private macOS staging tree, before the runtime inventory and ASAR are sealed. */

import { cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SHIPPED_LOCALE_IDS } from '../../../scripts/shipped-locales.ts'
import { AGENT_HARNESS, type DesktopTargetBuildPaths } from './desktop-build-paths.mjs'

const { name } = AGENT_HARNESS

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
    writeFileSync(join(shell, 'lib', file), agentHarnessCopy(source, false))
  }
  cpSync(join(desktop, 'renderer'), join(shell, 'renderer'), { recursive: true })

  const modules = join(paths.dsh, 'node_modules', '@deepseek-ai')
  const common = 'dsh-client-locale/lib/client.js'
  // These Host modules present permission prompts, activity overlays, errors, OAuth consent
  // and CLI help. Keep model prompts and project references in other modules intact.
  const ui = globSync([
    'dsh-*/lib/client.js', 'dsh-*/locale/*.json', 'dsh-*/package.json',
    'dsh-{app-boot,client-ui-connectors,cua,cua-animations,llm-deepseek,mcp-account,mcp-client}/lib/index.js',
    'dsh-{exec-host,exec-host-ssh,plugin-manager,session-persistence-sqlite}/lib/index.js',
    'dsh-experimental-inspector/lib/worker.js',
    'dsh/lib/{bin,plugin}-*.js',
    'dsh-web-app/lib/startup.js',
  ], { cwd: modules })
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

  const launcher = join(paths.runtime, 'cli/bin/dsh')
  writeFileSync(launcher, readFileSync(join(desktop, 'cli/dsh'), 'utf8')
    .replace('MacOS/DeepSeek Harness', `MacOS/${name}`)
    .replace('ELECTRON_RUN_AS_NODE=1 exec', 'DSH_HOME="$HOME/.dsh-agent-harness" ELECTRON_RUN_AS_NODE=1 exec'))
}
