/** Native onboarding reuses authenticated Web RPC and never reads credential values. */
import { describe, expect, it, vi } from 'vitest'
import { connectDesktopWelcome } from '../src/welcome-backend.ts'

interface ProbeRequest {
  provider?: string
  baseURL?: string
  api?: string
  apiKey?: string
}

interface RpcArgs {
  ref?: string
  value?: string
  refs?: string[]
  ns?: string
  ops?: unknown[]
  selection?: { provider: string; model: string }
  settingsNs?: string
  request?: ProbeRequest
}

function transport(preference?: string) {
  const keys = new Map<string, string>()
  const calls: { method: string; args: RpcArgs }[] = []
  const namespaces = [
    { ns: 'llm-deepseek', value: { apiKeyEnv: 'CUSTOM_DEEPSEEK_KEY' } },
    { ns: 'llm-pi-ai', value: { profiles: { example: { apiKeyEnv: 'EXAMPLE_API_KEY' } } } },
    { ns: 'locale', value: preference === undefined ? {} : { preference } },
  ]
  let discoveryAnswer = (request: ProbeRequest): unknown => request.baseURL === 'https://api.deepseek.com'
    ? [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }]
    : undefined
  const send = vi.fn<NonNullable<Parameters<typeof connectDesktopWelcome>[2]>>(async (_input, init) => {
    const { rpcId, method, payload } = JSON.parse(init!.body as string) as {
      rpcId: string
      method: string
      payload: { args: RpcArgs }
    }
    const args = payload.args
    calls.push({ method, args })
    let value: unknown
    let ok = true
    if (method === 'account/getState') value = { links: { usageUrl: 'http://localhost/usage', topUpUrl: 'http://localhost/top_up' }, status: 'signed-out', attempt: null }
    else if (method === 'settings/describe') value = { namespaces }
    else if (method === 'llm/listConfigurableProviders') value = [{ settingsNs: 'llm-pi-ai', settingsPath: ['profiles', 'example'] }]
    else if (method === 'llm/discoverModels') {
      value = discoveryAnswer(args.request ?? {})
      ok = value !== undefined
      if (!ok) value = undefined
    } else if (method === 'settings/mutate') value = { ns: args.ns, value: {}, revision: 1 }
    else if (method === 'models/saveDefault') value = undefined
    else if (method === 'productAnalytics/enabled') value = true
    else if (method === 'productAnalytics/report') value = undefined
    else if (method === 'credentials/set') keys.set(args.ref ?? 'undefined', args.value ?? '')
    else if (method === 'credentials/describe') value = Object.fromEntries((args.refs ?? []).map(ref => [ref, { configured: keys.has(ref), writable: true }]))
    else throw new Error(`unexpected RPC ${method}`)
    return Response.json(ok
      ? { type: 'server-response', rpcId, result: { ok: true, value } }
      : { type: 'server-response', rpcId, result: { ok: false, error: { code: 'llm/model-discovery-rejected', message: 'refused' } } })
  })
  return { send, keys, namespaces, calls, discover: (answer: (request: ProbeRequest) => unknown) => { discoveryAnswer = answer } }
}

const url = 'http://127.0.0.1:19387/'
const cookie = 'dsh-auth-fixture=signed'

describe('desktop welcome Web operations', () => {
  it.each(['light', 'dark', 'system'] as const)('reads the live %s theme in the existing settings request', async (preference) => {
    const host = transport()
    host.namespaces.push({ ns: 'ui-theme', value: { preference } })
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.read()).toMatchObject({ themePreference: preference })
    expect(host.send.mock.calls.filter(([input]) => input.endsWith('/api/settings/describe'))).toHaveLength(1)
    host.namespaces.find(item => item.ns === 'ui-theme')!.value.preference = 'system'
    expect(await backend.read()).toMatchObject({ themePreference: 'system' })
  })

  it('falls back for an invalid optional theme without blocking startup metadata', async () => {
    const host = transport()
    host.namespaces.push({ ns: 'ui-theme', value: { preference: 'invalid' } })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(await connectDesktopWelcome(url, cookie, host.send).read()).toMatchObject({ themePreference: 'system' })
      expect(warn).toHaveBeenCalledOnce()
    } finally { warn.mockRestore() }
  })

  it('authenticates with the explicit Host cookie and stores only through the configured credential reference', async () => {
    const host = transport()
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.analyticsEnabled()).toBe(true)
    expect(await backend.save('sk-example')).toEqual({ ok: true, done: true })
    expect(host.keys.get('CUSTOM_DEEPSEEK_KEY')).toBe('sk-example')
    expect(await backend.read()).toEqual({ loggedIn: false, hasApiKey: true, writable: true, localePreference: null, themePreference: 'system' })
    for (const [input, init] of host.send.mock.calls) {
      expect(input).toMatch(/^http:\/\/127\.0\.0\.1:19387\/api\//u)
      expect(init).toMatchObject({ redirect: 'error', headers: { cookie } })
      expect(init).not.toHaveProperty('credentials')
    }
  })

  it('reads the explicit language preference and recognizes another provider key', async () => {
    const host = transport('zh')
    host.keys.set('EXAMPLE_API_KEY', 'sk-other')
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.read()).toMatchObject({ localePreference: 'zh', hasApiKey: true })
    host.keys.clear()
    expect(await backend.read()).toMatchObject({ hasApiKey: false })
    expect(host.send.mock.calls.every(([, init]) => !(init?.body as string | undefined)?.includes('credentials/set'))).toBe(true)
  })

  it('reads language without querying account or model providers', async () => {
    const host = transport('zh')
    const backend = connectDesktopWelcome(url, cookie, host.send)
    host.send.mockClear()
    expect(await backend.readLocalePreference()).toBe('zh')
    expect(host.send).toHaveBeenCalledOnce()
    expect(host.send.mock.calls[0]![0]).toContain('/api/settings/describe')
  })

  it('allows profiles without the official provider and retains custom key detection', async () => {
    const host = transport()
    host.namespaces.splice(0, 1)
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.read()).toMatchObject({ hasApiKey: false, writable: false })
    host.keys.set('EXAMPLE_API_KEY', 'custom-key')
    expect(await backend.read()).toMatchObject({ hasApiKey: true, writable: false })
    expect(await backend.save('official-key')).toEqual({ ok: false })
    expect(host.keys.has('undefined')).toBe(false)
  })

  it('detects a Xiaomi key and lists only its live chat models before any write', async () => {
    const host = transport()
    const live = [
      { id: 'mimo-v2.5-asr', name: 'MiMo-V2.5-ASR' },
      { id: 'mimo-v2.5-tts', name: 'MiMo-V2.5-TTS' },
      { id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash' },
      { id: 'mimo-v2.6-pro', name: 'MiMo-V2.6-Pro' },
    ]
    host.discover(request => request.baseURL === 'https://api.xiaomimimo.com/v1' ? live : undefined)
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.save('sk-xiaomi')).toEqual({
      ok: true, done: false,
      choice: {
        index: 1, name: 'Xiaomi MiMo',
        models: [
          { id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash' },
          { id: 'mimo-v2.6-pro', name: 'MiMo-V2.6-Pro' },
        ],
      },
    })
    expect(host.keys.size).toBe(0)
    expect(host.calls.some(call => call.method === 'settings/mutate')).toBe(false)
  })

  it('puts installed catalog models first for the default choice', async () => {
    const host = transport()
    const live = [
      { id: 'mimo-v2.6-pro', name: 'MiMo-V2.6-Pro' },
      { id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash' },
    ]
    host.discover(request => request.provider === 'xiaomi'
      ? [{ id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash' }]
      : request.baseURL === 'https://api.xiaomimimo.com/v1' ? live : undefined)
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.save('sk-xiaomi')).toMatchObject({
      ok: true, done: false,
      choice: {
        models: [
          { id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash' },
          { id: 'mimo-v2.6-pro', name: 'MiMo-V2.6-Pro' },
        ],
      },
    })
  })

  it('stores the Xiaomi key, provider row and chosen default model after the choice', async () => {
    const host = transport()
    const live = [
      { id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash' },
      { id: 'mimo-v2.6-pro', name: 'MiMo-V2.6-Pro' },
    ]
    host.discover(request => request.baseURL === 'https://api.xiaomimimo.com/v1' ? live : undefined)
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.save('sk-xiaomi', 1, 'mimo-v2.6-pro')).toEqual({ ok: true, done: true })
    expect(host.keys.get('XIAOMI_API_KEY')).toBe('sk-xiaomi')
    const write = host.calls.find(call => call.method === 'settings/mutate')
    expect(write?.args).toMatchObject({
      ns: 'llm-pi-ai',
      ops: [{
        op: 'set',
        path: ['providers', 'xiaomi'],
        value: { apiKeyEnv: 'XIAOMI_API_KEY', models: live.map(model => ({ id: model.id, name: model.name })) },
      }],
    })
    expect(host.calls.find(call => call.method === 'models/saveDefault')?.args).toEqual({
      selection: { provider: 'xiaomi', model: 'mimo-v2.6-pro' },
    })
  })

  it('rejects a chosen model the live listing does not name without storing anything', async () => {
    const host = transport()
    host.discover(request => request.baseURL === 'https://api.xiaomimimo.com/v1'
      ? [{ id: 'mimo-v2.6-flash', name: 'MiMo-V2.6-Flash' }] : undefined)
    const backend = connectDesktopWelcome(url, cookie, host.send)
    expect(await backend.save('sk-xiaomi', 1, 'unknown-model')).toEqual({ ok: false })
    expect(host.keys.size).toBe(0)
    expect(host.calls.some(call => call.method === 'settings/mutate')).toBe(false)
  })

  it('writes a declared route with its own protocol and endpoint', async () => {
    const host = transport()
    host.discover(request => request.baseURL === 'https://dashscope.aliyuncs.com/compatible-mode/v1'
      ? [{ id: 'qwen3-max', name: 'qwen3-max' }] : undefined)
    const backend = connectDesktopWelcome(url, cookie, host.send)
    const first = await backend.save('sk-qwen')
    expect(first).toMatchObject({ ok: true, done: false, choice: { name: 'Qwen (DashScope)' } })
    expect(await backend.save('sk-qwen', 8, 'qwen3-max')).toEqual({ ok: true, done: true })
    expect(host.calls.find(call => call.method === 'settings/mutate')?.args).toMatchObject({
      ops: [{
        path: ['providers', 'qwen'],
        value: {
          apiKeyEnv: 'QWEN_API_KEY', api: 'openai-completions',
          baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
          displayName: 'Qwen (DashScope)',
          models: [{ id: 'qwen3-max', name: 'qwen3-max' }],
        },
      }],
    })
  })

  it.each(['', 'bad key', 'key\n'])('rejects malformed keys without contacting a provider: %s', async (value) => {
    const host = transport()
    const backend = connectDesktopWelcome(url, cookie, host.send)
    host.send.mockClear()
    expect(await backend.save(value)).toEqual({ ok: false })
    expect(host.send).not.toHaveBeenCalled()
  })

  it('keeps provider diagnostics out of failures and rejects unmatched RPC envelopes', async () => {
    const host = transport()
    const backend = connectDesktopWelcome(url, cookie, host.send)
    host.send.mockRejectedValueOnce(new Error('private credential sk-must-not-leak'))
    expect(await backend.save('sk-example')).toEqual({ ok: false })
    host.send.mockResolvedValueOnce(Response.json({ type: 'server-response', rpcId: 'other', result: { ok: true } }))
    await expect(backend.read()).rejects.toThrow('Web RPC failed')
  })

  it('submits native analytics through authenticated RPC with a bounded request', async () => {
    const host = transport()
    const backend = connectDesktopWelcome(url, cookie, host.send)
    const event = { eventName: 'desktop_app_launch' as const, timestamp: 100, attributes: {} }
    await backend.report(event)
    const [input, init] = host.send.mock.calls.at(-1)!
    expect(input).toBe('http://127.0.0.1:19387/api/productAnalytics/report')
    expect(init?.headers).toMatchObject({ cookie })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(init!.body as string)).toMatchObject({ payload: { args: { event } } })
  })
})
