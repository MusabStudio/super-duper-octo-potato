// Canonical Story IR schema constants for Project Zero 4.0.
export const STORY_IR_VERSION = '4.0';

export const EVENT_TYPES = ['action', 'dialogue', 'emotion', 'sound', 'camera', 'presence', 'prop', 'voiceover', 'sceneEnd', 'unknown'];

export const EXPRESSION_NAMES = ['calm', 'serious', 'determined', 'alert', 'happy', 'smirk', 'angry', 'sad', 'shock', 'fear', 'confused'];

export const REQUIRED_IR_KEYS = ['version', 'project', 'cast', 'environments', 'props', 'scenes', 'audio', 'directorialStyle'];

export const SCENE_REQUIRED_KEYS = ['id', 'environmentId', 'characters', 'events', 'dialogue', 'cameraRequirements'];

/** Returns an empty, valid Story IR skeleton (useful for tests and authoring tools). */
export function createEmptyIR(title = 'Untitled') {
  return {
    version: STORY_IR_VERSION,
    project: { title, duration: null, style: 'anime', fps: 24, aspectRatio: '9:16', tag: title.toUpperCase(), source: null, format: 'json' },
    cast: [], environments: [], props: [], scenes: [],
    audio: { music: { style: 'drone', gain: 0.24 } },
    directorialStyle: { cameraRules: 'context-sensitive', continuity: '180-degree', framing: '9:16 safe margins', pacing: 'cinematic' },
    diagnostics: { notes: [], ambiguities: [], unknown: [], unsupportedInterpretations: [] },
  };
}

/** Compact human-readable summary for planning reports. */
export function summarizeIR(ir) {
  return {
    title: ir.project?.title,
    format: ir.project?.format,
    cast: (ir.cast || []).map((c) => ({ id: c.id, name: c.name, preset: c.preset || null, archetype: c.archetype || null })),
    environments: (ir.environments || []).map((e) => ({ id: e.id, type: e.type, time: e.time || 'default', features: e.features || [] })),
    scenes: (ir.scenes || []).map((s) => ({
      id: s.id, title: s.title, environmentId: s.environmentId,
      events: (s.events || []).map((e) => `${e.id} [${e.type}${e.action ? ':' + e.action : ''}${e.actorId ? ' by ' + e.actorId : ''}] ${e.sourceText || e.text || ''}`.trim()),
    })),
  };
}
