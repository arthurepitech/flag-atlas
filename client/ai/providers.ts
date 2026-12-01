// AI providers the player can bring their own key for. The browser calls the provider directly:
// the key and the requests never go through our server (see keys.ts).
import type { AiProviderId } from '../../shared/protocol.ts';

export type ProviderId = AiProviderId;

export interface Provider {
  id: ProviderId;
  name: string;
  keyHint: string;     // what a key looks like, for the placeholder
  keyUrl: string;      // where to create one
  suggested: string[]; // shown before the list is loaded
}

export const PROVIDERS: Record<ProviderId, Provider> = {
  openai: { id: 'openai', name: 'OpenAI', keyHint: 'sk-...', keyUrl: 'https://platform.openai.com/api-keys', suggested: ['gpt-5', 'gpt-5-mini', 'gpt-4.1'] },
  anthropic: { id: 'anthropic', name: 'Anthropic', keyHint: 'sk-ant-...', keyUrl: 'https://console.anthropic.com/settings/keys', suggested: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] },
  gemini: { id: 'gemini', name: 'Google Gemini', keyHint: 'AIza...', keyUrl: 'https://aistudio.google.com/apikey', suggested: ['gemini-2.5-pro', 'gemini-2.5-flash'] },
  openrouter: { id: 'openrouter', name: 'OpenRouter', keyHint: 'sk-or-...', keyUrl: 'https://openrouter.ai/keys', suggested: ['openai/gpt-5', 'anthropic/claude-opus-5-5', 'google/gemini-2.5-pro'] },
};

export const isProvider = (value: unknown): value is ProviderId => typeof value === 'string' && Object.hasOwn(PROVIDERS, value);

export interface Ask {
  provider: ProviderId;
  model: string;
  key: string;
  prompt: string;
  imagePng?: string; // base64, without the data: prefix
  signal?: AbortSignal;
}

export class ProviderError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function post(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
    // No cookie, no referrer: nothing about this site travels with the request.
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok) throw new ProviderError(res.status, `${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function get(url: string, headers: Record<string, string>): Promise<unknown> {
  const res = await fetch(url, { headers, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new ProviderError(res.status, `${res.status}`);
  return res.json();
}

const anthropicHeaders = (key: string): Record<string, string> => ({
  'x-api-key': key,
  'anthropic-version': '2023-06-01',
  // Required by Anthropic for calls made from a browser with the user's own key.
  'anthropic-dangerous-direct-browser-access': 'true',
});

type OpenAiReply = { choices?: { message?: { content?: string } }[] };
type AnthropicReply = { content?: { type: string; text?: string }[] };
type GeminiReply = { candidates?: { content?: { parts?: { text?: string }[] } }[] };

// Sends one prompt (and an optional image) and returns the text of the answer.
export async function ask({ provider, model, key, prompt, imagePng, signal }: Ask): Promise<string> {
  if (provider === 'anthropic') {
    const content: unknown[] = [];
    if (imagePng) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: imagePng } });
    content.push({ type: 'text', text: prompt });
    const reply = await post('https://api.anthropic.com/v1/messages', anthropicHeaders(key),
      { model, max_tokens: 64, messages: [{ role: 'user', content }] }, signal) as AnthropicReply;
    return reply.content?.find((part) => part.type === 'text')?.text ?? '';
  }
  if (provider === 'gemini') {
    const parts: unknown[] = [{ text: prompt }];
    if (imagePng) parts.push({ inline_data: { mime_type: 'image/png', data: imagePng } });
    const reply = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { 'x-goog-api-key': key }, { contents: [{ parts }] }, signal) as GeminiReply;
    return reply.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  }
  // OpenAI and OpenRouter share the chat completions format.
  const url = provider === 'openai' ? 'https://api.openai.com/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
  const content: unknown[] = [{ type: 'text', text: prompt }];
  if (imagePng) content.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${imagePng}` } });
  const reply = await post(url, { authorization: `Bearer ${key}` }, { model, messages: [{ role: 'user', content }] }, signal) as OpenAiReply;
  return reply.choices?.[0]?.message?.content ?? '';
}

type ModelList = { data?: { id: string; architecture?: { input_modalities?: string[] } }[]; models?: { name: string; supportedGenerationMethods?: string[] }[] };

// The models this key can use; for the flags mode the model must read images.
export async function listModels(provider: ProviderId, key: string): Promise<string[]> {
  if (provider === 'anthropic') {
    const list = await get('https://api.anthropic.com/v1/models?limit=100', anthropicHeaders(key)) as ModelList;
    return (list.data ?? []).map((m) => m.id);
  }
  if (provider === 'gemini') {
    const list = await get('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { 'x-goog-api-key': key }) as ModelList;
    return (list.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent') && m.name.includes('gemini'))
      .map((m) => m.name.replace(/^models\//, ''));
  }
  if (provider === 'openrouter') {
    const list = await get('https://openrouter.ai/api/v1/models', { authorization: `Bearer ${key}` }) as ModelList;
    return (list.data ?? []).filter((m) => m.architecture?.input_modalities?.includes('image')).map((m) => m.id).sort();
  }
  const list = await get('https://api.openai.com/v1/models', { authorization: `Bearer ${key}` }) as ModelList;
  return (list.data ?? []).map((m) => m.id).filter((id) => /^(gpt|o\d|chatgpt)/.test(id)).sort();
}
