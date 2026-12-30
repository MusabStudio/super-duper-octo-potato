// Rule-based action / event extraction from natural-language narration clauses.
// This is an explicit, inspectable contract — every match records the original sentence as sourceText.
// It is NOT a general natural-language understanding model; unmatched sentences become `unknown` events
// and are reported honestly by the resolver/validator.
import { detectEmotion, emotionWordRegex, exprForWord, EMOTION_ACTION, EXPRESSION_INTENSITY } from './emotions.js';
import { propKindFromText, isPropNoun } from './entities.js';

const EMO = emotionWordRegex();
const LEAD_ADVERB = /^(?:(suddenly|immediately|then|slowly|quietly|at once|without warning|carefully|gently|instantly)\s*,?\s+)/i;

function modifiers(text, extra = {}) {
  const t = String(text).toLowerCase();
  return {
    pace: /\bslowly\b|\bslow\b|\bgradually\b/.test(t) ? 'slow' : /\bquickly\b|\bfast\b|\bimmediately\b|\bsuddenly\b|\brushes\b|\bbolts\b/.test(t) ? 'fast' : extra.pace || 'normal',
    sudden: /\bsuddenly\b|\bwithout warning\b|\babruptly\b/.test(t) || !!extra.sudden,
    immediate: /\bimmediately\b|\binstantly\b|\bat once\b/.test(t) || !!extra.immediate,
    ...extra,
  };
}

function soundKindFrom(text) {
  const t = text.toLowerCase();
  if (/train|horn|whistle/.test(t)) return 'train_horn';
  if (/bell|chime/.test(t)) return 'bell';
  if (/footstep|steps|footfalls/.test(t)) return 'footsteps';
  if (/roar|howl|scream|shriek/.test(t)) return 'roar';
  if (/whisper|voice/.test(t)) return 'whisper';
  if (/door|gate/.test(t)) return 'door';
  if (/rumble|rumbl|thunder|low growl/.test(t)) return 'rumble';
  if (/crack|snap/.test(t)) return 'crack';
  return 'mysterious';
}

function parseCamera(sentence) {
  const m = sentence.match(/^(?:the\s+)?camera\s+(?:(slowly|gently|quietly|suddenly)\s+)?(reveals?|focuses?\s+on|zooms?\s+in\s+on|pushes?\s+in\s+on|closes?\s+in\s+on|pulls?\s+back(?:\s+to\s+show)?|shows?|pans?\s+to|moves?\s+to|lingers?\s+on)\s+(.+?)(?:\s+(slowly|gently))?$/i);
  if (!m) return null;
  const adv = (m[1] || '') + ' ' + (m[4] || '');
  const verb = m[2].toLowerCase();
  let rest = m[3].trim().replace(/^(on|at|toward|towards)\s+/i, '');
  let directive = 'reveal';
  if (/focus|zoom|push|close|linger/.test(verb)) directive = 'closeup';
  else if (/pull/.test(verb)) directive = 'wide';
  else if (/pan|move/.test(verb)) directive = 'look';
  let subjectRef = rest, anchorRef = null;
  const onM = rest.match(/^(.+?)\s+(?:on|beside|near|by)\s+(?:the\s+)?(.+)$/i);
  if (onM && propKindFromText(onM[1])) { subjectRef = onM[1].trim(); anchorRef = onM[2].trim(); directive = 'propFocus'; }
  return {
    type: 'camera', directive, subjectRef, anchorRef,
    modifiers: modifiers(sentence + ' ' + adv, { pace: /slow|gently|linger/.test(adv) ? 'slow' : undefined }),
    sourceText: sentence,
  };
}

function parseSound(sentence) {
  // "Kael hears a mysterious sound." / "He hears something behind him."
  let m = sentence.match(/^(.+?)\s+(?:hears?|hearing)\s+(?:a|an|the)?\s*(.+?)(?:\s+(behind|near|beside|from|outside|inside|above|below|through)\b(.*))?$/i);
  if (m) {
    const full = m[2] + ' ' + (m[3] || '') + ' ' + (m[4] || '');
    return { type: 'sound', actorRef: m[1].trim(), soundKind: soundKindFrom(full + ' ' + sentence), origin: (m[3] || '').trim(), rest: (m[4] || '').trim(), modifiers: modifiers(sentence), sourceText: sentence };
  }
  // "A mysterious sound echoes behind him." / "A distant train horn blares through the station."
  m = sentence.match(/^(.*?)\b(sound|noise|horn|bell|rumble|rumbling|footsteps|footsteps|steps|whisper|scream|roar|crack|thunder|train horn|chime|howl|echo)\b\s+(?:echoes?|rings?|sounds?|rumbles?|blares?|rolls?|calls? out|tolls?|chimes?|clangs?|booms?|cuts|comes?|fills?|sweeps?|washes?|grows?|cracks?|shakes?)\b(.*)$/i);
  if (m) {
    const left = m[1].trim();
    const noun = m[2].trim();
    const rest = m[3].trim();
    const full = `${left} ${noun} ${rest}`;
    const pron = rest.match(/\b(behind|near|beside|around|above|to)\s+(him|her|them)\b/i) || rest.match(/\b(him|her|them)\b/i);
    return {
      type: 'sound', actorRef: null, listenerPronoun: pron ? (pron[2] || pron[1] || '').toLowerCase() : null,
      origin: (rest.match(/\b(behind|near|beside|outside|inside|above|below|through|from)\b/i) || [''])[0].toLowerCase(),
      soundKind: soundKindFrom(full), modifiers: modifiers(sentence), sourceText: sentence,
    };
  }
  return null;
}

function parseStageOrProp(sentence) {
  // Presence: "Elian is already in the room."
  let m = sentence.match(/^(.+?)\s+(?:is|are)\s+already\s+(?:in|at|inside|present in|waiting in|standing in|seated in|by|near)\s+(.+)$/i);
  if (m) return [{ type: 'presence', actorRef: m[1].trim(), targetRef: m[2].trim(), sourceText: sentence }];
  // Hidden presence: "A towering creature lurks in the shadows at the far end." / "A tall figure waits in the shadows at the far end of the platform."
  m = sentence.match(/^(?:a|an|the)?\s*(.+?)\s+(?:lurks?|hides?|hovers?|waits?|is waiting|stands?|is standing)\s+(?:in|within|among)\s+(?:the\s+)?(shadows|darkness|dark|mist|fog)\b(?:[\s,]+(?:at|near|by|behind|in|on)\s+(?:the\s+)?(.+))?$/i);
  if (m && !/\b(by|near|beside)\b/i.test(m[1])) return [{ type: 'presence', actorRef: m[1].trim(), targetRef: (m[3] || m[2]).trim(), anchorOnly: true, hidden: true, sourceText: sentence }];
  // "X stands by the window." / "X waits at the throne."
  m = sentence.match(/^(.+?)\s+(?:stands?|is standing|waits?|is waiting|sits?|is seated|is sitting)\s+(?:by|near|at|beside|on|upon|in)\s+(?:the\s+)?(.+)$/i);
  if (m && !propKindFromText(m[1]) && !isPropNoun(m[1])) return [{ type: 'presence', actorRef: m[1].trim(), targetRef: m[2].trim(), at: true, sourceText: sentence }];
  // Prop: "The letter rests on the table."
  m = sentence.match(/^(?:a|an|the)\s+(.+?)\s+(?:rests?|lies?|sits?|is|stands?)\s+(?:on|at|beside|near|by)\s+(?:the\s+)?(.+)$/i);
  if (m) {
    const kind = propKindFromText(m[1]);
    if (kind) return [{ type: 'prop', propKind: kind, targetRef: m[2].trim(), label: m[1].trim(), sourceText: sentence }];
  }
  return null;
}

function parseEmotionClause(clause, sentence) {
  // "Mira looks at Elian with a sad expression."
  let m = clause.match(new RegExp(`^(.+?)\\s+(?:looks?|stares?)\\s+at\\s+(.+?)\\s+with\\s+(?:a\\s+|an\\s+)?(${EMO})(?:\\s+expression|\\s+look)?$`, 'i'));
  if (m) {
    const w = m[3].toLowerCase();
    return [
      { type: 'action', actorRef: m[1].trim(), action: 'LOOK_AT', targetRef: m[2].trim(), modifiers: modifiers(sentence), sourceText: sentence },
      { type: 'emotion', actorRef: m[1].trim(), emotion: exprForWord(w), word: w, intensity: EXPRESSION_INTENSITY[exprForWord(w)] ?? 0.7, sourceText: sentence },
    ];
  }
  // "Ren's expression changes to fear." / "His expression turns to shock."
  m = clause.match(new RegExp(`^(.+?)(?:'s)?\\s+expression\\s+(?:changes?|turns?|shifts?|becomes?)\\s+(?:to\\s+)?(?:one of\\s+)?(${EMO})(?:\\s+now)?$`, 'i'));
  if (m) {
    const w = m[2].toLowerCase();
    let actorRef = m[1].trim().replace(/'s$/i, '');
    const expr = exprForWord(w);
    return [{ type: 'emotion', actorRef, emotion: expr, word: w, intensity: Math.max(0.75, EXPRESSION_INTENSITY[expr] ?? 0.6), modifiers: modifiers(sentence), sourceText: sentence }];
  }
  // "He looks frightened." / "Kael is afraid." / "Elian looks sad."
  m = clause.match(new RegExp(`^(.+?)\\s+(?:looks?|seems?|appears?|is|feels?|grows?|becomes?|turns?)\\s+(?:very\\s+|really\\s+|clearly\\s+|visibly\\s+)?(${EMO})(?:\\s+now|\\s+by what he sees|\\s+at what he sees)?$`, 'i'));
  if (m) {
    const w = m[2].toLowerCase();
    const expr = exprForWord(w);
    return [{ type: 'emotion', actorRef: m[1].trim(), emotion: expr, word: w, intensity: EXPRESSION_INTENSITY[expr] ?? 0.7, modifiers: modifiers(sentence), sourceText: sentence }];
  }
  // Explicit reaction verb: "Ren reacts with fear." / "Kira reacts in anger."
  m = clause.match(/^(.+?)\s+reacts?\s+(?:with|in|to\s+.+?\s+with)\s+(?:a\s+|an\s+|sudden\s+|pure\s+)?(.+)$/i);
  if (m) {
    const det = detectEmotion(m[2]);
    if (det && EMOTION_ACTION[det.expression]) {
      return [{ type: 'action', actorRef: m[1].trim(), action: EMOTION_ACTION[det.expression], targetRef: null, modifiers: modifiers(sentence), sourceText: sentence }];
    }
  }
  // "He smiles." / "She frowns." / "He sighs."
  m = clause.match(/^(.+?)\s+(smiles?|smiled|grins?|grinned|laughs?|laughed|frowns?|frowned|sighs?|sighed|trembles?|trembled|shivers?|shivered)$/i);
  if (m) {
    const w = m[2].toLowerCase();
    const expr = /smil|grin|laugh/.test(w) ? 'happy' : /frown|sigh/.test(w) ? 'sad' : 'fear';
    return [{ type: 'emotion', actorRef: m[1].trim(), emotion: expr, word: w, intensity: EXPRESSION_INTENSITY[expr] ?? 0.6, modifiers: modifiers(sentence), sourceText: sentence }];
  }
  return null;
}

function actionEvent(actorRef, action, targetRef, sentence, extraMods = {}) {
  const ev = { type: 'action', actorRef: String(actorRef).trim(), action, targetRef: targetRef ? String(targetRef).trim().replace(/[.?!]+$/, '') : null, modifiers: modifiers(sentence, extraMods), sourceText: sentence };
  return ev;
}

function parseActionClause(clause, sentence, impliedActor) {
  // If the clause starts with a verb (second half of "He stops and looks toward the entrance"), attach implied actor.
  const verbOnly = /^(?:looks?|stares?|gazes?|glances?|turns?|walks?|steps?|moves?|heads?|goes?|runs?|sprints?|rushed?|rushes?|stops?|halts?|freezes?|enters?|exits?|leaves?|approaches?|notices?|spots?|opens?|closes?|reaches?|points?|waves?|sits?|crouches?|kneels?|jumps?|lands?|leans?|follows?|retreats?|backs?|stands?|waits?)\b/i;
  if (verbOnly.test(clause) && impliedActor) clause = `${impliedActor} ${clause}`;

  // Emotion-in-clause first
  const emo = parseEmotionClause(clause, sentence);
  if (emo) return emo;

  // "slows down and stops" / "slows down"
  let m = clause.match(/^(.+?)\s+slows?\s+down(?:\s+and\s+stops?)?$/i);
  if (m) return [actionEvent(m[1], 'STOP', null, sentence, { decelerate: true, pace: 'slow' })];

  // turns around / turns toward
  m = clause.match(/^(.+?)\s+turns?\s+(?:around|round)$/i);
  if (m) return [actionEvent(m[1], 'TURN', 'around', sentence)];
  m = clause.match(/^(.+?)\s+turns?\s+(?:to face|toward|towards|to|back toward|around to face)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'TURN', m[2], sentence)];

  // opens eyes
  m = clause.match(/^(.+?)\s+opens?\s+(?:its|his|her|their|the)\s+eyes?\b/i);
  if (m) return [actionEvent(m[1], 'OPEN_EYES', null, sentence)];

  // enters
  m = clause.match(/^(.+?)\s+(?:enters?|steps?\s+into|comes?\s+into|walks?\s+into|goes?\s+into|moves?\s+into)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'ENTER', m[2], sentence)];

  // exits
  m = clause.match(/^(.+?)\s+(?:exits?|leaves?|steps?\s+out(?:\s+of)?|walks?\s+out(?:\s+of)?)(?:\s+(.+))?$/i);
  if (m) return [actionEvent(m[1], 'EXIT', m[2] || null, sentence)];

  // runs
  m = clause.match(/^(.+?)\s+(?:runs?|sprints?|rushes?|rushes?|bolts?|dashes?)\s*(?:(toward|towards|to|into|through|across|along|forward|up to|over to)\s*)?(.*)$/i);
  if (m) {
    const dir = (m[2] || '').toLowerCase();
    const rest = (m[3] || '').trim();
    const target = rest || dir || 'forward';
    if (/into|through/.test(dir)) return [actionEvent(m[1], 'ENTER', rest || 'forward', sentence, { run: true })];
    return [actionEvent(m[1], 'RUN', target, sentence, { run: true, direction: dir })];
  }

  // walks / moves / heads
  m = clause.match(/^(.+?)\s+(?:walks?|steps?|moves?|heads?|goes?|proceeds?|crosses?)\s*(?:(toward|towards|to|into|through|inside|across|along|forward|ahead|up to|over to)\s*)?(.*)$/i);
  if (m) {
    const dir = (m[2] || '').toLowerCase();
    const rest = (m[3] || '').trim();
    if (/into|through|inside/.test(dir)) return [actionEvent(m[1], 'ENTER', rest || 'inside', sentence)];
    const target = rest || dir || 'forward';
    return [actionEvent(m[1], 'WALK', target, sentence, { direction: dir })];
  }

  // approaches
  m = clause.match(/^(.+?)\s+approaches?\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'APPROACH', m[2], sentence)];

  // retreats / backs away
  m = clause.match(/^(.+?)\s+(?:retreats?|backs?\s+away|steps?\s+back|backs?\s+off)(?:\s+(?:from\s+)?(.+))?$/i);
  if (m) return [actionEvent(m[1], 'RETREAT', m[2] || null, sentence)];

  // freezes / stops
  m = clause.match(/^(.+?)\s+(?:freezes?|stands?\s+still|comes?\s+to\s+a\s+stop|stops?|halts?)$/i);
  if (m) {
    const act = /freez|stands?\s+still/i.test(clause) ? 'FREEZE_IN_PLACE' : 'STOP';
    return [actionEvent(m[1], act, null, sentence)];
  }

  // waits / stands
  m = clause.match(/^(.+?)\s+(?:waits?|stands?)$/i);
  if (m) return [actionEvent(m[1], 'STAND', null, sentence)];

  // looks up ("looks up", "looks up at the sky", "gazes upward toward the light")
  m = clause.match(/^(.+?)\s+(?:looks?|gazes?|glances?)\s+(?:up|upward|upwards|at\s+the\s+sky|toward\s+the\s+sky)(?:\s+(?:at|toward|towards|into)\s+.+)?$/i);
  if (m) return [actionEvent(m[1], 'LOOK_UP', null, sentence)];

  // looks behind
  m = clause.match(/^(.+?)\s+looks?\s+(?:behind|back|over\s+(?:his|her|their)\s+shoulder)(?:\s+at\s+(.+))?$/i);
  if (m) return [actionEvent(m[1], 'LOOK_BEHIND', m[2] || null, sentence)];

  // looks toward / stares at
  m = clause.match(/^(.+?)\s+(?:looks?|stares?|gazes?|glances?|turns?\s+(?:his|her|their)\s+head)\s+(?:toward|towards|at|to|over\s+to|back\s+at)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'LOOK_AT', m[2], sentence)];

  // notices / spots
  m = clause.match(/^(.+?)\s+(?:notices?|spots?|sees?|observes?)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'LOOK_AT', m[2], sentence, { notice: true })];

  // appears / emerges
  m = clause.match(/^(.+?)\s+(?:appears?|emerges?|materializes?|steps?\s+out|comes?\s+into\s+view)(?:\s+(?:at|in|from|behind|near|on)\s+(.+))?$/i);
  if (m) return [actionEvent(m[1], 'DRAMATIC_ENTRANCE', m[2] || null, sentence)];

  // interaction (registered but currently unsupported — planner will report honestly)
  m = clause.match(/^(.+?)\s+(?:opens?|closes?|shuts?)\s+(?:the\s+)?(door|gate|window|book|crate|chest|box)\b/i);
  if (m) return [actionEvent(m[1], /opens?/i.test(clause) ? 'OPEN' : 'CLOSE', m[2], sentence)];
  m = clause.match(/^(.+?)\s+(?:picks?\s+up|picked\s+up|grabs?|grabbed|takes?|took)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'PICK_UP', m[2], sentence)];
  m = clause.match(/^(.+?)\s+(?:places?|placed|puts?\s+down|put\s+down|sets?\s+down|drops?|dropped)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], /drops?|dropped/i.test(clause) ? 'DROP' : 'PLACE', m[2], sentence)];
  m = clause.match(/^(.+?)\s+(?:holds?|held|carries?|carried)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'HOLD', m[2], sentence)];
  m = clause.match(/^(.+?)\s+(?:reaches?|reached)\s+(?:for|toward|to)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'REACH', m[2], sentence)];
  m = clause.match(/^(.+?)\s+(?:points?|pointed)\s+(?:at|toward|to)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'POINT', m[2], sentence)];
  m = clause.match(/^(.+?)\s+(?:waves?|waved|gestures?|gestured)(?:\s+(?:at|to|toward)\s+(.+))?$/i);
  if (m) return [actionEvent(m[1], 'WAVE', m[2] || null, sentence)];
  m = clause.match(/^(.+?)\s+(?:raises?|raised)\s+(?:his|her|their|a|the)?\s*hands?$/i);
  if (m) return [actionEvent(m[1], 'RAISE_HAND', null, sentence)];
  m = clause.match(/^(.+?)\s+(?:lowers?|lowered)\s+(?:his|her|their|a|the)?\s*hands?$/i);
  if (m) return [actionEvent(m[1], 'LOWER_HAND', null, sentence)];
  m = clause.match(/^(.+?)\s+(?:sits?|sat)\s*(?:down)?(?:\s+(?:on|in|at|by)\s+(.+))?$/i);
  if (m) return [actionEvent(m[1], 'SIT', m[2] || null, sentence)];
  m = clause.match(/^(.+?)\s+(?:crouches?|crouched)(?:\s+down)?$/i);
  if (m) return [actionEvent(m[1], 'CROUCH', null, sentence)];
  m = clause.match(/^(.+?)\s+(?:kneels?|knelt)(?:\s+down)?$/i);
  if (m) return [actionEvent(m[1], 'KNEEL', null, sentence)];
  m = clause.match(/^(.+?)\s+(?:jumps?|jumped|leaps?|leapt)(?:\s+(.+))?$/i);
  if (m) return [actionEvent(m[1], 'JUMP', m[2] || null, sentence)];
  m = clause.match(/^(.+?)\s+(?:lands?|landed)(?:\s+(.+))?$/i);
  if (m) return [actionEvent(m[1], 'LAND', m[2] || null, sentence)];
  m = clause.match(/^(.+?)\s+(?:leans?|leaned)(?:\s+(.+))?$/i);
  if (m) return [actionEvent(m[1], 'LEAN', m[2] || null, sentence)];
  m = clause.match(/^(.+?)\s+(?:follows?|followed)\s+(.+)$/i);
  if (m) return [actionEvent(m[1], 'FOLLOW', m[2], sentence)];

  return null;
}

const VERB_SPLIT = /\s+and\s+(?=(?:then\s+)?(?:he|she|they|it|immediately|suddenly|slowly|then)\b|(?:looks?|stares?|turns?|walks?|steps?|moves?|runs?|rushes?|stops?|halts?|enters?|exits?|leaves?|approaches?|notices?|spots?|opens?|closes?|reaches?|points?|waves?|sits?|stands?|waits?|falls?|backs?)\b)/i;

export function parseNarrationSentence(sentence) {
  let s = String(sentence).trim().replace(/\s+/g, ' ');
  if (!s || /^(a\s+)?conversation\s+begins\.?$/i.test(s)) return [{ type: 'ignore', reason: 'conversation marker', sourceText: s }];
  if (/^(the\s+)?scene\s+ends\.?$/i.test(s)) return [{ type: 'sceneEnd', sourceText: s }];
  if (/^(meanwhile|later|elsewhere|after a moment|after a while)\b[,]?$/i.test(s)) return [{ type: 'ignore', reason: 'temporal marker', sourceText: s }];

  // sentence-level special patterns (checked before stripping leading adverbs)
  const cam = parseCamera(s);
  if (cam) return [cam];
  const stageProp = parseStageOrProp(s);
  if (stageProp) return stageProp;

  let lead = '';
  const lm = s.match(LEAD_ADVERB);
  if (lm) { lead = lm[1] + ' '; s = s.slice(lm[0].length); }
  // Trailing full stops are sentence punctuation, not part of the clause (keeps ? and ! for dialogue-like lines).
  s = s.replace(/(?:\.{1,3})\s*$/, '').trim();

  const snd = parseSound(s) || parseSound(lead + s);
  if (snd) { snd.sourceText = sentence; if (lead) snd.modifiers = modifiers(sentence, snd.modifiers); return [snd]; }

  // "slows down and stops" is one decelerating beat, not STOP + STOP.
  const slowStop = s.match(/^(.+?)\s+slows?\s+down\s+and\s+stops?$/i);
  if (slowStop) return [actionEvent(slowStop[1], 'STOP', null, sentence, { decelerate: true, pace: 'slow' })];

  const clauses = s.split(VERB_SPLIT).map((c) => c.trim().replace(/^,\s*/, '')).filter(Boolean);
  const out = [];
  let impliedActor = null;
  for (let clause of clauses) {
    clause = clause.replace(/^(?:then|and)\s+/i, '').trim();
    const subjM = clause.match(/^(.+?)\s+(?:immediately|suddenly|slowly|quietly|quickly|then|carefully|gently)\s+/i);
    let cleanClause = clause;
    if (lead) cleanClause = lead + clause;
    const evs = parseActionClause(cleanClause, sentence, impliedActor);
    if (!evs) { out.push({ type: 'unknown', rawClause: clause, actorHint: impliedActor, sourceText: sentence }); continue; }
    for (const ev of evs) {
      if (ev.type === 'action' && ev.actorRef) impliedActor = ev.actorRef;
      else if (ev.type === 'emotion' && ev.actorRef) impliedActor = ev.actorRef;
      out.push(ev);
    }
  }
  return out;
}

/** Splits narration into sentences, respecting quotes. */
export function splitSentences(line) {
  const out = [];
  let cur = '';
  let inQuote = false;
  const s = String(line).trim();
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"' || ch === '“' || ch === '”') inQuote = !inQuote;
    cur += ch;
    if (!inQuote && /[.!?]/.test(ch)) {
      // consume repeated punctuation and closing quotes
      while (i + 1 < s.length && /[.!?]/.test(s[i + 1])) { cur += s[++i]; }
      let j = i + 1;
      while (j < s.length && /["”’']/.test(s[j])) { cur += s[j++]; i = j - 1; }
      if (j >= s.length || /\s/.test(s[j])) { out.push(cur.trim()); cur = ''; }
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}
