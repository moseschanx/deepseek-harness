/** The `cua` action row and its dictionaries register with, and leave with, the owning plugin. */
import assert from 'node:assert/strict'
import { Context, Service } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { expect, it, vi } from 'vitest'
import { CuaActionRow, type CuaActionRowFace } from '../src/client/actions/ActionRow.tsx'
import { NS } from '../src/client/actions/locales.ts'
import { registerCuaActionRows } from '../src/client/actions/register.ts'

async function fixture(): Promise<Context> {
  const ctx = new Context()
  class Remote extends Service {
    constructor() { super(ctx, 'remote') }
  }
  new Remote()
  ctx.provide('locale', new LocaleRuntime(ctx))
  await ctx.use(SlotRegistry)
  ctx.slots.register({ name: 'root', children: {
    'tool.call.toolview': { kind: 'keyed', scope: 'session' },
  } } as never, () => null)
  return ctx
}

function faceOf(value: Record<string, unknown>): asserts value is Record<string, unknown> & CuaActionRowFace {
  assert(typeof value.hooks === 'object' && value.hooks !== null && 'cuaHost' in value.hooks)
}

const hostOf = (ctx: Context) => {
  const face = ctx.slots.entries('tool.call.toolview').find(candidate => candidate.options.key === 'cua')!.inject!()
  faceOf(face)
  return face.hooks.cuaHost
}

it('registers the cua toolview and removes it with the plugin', async () => {
  const ctx = await fixture()
  try {
    const fiber = ctx.use({ inject: ['remote', 'slots', 'locale'], apply: registerCuaActionRows })
    await fiber
    const entry = ctx.slots.entries('tool.call.toolview').find(candidate => candidate.options.key === 'cua')
    expect(entry?.component).toBe(CuaActionRow)
    expect(entry?.locale).toBe(NS)
    expect(ctx.locale.bind(NS)('action.click')).toBe('Click')
    expect(hostOf(ctx).getSnapshot()).toEqual({ platform: null })
    await fiber.dispose()
    expect(ctx.slots.entries('tool.call.toolview')).toHaveLength(0)
    expect(ctx.locale.bind(NS)('action.click')).toBe('action.click')
  } finally { await ctx.fiber.dispose() }
})

it('follows the enabled native provider for the keyboard notation and keeps the last answer when a read fails', async () => {
  const ctx = await fixture()
  try {
    const enabledModules = vi.fn<Context['remote']['pluginInventory']['enabledModules']>()
      .mockResolvedValue({ ok: true, value: [
        '@deepseek-ai/dsh-cua-macos', '@deepseek-ai/dsh-cua-windows', '@deepseek-ai/dsh-cua-macos', '@deepseek-ai/dsh-cua-mcp',
      ] })
    await ctx.use((scope) => { scope.provide('remote:pluginInventory', { list: vi.fn(), enabledModules }) })
    const fiber = ctx.use({ inject: ['remote', 'slots', 'locale'], apply: registerCuaActionRows })
    await fiber
    const host = hostOf(ctx)
    await vi.waitFor(() => { expect(host.getSnapshot().platform).toBe('macos') })

    enabledModules.mockResolvedValueOnce({ ok: false, error: new RemoteError('gateway/internal', 'inventory unavailable', {}) })
    ctx.emit('connection/reset')
    enabledModules.mockRejectedValueOnce(new Error('connection closed'))
    ctx.emit('connection/reset')
    await vi.waitFor(() => { expect(enabledModules).toHaveBeenCalledTimes(3) })
    expect(host.getSnapshot().platform).toBe('macos')

    enabledModules.mockResolvedValue({ ok: true, value: ['@deepseek-ai/dsh-cua-macos', '@deepseek-ai/dsh-cua-windows'] })
    ctx.emit('connection/reset')
    await vi.waitFor(() => { expect(host.getSnapshot().platform).toBe('windows') })

    let answer!: (value: Awaited<ReturnType<typeof enabledModules>>) => void
    enabledModules.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    ctx.emit('connection/reset')
    await fiber.dispose()
    answer({ ok: true, value: [] })
    await Promise.resolve()
    expect(host.getSnapshot().platform).toBe('windows')
  } finally { await ctx.fiber.dispose() }
})

it('uses plain key names when no native provider is enabled', async () => {
  const ctx = await fixture()
  try {
    const enabledModules = vi.fn<Context['remote']['pluginInventory']['enabledModules']>()
      .mockResolvedValue({ ok: true, value: ['@deepseek-ai/dsh-cua-mcp'] })
    const list = vi.fn<Context['remote']['pluginInventory']['list']>()
    await ctx.use((scope) => { scope.provide('remote:pluginInventory', { list, enabledModules }) })
    await ctx.use({ inject: ['remote', 'slots', 'locale'], apply: registerCuaActionRows })
    await vi.waitFor(() => { expect(enabledModules).toHaveBeenCalledOnce() })
    expect(list).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(hostOf(ctx).getSnapshot()).toEqual({ platform: null })
  } finally { await ctx.fiber.dispose() }
})
