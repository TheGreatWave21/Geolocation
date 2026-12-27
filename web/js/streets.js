// The last step: compare the photo with free street pictures around the chosen place.
import { smallCopy } from './find.js';
import { bestSpots } from './guess.js';

const $ = (id) => document.getElementById(id), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const make = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };

export class Streets {
  /** `choose(result)` puts the camera there, `redraw()` updates the map. */
  constructor(api, choose, redraw) { Object.assign(this, { api, choose, redraw }); this.reset(); }

  /** Forget everything, for a new place or a new photo. */
  reset() { this.run = null; this.spots = []; this.found = []; this.chosen = null; this.busy = false; $('area').classList.remove('compared'); $('matches').replaceChildren(); this.say(''); }
  say(text) { $('streetNote').textContent = text; }

  /** `around` is {lat, lon, radius in metres}. */
  async start(image, around) {
    if (this.busy) return;
    this.reset();
    const run = (this.run = Symbol('search')), mine = () => this.run === run;
    this.busy = true; this.say('Looking for street pictures…');
    try {
      const { state } = await this.api('/api/ai');
      if (state === 'off') throw new Error('This needs the location AI, which is not installed.');
      const { id } = await this.api(`/api/streets?lat=${around.lat}&lon=${around.lon}&radius=${around.radius}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: await smallCopy(image) });
      for (;;) {
        const job = await this.api('/api/streets');
        if (!mine() || job.id !== id) return;
        if (job.spots.length !== this.spots.length) { this.spots = job.spots; this.redraw(); }
        if (job.state === 'failed') throw new Error(job.problem);
        if (job.state === 'empty') { this.say('Nobody has shared free street pictures here yet. Press E for Google Street View.'); return; }
        if (job.state === 'ready') return this.show(job, around.radius > 250);
        this.say(job.state === 'comparing' ? 'Comparing the last pictures…' : job.state === 'loading' ? `Comparing street pictures: ${job.done} of ${job.total}. This takes up to 90 seconds.` : 'Looking for street pictures…');
        await sleep(500);
      }
    } catch (error) { if (mine()) this.say(error.message); } finally { if (mine()) this.busy = false; }
  }

  show({ results, done }, wide) {
    this.found = bestSpots(results);
    this.say(`The most similar of ${done} street pictures. Check them by eye.${wide ? ' None fits? Click the map where you suspect the place, then compare again: a smaller circle has fewer gaps.' : ''}`);
    $('area').classList.add('compared');
    $('matches').replaceChildren(...this.found.map((r, i) => {
      const row = make('button', { className: 'match', onclick: () => { this.pick(i); row.blur(); } }, make('img', { src: r.view, alt: '' }),
        make('span', {}, make('b', { textContent: i + 1 }), make('small', { textContent: [r.taken, `© ${r.by}`, r.license].filter(Boolean).join(', ') })));
      return row;
    }));
    this.redraw();
  }

  /** Keys 1 to 6. Returns true when there was such a match. */
  pick(i) {
    const r = this.found[i];
    if (!r) return false;
    this.chosen = i;
    [...$('matches').children].forEach((e, n) => e.setAttribute('aria-pressed', n === i));
    this.choose(r);
    return true;
  }
}
