/**
 * The model providers a creator can run an AI agent on, with their own API key. Only these fixed hosts are ever called,
 * so a creator cannot point the platform at an arbitrary URL. Shared by the Studio form (browser) and the server.
 */
export const MODEL_PROVIDERS = [
  {
    id: "gemini",
    name: "Google Gemini",
    protocol: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    models: ["gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-3.5-flash-lite", "gemini-2.5-flash-lite", "gemini-2.5-flash"],
    customModels: false,
    keyHint: "A free key from Google AI Studio (starts with AIza)",
    keyPattern: "^AIza[0-9A-Za-z_-]{35}$",
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    models: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"],
    customModels: false,
    keyHint: "An Anthropic API key from the Claude Console (starts with sk-ant-)",
    keyPattern: "^sk-ant-[A-Za-z0-9_-]{20,}$",
  },
  {
    id: "openai",
    name: "OpenAI",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    models: [],
    customModels: true,
    keyHint: "An OpenAI API key (starts with sk-)",
    keyPattern: "^sk-[A-Za-z0-9_-]{20,}$",
  },
  {
    id: "openrouter",
    name: "OpenRouter (many models, one key)",
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    models: [],
    customModels: true,
    keyHint: "An OpenRouter API key (starts with sk-or-)",
    keyPattern: "^sk-or-[A-Za-z0-9_-]{20,}$",
  },
] as const;

export type ModelProviderId = (typeof MODEL_PROVIDERS)[number]["id"];
export const MODEL_PROVIDER_IDS = MODEL_PROVIDERS.map((p) => p.id) as [ModelProviderId, ...ModelProviderId[]];
export const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,79}$/;

export function modelProvider(id: string) {
  return MODEL_PROVIDERS.find((p) => p.id === id) ?? null;
}

/** Why a provider/model/key combination cannot be used, or null when it can (the key may be left out to keep a saved one). */
export function modelChoiceError(providerId: string, model: string, key: string | undefined): string | null {
  const p = modelProvider(providerId);
  if (!p) return "Choose the model provider your agent runs on.";
  if (!model) return "Choose a model.";
  if (!p.customModels && !(p.models as readonly string[]).includes(model)) return `Choose one of the ${p.name} models.`;
  if (p.customModels && !MODEL_ID_PATTERN.test(model)) return "Enter the model ID exactly as your provider lists it.";
  if (key && !new RegExp(p.keyPattern).test(key.trim())) return `That does not look like ${p.keyHint.replace(/^An? /, "an ").replace(/ \(.*\)$/, "")}.`;
  return null;
}
