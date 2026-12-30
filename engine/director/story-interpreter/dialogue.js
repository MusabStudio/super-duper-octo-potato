// Dialogue extraction: quoted lines from markdown / prose.
import { normName } from './entities.js';

const QUOTE = '["“](.+?)["”]';

function cleanSpeaker(s) {
  return String(s).trim().replace(/^(the)\s+/i, (m) => m.toLowerCase()).replace(/[.,;]+$/g, '');
}

/**
 * Attempts to read a line as dialogue.
 * @param {string} line
 * @param {(name:string)=>boolean} isKnownName
 * @returns {{speakerRef:string,text:string}|null}
 */
export function parseDialogueLine(line, isKnownName = () => false) {
  let s = String(line).trim().replace(/^[-*+]\s*/, '');
  if (!s) return null;

  // 1) Name: "text"   (also accepts single quotes only when clearly speaker-labelled with double quotes)
  let m = s.match(new RegExp(`^([A-Za-z][\\w .'’-]{0,40}?)\\s*:\\s*${QUOTE}\\s*$`));
  if (m) return { speakerRef: cleanSpeaker(m[1]), text: m[2].trim() };

  // 2) Name says, "text" / Name whispers: "text" / the woman asks, "text"
  m = s.match(new RegExp(`^([A-Za-z][\\w .'’-]{0,40}?)\\s+(?:says?|said|whispers?|whispered|asks?|asked|replies?|replied|shouts?|shouted|cries?|cried|mutters?|muttered|answers?|answered|adds?|added)\\s*,?\\s*:?\\s*${QUOTE}\\s*$`, 'i'));
  if (m) return { speakerRef: cleanSpeaker(m[1]), text: m[2].trim() };

  // 3) Name: unquoted text — only when the speaker is a known cast name.
  m = s.match(/^([A-Za-z][\w .'’-]{0,40}?)\s*:\s*(.+)$/);
  if (m && isKnownName(m[1])) return { speakerRef: cleanSpeaker(m[1]), text: m[2].trim().replace(/^["“]|["”]$/g, '') };

  // 4) Narration quoting a single speaker: Kael says, "..." without comma handled above; "...," Kael says.
  m = s.match(new RegExp(`^${QUOTE}\\s*,?\\s*([A-Za-z][\\w .'’-]{0,40}?)\\s+(?:says?|said|whispers?|asked|replied|shouts?|cried|muttered|answered)\\.?\\s*$`, 'i'));
  if (m) return { speakerRef: cleanSpeaker(m[2]), text: m[1].trim() };

  return null;
}

export function isDialogueLine(line, isKnownName) {
  return !!parseDialogueLine(line, isKnownName);
}

export { normName };
