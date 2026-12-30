// Project Zero — AI authoring helpers (provider settings, chat requests, prompt building).
// Pure ESM (no fs, no three): the CLI in tools/pz.mjs does the file I/O; this module only normalises
// provider settings, builds OpenAI-compatible / Ollama-native requests and extracts response text.
// Works with LOCAL servers (Ollama, LM Studio, llama.cpp) and CUSTOM OpenAI-compatible endpoints
// (base URL + API key + model id). Nothing here is used by the rendering engine itself.

export const CONFIG_VERSION = 1;
export const PROVIDER_TYPES = ['local', 'custom'];
export const PROVIDER_FLAVORS = ['auto', 'openai', 'ollama'];
/** User-Agent sent with every request: OpenCode Go (and similar gateways) ask clients to identify themselves. */
export const PZ_USER_AGENT = 'project-zero-ai/0.2.0';

/** Ready-made settings for the provider wizard (`pz provider add --preset ...`). */
export const PROVIDER_PRESETS = {
  ollama: { type: 'local', flavor: 'openai', label: 'Ollama (local)', baseUrl: 'http://127.0.0.1:11434/v1', model: '' },
  lmstudio: { type: 'local', flavor: 'openai', label: 'LM Studio (local)', baseUrl: 'http://127.0.0.1:1234/v1', model: '' },
  llamacpp: { type: 'local', flavor: 'openai', label: 'llama.cpp server (local)', baseUrl: 'http://127.0.0.1:8080/v1', model: '' },
  'opencode-go': { type: 'custom', flavor: 'openai', label: 'OpenCode Go', baseUrl: 'https://opencode.ai/inference/go/v1', model: '' },
  custom: { type: 'custom', flavor: 'openai', label: 'Custom API', baseUrl: 'https://api.example.com/v1', model: 'model-id' },
};

// Headers the CLI manages itself; user-supplied headers with these names are ignored so they can never
// break the request framing or leak an API key into the wrong header.
const RESERVED_HEADERS = new Set(['authorization', 'content-type', 'content-length', 'host', 'connection', 'accept-encoding', 'transfer-encoding']);
const HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/;
const SENSITIVE_HEADER_RE = /key|token|secret|auth|cookie|session/i;

/** True when a string looks like an API key / token (used to stop secrets ending up in labels or listings). */
export function looksLikeSecret(s) {
  const t = String(s || '').trim();
  if (!t) return false;
  if (/^(oc_sk_|oc_pk_|sk[-_]|pk[-_]|rk[-_]|ghp_|gho_|github_pat_|xox[baprs]-|AIza|Bearer\s)/i.test(t)) return true;
  if (t.length >= 32 && !/\s/.test(t) && /^[A-Za-z0-9_.\-+=/]+$/.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t)) return true;
  return false;
}

/** Accepts an object, a JSON string or an array of "Name: Value" strings -> clean { name: value } map. */
export function normalizeHeaders(raw) {
  const out = {};
  let src = raw;
  if (typeof src === 'string') {
    const s = src.trim();
    if (!s) return out;
    if (s.startsWith('{')) { try { src = JSON.parse(s); } catch { src = [s]; } }
    else src = s.split(/\r?\n/);
  }
  const entries = Array.isArray(src) ? src.map((line) => { const i = String(line).indexOf(':'); return i > 0 ? [line.slice(0, i), line.slice(i + 1)] : null; }).filter(Boolean) : (src && typeof src === 'object' ? Object.entries(src) : []);
  for (const [k, v] of entries) {
    const name = String(k || '').trim(); const value = String(v ?? '').trim();
    if (!name || value === '' || !HEADER_NAME_RE.test(name)) continue;
    if (RESERVED_HEADERS.has(name.toLowerCase())) continue;
    if (value.length > 2000 || /[\r\n]/.test(value)) continue;
    out[name] = value;
  }
  return out;
}

/** Headers safe to print: sensitive-looking values are masked (a custom header may hold a token). */
export function publicHeaders(headers) {
  const out = {};
  for (const [k, v] of Object.entries(normalizeHeaders(headers))) out[k] = SENSITIVE_HEADER_RE.test(k) ? maskSecret(v) : v;
  return out;
}

/** True for OpenCode Go inference endpoints: they require a stable `x-opencode-session` header per conversation. */
export function isOpenCodeGo(provider) {
  const base = String(provider && provider.baseUrl || '');
  return /^https?:\/\/([a-z0-9-]+\.)*opencode\.ai(\/|$)/i.test(base) && /\/inference\/go(\/|$)/i.test(base);
}

/** Fresh session id for one conversation (all passes of a generation share it). */
export function newSessionId(prefix = 'pz') {
  const c = globalThis.crypto;
  const id = c && typeof c.randomUUID === 'function' ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${id}`;
}

export const DEFAULT_SETTINGS = {
  episodesDir: 'episodes',
  music: 'tense',
  scenes: 2,
  seconds: 50,
  stills: false,
  render: false,
  attempts: 2,
};

export const MUSIC_STYLES = ['soft', 'tense', 'uplift', 'drone', 'none'];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

/** Masked form of a secret for listings/logs: never prints the full key. */
export function maskSecret(s) {
  const str = String(s || '');
  if (!str) return '';
  if (str.length <= 6) return '******';
  return `${str.slice(0, 2)}****${str.slice(-2)} (${str.length} chars)`;
}

/** Validates + normalises one provider entry. Throws with a readable message on invalid input. */
export function normalizeProvider(raw = {}, id = '') {
  const pid = String(id || raw.id || '').trim();
  const type = raw.type === 'custom' ? 'custom' : 'local';
  const baseUrl = String(raw.baseUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error(`Provider "${pid || '?'}" needs a baseUrl, e.g. http://127.0.0.1:11434/v1 (local) or https://api.example.com/v1 (custom).`);
  if (!/^https?:\/\//i.test(baseUrl)) throw new Error(`Provider "${pid || '?'}" baseUrl must start with http:// or https:// (got "${baseUrl}").`);
  const flavor = PROVIDER_FLAVORS.includes(raw.flavor) ? raw.flavor : (type === 'custom' ? 'openai' : 'auto');
  const defaultLabel = type === 'local' ? 'Local provider' : (/opencode\.ai\/inference\/go/i.test(baseUrl) ? 'OpenCode Go' : 'Custom API');
  // Never allow a secret (e.g. an API key pasted into the label prompt) to become the label.
  const rawLabel = String(raw.label || '').trim();
  const label = !rawLabel || looksLikeSecret(rawLabel) || (raw.apiKey && rawLabel === String(raw.apiKey).trim()) ? defaultLabel : rawLabel;
  return {
    id: pid, type, flavor, label,
    baseUrl, model: String(raw.model || '').trim(),
    apiKey: raw.apiKey ? String(raw.apiKey) : '',
    apiKeyEnv: raw.apiKeyEnv ? String(raw.apiKeyEnv).trim() : '',
    headers: normalizeHeaders(raw.headers),
    temperature: clamp(num(raw.temperature, 0.8), 0, 2),
    maxTokens: Math.max(64, Math.round(num(raw.maxTokens, 2600))),
    timeoutMs: Math.max(1000, Math.round(num(raw.timeoutMs, 180000))),
  };
}

/** Normalises the whole settings file: { version, defaultProvider, providers, defaults }. */
export function normalizeConfig(raw = {}) {
  const providers = {};
  const issues = [];
  const rawProviders = raw && typeof raw.providers === 'object' && raw.providers ? raw.providers : {};
  for (const [id, p] of Object.entries(rawProviders)) {
    try { providers[id] = normalizeProvider(p || {}, id); }
    catch (e) { issues.push({ id, message: String(e.message || e) }); }
  }
  const d = raw && typeof raw.defaults === 'object' && raw.defaults ? raw.defaults : {};
  const defaults = {
    ...DEFAULT_SETTINGS, ...d,
    scenes: clamp(Math.round(num(d.scenes, DEFAULT_SETTINGS.scenes)), 1, 8),
    seconds: clamp(Math.round(num(d.seconds, DEFAULT_SETTINGS.seconds)), 8, 240),
    attempts: clamp(Math.round(num(d.attempts, DEFAULT_SETTINGS.attempts)), 0, 5),
    stills: d.stills === true || d.stills === 'true', render: d.render === true || d.render === 'true',
  };
  let defaultProvider = String(raw.defaultProvider || '').trim();
  if (defaultProvider && !providers[defaultProvider]) defaultProvider = '';
  if (!defaultProvider && Object.keys(providers).length) defaultProvider = Object.keys(providers)[0];
  return { version: CONFIG_VERSION, defaultProvider, providers, defaults, issues };
}

/** The object that is written back to config/providers.json (no transient `issues`). */
export function configForSave(config) {
  const providers = {};
  for (const [id, p] of Object.entries(config.providers || {})) {
    const n = normalizeProvider(p, id);
    providers[id] = { type: n.type, flavor: n.flavor, label: n.label, baseUrl: n.baseUrl, model: n.model, apiKey: n.apiKey, apiKeyEnv: n.apiKeyEnv, headers: n.headers, temperature: n.temperature, maxTokens: n.maxTokens, timeoutMs: n.timeoutMs };
  }
  return { version: CONFIG_VERSION, defaultProvider: config.defaultProvider || Object.keys(providers)[0] || '', providers, defaults: { ...DEFAULT_SETTINGS, ...(config.defaults || {}) } };
}

/** Provider view safe to print / serialise: the API key is replaced by `apiKeySet`. */
export function publicProvider(p) {
  const n = normalizeProvider(p, p.id);
  return { id: n.id, type: n.type, flavor: n.flavor, label: n.label, baseUrl: n.baseUrl, model: n.model, apiKeySet: !!(n.apiKey || n.apiKeyEnv), apiKeyEnv: n.apiKeyEnv, headers: publicHeaders(n.headers), temperature: n.temperature, maxTokens: n.maxTokens, timeoutMs: n.timeoutMs, endpoint: chatEndpoint(n) };
}

function sessionNote(p) { return isOpenCodeGo(p) ? '  session=auto(x-opencode-session)' : ''; }
function headerNote(p) { const n = Object.keys(p.headers || {}).length; return n ? `  headers=${n}` : ''; }

/** API key resolution: an environment variable referenced by `apiKeyEnv` wins over the stored key. */
export function resolveApiKey(provider, env = (typeof process !== 'undefined' ? process.env : {})) {
  if (provider.apiKeyEnv && env && env[provider.apiKeyEnv]) return String(env[provider.apiKeyEnv]);
  return provider.apiKey || '';
}

export function effectiveFlavor(provider) {
  const base = String(provider.baseUrl || '');
  if (provider.flavor === 'ollama') return 'ollama';
  if (provider.flavor === 'openai') return 'openai';
  // auto: native Ollama unless the URL targets the OpenAI-compatible surface (/v1, /api/chat)
  if (/\/api\/chat\/?$/.test(base)) return 'ollama';
  if (/\/v\d+(\/|$)/.test(base) || /\/chat\/completions\/?$/.test(base)) return 'openai';
  if (/:11434(\/|$)/.test(base) || /\/api\/?$/.test(base)) return 'ollama';
  return 'openai';
}

/** Base URL for GET /models style calls (no /chat/completions, no /api/chat). */
export function apiBase(provider) {
  let base = String(provider.baseUrl || '').replace(/\/+$/, '');
  base = base.replace(/\/chat\/completions$/, '').replace(/\/api\/chat$/, '');
  if (effectiveFlavor(provider) === 'ollama' && /\/v1$/.test(base)) base = base.replace(/\/v1$/, '');
  return base;
}

/** POST endpoint used for chat completions. */
export function chatEndpoint(provider) {
  const raw = String(provider.baseUrl || '').replace(/\/+$/, '');
  const flavor = effectiveFlavor(provider);
  if (flavor === 'ollama') {
    const base = raw.replace(/\/api\/chat$/, '').replace(/\/v1$/, '');
    return base + '/api/chat';
  }
  if (/\/chat\/completions$/.test(raw)) return raw;
  if (/\/v\d+$/.test(raw)) return raw + '/chat/completions';
  if (/\/api$/.test(raw)) return raw + '/chat/completions';
  return raw + '/v1/chat/completions';
}

/**
 * Builds the HTTP request for a chat call against an OpenAI-compatible endpoint or a native Ollama server.
 * @returns {{ url, headers: Record<string,string>, body: object, flavor: 'openai'|'ollama' }}
 */
export function buildChatRequest(provider, messages, overrides = {}) {
  const p = normalizeProvider(provider, provider.id || '');
  const flavor = effectiveFlavor(p);
  const url = chatEndpoint(p);
  const key = resolveApiKey(p);
  // Base headers + identifying User-Agent + user-configured custom headers (never Authorization/Content-Type).
  // An API key, when present, always wins over anything else in Authorization.
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': PZ_USER_AGENT, ...p.headers };
  // OpenCode Go requires a stable session id per conversation (`x-opencode-session`) for routing / prompt caching.
  if (isOpenCodeGo(p)) headers['x-opencode-session'] = String(overrides.sessionId || newSessionId());
  if (key) headers.Authorization = `Bearer ${key}`;
  const temperature = clamp(num(overrides.temperature, p.temperature), 0, 2);
  const maxTokens = Math.max(16, Math.round(num(overrides.maxTokens, p.maxTokens)));
  const msgs = (messages || []).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user', content: String(m.content ?? '') }));
  if (flavor === 'ollama') {
    return { url, headers, flavor, body: { model: overrides.model || p.model, messages: msgs, stream: false, options: { temperature, num_predict: maxTokens } } };
  }
  return { url, headers, flavor, body: { model: overrides.model || p.model, messages: msgs, temperature, max_tokens: maxTokens, stream: false } };
}

/** Extracts the assistant text from an OpenAI-compatible or Ollama-native JSON response. */
export function extractChatText(json) {
  if (!json || typeof json !== 'object') return null;
  const pick = (c) => {
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map((part) => (typeof part === 'string' ? part : (part && (part.text || part.content)) || '')).join('');
    if (c && typeof c === 'object') return typeof c.text === 'string' ? c.text : null;
    return null;
  };
  const choice = Array.isArray(json.choices) && json.choices.length ? json.choices[0] : null;
  if (choice) {
    const msg = choice.message || choice.delta || null;
    const fromMsg = msg ? pick(msg.content) : null;
    if (typeof fromMsg === 'string' && fromMsg.trim()) return fromMsg;
    if (typeof choice.text === 'string' && choice.text.trim()) return choice.text;
    if (typeof msg?.reasoning_content === 'string' && msg.reasoning_content.trim() && !fromMsg) { /* reasoning only -> no answer text */ }
  }
  const fromOllama = pick(json.message?.content);
  if (typeof fromOllama === 'string' && fromOllama.trim()) return fromOllama;
  if (typeof json.response === 'string' && json.response.trim()) return json.response;
  if (typeof json.output_text === 'string' && json.output_text.trim()) return json.output_text;
  return null;
}

function serverMessage(text) {
  try {
    const j = JSON.parse(text);
    const e = j && (j.error ?? j.message ?? j.detail);
    if (typeof e === 'string') return e;
    if (e && typeof e.message === 'string') return e.message;
    if (Array.isArray(e)) return e.map((x) => (x && (x.msg || x.message)) || String(x)).join('; ');
  } catch { /* not JSON */ }
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** Error type for provider failures; `kind` is one of config | network | timeout | auth | http | bad-response | empty. */
export class ProviderError extends Error {
  constructor(kind, message, extra = {}) { super(message); this.name = 'ProviderError'; this.kind = kind; Object.assign(this, extra); }
}

function httpMessage(status, bodyText, url, model) {
  const msg = serverMessage(bodyText);
  const tail = msg ? ` Server said: ${msg}` : '';
  if (status === 401 || status === 403) return `Authentication failed (HTTP ${status}) at ${url}. Check the API key (or the apiKeyEnv variable).${tail}`;
  if (status === 404) return `Not found (HTTP 404) at ${url}. Check the base URL (it usually ends with /v1) and that the model id "${model || '?'}" exists.${tail}`;
  if (status === 429) return `Rate limited (HTTP 429) by the provider. Wait and retry, or choose another provider.${tail}`;
  if (status === 400 || status === 422) {
    const extra = /x-opencode-session/i.test(msg) ? ' This endpoint needs a session header; OpenCode Go URLs (…/inference/go/v1) get x-opencode-session automatically — check the base URL.' : ' If the endpoint needs extra headers, add them with: pz provider set <id> --header "Name: Value".';
    return `The provider rejected the request (HTTP ${status}). If this mentions the model, check the model id "${model || '?'}" (see: pz provider models).${extra}${tail}`;
  }
  if (status >= 500) return `The provider server failed (HTTP ${status}) at ${url}.${tail}`;
  return `Provider request failed (HTTP ${status}) at ${url}.${tail}`;
}

function networkMessage(err, url, timeoutMs) {
  const code = err?.cause?.code || err?.code || '';
  const name = err?.name || '';
  if (name === 'AbortError' || name === 'TimeoutError' || /aborted|timeout/i.test(String(err?.message || ''))) return `Provider request timed out after ${Math.round((timeoutMs || 0) / 1000)}s (${url}).`;
  if (code === 'ECONNREFUSED') return `Connection refused at ${url}. For a local provider make sure the server is running (e.g. \`ollama serve\`, LM Studio > Developer > Start Server, or llama.cpp \`llama-server\`). For a custom provider check the base URL.`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `Host not found for ${url}. Check the base URL / DNS / internet connection.`;
  if (code === 'ECONNRESET' || code === 'UND_ERR_SOCKET') return `The connection to ${url} was closed before the response arrived.`;
  return `Could not reach ${url}: ${err?.message || err}`;
}

/**
 * Sends a chat completion request and returns { text, model, usage, endpoint, flavor, ms }.
 * @param {object} provider normalised provider
 * @param {Array<{role:string,content:string}>} messages
 * @param {object} [opts] { fetchImpl, env, signal, temperature, maxTokens, model, timeoutMs }
 */
export async function chatCompletion(provider, messages, opts = {}) {
  let p;
  try { p = normalizeProvider(provider, provider.id || ''); } catch (e) { throw new ProviderError('config', String(e.message || e), { cause: e }); }
  if (!p.model && !opts.model) throw new ProviderError('config', `Provider "${p.id || p.label}" has no model id set. Add one with: pz provider set ${p.id || '<id>'} --model <model-id> (or: pz provider models).`);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new ProviderError('config', 'No fetch implementation available (Node 18+ is required).');
  const req = buildChatRequest(p, messages, opts);
  const timeoutMs = Math.max(1000, Math.round(num(opts.timeoutMs, p.timeoutMs)));
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  if (opts.signal) { if (opts.signal.aborted) ctrl.abort(); else opts.signal.addEventListener('abort', () => ctrl.abort(), { once: true }); }
  const started = Date.now();
  let res, text;
  try {
    res = await fetchImpl(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: ctrl.signal });
    text = await res.text();
  } catch (e) {
    if (timedOut) throw new ProviderError('timeout', `Provider request timed out after ${Math.round(timeoutMs / 1000)}s (${req.url}).`);
    throw new ProviderError('network', networkMessage(e, req.url, timeoutMs), { cause: e, endpoint: req.url });
  } finally { clearTimeout(timer); }
  if (!res.ok) throw new ProviderError(res.status === 401 || res.status === 403 ? 'auth' : 'http', httpMessage(res.status, text, req.url, req.body.model), { status: res.status, endpoint: req.url, body: String(text || '').slice(0, 600) });
  let json;
  try { json = JSON.parse(text); } catch { throw new ProviderError('bad-response', `The provider at ${req.url} did not return JSON (got: ${String(text || '').replace(/\s+/g, ' ').slice(0, 160)}). Check that the base URL points to an OpenAI-compatible endpoint (or use flavor "ollama").`, { endpoint: req.url }); }
  const content = extractChatText(json);
  if (!content || !content.trim()) throw new ProviderError('empty', `The provider returned no text.${json?.error ? ` Server said: ${serverMessage(JSON.stringify(json))}` : ' If this happens on a reasoning model, raise maxTokens.'}`, { endpoint: req.url, raw: json });
  return { text: content, model: json.model || req.body.model, usage: json.usage || null, endpoint: req.url, flavor: req.flavor, ms: Date.now() - started };
}

/** Lists model ids offered by the provider (GET /models, falling back to Ollama's GET /api/tags). */
export async function listModels(provider, opts = {}) {
  let p; try { p = normalizeProvider(provider, provider.id || ''); } catch (e) { throw new ProviderError('config', String(e.message || e)); }
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const env = opts.env;
  const key = resolveApiKey(p, env);
  const headers = { Accept: 'application/json', 'User-Agent': PZ_USER_AGENT, ...p.headers }; if (isOpenCodeGo(p)) headers['x-opencode-session'] = String(opts.sessionId || newSessionId()); if (key) headers.Authorization = `Bearer ${key}`;
  const timeoutMs = Math.min(p.timeoutMs, 15000);
  const getJson = async (url) => {
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { headers, signal: ctrl.signal });
      const text = await res.text();
      if (!res.ok) throw new ProviderError('http', httpMessage(res.status, text, url, p.model), { status: res.status });
      try { return JSON.parse(text); } catch { throw new ProviderError('bad-response', `GET ${url} did not return JSON.`); }
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new ProviderError('network', networkMessage(e, url, timeoutMs), { cause: e });
    } finally { clearTimeout(timer); }
  };
  const base = apiBase(p);
  const errors = [];
  // OpenAI-compatible listing first (Ollama also serves /v1/models)
  try {
    const j = await getJson(base + '/models');
    const ids = (Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : []).map((m) => m.id || m.name || m.model).filter(Boolean);
    if (ids.length || p.type === 'custom') return [...new Set(ids)].sort();
  } catch (e) { errors.push(String(e.message || e)); }
  // Ollama native tags
  try {
    const originBase = base.replace(/\/v\d+$/, '');
    const j = await getJson(originBase + '/api/tags');
    const ids = (Array.isArray(j?.models) ? j.models : []).map((m) => m.name || m.model).filter(Boolean);
    return [...new Set(ids)].sort();
  } catch (e) { errors.push(String(e.message || e)); }
  throw new ProviderError('network', errors[0] || `Could not list models from ${base}.`);
}

/** One-line description of a provider for listings. */
export function describeProvider(p, env) {
  const n = normalizeProvider(p, p.id);
  const key = resolveApiKey(n, env);
  const keyNote = n.apiKeyEnv ? `key from $${n.apiKeyEnv}${env && env[n.apiKeyEnv] ? '' : ' (not set)'}` : (n.apiKey ? `key ${maskSecret(n.apiKey)}` : 'no key');
  return `${n.id}  [${n.type}/${effectiveFlavor(n)}]  ${n.label}  model=${n.model || '(none)'}  url=${chatEndpoint(n)}  ${keyNote}${headerNote(n)}${sessionNote(n)}`;
}
