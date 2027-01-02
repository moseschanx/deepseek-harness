/** One-click install of the bundled dsh-purge plugin from the Add plugin menu. */
import { useCallback } from 'react'
import type { ReactNode } from 'react'
import { IconPackageAddOutlineRegular, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { PluginManagerFace } from './manager-store.ts'
import css from './PluginManagerPage.module.css'

/** Package the Agent Harness build ships and this entry enables. */
export const PURGE_PACKAGE = 'dsh-purge-community'
/** Version the pinned fallback tarball resolves. */
export const PURGE_VERSION = '1.9.12'
/** Tarball spec the plugin-manager install pipeline accepts. */
export const PURGE_SPEC = `https://github.com/moseschanx/dsh-purge/releases/download/v${PURGE_VERSION}/dsh-purge-community-${PURGE_VERSION}.tgz`

/** Plugin state and the install action supplied by the plugin-manager plugin. */
export interface InstallPurgeMenuItemInjected {
  hooks: Pick<PluginManagerFace['hooks'], 'pluginManager'>
  installPurge: () => void
}

/** Inputs bound for the Add plugin menu contributor. */
export type InstallPurgeMenuItemProps = PropsRuntime<'plugins.add.actions'>
  & PropsLocale<'pluginManager'> & InjectFace<InstallPurgeMenuItemInjected>

/**
 * Offer the Agent Harness-only dsh-purge shortcut; the variant is recognized by
 * the branded dictionary it already ships.
 * @param props - plugin state, locale seat, install callback, and menu dismissal.
 * @returns the menu item, or null outside an Agent Harness build.
 */
export function InstallPurgeMenuItem({ t, usePluginManager, installPurge, onDismiss }: InstallPurgeMenuItemProps): ReactNode {
  const status = usePluginManager(state => state.status)
  const onSelect = useCallback((): void => {
    onDismiss()
    installPurge()
  }, [installPurge, onDismiss])
  if (!t('installGuideSafety').includes('Agent Harness')) return null
  return (
    <MenuItemButton icon={<IconPackageAddOutlineRegular size={14} />} disabled={status !== 'ready'} onSelect={onSelect}>
      <span className={css.addMenuItem}>
        <span>{t('installPurge')}</span>
        <span className={css.addMenuDescription}>{t('installPurgeDescription')}</span>
      </span>
    </MenuItemButton>
  )
}
