// Word-by-word karaoke captions rendered as DOM over the WebGL canvas.
// The active chunk (up to 3 words) is visible with the spoken word highlighted.

const clamp01 = (x) => Math.max(0, Math.min(1, x));

export function chunkWords(words, maxWords = 3, maxChars = 14) {
  const chunks = [];
  let cur = [];
  let len = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = cur[cur.length - 1];
    const pauseBreak = prev && w.start - prev.end > 0.17; // sentence / clause pause
    const add = (cur.length ? 1 : 0) + w.w.length;
    if (cur.length && (pauseBreak || cur.length >= maxWords || len + add > maxChars)) {
      chunks.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(w);
    len += (cur.length > 1 ? 1 : 0) + w.w.length;
  }
  if (cur.length) chunks.push(cur);
  // Avoid a lonely 1-word last chunk when previous chunk has 3 words (same sentence only).
  if (chunks.length >= 2 && chunks[chunks.length - 1].length === 1 && chunks[chunks.length - 2].length === 3) {
    const a = chunks[chunks.length - 2], b = chunks[chunks.length - 1];
    if (b[0].start - a[a.length - 1].end <= 0.17) b.unshift(a.pop());
  }
  return chunks;
}

export function createCaptions(root, lines, { height = 1920 } = {}) {
  root.innerHTML = '';
  const fontPx = Math.round(height * 0.047);

  const prepared = lines.map((line) => {
    const chunks = chunkWords(line.words).map((words) => {
      const el = document.createElement('div');
      el.className = 'cap-chunk';
      const spans = words.map((w) => {
        const s = document.createElement('span');
        s.className = 'cap-word';
        s.textContent = w.w.toUpperCase();
        el.appendChild(s);
        el.appendChild(document.createTextNode(' '));
        return s;
      });
      root.appendChild(el);
      return { el, spans, words, start: words[0].start, end: words[words.length - 1].end };
    });
    return { start: line.start, end: line.end, chunks };
  });

  let activeLine = -1;
  let activeChunk = -1;

  function show(li, ci, curWord, pop) {
    for (let l = 0; l < prepared.length; l++) {
      const line = prepared[l];
      const lineOn = l === li;
      for (let c = 0; c < line.chunks.length; c++) {
        const ch = line.chunks[c];
        const on = lineOn && c === ci;
        if (on) {
          ch.el.style.display = 'block';
          ch.el.style.opacity = '1';
          const s = 0.86 + 0.14 * pop;
          ch.el.style.transform = `scale(${s.toFixed(3)})`;
          for (let i = 0; i < ch.spans.length; i++) {
            ch.spans[i].className = 'cap-word' + (i === curWord ? ' cur' : i < curWord ? ' done' : '');
          }
        } else if (ch.el.style.display !== 'none') {
          ch.el.style.display = 'none';
        }
      }
    }
  }

  function clear() {
    if (activeLine === -1 && activeChunk === -1) return;
    activeLine = -1;
    activeChunk = -1;
    for (const line of prepared) for (const ch of line.chunks) ch.el.style.display = 'none';
  }

  return {
    update(t) {
      // binary/linear scan is tiny; fine
      let li = -1;
      for (let l = 0; l < prepared.length; l++) {
        if (t >= prepared[l].start - 0.02 && t < prepared[l].end + 0.06) { li = l; break; }
      }
      if (li === -1) { clear(); return; }
      const line = prepared[li];
      let ci = -1;
      for (let c = 0; c < line.chunks.length; c++) {
        const ch = line.chunks[c];
        const next = line.chunks[c + 1];
        const until = next ? next.start : line.end + 0.06;
        if (t >= ch.start - 0.02 && t < until) { ci = c; break; }
      }
      if (ci === -1) { clear(); return; }
      const ch = line.chunks[ci];
      let wi = 0;
      for (let i = 0; i < ch.words.length; i++) if (t >= ch.words[i].start) wi = i;
      const pop = clamp01((t - (ch.words[0].start - 0.02)) / 0.12);
      if (li !== activeLine || ci !== activeChunk) {
        activeLine = li; activeChunk = ci;
        show(li, ci, wi, pop);
      } else {
        const spans = ch.spans;
        for (let i = 0; i < spans.length; i++) {
          const cls = 'cap-word' + (i === wi ? ' cur' : i < wi ? ' done' : '');
          if (spans[i].className !== cls) spans[i].className = cls;
        }
        ch.el.style.transform = `scale(${(0.86 + 0.14 * pop).toFixed(3)})`;
      }
    },
    clear,
  };
}
