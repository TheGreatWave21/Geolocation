// Our own dot-matrix letters: 5 columns per letter, one bit per dot (lowest bit = top row).
const FONT = {
  0: '3E 51 49 45 3E', 1: '00 42 7F 40 00', 2: '42 61 51 49 46', 3: '21 41 45 4B 31', 4: '18 14 12 7F 10',
  5: '27 45 45 45 39', 6: '3C 4A 49 49 30', 7: '01 71 09 05 03', 8: '36 49 49 49 36', 9: '06 49 49 29 1E',
  A: '7E 11 11 11 7E', B: '7F 49 49 49 36', C: '3E 41 41 41 22', D: '7F 41 41 22 1C', E: '7F 49 49 49 41',
  F: '7F 09 09 09 01', G: '3E 41 49 49 7A', H: '7F 08 08 08 7F', I: '41 7F 41', J: '20 40 41 3F 01',
  K: '7F 08 14 22 41', L: '7F 40 40 40 40', M: '7F 02 0C 02 7F', N: '7F 04 08 10 7F', O: '3E 41 41 41 3E',
  P: '7F 09 09 09 06', Q: '3E 41 51 21 5E', R: '7F 09 19 29 46', S: '46 49 49 49 31', T: '01 01 7F 01 01',
  U: '3F 40 40 40 3F', V: '1F 20 40 20 1F', W: '3F 40 38 40 3F', X: '63 14 08 14 63', Y: '07 08 70 08 07',
  Z: '61 51 49 45 43', '.': '60 60', '-': '08 08 08', '°': '06 09 09 06', ' ': '00 00', '/': '60 18 06 01',
};
const COLUMNS = Object.fromEntries(Object.entries(FONT).map(([k, v]) => [k, v.split(' ').map((h) => parseInt(h, 16))]));
const PLAIN = { Ł: 'L', Ø: 'O', Æ: 'AE', ẞ: 'SS', Đ: 'D' };

/** Letters without a dot pattern (for example Greek) make this false; then normal text is used. */
const spell = (text) => [...text.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')].map((c) => PLAIN[c] ?? c).join('');

export function dotText(text, colour = 'var(--white)') {
  const letters = [...spell(text)];
  if (letters.some((c) => !COLUMNS[c])) {
    const span = document.createElement('span');
    span.textContent = text;
    span.style.cssText = `font-size:32px;line-height:48px;color:${colour}`;
    return span.outerHTML;
  }
  let x = 0, out = '';
  for (const c of letters) {
    COLUMNS[c].forEach((bits, i) => {
      for (let r = 0; r < 7; r++) if ((bits >> r) & 1) out += `<circle cx="${x + i + 0.5}" cy="${r + 0.5}" r=".42"/>`;
    });
    x += COLUMNS[c].length + 1;
  }
  return `<svg viewBox="0 0 ${x - 1} 7" fill="${colour}" aria-hidden="true">${out}</svg>`;
}
