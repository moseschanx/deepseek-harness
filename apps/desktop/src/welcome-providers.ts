/** Key-authenticated providers the Desktop welcome screen can recognise and configure. */

/** Wire protocol of a model listing the Host discovery service can read. */
export type WelcomeProviderProtocol =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-generative-ai'

/** One provider the welcome API-key field probes with the pasted key. */
export interface WelcomeProvider {
  /** `llm-pi-ai` route key, or `deepseek-official` for the official DeepSeek section. */
  readonly provider: string
  /** Product name shown in the model picker. */
  readonly name: string
  /** Endpoint probed for the live model listing. */
  readonly baseURL: string
  /** Wire protocol of that listing. */
  readonly api: WelcomeProviderProtocol
  /** Stored credential reference; absent for the official DeepSeek section that owns its own reference. */
  readonly credentialRef?: string
  /** Whether the installed `llm-pi-ai` catalog ships this route. */
  readonly catalog: boolean
  /** Endpoint saved in the provider row when it differs from the installed catalog route default. */
  readonly configuredBaseURL?: string
}

/** Id fragments of models that serve no chat turn: speech, embeddings, images and rerankers. */
const NON_CHAT_MODEL = new RegExp(
  '(?:^|[-_./])(asr|tts|voice|voiceclone|voicedesign|embed|embedding|embedder|rerank|reranker'
  + '|whisper|speech|transcribe|transcription|image|images|dall|imagen|moderation'
  + '|classifier|classify|ocr|audio)(?:[-_./]|$)',
  'iu',
)

/**
 * Keep only the models that answer a chat turn. Endpoints list speech,
 * embedding and image models beside chat models, and those fail as a
 * conversation with the selected model.
 * @param models - one live listing in endpoint order.
 * @returns the chat-capable candidates in their original order.
 */
export function chatCandidates<T extends { readonly id: string }>(models: readonly T[]): readonly T[] {
  return models.filter(model => !NON_CHAT_MODEL.test(model.id))
}

/**
 * Put models the installed catalog ships first, in catalog order, so the
 * picker's first candidate is a model the engine knows how to call.
 * @param models - chat-capable live listing.
 * @param catalog - model ids the installed catalog ships for the route, when known.
 * @returns the listing with catalog models leading in catalog order.
 */
export function preferCatalog<T extends { readonly id: string }>(
  models: readonly T[], catalog: readonly string[] | undefined,
): readonly T[] {
  if (catalog === undefined || catalog.length === 0) return models
  const remaining = new Map(models.map(model => [model.id, model]))
  const known = catalog.flatMap((id) => {
    const model = remaining.get(id)
    if (model === undefined) return []
    remaining.delete(id)
    return [model]
  })
  return [...known, ...remaining.values()]
}

/**
 * Provider probes in precedence order. A key accepted by several endpoints uses
 * the first row; the profile is written under that row's route.
 */
export const WELCOME_PROVIDERS: readonly WelcomeProvider[] = [
  { provider: 'deepseek-official', name: 'DeepSeek', baseURL: 'https://api.deepseek.com', api: 'openai-completions', catalog: true },
  { provider: 'xiaomi', name: 'Xiaomi MiMo', baseURL: 'https://api.xiaomimimo.com/v1', api: 'openai-completions', credentialRef: 'XIAOMI_API_KEY', catalog: true },
  { provider: 'xiaomi-token-plan-cn', name: 'Xiaomi MiMo (Token Plan CN)', baseURL: 'https://token-plan-cn.xiaomimimo.com/v1', api: 'openai-completions', credentialRef: 'XIAOMI_TOKEN_PLAN_CN_API_KEY', catalog: true },
  { provider: 'xiaomi-token-plan-ams', name: 'Xiaomi MiMo (Token Plan AMS)', baseURL: 'https://token-plan-ams.xiaomimimo.com/v1', api: 'openai-completions', credentialRef: 'XIAOMI_TOKEN_PLAN_AMS_API_KEY', catalog: true },
  { provider: 'xiaomi-token-plan-sgp', name: 'Xiaomi MiMo (Token Plan SGP)', baseURL: 'https://token-plan-sgp.xiaomimimo.com/v1', api: 'openai-completions', credentialRef: 'XIAOMI_TOKEN_PLAN_SGP_API_KEY', catalog: true },
  { provider: 'zai', name: 'Z.ai (GLM Coding Plan)', baseURL: 'https://api.z.ai/api/coding/paas/v4', api: 'openai-completions', credentialRef: 'ZAI_API_KEY', catalog: true },
  { provider: 'zai', name: 'Z.ai (GLM)', baseURL: 'https://api.z.ai/api/paas/v4', api: 'openai-completions', credentialRef: 'ZAI_API_KEY', catalog: true, configuredBaseURL: 'https://api.z.ai/api/paas/v4' },
  { provider: 'zai-coding-cn', name: 'Z.ai (GLM Coding Plan CN)', baseURL: 'https://open.bigmodel.cn/api/coding/paas/v4', api: 'openai-completions', credentialRef: 'ZAI_CODING_CN_API_KEY', catalog: true },
  { provider: 'qwen', name: 'Qwen (DashScope)', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', api: 'openai-completions', credentialRef: 'QWEN_API_KEY', catalog: false },
  { provider: 'qwen-intl', name: 'Qwen (DashScope International)', baseURL: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', api: 'openai-completions', credentialRef: 'QWEN_INTL_API_KEY', catalog: false },
  { provider: 'qwen-token-plan', name: 'Qwen (Token Plan)', baseURL: 'https://token-plan.maas.qwencloudapi.com/compatible-mode/v1', api: 'openai-completions', credentialRef: 'QWEN_TOKEN_PLAN_API_KEY', catalog: true },
  { provider: 'qwen-token-plan-cn', name: 'Qwen (Token Plan CN)', baseURL: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1', api: 'openai-completions', credentialRef: 'QWEN_TOKEN_PLAN_CN_API_KEY', catalog: true },
  { provider: 'qwen-token-plan-individual', name: 'Qwen (Token Plan Individual)', baseURL: 'https://token-plan.maas.qwencloudapi.com/compatible-mode/v1', api: 'openai-completions', credentialRef: 'QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY', catalog: true },
  { provider: 'qwen-token-plan-individual-cn', name: 'Qwen (Token Plan Individual CN)', baseURL: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1', api: 'openai-completions', credentialRef: 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY', catalog: true },
  { provider: 'openai', name: 'OpenAI', baseURL: 'https://api.openai.com/v1', api: 'openai-responses', credentialRef: 'OPENAI_API_KEY', catalog: true },
  { provider: 'anthropic', name: 'Anthropic', baseURL: 'https://api.anthropic.com', api: 'anthropic-messages', credentialRef: 'ANTHROPIC_API_KEY', catalog: true },
  { provider: 'google', name: 'Google Gemini', baseURL: 'https://generativelanguage.googleapis.com/v1beta', api: 'google-generative-ai', credentialRef: 'GEMINI_API_KEY', catalog: true },
  { provider: 'meta', name: 'Meta (Muse)', baseURL: 'https://api.meta.ai/v1', api: 'openai-responses', credentialRef: 'META_API_KEY', catalog: true },
  { provider: 'moonshotai', name: 'Moonshot (Kimi)', baseURL: 'https://api.moonshot.ai/v1', api: 'openai-completions', credentialRef: 'MOONSHOT_API_KEY', catalog: true },
  { provider: 'moonshotai-cn', name: 'Moonshot (Kimi CN)', baseURL: 'https://api.moonshot.cn/v1', api: 'openai-completions', credentialRef: 'MOONSHOT_API_KEY', catalog: true },
  { provider: 'kimi-coding', name: 'Kimi (Coding)', baseURL: 'https://api.kimi.com/coding/v1', api: 'openai-completions', credentialRef: 'KIMI_API_KEY', catalog: true },
  { provider: 'minimax', name: 'MiniMax', baseURL: 'https://api.minimax.io/anthropic', api: 'anthropic-messages', credentialRef: 'MINIMAX_API_KEY', catalog: true },
  { provider: 'minimax-cn', name: 'MiniMax CN', baseURL: 'https://api.minimaxi.com/anthropic', api: 'anthropic-messages', credentialRef: 'MINIMAX_CN_API_KEY', catalog: true },
  { provider: 'groq', name: 'Groq', baseURL: 'https://api.groq.com/openai/v1', api: 'openai-completions', credentialRef: 'GROQ_API_KEY', catalog: true },
  { provider: 'xai', name: 'xAI', baseURL: 'https://api.x.ai/v1', api: 'openai-responses', credentialRef: 'XAI_API_KEY', catalog: true },
  { provider: 'openrouter', name: 'OpenRouter', baseURL: 'https://openrouter.ai/api/v1', api: 'openai-completions', credentialRef: 'OPENROUTER_API_KEY', catalog: true },
  { provider: 'together', name: 'Together AI', baseURL: 'https://api.together.ai/v1', api: 'openai-completions', credentialRef: 'TOGETHER_API_KEY', catalog: true },
  { provider: 'fireworks', name: 'Fireworks AI', baseURL: 'https://api.fireworks.ai/inference', api: 'openai-completions', credentialRef: 'FIREWORKS_API_KEY', catalog: true },
  { provider: 'cerebras', name: 'Cerebras', baseURL: 'https://api.cerebras.ai/v1', api: 'openai-completions', credentialRef: 'CEREBRAS_API_KEY', catalog: true },
  { provider: 'nvidia', name: 'NVIDIA', baseURL: 'https://integrate.api.nvidia.com/v1', api: 'openai-completions', credentialRef: 'NVIDIA_API_KEY', catalog: true },
  { provider: 'huggingface', name: 'Hugging Face', baseURL: 'https://router.huggingface.co/v1', api: 'openai-completions', credentialRef: 'HF_TOKEN', catalog: true },
  { provider: 'baseten', name: 'Baseten', baseURL: 'https://inference.baseten.co/v1', api: 'openai-completions', credentialRef: 'BASETEN_API_KEY', catalog: true },
  { provider: 'ant-ling', name: 'Ant Ling', baseURL: 'https://api.ant-ling.com/v1', api: 'openai-completions', credentialRef: 'ANT_LING_API_KEY', catalog: true },
]
