#!/usr/bin/env node
// Project Zero — AI authoring CLI & provider settings.
//
//   npm run pz                                   interactive studio (menu)
//   npm run pz -- "a story idea ..." [options]   prompt -> story.md -> compile -> (stills) -> (render)
//   npm run pz -- create --prompt "..." [options]
//   npm run pz -- provider add|list|set|default|remove|test|models|show ...
//   npm run pz -- settings [show|set|path] ...
//
// Providers live in config/providers.json (override: PZ_CONFIG or --config <file>):
//   local  : Ollama / LM Studio / llama.cpp (OpenAI-compatible or native Ollama)
//   custom : any OpenAI-compatible endpoint (baseUrl + apiKey/apiKeyEnv + model id)
// The generated story is written as episodes/<slug>/story.md + story.json and then compiled and rendered
// with the normal Project Zero pipeline (tools/story.mjs -> film_voice -> audio_mix -> story.html -> render).
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  PROVIDER_PRESETS, MUSIC_STYLES, normalizeProvider, normalizeConfig, configForSave, publicProvider, describeProvider,
  chatCompletion, listModels, ProviderError, maskSecret, chatEndpoint, looksLikeSecret, newSessionId, isOpenCodeGo,
} from '../engine/director/authoring/providers.js';
import { buildSystemPrompt, buildUserPrompt, buildRepairPrompt, buildTestMessages, requestSummary } from '../engine/director/authoring/prompt.js';
import { extractStoryMarkdown, titleFromMarkdown, slugFromTitle, preflightStory, formatProblems } from '../engine/director/authoring/draft.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '0.2.0';

const MUSIC_GAIN = { soft: 0.2, tense: 0.24, uplift: 0.22, drone: 0.26, none: 0 };

const BOOL = new Set(['help', 'version', 'json', 'yes', 'force', 'no-compile', 'no-repair', 'no-stills', 'stills', 'render', 'default', 'quiet', 'no-color', 'open', 'interactive']);
const ALIAS = { h: 'help', y: 'yes', v: 'version', c: 'config' };

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = paint('1'), dim = paint('2'), red = paint('31'), green = paint('32'), yellow = paint('33'), cyan = paint('36');
const say = (...a) => console.log(...a);
const warn = (...a) => console.error(yellow(...a));
const fail = (...a) => console.error(red(...a));

const REPEAT = new Set(['header', 'headers']);
function parseArgs(argv) {
  const pos = []; const flags = {}; let rest = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { rest = argv.slice(i + 1); break; }
    if (/^--?[a-zA-Z]/.test(a) && a.length > 1) {
      let key = a.replace(/^--?/, ''); let val;
      const eq = key.indexOf('=');
      if (eq >= 0) { val = key.slice(eq + 1); key = key.slice(0, eq); }
      if (ALIAS[key]) key = ALIAS[key];
      if (BOOL.has(key) && val === undefined) flags[key] = true;
      else {
        if (val === undefined) val = argv[++i];
        val = val === undefined ? true : val;
        if (REPEAT.has(key)) { (flags[key] = flags[key] || []).push(val); } else flags[key] = val;
      }
    } else pos.push(a);
  }
  return { pos, flags, rest };
}

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const bool = (v, d = false) => (v === undefined ? d : (v === true || /^(1|true|yes|y|on)$/i.test(String(v))));

// ---------------------------------------------------------------------------------------------------
// Settings file (config/providers.json)
// ---------------------------------------------------------------------------------------------------
function configPath(flags = {}) { return path.resolve(flags.config || process.env.PZ_CONFIG || path.join(ROOT, 'config', 'providers.json')); }

function loadConfig(flags = {}) {
  const p = configPath(flags);
  const exists = fs.existsSync(p);
  let raw = {};
  if (exists) {
    try { raw = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); }
    catch (e) { warn(`[pz] ${p} is not valid JSON (${e.message}); starting from an empty config.`); process.exitCode = 1; raw = {}; }
  }
  const cfg = normalizeConfig(raw);
  Object.defineProperty(cfg, '_path', { value: p, enumerable: false, writable: true });
  Object.defineProperty(cfg, '_exists', { value: exists, enumerable: false, writable: true });
  return cfg;
}

function saveConfig(cfg, flags = {}) {
  const p = cfg._path || configPath(flags);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(configForSave(cfg), null, 2) + '\n');
  try { fs.chmodSync(p, 0o600); } catch { /* Windows: ACLs are not changed */ }
  return p;
}

function episodesRoot(flags = {}, defaults = {}) {
  if (flags['out-dir']) return path.resolve(String(flags['out-dir']));
  if (process.env.PZ_EPISODES_DIR) return path.resolve(process.env.PZ_EPISODES_DIR);
  return path.resolve(ROOT, defaults.episodesDir || 'episodes');
}
const epRelOf = (dir) => path.relative(ROOT, dir).replace(/\\/g, '/');

/** Picks the provider from flags / config and applies one-off overrides (never saves them). */
function resolveProvider(cfg, flags = {}, explicitId = null) {
  const adHocBase = flags['base-url'] || flags.baseUrl;
  if (adHocBase) {
    const raw = {
      id: explicitId || flags.provider || 'ad-hoc',
      type: flags.type === 'custom' ? 'custom' : (flags.type === 'local' ? 'local' : (flags['api-key'] || flags.apiKey ? 'custom' : 'local')),
      flavor: flags.flavor || 'auto', label: flags.label || 'Ad-hoc provider', baseUrl: adHocBase,
      model: flags.model || '', apiKey: flags['api-key'] || flags.apiKey || '', apiKeyEnv: flags['api-key-env'] || '',
      temperature: flags.temperature, maxTokens: flags['max-tokens'], timeoutMs: flags['timeout-ms'],
    };
    return { provider: normalizeProvider(raw, raw.id), adHoc: true, id: raw.id };
  }
  const id = explicitId || flags.provider || cfg.defaultProvider;
  if (!id || !cfg.providers[id]) return null;
  const p = { ...cfg.providers[id] };
  if (flags.model) p.model = String(flags.model);
  if (flags.temperature !== undefined) p.temperature = Number(flags.temperature);
  if (flags['max-tokens'] !== undefined) p.maxTokens = Number(flags['max-tokens']);
  return { provider: normalizeProvider(p, id), adHoc: false, id };
}

function providerErrorHint(e) {
  const kind = e && e.kind;
  if (kind === 'config') return 'Fix the provider settings:  npm run pz -- provider set <id> --model <model-id>  (or add one: npm run pz -- provider add ...)';
  if (kind === 'network' || kind === 'timeout') return 'Check that the provider is running and reachable, or test it:  npm run pz -- provider test';
  if (kind === 'auth') return 'Update the key:  npm run pz -- provider set <id> --api-key <key>  (or --api-key-env MY_ENV_VAR)';
  if (kind === 'http' || kind === 'bad-response') return 'Check the base URL / model id:  npm run pz -- provider show <id>  and  npm run pz -- provider models <id>';
  return '';
}
function printProviderError(e) {
  if (e instanceof ProviderError || (e && e.name === 'ProviderError')) { fail(`[pz] ${e.kind || 'error'}: ${e.message}`); const h = providerErrorHint(e); if (h) say(dim('  hint: ' + h)); }
  else fail(`[pz] ${e && e.message ? e.message : e}`);
}

// ---------------------------------------------------------------------------------------------------
// Engine pipeline (tools/story.mjs)
// ---------------------------------------------------------------------------------------------------
function runStoryCli(args, { quiet = false } = {}) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'story.mjs'), ...args], { stdio: 'inherit', cwd: ROOT, env: process.env });
  if (r.status !== 0 && !quiet) warn(`[pz] tools/story.mjs ${args[0]} exited with code ${r.status}`);
  return r.status ?? 1;
}

// ---------------------------------------------------------------------------------------------------
// help
// ---------------------------------------------------------------------------------------------------
function printHelp() {
  const s = (x) => say(x);
  s(bold(`Project Zero — AI authoring CLI v${VERSION}`));
  s('');
  s('Turn a prompt into a finished episode with the local Project Zero engine:');
  s('  prompt -> story.md (via a local or custom chat provider) -> compile -> (contact sheet) -> (MP4)');
  s('');
  s(bold('CREATE'));
  s('  npm run pz                                         interactive studio (create / providers / episodes)');
  s('  npm run pz -- "A lighthouse keeper hears a knock from below the sea."');
  s('  npm run pz -- create --prompt "..." [--scenes 2] [--seconds 50] [--style "suspense"]');
  s('                      [--title "My Episode"] [--episode my-episode] [--tag "EPISODE 1"]');
  s('                      [--music soft|tense|uplift|drone|none] [--tail 3.4] [--end-hold 2]');
  s('                      [--provider <id>] [--model <id>] [--base-url <url>] [--api-key <key>]');
  s('                      [--attempts 2] [--temperature 0.8] [--max-tokens 2600]');
  s('                      [--stills] [--render] [--no-compile] [--no-repair] [--force] [--yes]');
  s('                      [--prompt-file brief.txt | --template brief.txt] [--out-dir <episodes dir>]');
  s('');
  s(bold('PROVIDERS & SETTINGS') + dim('  (stored in config/providers.json; override with PZ_CONFIG or --config)'));
  s('  npm run pz -- provider list [--json]');
  s('  npm run pz -- provider add --type local  --preset ollama --id ollama --model <model-id>');
  s('  npm run pz -- provider add --type local  --preset lmstudio --id lmstudio --model <model-id>');
  s('  npm run pz -- provider add --type local  --preset llamacpp --id llamacpp --model <model-id>');
  s('  npm run pz -- provider add --type custom --preset opencode-go --id opencode-go --model <model-id> --api-key <key>');
  s('  npm run pz -- provider add --type custom --id my-api --base-url https://api.example.com/v1 \\');
  s('                      --model <model-id> --api-key <key> [--api-key-env MY_KEY_ENV] [--default]');
  s('                      [--header "Name: Value" ...] [--headers \'{"Name":"Value"}\']');
  s('  npm run pz -- provider set <id> [--model <id>] [--base-url <url>] [--api-key <key>] [--api-key-env VAR]');
  s('                      [--label <text>] [--flavor auto|openai|ollama] [--header "Name: Value"] [--temperature 0.8] [--max-tokens 2600]');
  s('  npm run pz -- provider default <id>');
  s('  npm run pz -- provider test [id]          send a tiny request and report latency / errors');
  s('  npm run pz -- provider models [id]        list model ids offered by the endpoint');
  s('  npm run pz -- provider show <id>          show one provider (API key masked)');
  s('  npm run pz -- provider remove <id>');
  s('  npm run pz -- settings [show|path] | settings set <music|scenes|seconds|stills|render|attempts|episodesDir> <value>');
  s('');
  s(bold('NOTES'));
  s('  - Local presets: Ollama http://127.0.0.1:11434/v1, LM Studio http://127.0.0.1:1234/v1, llama.cpp http://127.0.0.1:8080/v1.');
  s('  - Custom providers speak the OpenAI chat-completions API: POST <baseUrl>/chat/completions.');
  s('  - OpenCode Go (https://opencode.ai/inference/go/v1): preset opencode-go; a stable x-opencode-session header');
  s('    (one per conversation, shared by the repair passes) and a project-zero User-Agent are sent automatically.');
  s('  - API keys are stored locally in config/providers.json (git-ignored). Prefer --api-key-env MY_VAR to keep the key in the environment.');
  s('  - The model writes only the story script; rendering is 100% local (Kokoro TTS, Three.js, ffmpeg).');
}

// ---------------------------------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------------------------------
function resolveBrief(pos, flags) {
  let text = '';
  if (flags['prompt-file'] || flags.template) {
    const f = path.resolve(String(flags['prompt-file'] || flags.template));
    if (!fs.existsSync(f)) throw new Error(`Brief file not found: ${f}`);
    text = fs.readFileSync(f, 'utf8').trim();
    if (pos.length && flags.prompt) text += '\n\n' + String(flags.prompt);
  } else {
    text = [flags.prompt, pos.join(' ')].filter((x) => typeof x === 'string' && x.trim()).join(' ').trim();
  }
  return text;
}

async function generateDraft({ provider, idea, scenes, seconds, style, title, castHints, settingHints, endWith, avoid, attempts, temperature, maxTokens, log = () => {} }) {
  const system = buildSystemPrompt();
  const user = buildUserPrompt({ idea, scenes, seconds, style, title, castHints, settingHints, endWith, avoid });
  const maxRepair = Math.max(0, Math.round(num(attempts, 2)));
  let messages = [{ role: 'system', content: system }, { role: 'user', content: user }];
  const passes = [];
  let md = '', pf = null;
  // One stable session id for the whole conversation (draft + repair passes) — required by OpenCode Go
  // for routing / prompt caching and harmless everywhere else.
  const sessionId = newSessionId('pz-story');
  for (let n = 1; n <= 1 + maxRepair; n++) {
    const t0 = Date.now();
    log(`  calling ${provider.label} (${provider.model})${n > 1 ? ` — repair pass ${n - 1}/${maxRepair}` : ''} ...`);
    const res = await chatCompletion(provider, messages, { temperature, maxTokens, sessionId });
    md = extractStoryMarkdown(res.text);
    if (!md) throw new ProviderError('empty', 'The model reply did not contain a Markdown story starting with "# Title". Raise maxTokens or try another model.');
    pf = preflightStory(md, { sourceName: title || 'ai-story' });
    passes.push({ n, kind: n === 1 ? 'draft' : 'repair', ms: res.ms, model: res.model, usage: res.usage || null, problems: pf.problems.length, blocking: pf.blocking.length, stats: { scenes: pf.stats.scenes, beats: pf.stats.beats, dialogueLines: pf.stats.dialogueLines, duration: pf.stats.duration } });
    log(`  pass ${n}: ${pf.stats.scenes} scene(s), ${pf.stats.beats} beats, ${pf.stats.dialogueLines} line(s), ~${pf.stats.duration.toFixed(1)} s, ${pf.problems.length} problem(s)`);
    if (pf.problems.length === 0 || n > maxRepair) break;
    messages = [{ role: 'system', content: system }, { role: 'user', content: buildRepairPrompt({ markdown: md, problemText: formatProblems(pf.problems), attempt: n, maxAttempts: maxRepair }) }];
  }
  return { md, pf, passes };
}

function uniqueEpisodeDir(root, slug, { force = false, explicit = false } = {}) {
  let dir = path.join(root, slug);
  if (force || !fs.existsSync(path.join(dir, 'story.md'))) return { dir, slug };
  if (explicit) throw new Error(`${path.join(root, slug)} already contains story.md. Use --force to overwrite or pick another --episode name.`);
  for (let i = 2; i < 100; i++) {
    const s = `${slug}-${i}`;
    dir = path.join(root, s);
    if (!fs.existsSync(path.join(dir, 'story.md'))) return { dir, slug: s };
  }
  throw new Error(`Could not find a free episode folder for "${slug}".`);
}

/**
 * Core create flow (shared by the CLI command and the interactive menu).
 * req: { idea, episode, scenes, seconds, style, title, tag, music, tail, endHold, providerId, model, temperature, maxTokens, attempts, compile, stills, render, force, castHints, settingHints, endWith, avoid, outDir }
 */
async function runCreate(req, flags = {}, log = say) {
  const cfg = loadConfig(flags);
  for (const i of cfg.issues || []) warn(`[pz] ignoring invalid provider "${i.id}": ${i.message}`);
  let picked;
  try { picked = resolveProvider(cfg, { ...flags, provider: req.providerId || flags.provider, model: req.model || flags.model }, req.providerId); }
  catch (e) { fail(`[pz] ${e.message}`); return 1; }
  if (!picked) {
    fail('[pz] No chat provider configured yet.');
    fail('  Add a local provider (Ollama / LM Studio / llama.cpp):');
    fail('    npm run pz -- provider add --type local --preset ollama --id ollama --model <model-id>');
    fail('  Or a custom OpenAI-compatible endpoint (base URL + API key + model id):');
    fail('    npm run pz -- provider add --type custom --id my-api --base-url https://api.example.com/v1 --model <model-id> --api-key <key>');
    fail('  Or run the interactive studio:  npm run pz');
    return 1;
  }
  const provider = picked.provider;
  if (String(provider.model || '').trim() === '') {
    fail(`[pz] Provider "${picked.id}" has no model id. Set one:  npm run pz -- provider set ${picked.id} --model <model-id>`);
    say(dim(`  tip: npm run pz -- provider models ${picked.id}  lists the models the endpoint offers.`));
    return 1;
  }
  const idea = String(req.idea || '').trim();
  if (!idea) { fail('[pz] Empty story brief. Pass it as an argument, with --prompt "..." or via --prompt-file <file>.'); return 1; }
  const music = MUSIC_STYLES.includes(req.music) ? req.music : cfg.defaults.music;
  say(bold(`\n[pz] writing "${(idea.length > 78 ? idea.slice(0, 75) + '...' : idea)}"`));
  say(`  provider: ${provider.label} [${provider.type}/${provider.flavor}]  model=${provider.model}`);
  say(`  endpoint: ${chatEndpoint(provider)}`);
  say(`  request : ${req.scenes} scene(s), ~${req.seconds}s target, music=${music}${req.style ? `, tone: ${req.style}` : ''}`);
  let out;
  try { out = await generateDraft({ provider, idea, scenes: req.scenes, seconds: req.seconds, style: req.style, title: req.title, castHints: req.castHints, settingHints: req.settingHints, endWith: req.endWith, avoid: req.avoid, attempts: req.attempts, temperature: req.temperature ?? provider.temperature, maxTokens: req.maxTokens ?? provider.maxTokens, log }); }
  catch (e) { printProviderError(e); return 1; }
  const { md, pf, passes } = out;

  // ---- write episode files (never overwrite an existing story.md unless forced) ----
  const root = req.outDir ? path.resolve(req.outDir) : episodesRoot(flags, cfg.defaults);
  const title = String(req.title || pf.title || 'Untitled Story').trim();
  const baseSlug = String(req.episode || slugFromTitle(title, 'ai-story')).trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[-.]+|[-.]+$/g, '').toLowerCase();
  const slug0 = !baseSlug || baseSlug === '.' || baseSlug === '..' ? 'ai-story' : baseSlug;
  let target;
  try { target = uniqueEpisodeDir(root, slug0, { force: !!req.force, explicit: !!req.episode }); }
  catch (e) { fail(`[pz] ${e.message}`); return 1; }
  const { dir, slug } = target;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'story.md'), md);
  const tail = num(req.tail, 3.4);
  const storyJson = {
    id: slug, title, tag: req.tag || title.toUpperCase().slice(0, 48), fps: 24,
    music: { style: music, gain: MUSIC_GAIN[music] ?? 0.24 },
    options: { tail, ...(req.endHold ? { endHold: num(req.endHold, 0) } : {}) },
  };
  fs.writeFileSync(path.join(dir, 'story.json'), JSON.stringify(storyJson, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'generation.json'), JSON.stringify({
    tool: 'tools/pz.mjs', version: VERSION, createdAt: new Date().toISOString(),
    provider: { id: picked.id, label: provider.label, type: provider.type, flavor: provider.flavor, baseUrl: provider.baseUrl, model: provider.model },
    endpoint: chatEndpoint(provider),
    request: requestSummary({ idea, scenes: req.scenes, seconds: req.seconds, style: req.style, music, title: req.title || '', provider: picked.id, model: provider.model, attempts: req.attempts }),
    passes, final: { title, slug, stats: pf.stats, problems: pf.problems },
  }, null, 2) + '\n');

  const epRel = epRelOf(dir);
  const st = pf.stats;
  say('');
  say(green(`[pz] wrote ${epRel}/story.md, story.json, generation.json`));
  say(`  ${bold(title)}  —  ${st.scenes} scene(s), ${st.beats} beats, ${st.dialogueLines} spoken line(s), ~${st.duration.toFixed(1)} s`);
  say(`  cast: ${st.cast.map((c) => `${c.name} (${c.presetId}, ${c.voice})`).join(', ') || '(none)'}`);
  say(`  sets: ${st.environments.join(' -> ') || '(none)'}`);
  if (pf.problems.length) {
    warn(`  ${pf.problems.length} diagnostic(s) remain in the draft (still compiles, but these lines are dropped or flagged):`);
    for (const p of pf.problems.slice(0, 12)) warn(`   - [${p.kind}] ${p.line ? `"${p.line}" ` : ''}${p.detail}`);
    if (pf.problems.length > 12) say(dim(`   ... and ${pf.problems.length - 12} more (see ${epRel}/generation.json)`));
  } else {
    say(green('  preflight: 0 problems (every beat understood, no unsupported actions, no warnings)'));
  }

  let okay = true;
  if (req.compile) {
    say(bold('\n[pz] compiling (story interpreter -> planner -> TTS/audio -> timeline)...'));
    const status = runStoryCli(['compile', epRel]);
    okay = status === 0;
    if (okay && pf.stats.dialogueLines + pf.stats.voiceoverLines === 0) say(dim('  (no spoken lines — compile is fast, no TTS needed)'));
  }
  if (okay && req.compile && req.stills) {
    say(bold('\n[pz] contact sheet ...'));
    runStoryCli(['stills', epRel, '--scale', '0.4']);
  }
  if (okay && req.compile && req.render) {
    say(bold('\n[pz] rendering the MP4 (production profile, 1080x1920 @ 24 fps) ...'));
    const rs = runStoryCli(['render', epRel]);
    okay = rs === 0;
    if (okay) say(green(`  output: ${epRel}/out/${slug}.mp4`));
  }
  say('');
  say(bold('[pz] next steps'));
  if (!req.compile) say(`  npm run story:compile -- ${epRel}`);
  say(`  npm run story:stills   -- ${epRel} --scale 0.4     # contact sheet`);
  say(`  npm run story:preview  -- ${epRel}                 # play in the browser with audio`);
  say(`  npm run story:render   -- ${epRel}                 # full MP4`);
  say(`  npm run story:report   -- ${epRel}                 # measured report`);
  say(`  edit ${epRel}/story.md and run: npm run story:compile -- ${epRel}`);
  return okay ? 0 : 1;
}

function reqFromFlags(pos, flags, cfg) {
  const d = cfg.defaults;
  const idea = resolveBrief(pos, flags);
  return {
    idea,
    episode: flags.episode || flags.slug || '',
    scenes: Math.min(8, Math.max(1, Math.round(num(flags.scenes, d.scenes)))),
    seconds: Math.min(240, Math.max(8, Math.round(num(flags.seconds, d.seconds)))),
    style: String(flags.style || ''), title: String(flags.title || ''), tag: flags.tag || '',
    music: flags.music || d.music, tail: flags.tail, endHold: flags['end-hold'] ?? flags.endHold,
    providerId: flags.provider || '', model: flags.model || '',
    temperature: flags.temperature !== undefined ? Number(flags.temperature) : undefined,
    maxTokens: flags['max-tokens'] !== undefined ? Number(flags['max-tokens']) : undefined,
    attempts: flags['no-repair'] ? 0 : Math.round(num(flags.attempts, d.attempts)),
    compile: !flags['no-compile'], stills: bool(flags.stills, d.stills), render: bool(flags.render, d.render), force: !!flags.force,
    castHints: String(flags['cast-hints'] || flags.cast || ''), settingHints: String(flags['setting-hints'] || flags.settings || ''), endWith: String(flags.ending || ''), avoid: String(flags.avoid || ''),
    outDir: flags['out-dir'] ? path.resolve(String(flags['out-dir'])) : null,
  };
}

async function cmdCreate(pos, flags) {
  const cfg = loadConfig(flags);
  const req = reqFromFlags(pos, flags, cfg);
  if (!req.idea) {
    if ((process.stdin.isTTY || flags.interactive) && !flags.yes) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      try { return await interactiveCreate(rl, flags, cfg); } finally { rl.close(); }
    }
    fail('[pz] No story brief given. Example:  npm run pz -- create --prompt "A masked messenger crosses a rainy city to deliver one last letter."');
    return 1;
  }
  const silent = () => {};
  return runCreate(req, flags, flags.quiet ? silent : say);
}

// ---------------------------------------------------------------------------------------------------
// provider commands
// ---------------------------------------------------------------------------------------------------
function printProviderList(cfg, flags) {
  if (flags.json) {
    say(JSON.stringify({ configPath: cfg._path, defaultProvider: cfg.defaultProvider, defaults: cfg.defaults, providers: Object.values(cfg.providers).map(publicProvider) }, null, 2));
    return 0;
  }
  const ids = Object.keys(cfg.providers);
  say(`config: ${cfg._path}${cfg._exists ? '' : dim('  (not created yet)')}`);
  if (!ids.length) {
    say('no providers configured yet.');
    say(dim('  local : npm run pz -- provider add --type local --preset ollama --id ollama --model <model-id>'));
    say(dim('  custom: npm run pz -- provider add --type custom --id my-api --base-url https://api.example.com/v1 --model <model-id> --api-key <key>'));
    return 0;
  }
  for (const id of ids) {
    const p = cfg.providers[id];
    const mark = id === cfg.defaultProvider ? green('*') : ' ';
    say(`${mark} ${describeProvider(p)}`);
  }
  say(dim('  * = default provider   (keys are masked; stored in the config file above)'));
  for (const i of cfg.issues || []) warn(`  ! invalid provider "${i.id}": ${i.message}`);
  return 0;
}

function mergeProviderFlags(presetName, flags, existing = null) {
  const preset = presetName ? (PROVIDER_PRESETS[presetName] || null) : null;
  const base = existing ? { ...existing } : {};
  const raw = {
    ...(preset ? { ...preset } : {}), ...base,
    type: flags.type || base.type || (preset ? preset.type : undefined) || 'local',
    flavor: flags.flavor || base.flavor || (preset ? preset.flavor : undefined) || 'auto',
    label: flags.label ?? base.label ?? (preset ? preset.label : undefined),
    baseUrl: flags['base-url'] || flags.baseUrl || base.baseUrl || (preset ? preset.baseUrl : ''),
    model: flags.model ?? base.model ?? (preset ? preset.model : '') ?? '',
    headers: { ...(base.headers || {}) },
  };
  if (flags['api-key'] !== undefined) raw.apiKey = flags['api-key'];
  if (flags['api-key-env'] !== undefined) raw.apiKeyEnv = flags['api-key-env'];
  if (flags.temperature !== undefined) raw.temperature = flags.temperature;
  if (flags['max-tokens'] !== undefined) raw.maxTokens = flags['max-tokens'];
  if (flags['timeout-ms'] !== undefined) raw.timeoutMs = flags['timeout-ms'];
  // custom headers: --header "Name: Value" (repeatable) and/or --headers '{"Name":"Value"}'
  const addHeaders = (src) => {
    const h = normalizeHeadersForCli(src);
    for (const [k, v] of Object.entries(h)) raw.headers[k] = v;
  };
  if (flags.headers) { try { addHeaders(flags.headers); } catch (e) { throw new Error(`Invalid --headers value: ${e.message}`); } }
  if (Array.isArray(flags.header)) { for (const h of flags.header) { if (!/^[^:]+:.+$/.test(String(h))) throw new Error(`--header expects "Name: Value" (got "${h}")`); addHeaders(String(h)); } }
  else if (flags.header) { throw new Error('--header expects "Name: Value"'); }
  return raw;
}

/** Minimal CLI-side header parsing (the strict normaliser runs in normalizeProvider / normalizeHeaders). */
function normalizeHeadersForCli(src) {
  let headers = src;
  if (typeof headers === 'string') {
    const s = headers.trim();
    if (s.startsWith('{')) headers = JSON.parse(s);
    else headers = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf(':'); if (i <= 0) throw new Error(`"${l}" is not Name: Value`); return [l.slice(0, i), l.slice(i + 1)]; });
  }
  const out = {};
  if (Array.isArray(headers)) { for (const [k, v] of headers) { if (k && v !== undefined) out[String(k).trim()] = String(v).trim(); } }
  else if (headers && typeof headers === 'object') { for (const [k, v] of Object.entries(headers)) out[k] = String(v); }
  return out;
}

function runProviderTest(provider, { quiet = false } = {}) {
  return chatCompletion(provider, buildTestMessages(), { maxTokens: Math.min(provider.maxTokens, 64), temperature: 0, sessionId: newSessionId('pz-test') }).then((r) => {
    const reply = String(r.text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    say(`${green('OK')}  ${provider.label} (${r.model || provider.model}) answered in ${r.ms} ms  ->  "${reply}"`);
    return true;
  }).catch((e) => { printProviderError(e); return false; });
}

async function cmdProvider(argv, flags) {
  const sub = (argv[0] || 'list').toLowerCase();
  const rest = argv.slice(1);
  const cfg = loadConfig(flags);
  if (sub === 'list' || sub === 'ls') return printProviderList(cfg, flags);
  if (sub === 'help') {
    say('provider list [--json] | add | set <id> | remove <id> | default <id> | test [id] | models [id] | show <id>');
    return 0;
  }
  if (sub === 'add') {
    if (!flags.yes && (process.stdin.isTTY || flags.interactive) && (!flags.type && !flags.preset)) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      try { return await wizardProvider(rl, flags, cfg); } finally { rl.close(); }
    }
    if (!flags.type && !flags.preset) { fail('[pz] provider add needs --type local|custom and/or --preset ollama|lmstudio|llamacpp|custom (or run without flags in a terminal for the wizard).'); return 1; }
    const presetName = flags.preset ? String(flags.preset).toLowerCase() : null;
    if (presetName && !PROVIDER_PRESETS[presetName]) { fail(`[pz] Unknown preset "${flags.preset}". Known: ${Object.keys(PROVIDER_PRESETS).join(', ')}.`); return 1; }
    let raw;
    try { raw = mergeProviderFlags(presetName, flags); } catch (e) { fail(`[pz] ${e.message}`); return 1; }
    let id = String(flags.id || presetName || raw.type || 'provider').replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase();
    if (flags.id && cfg.providers[id] && !flags.force) { fail(`[pz] Provider "${id}" already exists. Use --force to overwrite, or: npm run pz -- provider set ${id} ...`); return 1; }
    let prov;
    try { prov = normalizeProvider(raw, id); } catch (e) { fail(`[pz] ${e.message}`); return 1; }
    if (!prov.model && !flags.yes) {
      // try to offer the models the endpoint reports (works for Ollama / LM Studio / custom OpenAI-compatible APIs)
      try {
        const ids = await listModels(prov);
        if (ids.length) {
          say(`Models offered by ${chatEndpoint(prov)}:`);
          ids.slice(0, 30).forEach((m, i) => say(`  ${i + 1}) ${m}${i === 0 ? dim('   (default)') : ''}`));
          if (process.stdin.isTTY) { say(dim('  Re-run with --model <model-id>. Example: npm run pz -- provider add --type local --preset ollama --id ollama --model ' + ids[0])); return 1; }
        }
      } catch { /* ignore: the generic message below is enough */ }
    }
    if (!prov.model) { fail(`[pz] provider add needs --model <model-id>. Tip: npm run pz -- provider models --base-url ${prov.baseUrl}`); return 1; }
    cfg.providers[id] = prov;
    if (flags.default || !cfg.defaultProvider) cfg.defaultProvider = id;
    const p = saveConfig(cfg, flags);
    say(green(`[pz] provider "${id}" saved to ${p}`));
    say(`  ${describeProvider(prov)}${cfg.defaultProvider === id ? green('   (default)') : ''}`);
    if (prov.type === 'local' && /127\.0\.0\.1|localhost/.test(prov.baseUrl)) say(dim('  tip: make sure the local server is running, then check it with: npm run pz -- provider test ' + id));
    return 0;
  }
  if (sub === 'set') {
    const id = rest[0];
    if (!id || !cfg.providers[id]) { fail(`[pz] Unknown provider "${id || ''}". Known: ${Object.keys(cfg.providers).join(', ') || '(none)'}`); return 1; }
    try { cfg.providers[id] = normalizeProvider(mergeProviderFlags(null, flags, cfg.providers[id]), id); }
    catch (e) { fail(`[pz] ${e.message}`); return 1; }
    if (flags.default) cfg.defaultProvider = id;
    const p = saveConfig(cfg, flags);
    say(green(`[pz] provider "${id}" updated in ${p}`));
    say(`  ${describeProvider(cfg.providers[id])}`);
    return 0;
  }
  if (sub === 'default') {
    const id = rest[0];
    if (!id || !cfg.providers[id]) { fail(`[pz] Unknown provider "${id || ''}". Known: ${Object.keys(cfg.providers).join(', ') || '(none)'}`); return 1; }
    cfg.defaultProvider = id;
    saveConfig(cfg, flags);
    say(green(`[pz] default provider: ${id}`));
    return 0;
  }
  if (sub === 'remove' || sub === 'rm' || sub === 'delete') {
    const id = rest[0];
    if (!id || !cfg.providers[id]) { fail(`[pz] Unknown provider "${id || ''}".`); return 1; }
    delete cfg.providers[id];
    if (cfg.defaultProvider === id) cfg.defaultProvider = Object.keys(cfg.providers)[0] || '';
    saveConfig(cfg, flags);
    say(green(`[pz] removed provider "${id}"${cfg.defaultProvider ? `; default is now "${cfg.defaultProvider}"` : ''}`));
    return 0;
  }
  if (sub === 'show') {
    const id = rest[0] || cfg.defaultProvider;
    if (!id || !cfg.providers[id]) { fail(`[pz] Unknown provider "${id || ''}".`); return 1; }
    say(JSON.stringify({ id, default: id === cfg.defaultProvider, ...publicProvider(cfg.providers[id]) }, null, 2));
    return 0;
  }
  if (sub === 'test' || sub === 'ping') {
    const picked = resolveProvider(cfg, flags, rest[0] || flags.provider || null);
    if (!picked) { fail('[pz] No provider to test. Add one first (npm run pz -- provider add ...).'); return 1; }
    return (await runProviderTest(picked.provider)) ? 0 : 1;
  }
  if (sub === 'models') {
    const picked = resolveProvider(cfg, flags, rest[0] || flags.provider || null);
    if (!picked) { fail('[pz] No provider given. Use: npm run pz -- provider models <id>   (or --base-url <url> for an ad-hoc check)'); return 1; }
    try {
      const ids = await listModels(picked.provider);
      if (!ids.length) say('(the endpoint returned an empty model list)');
      for (const m of ids) say(`${m === picked.provider.model ? green('*') : ' '} ${m}`);
      say(dim(`  * = current model of provider "${picked.id}" (${ids.length} listed)`));
      return 0;
    } catch (e) { printProviderError(e); return 1; }
  }
  fail(`[pz] Unknown provider command "${sub}". Try: provider list | add | set | remove | default | test | models | show`);
  return 1;
}

// ---------------------------------------------------------------------------------------------------
// settings
// ---------------------------------------------------------------------------------------------------
const SETTING_KEYS = ['music', 'scenes', 'seconds', 'stills', 'render', 'attempts', 'episodesDir'];

function cmdSettings(argv, flags) {
  const sub = (argv[0] || 'show').toLowerCase();
  const cfg = loadConfig(flags);
  if (sub === 'path') { say(cfg._path); return 0; }
  if (sub === 'set') {
    const key = argv[1]; const value = argv.slice(2).join(' ');
    if (!key || !SETTING_KEYS.includes(key)) { fail(`[pz] settings set needs a key: ${SETTING_KEYS.join(' | ')}`); return 1; }
    if (value === '') { fail('[pz] Missing value. Example: npm run pz -- settings set music tense'); return 1; }
    const d = { ...cfg.defaults };
    if (key === 'music') { if (!MUSIC_STYLES.includes(value)) { fail(`[pz] music must be one of: ${MUSIC_STYLES.join(', ')}`); return 1; } d.music = value; }
    else if (key === 'scenes') d.scenes = Math.min(8, Math.max(1, Math.round(num(value, d.scenes))));
    else if (key === 'seconds') d.seconds = Math.min(240, Math.max(8, Math.round(num(value, d.seconds))));
    else if (key === 'attempts') d.attempts = Math.min(5, Math.max(0, Math.round(num(value, d.attempts))));
    else if (key === 'stills' || key === 'render') d[key] = bool(value, d[key]);
    else if (key === 'episodesDir') d.episodesDir = value;
    cfg.defaults = d;
    saveConfig(cfg, flags);
    say(green(`[pz] default ${key} = ${JSON.stringify(d[key])}`));
    return 0;
  }
  // show
  if (flags.json) { say(JSON.stringify({ configPath: cfg._path, defaultProvider: cfg.defaultProvider, default: cfg.defaultProvider ? publicProvider(cfg.providers[cfg.defaultProvider]) : null, defaults: cfg.defaults, providers: Object.values(cfg.providers).map(publicProvider) }, null, 2)); return 0; }
  say(`config file : ${cfg._path}${cfg._exists ? '' : dim('  (not created yet)')}`);
  say(`providers   : ${Object.keys(cfg.providers).join(', ') || '(none)'}${cfg.defaultProvider ? `   default: ${cyan(cfg.defaultProvider)}` : ''}`);
  if (cfg.defaultProvider) say(`  ${describeProvider(cfg.providers[cfg.defaultProvider])}`);
  say(`defaults    : music=${cfg.defaults.music}  scenes=${cfg.defaults.scenes}  seconds=${cfg.defaults.seconds}  stills=${cfg.defaults.stills}  render=${cfg.defaults.render}  attempts=${cfg.defaults.attempts}  episodesDir=${cfg.defaults.episodesDir}`);
  say(dim(`change with: npm run pz -- settings set <${SETTING_KEYS.join('|')}> <value>`));
  return 0;
}

// ---------------------------------------------------------------------------------------------------
// interactive studio
// ---------------------------------------------------------------------------------------------------
async function ask(rl, q, dflt = '') {
  const suffix = dflt !== '' && dflt !== undefined ? dim(` [${dflt}]`) : '';
  const a = (await rl.question(`${q}${suffix}: `)).trim();
  return a === '' ? (dflt === undefined ? '' : String(dflt)) : a;
}
const yesNo = (a) => /^y(es)?$/i.test(String(a || '').trim());

async function askMultiline(rl, firstPrompt, morePrompt = '  ...continue (empty line to finish): ') {
  const lines = [];
  const first = (await rl.question(firstPrompt)).trim();
  if (!first) return '';
  lines.push(first);
  if (!first.endsWith('\\')) { // single-line briefs are fine; allow multi-line when the user ends a line with a backslash or keeps typing after a blank? keep simple: one extra prompt loop on backslash
    return first;
  }
  lines[0] = first.slice(0, -1).trim();
  for (;;) {
    const l = (await rl.question(morePrompt)).trim();
    if (!l) break;
    lines.push(l);
  }
  return lines.join(' ');
}

async function wizardProvider(rl, flags, cfgIn = null) {
  const cfg = cfgIn || loadConfig(flags);
  say('');
  say(bold('Add a provider'));
  say('  1) Local server   (Ollama, LM Studio, llama.cpp — runs on this PC)');
  say('  2) Custom API     (OpenAI-compatible endpoint: base URL + API key + model id)');
  const kind = (await ask(rl, 'Type [1/2]', '1')).toLowerCase();
  const custom = kind === '2' || kind === 'custom';
  let presetName = custom ? 'custom' : null;
  const raw = { type: custom ? 'custom' : 'local', flavor: 'openai', apiKey: '', apiKeyEnv: '', model: '', label: '', baseUrl: '', headers: {} };
  if (!custom) {
    say('  Local presets:');
    say('    1) Ollama     http://127.0.0.1:11434/v1   (run: ollama serve ; pull a model with: ollama pull <model>)');
    say('    2) LM Studio  http://127.0.0.1:1234/v1    (Developer > Start Server)');
    say('    3) llama.cpp  http://127.0.0.1:8080/v1    (llama-server -m <model.gguf>)');
    say('    4) Other local URL');
    const pick = (await ask(rl, 'Preset [1-4]', '1')).toLowerCase();
    presetName = pick === '2' ? 'lmstudio' : pick === '3' ? 'llamacpp' : pick === '4' ? null : 'ollama';
    const preset = presetName ? PROVIDER_PRESETS[presetName] : null;
    raw.type = 'local'; raw.flavor = 'openai'; raw.baseUrl = preset ? preset.baseUrl : ''; raw.label = preset ? preset.label : 'Local provider';
  } else {
    say('  Custom API presets (OpenAI-compatible: base URL + API key + model id):');
    say('    1) OpenCode Go   https://opencode.ai/inference/go/v1   (Go key; the x-opencode-session + User-Agent headers are sent automatically)');
    say('    2) Other OpenAI-compatible API');
    const cpick = (await ask(rl, 'Preset [1-2]', '2')).toLowerCase();
    presetName = cpick === '1' ? 'opencode-go' : 'custom';
    const preset = PROVIDER_PRESETS[presetName];
    raw.baseUrl = preset.baseUrl; raw.label = preset.label;
  }
  raw.baseUrl = await ask(rl, 'Base URL', raw.baseUrl);
  if (isOpenCodeGo({ baseUrl: raw.baseUrl })) {
    if (!raw.label || raw.label === 'Custom API') raw.label = 'OpenCode Go';
    say(dim('  OpenCode Go endpoint detected: requests will carry x-opencode-session + a project-zero User-Agent automatically.'));
    if (presetName === 'custom') presetName = 'opencode-go';
  }
  if (custom) {
    raw.type = 'custom';
    raw.model = (await ask(rl, 'Model id', raw.model || 'model-id')) || '';
    let label = (await ask(rl, 'Label', raw.label || 'Custom API')).trim();
    if (looksLikeSecret(label)) { warn('  That looks like an API key, not a label — using the default label instead (a label is just a display name).'); label = raw.label || 'Custom API'; }
    raw.label = label;
    const key = (await ask(rl, 'API key (leave empty to use an environment variable instead)', '')).trim();
    if (key) raw.apiKey = key;
    const envName = (await ask(rl, 'Environment variable holding the API key (optional; wins over a stored key)', raw.apiKeyEnv || '')).trim();
    if (envName) raw.apiKeyEnv = envName;
    const extra = (await ask(rl, 'Extra HTTP headers? "Name: Value; Name2: Value2" (optional, usually empty)', '')).trim();
    if (extra) { for (const part of extra.split(';')) { const i = part.indexOf(':'); if (i > 0) raw.headers[part.slice(0, i).trim()] = part.slice(i + 1).trim(); } }
  } else {
    raw.type = 'local';
    // try to list models from the local server
    let ids = [];
    try { ids = await listModels({ ...raw, type: 'local', flavor: 'openai' }); }
    catch (e) { warn(`  Could not list models (${e.message.split('.')[0]}).`); }
    if (ids.length) {
      say('  Models offered by the server:');
      ids.slice(0, 25).forEach((m, i) => say(`    ${String(i + 1).padStart(2)}) ${m}`));
      const pickM = await ask(rl, 'Pick a number or type a model id', ids[0]);
      raw.model = /^\d+$/.test(pickM) && ids[Number(pickM) - 1] ? ids[Number(pickM) - 1] : pickM;
    } else {
      say(dim('  No models listed. Type the model id (for Ollama: run `ollama list` to see installed models).'));
      raw.model = await ask(rl, 'Model id', raw.model || '');
    }
    if (!raw.model) { fail('[pz] A model id is required.'); return 1; }
    raw.label = await ask(rl, 'Label', raw.label);
    const envName = (await ask(rl, 'API key env var (optional; local servers usually need no key)', '')).trim();
    if (envName) raw.apiKeyEnv = envName;
  }
  const defaultId = presetName || (custom ? 'custom' : 'local');
  const id = (await ask(rl, 'Provider id', defaultId)).replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase() || defaultId;
  if (cfg.providers[id]) {
    const ow = await ask(rl, `Provider "${id}" already exists — overwrite? [y/N]`, 'N');
    if (!yesNo(ow)) { say('cancelled.'); return 1; }
  }
  let prov;
  try { prov = normalizeProvider(raw, id); } catch (e) { fail(`[pz] ${e.message}`); return 1; }
  cfg.providers[id] = prov;
  const makeDefault = !cfg.defaultProvider || yesNo(await ask(rl, `Set "${id}" as the default provider? [Y/n]`, 'Y'));
  if (makeDefault) cfg.defaultProvider = id;
  const p = saveConfig(cfg, flags);
  say(green(`[pz] saved provider "${id}" to ${p}`));
  say(`  ${describeProvider(prov)}${cfg.defaultProvider === id ? green('   (default)') : ''}`);
  const t = await ask(rl, 'Test it now (sends a tiny request)? [Y/n]', 'Y');
  if (yesNo(t)) await runProviderTest(prov);
  return 0;
}

async function interactiveCreate(rl, flags, cfgIn = null) {
  const cfg = cfgIn || loadConfig(flags);
  const d = cfg.defaults;
  say('');
  if (!Object.keys(cfg.providers).length) {
    warn('No providers configured yet — add one first (local Ollama/LM Studio/llama.cpp or a custom API).');
    const go = await ask(rl, 'Add a provider now? [Y/n]', 'Y');
    if (!yesNo(go)) return 1;
    const r = await wizardProvider(rl, flags, cfg);
    if (r !== 0) return r;
  }
  say(bold('Create a story from a prompt'));
  say(dim('  Tip: write the premise and the beats you want; the writer turns it into a Project Zero script.'));
  const idea = await askMultiline(rl, 'Story idea: ');
  if (!idea) { say('cancelled (empty idea).'); return 1; }
  const scenes = String(Math.min(8, Math.max(1, Math.round(num(await ask(rl, 'Scenes', d.scenes), d.scenes)))));
  const seconds = String(Math.min(240, Math.max(8, Math.round(num(await ask(rl, 'Target length in seconds', d.seconds), d.seconds)))));
  const style = await ask(rl, 'Tone / genre (optional, e.g. "mystery fantasy", "emotional drama", "suspense")', '');
  const title = await ask(rl, 'Title (optional; empty = writer chooses)', '');
  const music = (await ask(rl, `Music (${MUSIC_STYLES.join('/')})`, d.music)).toLowerCase();
  const episode = await ask(rl, 'Episode folder name under episodes/ (empty = from title)', '');
  const picked = resolveProvider(cfg, flags, flags.provider || null);
  if (!picked) { fail('[pz] No provider available.'); return 1; }
  if (Object.keys(cfg.providers).length > 1) say(dim(`  using provider "${picked.id}" (${picked.provider.model}); change with: provider default <id> or --provider <id>`));
  const compile = yesNo(await ask(rl, 'Generate the story and compile the episode now (TTS, audio, timeline)?', 'Y'));
  let stills = false, render = false;
  if (compile) {
    stills = yesNo(await ask(rl, 'Render a contact sheet for visual QA?', d.stills ? 'Y' : 'Y'));
    render = yesNo(await ask(rl, 'Render the full MP4 now? (takes minutes)', d.render ? 'Y' : 'N'));
  }
  const req = {
    idea, episode, scenes: Number(scenes), seconds: Number(seconds), style, title, music: MUSIC_STYLES.includes(music) ? music : d.music,
    tag: '', tail: flags.tail, endHold: flags['end-hold'], providerId: flags.provider || picked.id, model: flags.model || '',
    attempts: flags['no-repair'] ? 0 : Math.round(num(flags.attempts, d.attempts)), compile, stills, render, force: !!flags.force,
    castHints: String(flags['cast-hints'] || flags.cast || ''), settingHints: String(flags['setting-hints'] || flags.settings || ''), endWith: String(flags.ending || ''), avoid: String(flags.avoid || ''),
    outDir: flags['out-dir'] ? path.resolve(String(flags['out-dir'])) : null,
  };
  return runCreate(req, flags, say);
}

function listEpisodes(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && fs.existsSync(path.join(root, e.name, 'story.md'))).map((e) => e.name).sort();
}

async function interactiveEpisodes(rl, flags, cfg) {
  const root = episodesRoot(flags, cfg.defaults);
  const eps = listEpisodes(root);
  if (!eps.length) { say(`no episodes with a story.md found in ${root}.`); return 0; }
  say('');
  say(bold('Episodes'));
  eps.forEach((e, i) => { const has = fs.existsSync(path.join(root, e, 'out', `${e}.mp4`)); say(`  ${String(i + 1).padStart(2)}) ${e}${has ? green('  (mp4 rendered)') : ''}`); });
  const pick = await ask(rl, 'Pick an episode number (empty = back)', '');
  const idx = Number(pick) - 1;
  if (!pick || !(idx >= 0 && idx < eps.length)) return 0;
  const epRel = epRelOf(path.join(root, eps[idx]));
  say(`  1) Compile (story -> plan -> TTS/audio -> timeline)`);
  say(`  2) Contact sheet (stills)`);
  say(`  3) Full MP4 render`);
  say(`  4) Report (bench + ffprobe + GPU probe)`);
  say(`  5) Preview in the browser with audio`);
  say(`  6) Back`);
  const what = await ask(rl, 'Action [1-6]', '1');
  try { rl.pause(); } catch { /* ignore */ }
  let status = 0;
  try {
    if (what === '1') status = runStoryCli(['compile', epRel]);
    else if (what === '2') status = runStoryCli(['stills', epRel, '--scale', '0.4']);
    else if (what === '3') status = runStoryCli(['render', epRel]);
    else if (what === '4') status = runStoryCli(['report', epRel]);
    else if (what === '5') status = runStoryCli(['preview', epRel]);
  } finally { try { rl.resume(); } catch { /* ignore */ } }
  return status;
}

async function interactiveProviders(rl, flags) {
  for (;;) {
    const cfg = loadConfig(flags);
    say('');
    printProviderList(cfg, {});
    say('');
    say(bold('Providers & settings'));
    say('  1) Add a provider (local or custom API)');
    say('  2) Set the default provider');
    say('  3) Test a provider');
    say('  4) List models offered by a provider');
    say('  5) Remove a provider');
    say('  6) Edit defaults (music, scenes, seconds, stills, render)');
    say('  7) Back');
    const c = await ask(rl, 'Choice [1-7]', '7');
    if (c === '1') { await wizardProvider(rl, flags, cfg); }
    else if (c === '2') {
      const id = await ask(rl, 'Provider id to make default', cfg.defaultProvider || '');
      if (!id || !cfg.providers[id]) { warn('unknown provider id.'); continue; }
      cfg.defaultProvider = id; saveConfig(cfg, flags); say(green(`default provider: ${id}`));
    } else if (c === '3') {
      const id = await ask(rl, 'Provider id to test', cfg.defaultProvider || '');
      if (!id || !cfg.providers[id]) { warn('unknown provider id.'); continue; }
      await runProviderTest(cfg.providers[id]);
    } else if (c === '4') {
      const id = await ask(rl, 'Provider id', cfg.defaultProvider || '');
      if (!id || !cfg.providers[id]) { warn('unknown provider id.'); continue; }
      try {
        const ids = await listModels(cfg.providers[id]);
        if (!ids.length) say('(empty model list)');
        for (const m of ids) say(`${m === cfg.providers[id].model ? green('*') : ' '} ${m}`);
        const setM = await ask(rl, 'Set one of these as the model? (type its id, or leave empty)', '');
        if (setM) { cfg.providers[id].model = setM; saveConfig(cfg, flags); say(green(`model of "${id}" set to ${setM}`)); }
      } catch (e) { printProviderError(e); }
    } else if (c === '5') {
      const id = await ask(rl, 'Provider id to remove', '');
      if (!id || !cfg.providers[id]) { warn('unknown provider id.'); continue; }
      if (!yesNo(await ask(rl, `Remove provider "${id}"? [y/N]`, 'N'))) continue;
      delete cfg.providers[id]; if (cfg.defaultProvider === id) cfg.defaultProvider = Object.keys(cfg.providers)[0] || '';
      saveConfig(cfg, flags); say(green(`removed "${id}"`));
    } else if (c === '6') {
      for (const k of SETTING_KEYS) {
        const cur = cfg.defaults[k];
        const v = await ask(rl, `default ${k}`, String(cur));
        if (String(v) !== String(cur)) {
          if (k === 'music') { if (MUSIC_STYLES.includes(v)) cfg.defaults.music = v; else warn(`music must be one of ${MUSIC_STYLES.join(', ')}`); }
          else if (k === 'scenes') cfg.defaults.scenes = Math.min(8, Math.max(1, Math.round(num(v, cur))));
          else if (k === 'seconds') cfg.defaults.seconds = Math.min(240, Math.max(8, Math.round(num(v, cur))));
          else if (k === 'attempts') cfg.defaults.attempts = Math.min(5, Math.max(0, Math.round(num(v, cur))));
          else if (k === 'stills' || k === 'render') cfg.defaults[k] = bool(v, cur);
          else if (k === 'episodesDir') cfg.defaults.episodesDir = String(v);
        }
      }
      saveConfig(cfg, flags); say(green('defaults saved.'));
    } else if (c === '7' || c === '') return 0;
  }
}

async function cmdMenu(flags) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const cfg = loadConfig(flags);
      const def = cfg.defaultProvider && cfg.providers[cfg.defaultProvider] ? cfg.providers[cfg.defaultProvider] : null;
      say('');
      say(bold('╔══════════════════════════════════════════════════════════════╗'));
      say(bold('║   PROJECT ZERO — AI story studio                             ║'));
      say(bold('╚══════════════════════════════════════════════════════════════╝'));
      say(`  provider : ${def ? `${cyan(cfg.defaultProvider)}  ${def.label}  model=${def.model || '(none)'}  ${chatEndpoint(def)}` : yellow('none configured — choose 2 to add a local or custom provider')}`);
      say(`  settings : ${cfg._path}`);
      say(`  defaults : music=${cfg.defaults.music}  scenes=${cfg.defaults.scenes}  seconds=${cfg.defaults.seconds}  stills=${cfg.defaults.stills}  render=${cfg.defaults.render}`);
      say('');
      say('  1) Create a story from a prompt   (prompt -> story.md -> compile -> stills -> render)');
      say('  2) Providers & settings           (local: Ollama / LM Studio / llama.cpp; custom: base URL + API key + model)');
      say('  3) Compile / stills / render an existing episode');
      say('  4) Help (commands & story format)');
      say('  5) Quit');
      const c = (await rl.question('\n  Choose [1-5]: ')).trim();
      if (c === '1') { await interactiveCreate(rl, flags); await rl.question(dim('\n  Press Enter to return to the menu...')); }
      else if (c === '2') { await interactiveProviders(rl, flags); }
      else if (c === '3') { await interactiveEpisodes(rl, flags, cfg); await rl.question(dim('\n  Press Enter to return to the menu...')); }
      else if (c === '4') { printHelp(); await rl.question(dim('\n  Press Enter to return to the menu...')); }
      else if (c === '5' || c === 'q' || c === 'quit' || c === '') break;
      else say('  unknown choice.');
    }
  } catch (e) {
    if (e && (e.code === 'ERR_USE_AFTER_CLOSE' || /closed/i.test(String(e.message)))) return 0; // piped stdin ended
    throw e;
  } finally { rl.close(); }
  return 0;
}

// ---------------------------------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------------------------------
async function main() {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  if (flags.version) { say(VERSION); return 0; }
  if (flags.help) { printHelp(); return 0; }
  const cmd = (pos[0] || '').toLowerCase();
  const rest = pos.slice(1);
  if (!cmd) {
    if (process.stdin.isTTY) return cmdMenu(flags);
    printHelp();
    return 0;
  }
  if (cmd === 'help') { printHelp(); return 0; }
  if (cmd === 'menu' || cmd === 'studio' || cmd === 'interactive') return cmdMenu(flags);
  if (cmd === 'create' || cmd === 'new' || cmd === 'prompt' || cmd === 'generate') return cmdCreate(rest, flags);
  if (cmd === 'provider' || cmd === 'providers') return cmdProvider(rest, flags);
  if (cmd === 'settings' || cmd === 'setting' || cmd === 'config') return cmdSettings(rest, flags);
  if (cmd === 'episodes' || cmd === 'list') {
    const cfg = loadConfig(flags);
    for (const e of listEpisodes(episodesRoot(flags, cfg.defaults))) say(e);
    return 0;
  }
  // no known command: treat the whole line as a story brief -> create
  if (pos[0] && !pos[0].startsWith('-')) return cmdCreate(pos, flags);
  printHelp();
  return 0;
}

main().then((code) => { if (typeof code === 'number') process.exitCode = code; }).catch((e) => {
  if (e instanceof ProviderError || (e && e.name === 'ProviderError')) printProviderError(e);
  else fail(`[pz] error: ${e && e.message ? e.message : e}`);
  process.exitCode = 1;
});
