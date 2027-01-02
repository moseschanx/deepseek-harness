import type { ProductEvent } from '@deepseek-ai/dsh-client-product-analytics/types'
/** Native welcome operations using the shared Web authentication and RPC APIs. */

import { randomUUID } from 'node:crypto'
import type { WelcomeDetectedModel, WelcomeSaveResult } from './welcome-api.ts'
import { chatCandidates, preferCatalog, WELCOME_PROVIDERS, type WelcomeProvider } from './welcome-providers.ts'
import { desktopAccountBackend, type DesktopAccountBackend } from './account-backend.ts'

/** Metadata needed before the native entry or workspace becomes visible. */
export interface WelcomeState {
  readonly loggedIn: boolean
  readonly hasApiKey: boolean
  readonly writable: boolean
  readonly localePreference: string | null
  /** Effective Host theme preference; absent or invalid optional theme settings use system appearance. */
  readonly themePreference: 'light' | 'dark' | 'system'
}

/** Narrow operations available to the native welcome flow. */
export interface DesktopWelcomeBackend {
  /** @returns the current Host policy; every read observes live configuration. */
  analyticsEnabled(): Promise<boolean>
  readonly account: DesktopAccountBackend
  /** @param event - desktop-owned fields. @returns after local Host intake. */
  report(event: ProductEvent): Promise<void>
  /** @returns Configured-key presence and the shared language and theme preferences, without credential values. */
  read(): Promise<WelcomeState>
  /** @returns The saved UI language without account or provider requests. */
  readLocalePreference(): Promise<string | null>
  /**
   * Detect the key's provider, list its live models, and store the selected
   * model's key, provider row and default selection.
   * @param apiKey - User-entered provider key.
   * @param choice - Provider table index an earlier detection call returned.
   * @param model - Model id chosen from that provider's detected list.
   * @returns A safe outcome without provider diagnostics.
   */
  save(apiKey: string, choice?: number, model?: string): Promise<WelcomeSaveResult>
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Connect the native HTTP client to the Desktop Host; every request sends `cookie` explicitly and uses no cookie jar.
 * @param hostUrl - URL of the running Desktop Host; only its origin is used.
 * @param cookie - Desktop-private authentication header for this owned Host.
 * @param send - HTTP client for Host requests.
 * @returns metadata reads and write-only credential operations over standard RPC.
 */
export function connectDesktopWelcome(
  hostUrl: string,
  cookie: string,
  send: (input: string, init?: RequestInit) => Promise<Response> = fetch,
): DesktopWelcomeBackend {
  const origin = new URL(hostUrl).origin
  const invoke = async (
    request: { namespace: string; method: string; args: Record<string, unknown> },
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const rpcId = randomUUID()
    const method = `${request.namespace}/${request.method}`
    const response = await send(new URL(`/api/${method}`, origin).href, {
      method: 'POST', redirect: 'error', ...(signal === undefined ? {} : { signal }),
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: request.args } }),
    })
    if (!response.ok) throw new Error('desktop welcome: Web request failed')
    const envelope: unknown = await response.json()
    if (!record(envelope) || envelope.type !== 'server-response' || envelope.rpcId !== rpcId
      || !record(envelope.result) || envelope.result.ok !== true) {
      throw new Error('desktop welcome: Web RPC failed')
    }
    return envelope.result.value
  }
  const account = desktopAccountBackend(origin, invoke, cookie)
  const settingsAndReference = async () => {
    const settings = await invoke({ namespace: 'settings', method: 'describe', args: {} })
    if (!record(settings) || !Array.isArray(settings.namespaces)) throw new Error('desktop welcome: missing settings namespaces')
    const official: unknown = settings.namespaces.find((item: unknown) => record(item) && item.ns === 'llm-deepseek')
    if (official === undefined) return { settings: { namespaces: settings.namespaces }, ref: undefined }
    if (!record(official) || !record(official.value) || typeof official.value.apiKeyEnv !== 'string') {
      throw new Error('desktop welcome: missing official DeepSeek credential reference')
    }
    return { settings: { namespaces: settings.namespaces }, ref: official.value.apiKeyEnv }
  }
  const localePreference = (namespaces: unknown[]): string | null => {
    const locale: unknown = namespaces.find((item: unknown) => record(item) && item.ns === 'locale')
    if (!record(locale) || !record(locale.value)
      || (locale.value.preference !== undefined && typeof locale.value.preference !== 'string')) {
      throw new Error('desktop welcome: invalid locale preference')
    }
    return locale.value.preference ?? null
  }
  const themePreference = (namespaces: unknown[]): WelcomeState['themePreference'] => {
    const theme = namespaces.find(item => record(item) && item.ns === 'ui-theme')
    if (theme === undefined) return 'system'
    const preference = record(theme) && record(theme.value) ? theme.value.preference : undefined
    if (preference === 'light' || preference === 'dark' || preference === 'system') return preference
    console.warn('desktop appearance: invalid Host theme preference; using system appearance')
    return 'system'
  }
  const read = async (): Promise<WelcomeState> => {
    const { settings, ref } = await settingsAndReference()
    const providers = await invoke({ namespace: 'llm', method: 'listConfigurableProviders', args: {} })
    if (!Array.isArray(providers)) throw new Error('desktop welcome: invalid provider directory')
    const namespaces = settings.namespaces
    const refs = providers.flatMap((provider: unknown) => {
      if (!record(provider) || typeof provider.settingsNs !== 'string' || !Array.isArray(provider.settingsPath)) {
        throw new Error('desktop welcome: invalid provider settings address')
      }
      const namespace: unknown = namespaces.find((item: unknown) => record(item) && item.ns === provider.settingsNs)
      let value: unknown = record(namespace) ? namespace.value : undefined
      for (const key of provider.settingsPath as unknown[]) {
        if (typeof key !== 'string') throw new Error('desktop welcome: invalid provider settings path')
        value = record(value) ? value[key] : undefined
      }
      return record(value) && typeof value.apiKeyEnv === 'string' ? [value.apiKeyEnv] : []
    })
    const unique = [...new Set([...(ref === undefined ? [] : [ref]), ...refs])]
    const states: Record<string, unknown> = {}
    // credentials.describe accepts at most 64 references per request.
    for (let offset = 0; offset < unique.length; offset += 64) {
      const batch = await invoke({ namespace: 'credentials', method: 'describe', args: { refs: unique.slice(offset, offset + 64) } })
      if (!record(batch)) throw new Error('desktop welcome: invalid credential metadata')
      Object.assign(states, batch)
    }
    if (ref !== undefined && !record(states[ref])) throw new Error('desktop welcome: missing credential metadata')
    return {
      loggedIn: (await account.state()).status === 'credential-stored',
      hasApiKey: Object.values(states).some(value => record(value) && value.configured === true),
      writable: ref !== undefined && record(states[ref]) && states[ref].writable === true,
      localePreference: localePreference(namespaces),
      themePreference: themePreference(namespaces),
    }
  }
  const PROBE_TIMEOUT_MS = 6_000
  const probeProvider = async (provider: WelcomeProvider, apiKey: string): Promise<readonly WelcomeDetectedModel[] | undefined> => {
    try {
      const value = await invoke({
        namespace: 'llm', method: 'discoverModels',
        args: { settingsNs: 'llm-pi-ai', request: { baseURL: provider.baseURL, api: provider.api, apiKey } },
      }, AbortSignal.timeout(PROBE_TIMEOUT_MS))
      if (!Array.isArray(value)) return undefined
      const models = value.flatMap((entry: unknown): WelcomeDetectedModel[] => {
        if (!record(entry) || typeof entry.id !== 'string' || entry.id.length === 0) return []
        return [{ id: entry.id, name: typeof entry.name === 'string' && entry.name.length > 0 ? entry.name : entry.id }]
      })
      const chat = chatCandidates(models)
      return chat.length === 0 ? undefined : chat
    } catch {
      // A probe refusal on one provider does not decide the key's owner.
      return undefined
    }
  }
  const catalogIds = async (provider: WelcomeProvider): Promise<readonly string[] | undefined> => {
    if (!provider.catalog || provider.credentialRef === undefined) return undefined
    try {
      const value = await invoke({
        namespace: 'llm', method: 'discoverModels',
        args: { settingsNs: 'llm-pi-ai', request: { provider: provider.provider } },
      }, AbortSignal.timeout(PROBE_TIMEOUT_MS))
      if (!Array.isArray(value)) return undefined
      return value.flatMap((entry: unknown) => record(entry) && typeof entry.id === 'string' ? [entry.id] : [])
    } catch {
      return undefined
    }
  }
  const detectedModels = async (
    provider: WelcomeProvider, models: readonly WelcomeDetectedModel[],
  ): Promise<readonly WelcomeDetectedModel[]> => preferCatalog(models, await catalogIds(provider))
  const detectProvider = async (apiKey: string): Promise<{ index: number; models: readonly WelcomeDetectedModel[] } | undefined> => {
    const results = await Promise.all(WELCOME_PROVIDERS.map(async (provider, index) => {
      const models = await probeProvider(provider, apiKey)
      return models === undefined ? undefined : { index, models }
    }))
    const found = results.find(result => result !== undefined)
    if (found === undefined) return undefined
    const provider = WELCOME_PROVIDERS[found.index]
    if (provider === undefined) return undefined
    return { index: found.index, models: await detectedModels(provider, found.models) }
  }
  const applyProvider = async (
    provider: WelcomeProvider, apiKey: string, models: readonly WelcomeDetectedModel[], model: string,
  ): Promise<void> => {
    if (provider.credentialRef === undefined) throw new Error('desktop welcome: detection returned a credential-less provider')
    await invoke({ namespace: 'credentials', method: 'set', args: { ref: provider.credentialRef, value: apiKey } })
    const profile = {
      apiKeyEnv: provider.credentialRef,
      ...provider.catalog ? {} : { api: provider.api, baseURL: provider.baseURL, displayName: provider.name },
      ...provider.configuredBaseURL === undefined ? {} : { baseURL: provider.configuredBaseURL },
      models: models.map(entry => ({ id: entry.id, name: entry.name })),
    }
    await invoke({
      namespace: 'settings', method: 'mutate',
      args: { ns: 'llm-pi-ai', ops: [{ op: 'set', path: ['providers', provider.provider], value: profile }] },
    })
    await invoke({ namespace: 'models', method: 'saveDefault', args: { selection: { provider: provider.provider, model } } })
  }
  return {
    account,
    read,
    async analyticsEnabled() {
      const enabled = await invoke({ namespace: 'productAnalytics', method: 'enabled', args: {} }, AbortSignal.timeout(1000))
      if (typeof enabled !== 'boolean') throw new Error('desktop analytics: invalid collection policy')
      return enabled
    },
    async report(event) { await invoke({ namespace: 'productAnalytics', method: 'report', args: { event } }, AbortSignal.timeout(1000)) },
    async readLocalePreference() {
      const settings = await invoke({ namespace: 'settings', method: 'describe', args: {} })
      if (!record(settings) || !Array.isArray(settings.namespaces)) throw new Error('desktop welcome: missing settings namespaces')
      return localePreference(settings.namespaces)
    },
    async save(apiKey, choice, model) {
      if (!/^[\x21-\x7e]+$/.test(apiKey)) return { ok: false }
      try {
        if (choice === undefined || model === undefined) {
          const found = await detectProvider(apiKey)
          if (found === undefined) return { ok: false }
          const provider = WELCOME_PROVIDERS[found.index]
          if (provider === undefined) return { ok: false }
          if (provider.credentialRef === undefined) {
            // The official DeepSeek section keeps its configured reference and default model.
            const { ref } = await settingsAndReference()
            if (ref === undefined) return { ok: false }
            await invoke({ namespace: 'credentials', method: 'set', args: { ref, value: apiKey } })
            return { ok: true, done: true }
          }
          return { ok: true, done: false, choice: { index: found.index, name: provider.name, models: found.models } }
        }
        const provider = WELCOME_PROVIDERS[choice]
        if (provider === undefined || provider.credentialRef === undefined) return { ok: false }
        const models = await probeProvider(provider, apiKey)
        if (models === undefined || !models.some(entry => entry.id === model)) return { ok: false }
        await applyProvider(provider, apiKey, await detectedModels(provider, models), model)
        return { ok: true, done: true }
      } catch {
        // Provider diagnostics may contain credentials; the native form owns failure copy.
        return { ok: false }
      }
    },
  }
}
