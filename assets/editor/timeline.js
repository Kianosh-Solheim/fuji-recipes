// The timeline under the viewer: clips in a row (drag to reorder, edges to trim),
// titles on their own track (drag to move, edges to stretch), a playhead to scrub.

const fmt = (t) => {
  t = Math.max(0, t);
  return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
};

// A small still of a clip: the frame at its in point, or the photo.
export function posterOf(clip) {
  const c = document.createElement('canvas');
  const h = 72;
  c.height = h; c.width = Math.max(1, Math.round(h * clip.width / clip.height));
  try { c.getContext('2d').drawImage(clip.kind === 'video' ? clip.el : clip.img, 0, 0, c.width, c.height); } catch {}
  return c.toDataURL('image/jpeg', 0.7);
}

export class Timeline {
  // hooks: { titles() -> array, onTitlesChanged(final), onSelectTitle(index), onChanged() }
  constructor(root, project, hooks) {
    this.root = root;
    this.p = project;
    this.h = hooks;
    this.pps = 0;            // pixels per second; 0 = fit to width
    this.sel = null;         // { type: 'clip', id } | { type: 'title', index }
    this.scroll = root.querySelector('.tl-scroll');
    this.inner = root.querySelector('.tl-inner');
    this.ruler = root.querySelector('.tl-ruler');
    this.clipTrack = root.querySelector('.tl-clips');
    this.titleTrack = root.querySelector('.tl-titles');
    this.head = root.querySelector('.tl-head');
    this.timeEl = root.querySelector('.tl-time');
    this.playBtn = root.querySelector('.tl-play');
    this.posters = new Map();

    this.playBtn.addEventListener('click', () => (this.p.playing ? this.p.pause() : this.p.play()));
    root.querySelector('.tl-split').addEventListener('click', () => this.split());
    root.querySelector('.tl-remove').addEventListener('click', () => this.removeSelected());
    root.querySelector('.tl-zin').addEventListener('click', () => this.zoom(1.6));
    root.querySelector('.tl-zout').addEventListener('click', () => this.zoom(1 / 1.6));
    this.scrubber(this.ruler);
    this.scrubber(this.titleTrack, true);
    this.off = project.on(() => this.render());
    project.tickListeners = () => this.tick();
    new ResizeObserver(() => this.render()).observe(this.scroll);
    this.render();
  }

  get scale() {
    const fit = Math.max(8, (this.scroll.clientWidth - 24) / Math.max(1, this.p.duration));
    return this.pps || fit;
  }

  zoom(k) {
    this.pps = Math.max(4, Math.min(400, this.scale * k));
    this.render();
    this.follow();
  }

  x(t) { return 12 + t * this.scale; }
  t(clientX) {
    const r = this.inner.getBoundingClientRect();
    return Math.max(0, (clientX - r.left - 12) / this.scale);
  }

  // Dragging on the ruler (or an empty part of a track) moves the playhead.
  scrubber(el, emptyOnly = false) {
    el.addEventListener('pointerdown', (e) => {
      if (emptyOnly && e.target !== el) return;
      e.preventDefault();
      const was = this.p.playing;
      if (was) this.p.pause();
      el.setPointerCapture(e.pointerId);
      const move = (ev) => this.p.seek(this.t(ev.clientX));
      move(e);
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        if (was) this.p.play();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  }

  tick() {
    this.head.style.left = `${this.x(this.p.time)}px`;
    this.timeEl.textContent = `${fmt(this.p.time)} / ${fmt(this.p.duration)}`;
    this.playBtn.textContent = this.p.playing ? '❚❚' : '▶';
    this.playBtn.setAttribute('aria-label', this.p.playing ? 'Pause' : 'Play');
    if (this.p.playing) this.follow();
  }

  follow() {
    const x = this.x(this.p.time), s = this.scroll;
    if (x < s.scrollLeft + 20 || x > s.scrollLeft + s.clientWidth - 40) s.scrollLeft = x - s.clientWidth * 0.3;
  }

  render() {
    const p = this.p, k = this.scale;
    const titles = this.h.titles();
    const end = Math.max(p.duration, ...titles.map((t) => t.end || 0), 1);
    this.inner.style.width = `${Math.max(this.scroll.clientWidth, this.x(end) + 60)}px`;

    // Ruler: a tick every 1, 2, 5, 10 … seconds, whichever leaves room for labels.
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * k >= 56) || 600;
    let r = '';
    for (let t = 0; t <= end + step; t += step) r += `<span style="left:${this.x(t)}px">${fmt(t).replace(/\.0$/, '')}</span>`;
    this.ruler.innerHTML = r;

    this.clipTrack.innerHTML = '';
    for (const l of p.layout()) this.clipTrack.appendChild(this.clipEl(l));
    if (!p.clips.length) this.clipTrack.innerHTML = '<p class="tl-empty">Add clips or photos with + Clip.</p>';

    this.titleTrack.innerHTML = '';
    titles.forEach((ti, i) => this.titleTrack.appendChild(this.titleEl(ti, i)));

    this.root.querySelector('.tl-remove').disabled = !this.sel;
    this.root.querySelector('.tl-split').disabled = !p.at(p.time);
    this.tick();
  }

  clipEl(l) {
    const c = l.clip, k = this.scale;
    const el = document.createElement('div');
    el.className = 'tl-clip' + (this.sel?.type === 'clip' && this.sel.id === c.id ? ' selected' : '') + (c.kind === 'photo' ? ' photo' : '');
    el.style.left = `${this.x(l.start)}px`;
    el.style.width = `${Math.max(6, (l.end - l.start) * k - 2)}px`;
    if (!this.posters.has(c.id)) this.posters.set(c.id, posterOf(c));
    el.style.backgroundImage = `url(${this.posters.get(c.id)})`;
    el.innerHTML = `<span class="tl-label">${c.kind === 'photo' ? '▣ ' : ''}${escapeHtml(c.name.replace(/\.[^.]+$/, ''))} · ${(l.end - l.start).toFixed(1)} s</span>`
      + '<span class="tl-grip l" data-edge="in"></span><span class="tl-grip r" data-edge="out"></span>';

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      const edge = e.target.dataset.edge;
      const x0 = e.clientX, in0 = c.in, out0 = c.out;
      const startIdx = this.p.clips.indexOf(c);
      let moved = false;
      const move = (ev) => {
        const dx = ev.clientX - x0;
        if (Math.abs(dx) > 4) moved = true;
        if (!moved) return;
        const dt = dx / this.scale;
        if (edge === 'in') {
          this.p.trimClip(c.id, c.kind === 'photo' ? 0 : in0 + dt, c.kind === 'photo' ? out0 - dt : out0);
          this.p.seek(l.start);
        } else if (edge === 'out') {
          this.p.trimClip(c.id, in0, out0 + dt);
          this.p.seek(l.start + (c.out - c.in) - 0.05);
        } else {
          el.style.transform = `translateX(${dx}px)`;
          el.classList.add('dragging');
        }
      };
      const up = (ev) => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        if (!moved) {
          this.sel = { type: 'clip', id: c.id };
          this.p.seek(this.t(ev.clientX));
          return;
        }
        if (!edge) {
          // Drop: the new place is where the clip's centre landed among the others.
          const centre = l.start + (l.end - l.start) / 2 + (ev.clientX - x0) / this.scale;
          let to = 0;
          for (const o of this.p.layout()) if (o.clip !== c && centre > (o.start + o.end) / 2) to++;
          if (to !== startIdx) this.p.moveClip(c.id, to);
          else this.render();
        }
        this.h.onChanged();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
    return el;
  }

  titleEl(ti, i) {
    const k = this.scale;
    const el = document.createElement('div');
    el.className = 'tl-title' + (this.sel?.type === 'title' && this.sel.index === i ? ' selected' : '');
    el.style.left = `${this.x(ti.start)}px`;
    el.style.width = `${Math.max(10, (ti.end - ti.start) * k - 2)}px`;
    el.innerHTML = `<span class="tl-label">T  ${escapeHtml((ti.text || 'Title').split('\n')[0])}</span>`
      + '<span class="tl-grip l" data-edge="start"></span><span class="tl-grip r" data-edge="end"></span>';
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      const edge = e.target.dataset.edge;
      const x0 = e.clientX, s0 = ti.start, e0 = ti.end;
      let moved = false;
      const move = (ev) => {
        const dx = ev.clientX - x0;
        if (Math.abs(dx) > 4) moved = true;
        if (!moved) return;
        const dt = Math.round((dx / this.scale) * 10) / 10;
        if (edge === 'start') ti.start = Math.max(0, Math.min(e0 - 0.3, s0 + dt));
        else if (edge === 'end') ti.end = Math.max(s0 + 0.3, e0 + dt);
        else { const len = e0 - s0; ti.start = Math.max(0, s0 + dt); ti.end = ti.start + len; }
        el.style.left = `${this.x(ti.start)}px`;
        el.style.width = `${Math.max(10, (ti.end - ti.start) * this.scale - 2)}px`;
        this.p.seek(edge === 'end' ? ti.end - 0.05 : ti.start + 0.05);
        this.h.onTitlesChanged(false);
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        if (moved) this.h.onTitlesChanged(true);
        else {
          this.sel = { type: 'title', index: i };
          this.p.seek(ti.start + 0.05);
          this.h.onSelectTitle(i);
        }
        this.render();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
    return el;
  }

  // Cuts the clip under the playhead in two.
  split() {
    const a = this.p.at(this.p.time);
    if (!a || a.local - a.clip.in < 0.2 || a.clip.out - a.local < 0.2) return;
    const i = this.p.clips.indexOf(a.clip);
    const b = { ...a.clip, id: Math.random().toString(36).slice(2, 9), in: a.local };
    if (b.kind === 'photo') { b.in = 0; b.out = a.clip.out - (a.local - a.clip.in); a.clip.out = a.local - a.clip.in; }
    else a.clip.out = a.local;
    // Both halves share one <video>; the player seeks it as it goes.
    this.posters.set(b.id, this.posters.get(a.clip.id));
    this.p.clips.splice(i + 1, 0, b);
    this.p.dirty = true;
    this.p.emit();
    this.h.onChanged();
  }

  removeSelected() {
    if (this.sel?.type === 'clip') {
      const c = this.p.clips.find((x) => x.id === this.sel.id);
      // A clip whose <video> another piece still uses keeps it.
      if (c?.el && this.p.clips.some((x) => x !== c && x.el === c.el)) {
        this.p.clips.splice(this.p.clips.indexOf(c), 1);
        this.p.dirty = true; this.p.emit();
      } else this.p.removeClip(this.sel.id);
    } else if (this.sel?.type === 'title') {
      this.h.titles().splice(this.sel.index, 1);
      this.h.onTitlesChanged(true);
    }
    this.sel = null;
    this.render();
    this.h.onChanged();
  }

  destroy() { this.off?.(); this.p.tickListeners = null; }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
