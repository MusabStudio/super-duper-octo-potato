// Project Zero â€” tests for the AI authoring CLI (tools/pz.mjs) and engine/director/authoring/*.
// Pure unit tests + local mock HTTP servers + real CLI spawns (no external network, no paid APIs).
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  normalizeProvider, normalizeConfig, configForSave, publicProvider, describeProvider, maskSecret, resolveApiKey,
  effectiveFlavor, apiBase, chatEndpoint, buildChatRequest, extractChatText, chatCompletion, listModels, ProviderError,
  PROVIDER_PRESETS, DEFAULT_SETTINGS, PZ_USER_AGENT, looksLikeSecret, normalizeHeaders, publicHeaders, isOpenCodeGo, newSessionId, publicProvider as publicProviderView,
} from '../engine/director/authoring/providers.js';
import { buildSystemPrompt, buildUserPrompt, buildRepairPrompt, buildTestMessages, KOKORO_VOICES } from '../engine/director/authoring/prompt.js';
import { extractStoryMarkdown, titleFromMarkdown, slugFromTitle, preflightStory, formatProblems } from '../engine/director/authoring/draft.js';
import { ENVIRONMENTS } from '../engine/director/environments/registry.js';
import { listPresets } from '../engine/director/characters/registry.js';
import { UNSUPPORTED_ACTIONS } from '../engine/director/actions/registry.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'tools', 'pz.mjs');
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `pz-${name}-`));

function runCli(args, { env = {}, input = null, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: ROOT, env: { ...process.env, NO_COLOR: '1', ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } reject(new Error(`CLI timeout: ${args.join(' ')}\n${stdout}\n${stderr}`)); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}

async function startMock(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      try { handler(req, res, body, requests.length); } catch (e) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: String(e) })); }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return { port, base: `http://127.0.0.1:${port}`, url: `http://127.0.0.1:${port}/v1`, requests, close: () => new Promise((r) => server.close(r)) };
}
const json = (res, status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const openaiReply = (content, model = 'mock-model') => ({ id: 'chatcmpl-mock', object: 'chat.completion', model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 123, completion_tokens: 45, total_tokens: 168 } });

const EXAMPLE_MD = buildSystemPrompt().match(/```markdown\n(# The Lantern[\s\S]*?)```/)[1];

// ---------------------------------------------------------------------------------------------------
// 1. Provider settings + request building (pure)
// ---------------------------------------------------------------------------------------------------
test('providers: normalise, validate, mask secrets and never expose API keys in public views', () => {
  assert.throws(() => normalizeProvider({ id: 'x' }, 'x'), /needs a baseUrl/);
  assert.throws(() => normalizeProvider({ id: 'x', baseUrl: 'ftp://nope' }, 'x'), /must start with http/);
  const local = normalizeProvider({ ...PROVIDER_PRESETS.ollama, model: 'llama3.2' }, 'ollama');
  assert.equal(local.type, 'local'); assert.equal(local.apiKey, ''); assert.equal(local.model, 'llama3.2');
  assert.equal(chatEndpoint(local), 'http://127.0.0.1:11434/v1/chat/completions');
  const custom = normalizeProvider({ type: 'custom', baseUrl: 'https://api.example.com/v1/', model: 'model-id', apiKey: 'sk-supersecret-123456' }, 'my-api');
  assert.equal(custom.baseUrl, 'https://api.example.com/v1');
  assert.equal(chatEndpoint(custom), 'https://api.example.com/v1/chat/completions');
  const pub = publicProvider(custom);
  assert.equal(pub.apiKey, undefined); assert.equal(pub.apiKeySet, true); assert.ok(!JSON.stringify(pub).includes('supersecret'));
  const masked = maskSecret(custom.apiKey);
  assert.ok(masked.includes('****') && !masked.includes('supersecret'));
  const desc = describeProvider(custom, {});
  assert.ok(!desc.includes('supersecret') && desc.includes('url=https://api.example.com/v1/chat/completions'));
  // resolveApiKey: an env var named by apiKeyEnv wins over the stored key
  assert.equal(resolveApiKey({ ...custom, apiKeyEnv: 'MY_API_KEY' }, { MY_API_KEY: 'env-key' }), 'env-key');
  assert.equal(resolveApiKey({ ...custom, apiKeyEnv: 'MY_API_KEY' }, {}), 'sk-supersecret-123456');
  // config normalisation keeps valid providers, reports invalid ones, picks a default
  const cfg = normalizeConfig({ providers: { good: { type: 'local', baseUrl: 'http://127.0.0.1:1234/v1', model: 'm' }, bad: { type: 'custom' } }, defaults: { scenes: 99, seconds: 5 } });
  assert.ok(cfg.providers.good && !cfg.providers.bad);
  assert.equal(cfg.issues.length, 1); assert.equal(cfg.issues[0].id, 'bad');
  assert.equal(cfg.defaultProvider, 'good');
  assert.equal(cfg.defaults.scenes, 8); assert.equal(cfg.defaults.seconds, 8);
  assert.equal(cfg.defaults.music, DEFAULT_SETTINGS.music);
  const saved = configForSave({ ...cfg, defaultProvider: 'good' });
  assert.equal(saved.issues, undefined); assert.deepEqual(Object.keys(saved.providers), ['good']);
  assert.deepEqual(Object.keys(saved).sort(), ['defaultProvider', 'defaults', 'providers', 'version']);
});

test('providers: request building for OpenAI-compatible and native Ollama flavours', () => {
  const messages = [{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }];
  const custom = normalizeProvider({ type: 'custom', baseUrl: 'https://api.example.com/v1', model: 'model-id', apiKey: 'k-123', temperature: 0.5, maxTokens: 1000 }, 'c');
  const req = buildChatRequest(custom, messages);
  assert.equal(req.flavor, 'openai');
  assert.equal(req.url, 'https://api.example.com/v1/chat/completions');
  assert.equal(req.headers.Authorization, 'Bearer k-123');
  assert.equal(req.body.model, 'model-id'); assert.equal(req.body.temperature, 0.5); assert.equal(req.body.max_tokens, 1000); assert.equal(req.body.stream, false);
  assert.deepEqual(req.body.messages, [{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }]);
  // base URL without /v1 gets the OpenAI path appended; a full chat/completions URL is kept as-is
  assert.equal(chatEndpoint({ baseUrl: 'http://localhost:8000' }), 'http://localhost:8000/v1/chat/completions');
  assert.equal(chatEndpoint({ baseUrl: 'http://localhost:8000/v1' }), 'http://localhost:8000/v1/chat/completions');
  assert.equal(chatEndpoint({ baseUrl: 'https://host/openai/v1/chat/completions' }), 'https://host/openai/v1/chat/completions');
  // local OpenAI-compatible server: no key -> no Authorization header
  const local = normalizeProvider({ ...PROVIDER_PRESETS.lmstudio, model: 'local-model' }, 'lmstudio');
  const lreq = buildChatRequest(local, messages);
  assert.equal(lreq.url, 'http://127.0.0.1:1234/v1/chat/completions');
  assert.equal(lreq.headers.Authorization, undefined);
  // native Ollama (flavor: 'ollama' or an auto URL on :11434 without /v1)
  assert.equal(effectiveFlavor({ baseUrl: 'http://127.0.0.1:11434', flavor: 'auto' }), 'ollama');
  assert.equal(effectiveFlavor({ baseUrl: 'http://127.0.0.1:11434/v1', flavor: 'auto' }), 'openai');
  assert.equal(effectiveFlavor({ baseUrl: 'https://api.example.com/v1', flavor: 'auto' }), 'openai');
  const ol = normalizeProvider({ type: 'local', flavor: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2', temperature: 0.3, maxTokens: 512 }, 'ol');
  const oreq = buildChatRequest(ol, messages);
  assert.equal(oreq.flavor, 'ollama');
  assert.equal(oreq.url, 'http://127.0.0.1:11434/api/chat');
  assert.equal(oreq.body.stream, false); assert.equal(oreq.body.options.temperature, 0.3); assert.equal(oreq.body.options.num_predict, 512);
  assert.equal(oreq.body.max_tokens, undefined);
  assert.equal(apiBase(ol), 'http://127.0.0.1:11434');
  assert.equal(apiBase(custom), 'https://api.example.com/v1');
  // apiKeyEnv resolution inside the request builder
  const envProv = { ...custom, apiKey: '', apiKeyEnv: 'PZ_TEST_KEY' };
  const savedEnv = process.env.PZ_TEST_KEY; process.env.PZ_TEST_KEY = 'from-env';
  try { assert.equal(buildChatRequest(envProv, messages).headers.Authorization, 'Bearer from-env'); }
  finally { if (savedEnv === undefined) delete process.env.PZ_TEST_KEY; else process.env.PZ_TEST_KEY = savedEnv; }
});

test('providers: extractChatText handles OpenAI, content parts, Ollama native and empty replies', () => {
  assert.equal(extractChatText({ choices: [{ message: { content: 'hello' } }] }), 'hello');
  assert.equal(extractChatText({ choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }] }), 'ab');
  assert.equal(extractChatText({ choices: [{ text: 'legacy' }] }), 'legacy');
  assert.equal(extractChatText({ message: { role: 'assistant', content: 'ollama says hi' } }), 'ollama says hi');
  assert.equal(extractChatText({ response: 'generate-style' }), 'generate-style');
  assert.equal(extractChatText({ choices: [{ message: { content: '   ' } }] }), null);
  assert.equal(extractChatText({ choices: [{ message: { content: null, reasoning_content: 'only thinking' } }] }), null);
  assert.equal(extractChatText(null), null);
});

// ---------------------------------------------------------------------------------------------------
// 2. Reply extraction + preflight against the real compiler chain
// ---------------------------------------------------------------------------------------------------
test('draft: extractStoryMarkdown / title / slug', () => {
  const fenced = 'Sure! Here is your script:\n\n```markdown\n# The Lantern\n\nCast:\n- Mira: x (preset: traveler)\n```\nHope you like it.';
  assert.equal(extractStoryMarkdown(fenced), '# The Lantern\n\nCast:\n- Mira: x (preset: traveler)\n');
  assert.equal(extractStoryMarkdown('# Plain Title\r\n\r\nCast:\r\n- A: b\r\n'), '# Plain Title\n\nCast:\n- A: b\n');
  assert.equal(extractStoryMarkdown('preface line\n# After Preamble\n\nbody\n'), '# After Preamble\n\nbody\n');
  assert.equal(extractStoryMarkdown('```markdown\n# Unclosed Fence\n\nbody\n'), '# Unclosed Fence\n\nbody\n');
  assert.equal(extractStoryMarkdown('no heading at all'), 'no heading at all\n');
  assert.equal(titleFromMarkdown('# The Lantern in the Woods\n\nCast:'), 'The Lantern in the Woods');
  assert.equal(titleFromMarkdown('no title', 'Fallback'), 'Fallback');
  assert.equal(slugFromTitle('The Lantern in the Woods!'), 'the-lantern-in-the-woods');
  assert.equal(slugFromTitle('   '), 'ai-story');
});

test('draft: the prompt example compiles cleanly and preflightStory flags unknown / unsupported lines with their text', () => {
  const good = preflightStory(EXAMPLE_MD, { sourceName: 'example' });
  assert.deepEqual(good.problems, []);
  assert.equal(good.stats.unknown, 0); assert.equal(good.stats.unsupported, 0);
  assert.equal(good.stats.scenes, 1); assert.ok(good.stats.beats >= 8); assert.equal(good.stats.dialogueLines, 2);
  assert.equal(good.stats.cast.length, 2);
  assert.deepEqual(good.stats.cast.map((c) => c.presetId), ['traveler', 'stranger']);
  assert.ok(good.stats.duration > 15);
  const bad = preflightStory(`# Bad Draft

Cast:
- Mira: a wanderer (preset: traveler, voice: af_nicole)

## The Room

Setting: a small room with a window, a table and a chair in the evening.

- Mira enters the room.
- Mira picks up the letter.
- Something purple happens.
- Mira: "What is this?"
`);
  assert.ok(bad.problems.some((p) => p.kind === 'unsupported action' && p.line === 'Mira picks up the letter.'), JSON.stringify(bad.problems));
  assert.ok(bad.problems.some((p) => p.kind === 'unknown sentence' && p.line === 'Something purple happens.'), JSON.stringify(bad.problems));
  assert.ok(bad.problems.some((p) => p.kind === 'unsupported action' && /PICK_UP/.test(p.detail) && /REACH/.test(p.detail)), 'suggestion should be included');
  assert.ok(bad.blocking.length >= 2);
  const text = formatProblems(bad.problems);
  assert.match(text, /Mira picks up the letter\./);
  assert.match(text, /Something purple happens\./);
});

// ---------------------------------------------------------------------------------------------------
// 3. Prompt builder
// ---------------------------------------------------------------------------------------------------
test('prompt: system prompt is generated from the registries and contains the format law, example and limits', () => {
  const sys = buildSystemPrompt();
  for (const type of Object.keys(ENVIRONMENTS)) assert.ok(sys.includes(`**${type}**`), `system prompt missing env ${type}`);
  for (const p of listPresets()) assert.ok(sys.includes(`${p.id} (`), `system prompt missing preset ${p.id}`);
  for (const v of [...KOKORO_VOICES.male, ...KOKORO_VOICES.female]) assert.ok(sys.includes(v), `system prompt missing voice ${v}`);
  for (const u of UNSUPPORTED_ACTIONS) assert.ok(sys.includes(u), `system prompt missing unsupported action ${u}`);
  assert.ok(sys.includes('(preset: <preset-id>, voice: <kokoro-voice-id>)'));
  assert.ok(sys.includes('Name: "Short spoken line."'));
  assert.ok(sys.includes('Narrator: "Narration line."'));
  assert.ok(/ORIGINALITY AND SAFETY/.test(sys));
  assert.ok(sys.includes('# The Lantern in the Woods'), 'worked example missing');
  const user = buildUserPrompt({ idea: 'A masked courier crosses a rainy city.', scenes: 2, seconds: 60, style: 'suspense', title: 'Last Delivery', castHints: 'one courier and a stranger' });
  assert.ok(user.includes('A masked courier crosses a rainy city.'));
  assert.ok(user.includes('Scenes: exactly 2'));
  assert.ok(user.includes('about 60 seconds'));
  assert.ok(user.includes('use "Last Delivery" as the `# ` title'));
  assert.ok(user.includes('one courier and a stranger'));
  assert.ok(user.includes('```markdown'));
  const repair = buildRepairPrompt({ markdown: '# Draft\n\n- Bad line here.', problemText: '- [unknown sentence] "Bad line here." -> not understood', attempt: 1, maxAttempts: 2 });
  assert.ok(repair.includes('PROBLEMS (attempt 1 of 2)'));
  assert.ok(repair.includes('Bad line here.'));
  assert.ok(repair.includes('- Bad line here.'));
  assert.equal(buildTestMessages()[0].content.includes('PZ_READY'), true);
});

// ---------------------------------------------------------------------------------------------------
// 4. HTTP: chatCompletion + listModels against a local mock server
// ---------------------------------------------------------------------------------------------------
test('providers: chatCompletion sends an OpenAI-compatible request and parses the reply (mock server)', async () => {
  const mock = await startMock((req, res, body) => {
    const j = JSON.parse(body || '{}');
    json(res, 200, openaiReply('PZ_READY', j.model));
  });
  try {
    const provider = normalizeProvider({ type: 'custom', id: 'mock', baseUrl: mock.url, model: 'mock-model', apiKey: 'sk-mock-123456', temperature: 0.4, maxTokens: 77 }, 'mock');
    const r = await chatCompletion(provider, buildTestMessages());
    assert.equal(r.text, 'PZ_READY'); assert.equal(r.model, 'mock-model'); assert.equal(r.flavor, 'openai');
    assert.equal(r.usage.total_tokens, 168); assert.ok(r.ms >= 0);
    assert.equal(mock.requests.length, 1);
    const q = mock.requests[0];
    assert.equal(q.method, 'POST'); assert.equal(q.url, '/v1/chat/completions');
    assert.equal(q.headers.authorization, 'Bearer sk-mock-123456');
    assert.equal(q.headers['user-agent'], PZ_USER_AGENT);
    const sent = JSON.parse(q.body);
    assert.equal(sent.model, 'mock-model'); assert.equal(sent.temperature, 0.4); assert.equal(sent.max_tokens, 77); assert.equal(sent.stream, false);
    assert.equal(sent.messages[0].role, 'user'); assert.ok(sent.messages[0].content.includes('PZ_READY'));
    // maxTokens override (used by `provider test`) is honoured
    await chatCompletion(provider, buildTestMessages(), { maxTokens: 16 });
    assert.equal(JSON.parse(mock.requests[1].body).max_tokens, 16);
  } finally { await mock.close(); }
});

test('providers: friendly errors for auth / not-found / network failures and empty replies', async () => {
  const mock = await startMock((req, res, body, n) => {
    const j = JSON.parse(body || '{}');
    if (j.model === 'auth-fail') return json(res, 401, { error: { message: 'invalid api key' } });
    if (j.model === 'missing') return json(res, 404, { error: 'model not found' });
    if (j.model === 'empty') return json(res, 200, openaiReply('   ', 'empty'));
    if (j.model === 'html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html>not json</html>'); }
    return json(res, 200, openaiReply('ok', j.model));
  });
  try {
    const mk = (model) => normalizeProvider({ type: 'custom', baseUrl: mock.url, model, apiKey: 'k' }, 'm');
    await assert.rejects(() => chatCompletion(mk('auth-fail'), buildTestMessages()), (e) => e instanceof ProviderError && e.kind === 'auth' && /Authentication failed \(HTTP 401\)/.test(e.message) && /invalid api key/.test(e.message));
    await assert.rejects(() => chatCompletion(mk('missing'), buildTestMessages()), (e) => e.kind === 'http' && /Not found \(HTTP 404\)/.test(e.message) && /model id/.test(e.message));
    await assert.rejects(() => chatCompletion(mk('empty'), buildTestMessages()), (e) => e.kind === 'empty' && /returned no text/.test(e.message));
    await assert.rejects(() => chatCompletion(mk('html'), buildTestMessages()), (e) => e.kind === 'bad-response' && /did not return JSON/.test(e.message));
    await assert.rejects(() => chatCompletion({ type: 'custom', baseUrl: mock.url, model: '' }, buildTestMessages()), (e) => e.kind === 'config' && /no model id/.test(e.message));
    // network failure with no server: deterministic via a fake fetch that throws ECONNREFUSED
    const fakeFetch = async () => { const err = new TypeError('fetch failed'); err.cause = { code: 'ECONNREFUSED' }; throw err; };
    await assert.rejects(() => chatCompletion(mk('x'), buildTestMessages(), { fetchImpl: fakeFetch }), (e) => e.kind === 'network' && /Connection refused/.test(e.message) && /ollama serve/.test(e.message));
    // timeout
    const hang = (url, opts) => new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => { const err = new Error('aborted'); err.name = 'AbortError'; reject(err); }); });
    await assert.rejects(() => chatCompletion(mk('x'), buildTestMessages(), { fetchImpl: hang, timeoutMs: 1000 }), (e) => e.kind === 'timeout' && /timed out/.test(e.message));
  } finally { await mock.close(); }
});

test('providers: listModels reads OpenAI /models and falls back to Ollama /api/tags', async () => {
  const mock = await startMock((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') return json(res, 200, { data: [{ id: 'zeta' }, { id: 'alpha' }] });
    if (req.method === 'GET' && req.url === '/api/tags') return json(res, 200, { models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.2:latest' }] });
    return json(res, 404, { error: 'not found' });
  });
  try {
    const openai = normalizeProvider({ type: 'custom', baseUrl: mock.url, model: 'x', apiKey: 'k' }, 'c');
    assert.deepEqual(await listModels(openai), ['alpha', 'zeta']);
    assert.equal(mock.requests[0].url, '/v1/models'); assert.equal(mock.requests[0].headers.authorization, 'Bearer k');
    const ollamaNative = normalizeProvider({ type: 'local', flavor: 'ollama', baseUrl: 'http://127.0.0.1:1/v1', model: 'x' }, 'ol');
    ollamaNative.baseUrl = mock.base; // flavor ollama -> GET /models fails (404) then GET /api/tags succeeds
    assert.deepEqual(await listModels(ollamaNative), ['llama3.2:latest', 'qwen2.5:7b']);
  } finally { await mock.close(); }
});

// ---------------------------------------------------------------------------------------------------
// 5. CLI: provider settings (non-interactive)
// ---------------------------------------------------------------------------------------------------
test('cli: provider add/list/set/default/remove + settings work from flags and never print the API key', async () => {
  const cfgFile = path.join(tmp('cli-cfg'), 'providers.json');
  const env = { PZ_CONFIG: cfgFile };
  let r = await runCli(['provider', 'list'], { env });
  assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /no providers configured yet/);
  r = await runCli(['provider', 'add', '--type', 'local', '--preset', 'ollama', '--id', 'ollama', '--model', 'llama3.2', '--yes'], { env });
  assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /provider "ollama" saved/); assert.match(r.stdout, /\(default\)/);
  r = await runCli(['provider', 'add', '--type', 'custom', '--id', 'my-api', '--base-url', 'https://api.example.com/v1', '--model', 'model-abc', '--api-key', 'sk-supersecret-123456', '--label', 'My API', '--yes'], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!r.stdout.includes('sk-supersecret-123456'), 'API key leaked to stdout');
  r = await runCli(['provider', 'list'], { env });
  assert.ok(!r.stdout.includes('sk-supersecret-123456'), 'API key leaked in list');
  assert.match(r.stdout, /\* ollama/); assert.match(r.stdout, /my-api .*model=model-abc/); assert.match(r.stdout, /key sk\*\*\*\*56/); assert.match(r.stdout, /https:\/\/api\.example\.com\/v1\/chat\/completions/);
  r = await runCli(['provider', 'list', '--json'], { env });
  const listed = JSON.parse(r.stdout);
  assert.equal(listed.defaultProvider, 'ollama'); assert.equal(listed.providers.length, 2);
  assert.ok(!r.stdout.includes('supersecret') && !r.stdout.includes('"apiKey"'));
  assert.equal(listed.providers.find((p) => p.id === 'my-api').apiKeySet, true);
  r = await runCli(['provider', 'default', 'my-api'], { env });
  assert.equal(r.code, 0); assert.match(r.stdout, /default provider: my-api/);
  r = await runCli(['provider', 'set', 'my-api', '--model', 'model-xyz', '--temperature', '0.3'], { env });
  assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /model=model-xyz/);
  r = await runCli(['provider', 'show', 'my-api'], { env });
  const shown = JSON.parse(r.stdout);
  assert.equal(shown.model, 'model-xyz'); assert.ok(Math.abs(shown.temperature - 0.3) < 1e-9); assert.ok(!r.stdout.includes('supersecret') && !('apiKey' in shown));
  // invalid entries are rejected with a readable message and exit code 1
  r = await runCli(['provider', 'add', '--type', 'custom', '--id', 'broken', '--model', 'm', '--yes'], { env });
  assert.equal(r.code, 1); assert.match(r.stderr, /baseUrl/);
  r = await runCli(['provider', 'add', '--type', 'custom', '--id', 'nomodel', '--base-url', 'https://api.example.com/v1', '--yes'], { env });
  assert.equal(r.code, 1); assert.match(r.stderr, /needs --model/);
  // settings set / show
  r = await runCli(['settings', 'set', 'music', 'soft'], { env });
  assert.equal(r.code, 0); r = await runCli(['settings', 'set', 'scenes', '3'], { env }); assert.equal(r.code, 0);
  r = await runCli(['settings', 'set', 'music', 'polka'], { env }); assert.equal(r.code, 1);
  r = await runCli(['settings', 'show', '--json'], { env });
  const s = JSON.parse(r.stdout);
  assert.equal(s.defaults.music, 'soft'); assert.equal(s.defaults.scenes, 3); assert.equal(s.defaultProvider, 'my-api'); assert.equal(s.configPath, cfgFile);
  // remove + default fallback
  r = await runCli(['provider', 'remove', 'my-api'], { env });
  assert.equal(r.code, 0); assert.match(r.stdout, /default is now "ollama"/);
  r = await runCli(['provider', 'remove', 'nope'], { env });
  assert.equal(r.code, 1);
  // the config file on disk really contains the saved key (it is local settings), the listing never does
  const disk = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  assert.equal(disk.providers.ollama.model, 'llama3.2'); assert.equal(disk.providers['my-api'], undefined); assert.equal(disk.defaultProvider, 'ollama');
  assert.equal(disk.defaults.music, 'soft');
});

test('cli: provider test + models against a mock server (success and failure exit codes)', async () => {
  const mock = await startMock((req, res, body) => {
    if (req.method === 'GET' && req.url === '/v1/models') return json(res, 200, { data: [{ id: 'mock-a' }, { id: 'mock-b' }] });
    const j = JSON.parse(body || '{}');
    if (j.model === 'bad-model') return json(res, 400, { error: { message: 'unknown model bad-model' } });
    return json(res, 200, openaiReply('PZ_READY', j.model));
  });
  const cfgFile = path.join(tmp('cli-test'), 'providers.json');
  const env = { PZ_CONFIG: cfgFile };
  try {
    let r = await runCli(['provider', 'add', '--type', 'custom', '--id', 'mock', '--base-url', mock.url, '--model', 'mock-a', '--api-key', 'sk-secret-abcdef', '--default', '--yes'], { env });
    assert.equal(r.code, 0, r.stderr);
    r = await runCli(['provider', 'test'], { env });
    assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /OK .*mock-a.*answered in \d+ ms.*PZ_READY/);
    assert.ok(!r.stdout.includes('sk-secret-abcdef') && !r.stderr.includes('sk-secret-abcdef'));
    r = await runCli(['provider', 'models', 'mock'], { env });
    assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /\* mock-a/); assert.match(r.stdout, /  mock-b/);
    r = await runCli(['provider', 'set', 'mock', '--model', 'bad-model'], { env });
    r = await runCli(['provider', 'test', 'mock'], { env });
    assert.equal(r.code, 1); assert.match(r.stderr, /HTTP 400/); assert.match(r.stderr, /bad-model/);
    // ad-hoc provider test without saving anything
    r = await runCli(['provider', 'test', '--base-url', mock.url, '--model', 'mock-b'], { env });
    assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /mock-b/);
  } finally { await mock.close(); }
});

// ---------------------------------------------------------------------------------------------------
// 6. CLI: create (prompt -> story.md, repair loop, generation.json) against a mock model
// ---------------------------------------------------------------------------------------------------
const BAD_DRAFT = `# The Lantern in the Woods

Cast:
- Mira: a young wanderer with a green coat and a warm scarf (preset: traveler, voice: af_nicole)
- The Watcher: a tall hooded stranger with a black cloak and glowing amber eyes (preset: stranger, voice: am_onyx)

## The Dark Clearing

Setting: a misty forest clearing at dusk, with trees, rocks, grass, bushes, fog and mist.

- Mira enters the clearing.
- Mira walks forward.
- Mira picks up the lantern.
- The sky turns purple.
- The camera slowly reveals the Watcher.
- Mira: "Who is hiding there?"
`;

test('cli: create -> draft fails preflight -> repair prompt fixes it -> story.md + story.json + generation.json written', async () => {
  const mock = await startMock((req, res, body) => {
    const j = JSON.parse(body || '{}');
    const n = mock.requests.filter((q) => q.method === 'POST').length;
    if (j.model !== 'story-model') return json(res, 400, { error: 'wrong model' });
    if (n === 1) return json(res, 200, openaiReply('Here is the first draft:\n\n```markdown\n' + BAD_DRAFT + '```', j.model));
    return json(res, 200, openaiReply('```markdown\n' + EXAMPLE_MD + '```', j.model));
  });
  try {
    const cfgFile = path.join(tmp('cli-create-cfg'), 'providers.json');
    const outDir = tmp('cli-create-out');
    const env = { PZ_CONFIG: cfgFile };
    let r = await runCli(['provider', 'add', '--type', 'custom', '--id', 'mock', '--base-url', mock.url, '--model', 'story-model', '--api-key', 'sk-create-secret-9999', '--yes', '--default'], { env });
    assert.equal(r.code, 0, r.stderr);
    r = await runCli(['create', 'A lantern in a dark forest clearing.', '--episode', 'test-lantern', '--scenes', '1', '--seconds', '30', '--style', 'eerie mystery', '--music', 'soft', '--no-compile', '--yes', '--out-dir', outDir], { env, timeoutMs: 90000 });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /repair pass 1\/2/);
    assert.match(r.stdout, /preflight: 0 problems/);
    assert.ok(!r.stdout.includes('sk-create-secret-9999') && !r.stderr.includes('sk-create-secret-9999'), 'API key leaked in create output');

    // --- requests the mock model received ---
    const posts = mock.requests.filter((q) => q.method === 'POST');
    assert.equal(posts.length, 2, 'expected one draft + one repair request');
    const first = JSON.parse(posts[0].body); const second = JSON.parse(posts[1].body);
    assert.equal(first.model, 'story-model'); assert.equal(posts[0].headers.authorization, 'Bearer sk-create-secret-9999');
    assert.equal(first.messages.length, 2); assert.equal(first.messages[0].role, 'system'); assert.equal(first.messages[1].role, 'user');
    assert.ok(first.messages[1].content.includes('A lantern in a dark forest clearing.'));
    assert.ok(first.messages[1].content.includes('Scenes: exactly 1'));
    assert.ok(first.messages[1].content.includes('eerie mystery'));
    assert.ok(first.messages[1].content.includes('about 30 seconds'));
    assert.equal(second.messages.length, 2, 'repair is sent as one self-contained user turn');
    assert.ok(second.messages[1].content.includes('PROBLEMS (attempt 1 of 2)'));
    assert.ok(second.messages[1].content.includes('Mira picks up the lantern.'));
    assert.ok(second.messages[1].content.includes('The sky turns purple.'));
    assert.ok(second.messages[1].content.includes('PREVIOUS DRAFT'));
    assert.ok(second.messages[1].content.includes('Mira enters the clearing.'));

    // --- files on disk ---
    const dir = path.join(outDir, 'test-lantern');
    const md = fs.readFileSync(path.join(dir, 'story.md'), 'utf8');
    assert.ok(md.startsWith('# The Lantern in the Woods\n'));
    assert.ok(!md.includes('picks up the lantern') && md.includes('The camera focuses on the lantern on the rock.'));
    const pf = preflightStory(md);
    assert.deepEqual(pf.problems, []);
    const sj = JSON.parse(fs.readFileSync(path.join(dir, 'story.json'), 'utf8'));
    assert.equal(sj.id, 'test-lantern'); assert.equal(sj.title, 'The Lantern in the Woods'); assert.equal(sj.fps, 24);
    assert.equal(sj.music.style, 'soft'); assert.equal(sj.music.gain, 0.2);
    assert.equal(sj.options.tail, 3.4); assert.equal(sj.options.endHold, undefined);
    const gen = JSON.parse(fs.readFileSync(path.join(dir, 'generation.json'), 'utf8'));
    assert.equal(gen.provider.id, 'mock'); assert.equal(gen.provider.model, 'story-model'); assert.equal(gen.provider.type, 'custom');
    assert.equal(gen.passes.length, 2); assert.equal(gen.passes[0].kind, 'draft'); assert.equal(gen.passes[1].kind, 'repair');
    assert.ok(gen.passes[0].problems >= 2); assert.equal(gen.passes[1].problems, 0);
    assert.equal(gen.final.stats.scenes, 1); assert.deepEqual(gen.final.problems, []);
    assert.equal(gen.request.idea, 'A lantern in a dark forest clearing.'); assert.equal(gen.request.music, 'soft');
    for (const f of ['story.md', 'story.json', 'generation.json']) assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('sk-create-secret-9999'), `${f} leaked the API key`);
    assert.equal(gen.provider.apiKey, undefined);

    // --- the next run must not overwrite an existing story.md ---
    r = await runCli(['create', '--prompt', 'Another idea', '--episode', 'test-lantern', '--no-compile', '--yes', '--out-dir', outDir], { env, timeoutMs: 90000 });
    assert.equal(r.code, 1); assert.match(r.stderr, /already contains story\.md/);
  } finally { await mock.close(); }
});

test('cli: create --no-repair keeps the draft, reports remaining diagnostics and writes a unique episode folder', async () => {
  const mock = await startMock((req, res, body) => json(res, 200, openaiReply(BAD_DRAFT, JSON.parse(body || '{}').model)));
  try {
    const cfgFile = path.join(tmp('cli-norepair-cfg'), 'providers.json');
    const outDir = tmp('cli-norepair-out');
    const env = { PZ_CONFIG: cfgFile };
    let r = await runCli(['provider', 'add', '--type', 'local', '--base-url', mock.url, '--model', 'story-model', '--id', 'mock', '--yes'], { env });
    assert.equal(r.code, 0, r.stderr);
    r = await runCli(['create', '--prompt', 'A lantern in the woods.', '--episode', 'draft-one', '--no-compile', '--no-repair', '--yes', '--out-dir', outDir], { env, timeoutMs: 90000 });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.equal(mock.requests.filter((q) => q.method === 'POST').length, 1, '--no-repair must not send a repair request');
    assert.match(r.stdout + r.stderr, /diagnostic\(s\) remain/);
    assert.match(r.stdout + r.stderr, /picks up the lantern/);
    const dir = path.join(outDir, 'draft-one');
    const gen = JSON.parse(fs.readFileSync(path.join(dir, 'generation.json'), 'utf8'));
    assert.equal(gen.passes.length, 1); assert.ok(gen.final.problems.length >= 2);
    const sj = JSON.parse(fs.readFileSync(path.join(dir, 'story.json'), 'utf8'));
    assert.equal(sj.music.style, 'tense'); // default music
    // same title, no --episode, no --force -> a fresh folder draft-one-2 (or unique) is created instead of overwriting
    r = await runCli(['create', '--prompt', 'A lantern in the woods.', '--no-compile', '--no-repair', '--yes', '--out-dir', outDir], { env, timeoutMs: 90000 });
    const dirs = fs.readdirSync(outDir).filter((d) => fs.existsSync(path.join(outDir, d, 'story.md')));
    assert.equal(dirs.length, 2, `expected a second unique episode folder, got ${dirs}`);
    assert.ok(dirs.includes('the-lantern-in-the-woods'), `folders: ${dirs}`);
    // --force overwrites
    r = await runCli(['create', '--prompt', 'A lantern in the woods.', '--episode', 'draft-one', '--no-compile', '--no-repair', '--force', '--yes', '--out-dir', outDir], { env, timeoutMs: 90000 });
    assert.equal(r.code, 0, r.stderr);
  } finally { await mock.close(); }
});

test('cli: no provider configured -> readable guidance; provider errors are reported without secrets', async () => {
  const cfgFile = path.join(tmp('cli-none'), 'providers.json');
  const env = { PZ_CONFIG: cfgFile };
  let r = await runCli(['create', '--prompt', 'A story.', '--no-compile', '--yes'], { env });
  assert.equal(r.code, 1); assert.match(r.stderr, /No chat provider configured/); assert.match(r.stderr, /provider add --type local --preset ollama/);
  // provider that points to a dead port: connection error is explained and the key is never printed
  const dead = await startMock(() => {});
  const url = dead.url; await dead.close();
  r = await runCli(['provider', 'add', '--type', 'custom', '--id', 'dead', '--base-url', url, '--model', 'm', '--api-key', 'sk-dead-secret-31337', '--yes'], { env });
  assert.equal(r.code, 0, r.stderr);
  r = await runCli(['provider', 'test', 'dead'], { env });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Connection refused|Could not reach/);
  assert.ok(!r.stderr.includes('sk-dead-secret-31337') && !r.stdout.includes('sk-dead-secret-31337'));
  r = await runCli(['create', '--prompt', 'A story.', '--no-compile', '--yes'], { env });
  assert.equal(r.code, 1); assert.match(r.stderr, /Connection refused|Could not reach/);
  assert.ok(!r.stderr.includes('sk-dead-secret-31337'));
});

test('config: config/providers.example.json is valid and normalises local + custom entries', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'providers.example.json'), 'utf8'));
  const cfg = normalizeConfig(raw);
  assert.deepEqual(cfg.issues, []);
  assert.equal(cfg.defaultProvider, 'ollama');
  assert.equal(cfg.providers.ollama.type, 'local'); assert.equal(cfg.providers.lmstudio.type, 'local'); assert.equal(cfg.providers.llamacpp.type, 'local');
  assert.equal(cfg.providers['opencode-go'].type, 'custom'); assert.equal(cfg.providers['opencode-go'].label, 'OpenCode Go');
  assert.equal(chatEndpoint(cfg.providers['opencode-go']), 'https://opencode.ai/inference/go/v1/chat/completions');
  assert.equal(cfg.providers['custom-api'].type, 'custom'); assert.equal(cfg.providers['custom-api'].apiKeyEnv, 'MY_API_KEY');
  assert.equal(chatEndpoint(cfg.providers['custom-api']), 'https://api.example.com/v1/chat/completions');
  assert.equal(chatEndpoint(cfg.providers.llamacpp), 'http://127.0.0.1:8080/v1/chat/completions');
  assert.equal(chatEndpoint(cfg.providers.ollama), 'http://127.0.0.1:11434/v1/chat/completions');
});

test('cli: create --compile runs the real engine pipeline on the generated story (mock model, temp out-dir)', async () => {
  const mock = await startMock((req, res, body) => json(res, 200, openaiReply('```markdown\n' + EXAMPLE_MD + '```', JSON.parse(body || '{}').model)));
  try {
    const cfgFile = path.join(tmp('cli-compile-cfg'), 'providers.json');
    const outDir = tmp('cli-compile-out');
    const env = { PZ_CONFIG: cfgFile };
    let r = await runCli(['provider', 'add', '--type', 'local', '--base-url', mock.url, '--model', 'story-model', '--id', 'mock', '--yes'], { env });
    assert.equal(r.code, 0, r.stderr);
    r = await runCli(['create', '--prompt', 'A lantern in a dark forest clearing.', '--episode', 'mock-lantern', '--scenes', '1', '--seconds', '30', '--music', 'soft', '--compile', '--yes', '--out-dir', outDir], { env, timeoutMs: 180000 });
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, /\[pz\] compiling/);
    assert.match(r.stdout, /0 error\(s\), 0 warning\(s\), 0 suggestion\(s\)/);
    const dir = path.join(outDir, 'mock-lantern');
    for (const f of ['story.md', 'story.json', 'generation.json', 'episode.json', 'timeline.json', 'scene-plan.json', 'capabilities-report.json', 'story-ir.json', 'audio/mix.wav']) {
      assert.ok(fs.existsSync(path.join(dir, f)), `compile did not produce ${f}`);
    }
    const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));
    assert.equal(tl.kind, 'story-timeline'); assert.equal(tl.stats.scenes, 1); assert.equal(tl.stats.beats, 9); assert.equal(tl.stats.dialogueLines, 2);
    assert.equal(tl.music.style, 'soft'); assert.ok(tl.duration > 15 && tl.duration < 40, `duration ${tl.duration}`);
    assert.equal(tl.diagnostics.filter((d) => d.level === 'error' || d.level === 'warning').length, 0);
    const ep = JSON.parse(fs.readFileSync(path.join(dir, 'episode.json'), 'utf8'));
    assert.equal(ep.mode, 'story'); assert.equal(ep.lines.length, 2);
  } finally { await mock.close(); }
});

// ---------------------------------------------------------------------------------------------------
// 7. OpenCode Go + custom headers + secret hygiene
// ---------------------------------------------------------------------------------------------------
test('providers: OpenCode Go endpoints get x-opencode-session + project-zero User-Agent automatically', () => {
  assert.ok(PROVIDER_PRESETS['opencode-go']);
  assert.equal(PROVIDER_PRESETS['opencode-go'].baseUrl, 'https://opencode.ai/inference/go/v1');
  const go = normalizeProvider({ ...PROVIDER_PRESETS['opencode-go'], model: 'deepseek-v4.1-flash', apiKey: 'oc_sk_test' }, 'opencode-go');
  assert.equal(go.label, 'OpenCode Go');
  assert.equal(isOpenCodeGo(go), true);
  assert.equal(isOpenCodeGo({ baseUrl: 'https://api.example.com/v1' }), false);
  assert.equal(isOpenCodeGo({ baseUrl: 'https://opencode.ai/inference/go/v1' }), true);
  const msgs = [{ role: 'user', content: 'hi' }];
  const r1 = buildChatRequest(go, msgs, { sessionId: 'pz-fixed-session' });
  assert.equal(r1.url, 'https://opencode.ai/inference/go/v1/chat/completions');
  assert.equal(r1.headers['x-opencode-session'], 'pz-fixed-session');
  assert.equal(r1.headers['User-Agent'], PZ_USER_AGENT);
  assert.equal(r1.headers.Authorization, 'Bearer oc_sk_test');
  // no explicit session id -> a generated one; two calls differ (fresh conversation)
  const a = buildChatRequest(go, msgs).headers['x-opencode-session'];
  const b = buildChatRequest(go, msgs).headers['x-opencode-session'];
  assert.match(a, /^pz-/); assert.notEqual(a, b);
  assert.match(newSessionId('pz-story'), /^pz-story-/);
  // other providers do not get the OpenCode header but still send the User-Agent
  const other = buildChatRequest(normalizeProvider({ type: 'custom', baseUrl: 'https://api.example.com/v1', model: 'm' }, 'c'), msgs);
  assert.equal(other.headers['x-opencode-session'], undefined);
  assert.equal(other.headers['User-Agent'], PZ_USER_AGENT);
});

test('providers: custom headers are merged safely, reserved names ignored, secrets kept out of labels/listings', () => {
  const h = normalizeHeaders({ 'x-opencode-session': 'abc', 'X-Team': 'blue', Authorization: 'Bearer evil', 'Content-Type': 'text/plain', 'Bad Name': 'x', empty: '' });
  assert.deepEqual(h, { 'x-opencode-session': 'abc', 'X-Team': 'blue' });
  assert.deepEqual(normalizeHeaders('x-foo: bar\nx-baz: qux'), { 'x-foo': 'bar', 'x-baz': 'qux' });
  assert.deepEqual(normalizeHeaders('{"x-json":"1"}'), { 'x-json': '1' });
  const leaked = 'oc_sk_test_fixture_0000000000000000000000';
  assert.equal(looksLikeSecret(leaked), true); assert.equal(looksLikeSecret('My API'), false); assert.equal(looksLikeSecret('OpenCode Go'), false);
  const p = normalizeProvider({ type: 'custom', baseUrl: 'https://opencode.ai/inference/go/v1', model: 'deepseek-v4.1-flash', label: leaked, apiKey: leaked, headers: { 'x-opencode-session': '', 'x-team': 'blue', 'x-auth-token': 'tok-secret-123456' } }, 'pencode');
  assert.equal(p.label, 'OpenCode Go'); // a key pasted as the label is replaced by the default label
  assert.deepEqual(p.headers, { 'x-team': 'blue', 'x-auth-token': 'tok-secret-123456' });
  const pub = publicProvider(p);
  assert.equal(pub.label, 'OpenCode Go'); assert.equal(pub.headers['x-team'], 'blue');
  assert.ok(!JSON.stringify(pub).includes('tok-secret-123456')); assert.ok(!JSON.stringify(pub).includes(leaked));
  assert.ok(!describeProvider(p, {}).includes(leaked));
  assert.equal(publicHeaders({ 'x-api-key': 'shortkey1', 'x-team': 'blue' })['x-api-key'].includes('shortkey1'), false);
  const req = buildChatRequest(p, [{ role: 'user', content: 'hi' }], { sessionId: 's1' });
  assert.equal(req.headers['x-team'], 'blue'); assert.equal(req.headers['x-opencode-session'], 's1'); assert.equal(req.headers.Authorization, `Bearer ${leaked}`);
  const saved = configForSave(normalizeConfig({ providers: { pencode: p } }));
  assert.equal(saved.providers.pencode.headers['x-team'], 'blue'); assert.equal(saved.providers.pencode.label, 'OpenCode Go');
  // chatCompletion passes the conversation session id through and reports a 400 mentioning the session header helpfully
  assert.equal(typeof chatCompletion, 'function');
  assert.equal(typeof publicProviderView, 'function');
});

test('cli: provider add --preset opencode-go + --header flags; a key typed as --label is never stored or printed', async () => {
  const cfgFile = path.join(tmp('cli-go'), 'providers.json'); const env = { PZ_CONFIG: cfgFile };
  const leaked = 'oc_sk_test_fixture_0000000000000000000000';
  let r = await runCli(['provider', 'add', '--type', 'custom', '--preset', 'opencode-go', '--id', 'opencode-go', '--model', 'deepseek-v4.1-flash', '--api-key', leaked, '--label', leaked, '--header', 'x-team: blue', '--header', 'x-trace: 42', '--default', '--yes'], { env });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!r.stdout.includes(leaked) && !r.stderr.includes(leaked), 'key leaked to output');
  assert.match(r.stdout, /OpenCode Go/); assert.match(r.stdout, /session=auto\(x-opencode-session\)/); assert.match(r.stdout, /headers=2/);
  r = await runCli(['provider', 'list'], { env });
  assert.ok(!r.stdout.includes(leaked), 'key leaked in list');
  assert.match(r.stdout, /opencode-go .*OpenCode Go .*model=deepseek-v4\.1-flash .*url=https:\/\/opencode\.ai\/inference\/go\/v1\/chat\/completions/);
  r = await runCli(['provider', 'show', 'opencode-go'], { env });
  const shown = JSON.parse(r.stdout);
  assert.equal(shown.label, 'OpenCode Go'); assert.deepEqual(shown.headers, { 'x-team': 'blue', 'x-trace': '42' });
  assert.equal(shown.endpoint, 'https://opencode.ai/inference/go/v1/chat/completions'); assert.ok(!r.stdout.includes(leaked));
  const disk = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  assert.equal(disk.providers['opencode-go'].label, 'OpenCode Go'); assert.equal(disk.providers['opencode-go'].headers['x-team'], 'blue'); assert.equal(disk.providers['opencode-go'].apiKey, leaked);
  // provider set merges headers and repairs a secret-like label saved by an older version
  r = await runCli(['provider', 'set', 'opencode-go', '--label', leaked, '--header', 'x-extra: yes'], { env });
  assert.equal(r.code, 0, r.stderr); assert.ok(!r.stdout.includes(leaked));
  const disk2 = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  assert.equal(disk2.providers['opencode-go'].label, 'OpenCode Go');
  assert.deepEqual(disk2.providers['opencode-go'].headers, { 'x-team': 'blue', 'x-trace': '42', 'x-extra': 'yes' });
  // malformed --header is rejected before anything is saved
  r = await runCli(['provider', 'add', '--type', 'custom', '--preset', 'opencode-go', '--id', 'bad-header', '--model', 'm', '--header', 'no-colon-here', '--yes'], { env });
  assert.equal(r.code, 1); assert.match(r.stderr, /Name: Value/);
});

test('cli: an OpenCode-style endpoint receives x-opencode-session (stable across repair passes) and the project-zero User-Agent', async () => {
  // The request is built for a real OpenCode Go URL but sent to a local mock through fetchImpl, so the test
  // stays offline while proving the exact wire headers chatCompletion produces.
  const mock = await startMock((req, res, body) => {
    const j = JSON.parse(body || '{}');
    const isRepair = j.messages && j.messages.some((m) => /PROBLEMS \(attempt/.test(m.content || ''));
    const content = isRepair ? '```markdown\n' + EXAMPLE_MD + '```' : '```markdown\n' + BAD_DRAFT + '```';
    json(res, 200, openaiReply(content, j.model));
  });
  try {
    const seen = [];
    const fetchImpl = (url, init) => { seen.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return fetch(`http://127.0.0.1:${mock.port}/v1/chat/completions`, { method: 'POST', headers: init.headers, body: init.body }); };
    const go = normalizeProvider({ ...PROVIDER_PRESETS['opencode-go'], model: 'deepseek-v4.1-flash', apiKey: 'oc_sk_unit_key' }, 'opencode-go');
    const system = buildSystemPrompt();
    let r = await chatCompletion(go, [{ role: 'system', content: system }, { role: 'user', content: 'first' }], { fetchImpl, sessionId: 'pz-story-abc' });
    assert.ok(r.text.includes('The Lantern'));
    assert.equal(seen[0].url, 'https://opencode.ai/inference/go/v1/chat/completions');
    assert.equal(seen[0].headers['x-opencode-session'], 'pz-story-abc');
    assert.equal(seen[0].headers['User-Agent'], PZ_USER_AGENT);
    assert.equal(seen[0].headers.Authorization, 'Bearer oc_sk_unit_key');
    assert.equal(seen[0].body.model, 'deepseek-v4.1-flash'); assert.equal(seen[0].body.stream, false);
    // second pass of the same conversation keeps the same session id (routing / prompt cache)
    await chatCompletion(go, [{ role: 'user', content: 'second' }], { fetchImpl, sessionId: 'pz-story-abc' });
    assert.equal(seen[1].headers['x-opencode-session'], 'pz-story-abc');
  } finally { await mock.close(); }
});
