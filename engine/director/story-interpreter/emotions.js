// Emotion lexicon → internal expression names (must be keys of EXPRESSIONS in anime/character/animation.js).
export const EMOTION_LEXICON = [
  { expr: 'fear', words: ['frightened', 'afraid', 'scared', 'terrified', 'fearful', 'panicked', 'trembling', 'horrified', 'fear'] },
  { expr: 'shock', words: ['shocked', 'surprised', 'stunned', 'astonished', 'alarmed', 'startled', 'wide-eyed', 'surprise'] },
  { expr: 'angry', words: ['angry', 'furious', 'enraged', 'rage', 'irritated', 'anger'] },
  { expr: 'sad', words: ['sad', 'heartbroken', 'upset', 'sorrowful', 'grieving', 'tearful', 'miserable', 'devastated', 'sadness'] },
  { expr: 'determined', words: ['determined', 'resolute', 'resolved', 'confident', 'brave', 'fearless', 'determination'] },
  { expr: 'confused', words: ['confused', 'puzzled', 'bewildered', 'baffled', 'uncertain', 'confusion'] },
  { expr: 'alert', words: ['alert', 'wary', 'suspicious', 'curious', 'intrigued', 'watchful', 'cautious', 'tense', 'nervous', 'anxious', 'uneasy', 'suspicion', 'curiosity'] },
  { expr: 'happy', words: ['happy', 'joyful', 'delighted', 'cheerful', 'glad', 'smiling', 'smiles', 'smiled', 'grins', 'grinned', 'laughs', 'laughed'] },
  { expr: 'calm', words: ['relieved', 'calm', 'peaceful', 'relaxed', 'safe', 'serene', 'relief'] },
  { expr: 'serious', words: ['serious', 'stern', 'grave', 'solemn'] },
  { expr: 'smirk', words: ['smirk', 'smirks', 'smirked', 'amused'] },
];

const WORD_TO_EXPR = new Map();
for (const e of EMOTION_LEXICON) for (const w of e.words) WORD_TO_EXPR.set(w, e.expr);

export const EMOTION_WORDS = [...WORD_TO_EXPR.keys()].sort((a, b) => b.length - a.length).join('|');

export const EMOTION_ACTION = {
  fear: 'FEAR', shock: 'SURPRISE', angry: 'ANGER', sad: 'SADNESS', confused: 'CONFUSION',
  alert: 'SUSPICION', determined: 'DETERMINATION', calm: 'RELIEF', happy: null, serious: null, smirk: null,
};

export const EXPRESSION_INTENSITY = {
  calm: 0.25, serious: 0.4, smirk: 0.45, happy: 0.5, alert: 0.6, determined: 0.65,
  confused: 0.55, sad: 0.72, angry: 0.8, shock: 0.9, fear: 0.95,
};

export function exprForWord(word) {
  return WORD_TO_EXPR.get(String(word).toLowerCase()) || null;
}

export function detectEmotion(text = '') {
  const t = String(text).toLowerCase();
  for (const e of EMOTION_LEXICON) {
    for (const w of e.words) {
      if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)) return { expression: e.expr, word: w, intensity: EXPRESSION_INTENSITY[e.expr] ?? 0.6 };
    }
  }
  return null;
}

/** Builds the emotion regex fragment for "looks <emotion>" / "is <emotion>" patterns. */
export function emotionWordRegex() { return `(?:${EMOTION_WORDS})`; }
