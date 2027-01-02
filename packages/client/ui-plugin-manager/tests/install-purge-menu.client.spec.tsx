// @vitest-environment jsdom
import { allowAllAccess, bindSnapshotSelector, contextMenuHook, responsiveHooks, themeHooks } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentProps } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { Menu, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { InstallPurgeMenuItem, PURGE_SPEC, PURGE_VERSION } from '../src/client/InstallPurgeMenuItem.tsx'
import type { PluginManagerState } from '../src/client/manager-store.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)
const translations: ReadonlyMap<string, string> = new Map(Object.entries(en))

function unusedHook(): never {
  throw new Error('Install dsh-purge does not read this slot source')
}

function view(options: { brand?: string; status?: PluginManagerState['status'] } = {}) {
  const brand = options.brand ?? 'Agent Harness'
  const pluginManager = createSnapshotStore<PluginManagerState>({
    status: options.status ?? 'ready', refreshStatus: 'idle', refreshProgress: null, packages: [], busy: [],
    notice: null, install: { phase: 'idle' } as PluginManagerState['install'], confirm: null, highlight: null,
    versions: {}, update: null,
  })
  const installPurge = vi.fn()
  const onDismiss = vi.fn()
  const props: ComponentProps<typeof InstallPurgeMenuItem> = {
    t: key => (key === 'installGuideSafety' ? `They can damage ${brand}.` : translations.get(key) ?? key),
    usePluginManager: bindSnapshotSelector(pluginManager),
    usePanelInfo: unusedHook, useSessions: unusedHook, useSessionStatus: unusedHook,
    useSessionRetainInfo: unusedHook, useWorkspaces: unusedHook, useResource: unusedHook,
    ...allowAllAccess, useContextMenu: contextMenuHook(), ...responsiveHooks(), ...themeHooks(),
    installPurge, onDismiss,
  }
  render(
    <Menu open items={[]} autoFocus onClose={() => {}} anchor={<button type="button">Add plugin</button>}>
      <MenuItemButton onSelect={() => {}}>Install a third-party plugin</MenuItemButton>
      <InstallPurgeMenuItem {...props} />
    </Menu>,
  )
  return { installPurge, onDismiss }
}

describe('Install dsh-purge menu item', () => {
  it('offers the shortcut only in an Agent Harness build', () => {
    const actions = view({ brand: 'Agent Harness' })
    const item = screen.getByRole('menuitem', { name: new RegExp(en.installPurge) })
    expect(item.textContent).toContain(en.installPurgeDescription)
    fireEvent.click(item)
    expect(actions.onDismiss).toHaveBeenCalledOnce()
    expect(actions.installPurge).toHaveBeenCalledOnce()

    cleanup()
    view({ brand: 'DeepSeek Harness' })
    expect(screen.queryByRole('menuitem', { name: new RegExp(en.installPurge) })).toBeNull()
  })

  it.each(['idle', 'loading', 'error', 'unavailable'] as const)('stays disabled while the plugin list is %s', (status) => {
    view({ status })
    expect(screen.getByRole('menuitem', { name: new RegExp(en.installPurge) })).toHaveProperty('disabled', true)
  })

  it('pins the 1.9.12 tarball used by the fallback install', () => {
    expect(PURGE_VERSION).toBe('1.9.12')
    expect(PURGE_SPEC).toBe('https://github.com/moseschanx/dsh-purge/releases/download/v1.9.12/dsh-purge-community-1.9.12.tgz')
  })
})
