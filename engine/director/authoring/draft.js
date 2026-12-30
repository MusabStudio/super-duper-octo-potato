// Story-draft helpers for the AI authoring CLI: extract Markdown from a model reply, preflight it through
// the REAL compiler chain (interpreter -> validator -> cast/env resolvers -> planner) without touching any
// file, and turn diagnostics into a short problem list the model can repair.
// Pure ESM (no fs, no three).
import { interpretStory } from '../story-interpreter/parser.js';
import { validateStoryIR } from '../story-ir/validator.js';
import { slugify } from '../story-interpreter/entities.js';
import { resolveCast } from '../characters/resolver.js';
import { resolveEnvironment } from '../environments/resolver.js';
import { planStory } from '../scene-planner/planner.js';

/** Pulls the story Markdown out of a model reply (fenced block, preamble, CRLF, stray fence lines). */
export function extractStoryMarkdown(text) {
  let t = String(text || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').trim();
  if (!t) return '';
  // 1) prefer a fenced block that contains a "# " heading
  const fences = [...t.matchAll(/```[a-zA-Z0-9_-]*[ \t]*\n([\s\S]*?)```/g)].map((m) => m[1].trim());
  const withHeading = fences.find((f) => /^#\s+\S/m.test(f));
  if (withHeading) t = withHeading;
  else {
    // 2) strip an opening / closing fence if the model forgot to close or open one
    t = t.replace(/^```[a-zA-Z0-9_-]*[ \t]*\n?/, '').replace(/\n```\s*$/, '').trim();
  }
  // 3) drop any preamble before the first top-level heading and anything after a closing fence
  const idx = t.search(/^#\s+\S/m);
  if (idx > 0) t = t.slice(idx);
  t = t.replace(/\n```[\s\S]*$/, '').trim();
  return t ? t + '\n' : '';
}

/** Title = first "# " heading of the Markdown (falls back to the given name). */
export function titleFromMarkdown(md, fallback = 'Untitled Story') {
  const m = String(md || '').match(/^#\s+(.+?)\s*#*\s*$/m);
  return m ? m[1].replace(/[`*_]/g, '').trim() : fallback;
}

/** Episode folder slug from a title: lowercase, hyphenated, max 48 chars. */
export function slugFromTitle(title, fallback = 'ai-story') {
  const s = String(title || '').toLowerCase().normalize('NFKD').replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '');
  return s || fallback;
}

/**
 * Runs a Markdown draft through the real compiler chain (offline, estimated durations) and collects
 * every non-info diagnostic. No files are written and no TTS/audio is generated.
 * @returns {{ title, ir, validation, preflight: object, stats, problems, blocking }}
 */
export function preflightStory(markdown, { sourceName } = {}) {
  const md = String(markdown || '');
  const title = titleFromMarkdown(md, sourceName || 'Untitled Story');
  let ir = null, validation = null, rc = { cast: [], diagnostics: [] }, envs = [], plan = null;
  const diagnostics = [];
  const fatal = [];
  try {
    ir = interpretStory({ text: md, sourceName: sourceName || title });
    validation = validateStoryIR(ir);
    diagnostics.push(...validation.errors, ...validation.warnings, ...validation.suggestions);
    rc = resolveCast(ir.cast || []);
    diagnostics.push(...rc.diagnostics);
    envs = (ir.environments || []).map((e, i) => resolveEnvironment(e, i));
    for (const e of envs) diagnostics.push(...(e.diagnostics || []));
    const options = { fps: 24, voiceSpeed: 1.04, narratorVoice: ir.project?.voice || 'am_michael' };
    const r = planStory({ ir, resolvedCast: rc.cast, environments: envs, voice: null, options });
    plan = r.plan;
    diagnostics.push(...r.diagnostics);
  } catch (e) {
    fatal.push(String(e && e.message ? e.message : e));
  }

  // ---- problem list (what the repair prompt shows) ----
  const problems = [];
  const seen = new Set();
  const add = (kind, line, detail) => {
    const key = `${kind}|${line || ''}|${detail || ''}`;
    if (seen.has(key)) return; seen.add(key);
    problems.push({ kind, line: line ? String(line).replace(/\s+/g, ' ').trim() : '', detail: String(detail || '') });
  };
  for (const f of fatal) add('error', '', f);
  // unknown sentences (interpreter could not match the bullet)
  const unknown = ir?.diagnostics?.unknown || [];
  for (const u of unknown) {
    const line = u.sourceText || u.rawClause || '';
    const why = u.reason ? ` (${u.reason})` : '';
    add('unknown sentence', line, `not understood by the rule-based interpreter${why} — rewrite this bullet so it matches one of the supported sentence forms, or delete it.`);
  }
  // unsupported actions (dropped by the planner)
  for (const u of plan?.unsupported || []) {
    add('unsupported action', u.sourceText || '', `${u.action} is not supported and was dropped: ${u.reason} Suggestion: ${u.suggestion}`);
  }
  const unknownLines = new Set(unknown.map((u) => (u.sourceText || u.rawClause || '').trim()));
  const unsupportedLines = new Set((plan?.unsupported || []).map((u) => (u.sourceText || '').trim()));
  for (const d of diagnostics) {
    if (!d || d.level === 'info') continue;
    // already listed with their exact sentence above (unknown sentences / dropped unsupported actions)
    if (['UNRECOGNIZED_SENTENCE', 'ACTION_UNSUPPORTED', 'UNKNOWN_STORY_ITEM', 'AMBIGUOUS_REFERENCE'].includes(d.code)) continue;
    const src = String(d.sourceText || '').trim();
    if (src && (unknownLines.has(src) || unsupportedLines.has(src))) continue;
    add(d.level === 'suggestion' ? 'suggestion' : (d.level === 'error' ? 'error' : 'warning'), src, `${d.code}: ${d.message}${d.suggestion ? ` Suggestion: ${d.suggestion}` : ''}`);
  }
  const blocking = problems.filter((p) => p.kind !== 'suggestion');

  // ---- stats ----
  const scenes = plan?.scenes || [];
  const beats = scenes.reduce((a, s) => a + (s.beats?.length || 0), 0);
  const actionsUsed = new Set();
  for (const s of ir?.scenes || []) for (const e of s.events || []) if (e.type === 'action' && e.action) actionsUsed.add(e.action);
  const stats = {
    title,
    format: ir?.project?.format || 'markdown',
    scenes: scenes.length,
    environments: (plan?.environments || []).map((e) => `${e.type}@${e.time}`),
    cast: rc.cast.map((c) => ({ id: c.id, name: c.name, presetId: c.presetId, voice: c.voice, generated: !!c.generated })),
    beats,
    dialogueLines: plan?.dialogue?.length || 0,
    voiceoverLines: (plan?.dialogue || []).filter((d) => d.who === 'narrator' || !d.actorId).length,
    sfx: plan?.sfx?.length || 0,
    vfx: 0,
    actions: [...actionsUsed].sort(),
    unsupported: plan?.unsupported?.length || 0,
    unknown: unknown.length,
    duration: plan ? Number(plan.duration || 0) : 0,
    contentEnd: plan ? Number(plan.contentEnd || 0) : 0,
    errors: problems.filter((p) => p.kind === 'error').length,
    warnings: problems.filter((p) => p.kind === 'warning').length,
    blocking: blocking.length,
    suggestions: problems.filter((p) => p.kind === 'suggestion').length,
  };
  return { title, ir, validation, rc, envs, plan, diagnostics, problems, blocking, stats };
}

/** Compact bullet list of the problems, for the repair prompt / CLI output. */
export function formatProblems(problems, limit = 40) {
  const list = (problems || []).slice(0, limit).map((p) => {
    const where = p.line ? `"${p.line}"` : '(story structure)';
    return `- [${p.kind}] ${where}${p.detail ? ` -> ${p.detail}` : ''}`;
  });
  if ((problems || []).length > limit) list.push(`- ... and ${problems.length - limit} more`);
  return list.join('\n');
}

/** Derives the story.json config for a generated draft. */
export function configFromDraft({ title, stats, options = {}, provider = null, model = null, prompt = '' }) {
  return {
    id: options.id,
    title: options.title || title,
    tag: options.tag || undefined,
    fps: options.fps || 24,
    music: options.music || undefined,
    options: { tail: options.tail ?? 3.4, ...(options.endHold ? { endHold: options.endHold } : {}), ...(options.extraOptions || {}) },
    authoring: provider ? { tool: 'tools/pz.mjs', provider: provider.id || null, providerLabel: provider.label || null, model: model || null, prompt: String(prompt || '').slice(0, 4000), generatedAt: new Date().toISOString(), attempts: options.attempts ?? 1, stats: { scenes: stats.scenes, beats: stats.beats, dialogueLines: stats.dialogueLines } } : undefined,
  };
}
