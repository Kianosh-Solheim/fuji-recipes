// Film projects: a sequence of video clips and photos on a timeline, one film
// look across all of them, titles on their own track.
//
// Preview: each clip plays in its own hidden <video> (photos are held still);
// every frame is drawn, titled, run through the film engine and shown.
// Export: clips are demuxed (mp4box) and decoded with WebCodecs, photos are held
// for their duration, every frame is developed with fresh grain and encoded as
// H.264 into one MP4 (mp4-muxer). Sound from all clips is mixed onto one track
// and encoded as AAC, or Opus where AAC encoding isn't available. On the phone
// the file is streamed to the app in pieces, so long films don't fill memory.

import { drawFilmDirt, motionAt, drawGate } from './frame.js';
import { drawTitles, loadFonts } from './titles.js';

const VIDEO_EXT = /\.(mov|mp4|m4v)$/i;
export function isVideo(name) { return VIDEO_EXT.test(String(name)); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let mp4lib = null;
async function mp4() {
  if (!mp4lib) mp4lib = await import('./vendor/mp4/mp4.mjs');
  return mp4lib;
}

// Reads the whole file and returns the tracks and all their samples.
async function demux(buffer) {
  const { createFile } = await mp4();
  const file = createFile();
  const out = { info: null, samples: {} };
  const ready = new Promise((resolve, reject) => {
    file.onError = (e) => reject(new Error(`Could not read the video file (${e}).`));
    file.onReady = (info) => {
      out.info = info;
      for (const t of info.tracks) {
        out.samples[t.id] = [];
        file.setExtractionOptions(t.id, null, { nbSamples: 1000 });
      }
      file.start();
      resolve();
    };
  });
  file.onSamples = (id, _user, samples) => { out.samples[id].push(...samples); };
  buffer.fileStart = 0;
  file.appendBuffer(buffer);
  file.flush();
  await ready;
  return { file, ...out };
}

// The codec configuration box (avcC / hvcC / …) as the decoder wants it.
async function decoderDescription(file, track) {
  const { DataStream, Endianness } = await mp4();
  const trak = file.getTrackById(track.id);
  for (const entry of trak.mdia.minf.stbl.stsd.entries) {
    const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
    if (box) {
      const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
      box.write(stream);
      return new Uint8Array(stream.buffer, 8); // drop the box header
    }
  }
  return undefined;
}

function evenSize(w, h, maxLong) {
  const k = Math.min(1, maxLong / Math.max(w, h));
  let W = Math.round(w * k), H = Math.round(h * k);
  W -= W % 2; H -= H % 2;
  return [Math.max(2, W), Math.max(2, H)];
}

// Light fogging the first and last frames of a roll: returns extra EV and leak.
function rollFlashAt(t, duration) {
  let f = 0;
  if (t < 0.7) f = Math.pow(1 - t / 0.7, 2);
  const tail = duration - 0.8;
  if (t > tail) f = Math.max(f, Math.pow((t - tail) / 0.8, 2));
  return { ev: f * 3.2, leak: Math.min(1, f * 1.4) };
}

// Per-frame look: motion, flicker and roll flash folded into the params.
function frameLook(params, t, frameNo, seed, h, duration, sinceCut = Infinity) {
  const mo = motionAt(t, frameNo, seed, params.weave || 0, params.flicker || 0, h, sinceCut);
  const p = { ...params, frame: 'none', dust: 0, dateStamp: false, exposure: (params.exposure || 0) + mo.ev };
  if (params.rollFlash) {
    const rf = rollFlashAt(t, duration);
    if (rf.leak > 0.001) {
      p.exposure += rf.ev;
      p.leak = Math.max(p.leak || 0, rf.leak);
      p.leakPos = 0.8; p.leakSize = 1; p.leakColour = 'amber';
    }
  }
  return { p, weave: mo.weave };
}

// Log footage is flat: no true blacks, no bright whites, little saturation.
// Returns 'flog2' when a frame looks like log (F-Log2 is the X100VI's usual log), else null.
function detectLog(videoEl) {
  try {
    const c = document.createElement('canvas');
    c.width = 96; c.height = 54;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(videoEl, 0, 0, 96, 54);
    const d = x.getImageData(0, 0, 96, 54).data;
    const ls = [];
    let sat = 0;
    for (let i = 0; i < d.length; i += 4) {
      const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
      ls.push((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255);
      if (mx > 10) sat += (mx - mn) / mx;
    }
    ls.sort((a, b) => a - b);
    const p2 = ls[Math.floor(ls.length * 0.02)], p98 = ls[Math.floor(ls.length * 0.98)];
    sat /= ls.length;
    return p2 > 0.07 && p98 < 0.86 && sat < 0.25 ? 'flog2' : null;
  } catch { return null; }
}

// Which source decoding to use for the clip's profile setting.
function sourceKind(profile, detected) {
  const p = profile === 'auto' || !profile ? detected : profile;
  return p === 'flog' ? 'flog' : p === 'flog2' ? 'flog2' : 'srgb8';
}


const PHOTO_SECONDS = 3;

function waitEvent(el, ok, bad = 'error') {
  return new Promise((resolve, reject) => {
    const done = () => { el.removeEventListener(ok, done); el.removeEventListener(bad, fail); resolve(); };
    const fail = () => { el.removeEventListener(ok, done); el.removeEventListener(bad, fail); reject(new Error('This browser cannot play this clip. X100VI H.265 4:2:2 10-bit clips need a device that decodes that format; H.264 or 4:2:0 clips work more widely.')); };
    el.addEventListener(ok, done);
    el.addEventListener(bad, fail);
  });
}

// Draws src into a w x h canvas, filling it (centre crop), like a film frame.
function drawCover(ctx, src, sw, sh, w, h) {
  const k = Math.max(w / sw, h / sh);
  const cw = w / k, ch = h / k;
  ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
}

// Sends a big file to the app in pieces (positions may repeat when the MP4
// header is patched at the end).
class Uploader {
  static async start(name) {
    const u = new Uploader();
    const res = await fetch('api/upload/start?name=' + encodeURIComponent(name), { method: 'POST' });
    if (!res.ok) throw new Error('Could not start saving to the phone.');
    u.id = (await res.json()).id;
    u.chain = Promise.resolve();
    u.pending = 0;
    u.error = null;
    return u;
  }
  write(data, pos) {
    const body = data.slice();          // the muxer reuses its buffers
    this.pending += body.byteLength;
    this.chain = this.chain.then(async () => {
      const res = await fetch(`api/upload?id=${this.id}&pos=${pos}`, { method: 'PUT', body });
      if (!res.ok) throw new Error('Saving to the phone failed.');
    }).catch((e) => { this.error = e; }).finally(() => { this.pending -= body.byteLength; });
  }
  async drain(limit = 32e6) {
    while (this.pending > limit) await sleep(20);
    if (this.error) throw this.error;
  }
  async finish(name) {
    await this.chain;
    if (this.error) throw this.error;
    const res = await fetch(`api/upload/finish?id=${this.id}&name=${encodeURIComponent(name)}`, { method: 'POST' });
    if (!res.ok) throw new Error(await res.text());
    return (await res.json()).savedTo;
  }
}

export class Project {
  // ctx: { engine, canvas (view), load(item) -> Blob, decodePhoto(item) -> image for a canvas }
  constructor(ctx) {
    Object.assign(this, ctx);
    this.clips = [];
    this.time = 0;
    this.playing = false;
    this.params = null;
    this.small = document.createElement('canvas');
    this.baseSeed = ctx.engine.seed;
    this.listeners = new Set();
    this.raf = requestAnimationFrame(() => this.loop());
    loadFonts().then(() => { this.dirty = true; });
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this); }

  get duration() { return this.clips.reduce((a, c) => a + (c.out - c.in), 0); }

  layout() {
    let t = 0;
    return this.clips.map((c) => { const s = t; t += c.out - c.in; return { clip: c, start: s, end: t }; });
  }

  at(T) {
    const L = this.layout();
    for (const l of L) if (T < l.end - 1e-6) return { ...l, local: l.clip.in + (T - l.start) };
    const last = L[L.length - 1];
    return last ? { ...last, local: last.clip.out - 1e-3 } : null;
  }

  // Frame size: the first clip's shape, even, at most `maxLong` on the long edge.
  frameSize(maxLong) {
    const c = this.clips[0];
    return c ? evenSize(c.width, c.height, maxLong) : [1920, 1080];
  }

  get description() {
    const d = this.duration;
    return `${this.clips.length} clip${this.clips.length === 1 ? '' : 's'}  ·  ${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}`;
  }

  // Adds a video or photo (library item) at index (default: the end).
  async addClip(item, index = this.clips.length) {
    const id = Math.random().toString(36).slice(2, 9);
    const blob = await this.load(item);
    let clip;
    if (isVideo(item.name)) {
      const el = document.createElement('video');
      el.muted = true; el.playsInline = true; el.preload = 'auto';
      Object.assign(el.style, { position: 'absolute', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
      document.body.appendChild(el);
      el.src = URL.createObjectURL(blob);
      await waitEvent(el, 'loadeddata');
      clip = {
        id, name: item.name, path: item.path || null, file: item.file || null, kind: 'video', blob, el,
        width: el.videoWidth, height: el.videoHeight, srcDuration: el.duration, in: 0, out: el.duration,
        detected: detectLog(el),
      };
    } else {
      const img = await this.decodePhoto(item, blob);
      clip = {
        id, name: item.name, path: item.path || null, file: item.file || null, kind: 'photo', blob, img,
        width: img.width, height: img.height, srcDuration: Infinity, in: 0, out: PHOTO_SECONDS,
      };
    }
    this.clips.splice(index, 0, clip);
    this.dirty = true;
    this.emit();
    return clip;
  }

  removeClip(id) {
    const i = this.clips.findIndex((c) => c.id === id);
    if (i < 0) return;
    const [c] = this.clips.splice(i, 1);
    if (c.el) { c.el.pause(); URL.revokeObjectURL(c.el.src); c.el.remove(); }
    this.time = Math.min(this.time, this.duration);
    this.dirty = true;
    this.emit();
  }

  moveClip(id, to) {
    const i = this.clips.findIndex((c) => c.id === id);
    if (i < 0) return;
    const [c] = this.clips.splice(i, 1);
    this.clips.splice(Math.max(0, Math.min(this.clips.length, to)), 0, c);
    this.dirty = true;
    this.emit();
  }

  trimClip(id, inT, outT) {
    const c = this.clips.find((x) => x.id === id);
    if (!c) return;
    const max = c.kind === 'video' ? c.srcDuration : 600;
    c.in = Math.max(0, Math.min(inT, max - 0.2));
    c.out = Math.max(c.in + 0.2, Math.min(outT, max));
    this.dirty = true;
    this.emit();
  }

  // ---- playback
  seek(T) {
    this.time = Math.max(0, Math.min(T, Math.max(0, this.duration - 1e-3)));
    const a = this.at(this.time);
    for (const c of this.clips) if (c.el && (!a || c !== a.clip)) { c.el.pause(); c.el.muted = true; }
    if (a?.clip.el) {
      a.clip.el.currentTime = a.local;
      if (this.playing) { a.clip.el.muted = false; a.clip.el.play().catch(() => {}); }
    }
    this.dirty = true;
    this.emit();
  }

  play() {
    if (!this.clips.length) return;
    if (this.time >= this.duration - 0.05) this.time = 0;
    this.playing = true;
    this.lastTick = performance.now();
    this.seek(this.time);
  }

  pause() {
    this.playing = false;
    for (const c of this.clips) if (c.el) { c.el.pause(); c.el.muted = true; }
    this.emit();
  }

  loop() {
    if (this.closed) return;
    const now = performance.now();
    if (this.playing) {
      const a = this.at(this.time);
      if (a?.clip.el && !a.clip.el.paused) {
        this.time = a.start + (a.clip.el.currentTime - a.clip.in);
      } else {
        this.time += (now - (this.lastTick || now)) / 1000;
      }
      if (a && (this.time >= a.end - 0.01 || (a.clip.el && a.clip.el.currentTime >= a.clip.out - 0.01))) {
        if (a.end >= this.duration - 0.01) { this.time = this.duration; this.pause(); }
        else this.seek(a.end + 1e-3);
      }
      this.dirty = true;
      this.tickListeners?.();
    }
    this.lastTick = now;
    if (this.params && this.dirty && this.clips.length) this.drawPreview();
    this.raf = requestAnimationFrame(() => this.loop());
  }

  renderPreview(params) { this.params = params; this.dirty = true; }

  // Shared by preview and export: titles, film look, dirt and gate for timeline
  // time T. Draws the result into outCtx, resizing its canvas when `fit` is set.
  // Frames since the last cut between clips (none before the first clip).
  sinceCut(T) {
    let since = Infinity;
    for (const l of this.layout().slice(1)) if (T + 1e-6 >= l.start) since = Math.max(0, Math.floor((T - l.start) * 24 + 1e-4));
    return since;
  }

  developFrame(srcCanvas, w, h, kind, T, fps, params, outCtx, outW, outH, fit = false) {
    drawTitles(srcCanvas.getContext('2d'), w, h, params.titles, T, kind, params.crop);
    const src = this.engine.upload({ kind, width: w, height: h, source: srcCanvas });
    const frameNo = Math.round(T * fps);
    const filmFrame = Math.round(T * 24);
    const sinceCut = this.sinceCut(T);
    this.engine.seed = this.baseSeed + frameNo * 7919;
    const look = frameLook(params, T, filmFrame, this.baseSeed, h, this.duration, sinceCut);
    const out = this.engine.render(src, look.p, h, { weave: look.weave });
    this.engine.release(src);
    if (fit) {
      const cv = outCtx.canvas;
      if (cv.width !== out.width || cv.height !== out.height) { cv.width = out.width; cv.height = out.height; }
      outW = out.width; outH = out.height;
    }
    outCtx.drawImage(out, 0, 0, outW, outH);
    const k = outH / h;
    drawFilmDirt(outCtx, outW, outH, filmFrame, this.baseSeed, params.dirt || 0,
      { dx: look.weave[0] * k, dy: look.weave[1] * k, sinceCut });
    if (params.frame === 'gate') drawGate(outCtx, 0, 0, outW, outH);
  }

  kindFor(clip, params) {
    return clip.kind === 'photo' ? 'srgb8' : sourceKind(params.profile, clip.detected);
  }

  // The frame at the playhead, developed small enough to keep up with playback.
  drawPreview() {
    this.dirty = false;
    const a = this.at(this.time);
    if (!a) return;
    const [w, h] = this.frameSize(this.playing ? 960 : 1600);
    if (this.small.width !== w || this.small.height !== h) { this.small.width = w; this.small.height = h; }
    const sctx = this.small.getContext('2d');
    const c = a.clip;
    drawCover(sctx, c.kind === 'video' ? c.el : c.img, c.width, c.height, w, h);
    this.developFrame(this.small, w, h, this.kindFor(c, this.params), this.time, 24, this.params,
      this.canvas.getContext('2d'), 0, 0, true);
  }

  close() {
    this.closed = true;
    cancelAnimationFrame(this.raf);
    for (const c of this.clips) if (c.el) { c.el.pause(); URL.revokeObjectURL(c.el.src); c.el.remove(); }
    this.engine.seed = this.baseSeed;
  }

  // ---- export
  // ui: { bar, status, time, host, fmtTime }. Returns a message for the user.
  async export(params, dest, ui, name) {
    if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
      throw new Error('This browser has no WebCodecs, which video export needs. Use a recent Chrome, Edge or the app.');
    }
    if (!this.clips.length) throw new Error('The timeline is empty.');
    this.pause();
    const { Muxer, ArrayBufferTarget, StreamTarget } = await mp4();
    const say = (t) => { ui.status.textContent = t; };
    const t0 = performance.now();
    await loadFonts();

    // Frame size: the first clip's shape at source resolution (H.264 tops out at 3840).
    const c0 = params.crop || { w: 1, h: 1 };
    const first = this.clips[0];
    const cap = Math.min(3840, ui.maxLong || 3840);
    const [inW, inH] = evenSize(first.width, first.height, Math.min(cap / Math.max(c0.w ?? 1, c0.h ?? 1), Math.max(first.width, first.height)));
    const [outW, outH] = evenSize(Math.round(inW * (c0.w ?? 1)), Math.round(inH * (c0.h ?? 1)), cap);

    // Read every video clip once: samples, decoder config, frame rate.
    say('Reading the clips…');
    const media = new Map();
    let srcFps = 0;
    for (const c of this.clips) {
      if (c.kind !== 'video' || media.has(c.id)) continue;
      const buffer = await c.blob.arrayBuffer();
      const { file, info, samples } = await demux(buffer.slice(0));
      const vTrack = info.videoTracks?.[0];
      if (!vTrack) throw new Error(`${c.name} has no video track.`);
      const description = await decoderDescription(file, vTrack);
      const decConfig = {
        codec: vTrack.codec.startsWith('vp08') ? 'vp8' : vTrack.codec,
        codedWidth: vTrack.track_width || vTrack.video?.width,
        codedHeight: vTrack.track_height || vTrack.video?.height,
        description,
      };
      const ok = await VideoDecoder.isConfigSupported(decConfig).catch(() => ({ supported: false }));
      if (!ok.supported) throw new Error(`This device cannot decode ${c.name} (${vTrack.codec}). X100VI H.265 4:2:2 10-bit clips often need a computer.`);
      const vs = samples[vTrack.id] || [];
      // Frame rate from the samples' own timing (track.duration is in the movie's timescale).
      let fps = 30;
      if (vs.length > 1) {
        const cts = vs.map((x) => x.cts).sort((a, b) => a - b);
        const span = (cts[cts.length - 1] - cts[0]) / vs[0].timescale;
        if (span > 0) fps = Math.min(120, Math.max(1, (vs.length - 1) / span));
      }
      // Presentation times can start late (B-frame offsets); the player counts from the first frame.
      const t0 = vs.length ? Math.min(...vs.map((x) => x.cts)) / vs[0].timescale : 0;
      srcFps = srcFps || fps;
      media.set(c.id, { buffer, info, vs, decConfig, fps, t0, hasSound: info.tracks.some((t) => t.id !== vTrack.id), vTrack });
    }
    const cad = !!params.cadence24;
    const outFps = cad ? 24 : (srcFps || 24);
    const bitrate = Math.round(Math.min(80e6, outW * outH * outFps * 0.2));
    let encCodec = null;
    for (const codec of ['avc1.640034', 'avc1.640033', 'avc1.640028', 'avc1.4d0028']) {
      const sup = await VideoEncoder.isConfigSupported({ codec, width: outW, height: outH, bitrate, framerate: outFps }).catch(() => null);
      if (sup?.supported) { encCodec = codec; break; }
    }
    if (!encCodec) throw new Error(`This device cannot encode ${outW} × ${outH} H.264. Try a smaller crop.`);

    // Sound: every clip's sound placed at its spot on the timeline, mixed to one track.
    const total = this.duration;
    let audio = null;
    const withSound = this.clips.filter((c) => media.get(c.id)?.hasSound);
    if (withSound.length) {
      say('Mixing the sound…');
      try {
        const rate = 48000;
        const mix = new OfflineAudioContext(2, Math.max(1, Math.ceil(total * rate)), rate);
        for (const l of this.layout()) {
          const m = media.get(l.clip.id);
          if (!m?.hasSound) continue;
          try {
            const buf = await mix.decodeAudioData(m.buffer.slice(0));
            const s = mix.createBufferSource();
            s.buffer = buf;
            s.connect(mix.destination);
            s.start(l.start, l.clip.in, l.clip.out - l.clip.in);
          } catch (e) { console.warn('No sound from', l.clip.name, e); }
        }
        const decoded = await mix.startRendering();
        for (const codec of ['mp4a.40.2', 'opus']) {
          const cfg = { codec, sampleRate: rate, numberOfChannels: 2, bitrate: 192000 };
          const sup = await AudioEncoder.isConfigSupported(cfg).catch(() => null);
          if (sup?.supported) { audio = { decoded, cfg, muxCodec: codec === 'opus' ? 'opus' : 'aac' }; break; }
        }
      } catch (e) { console.warn('Sound could not be mixed; exporting without it.', e); }
    }

    // Output: streamed to the app in pieces when saving to the phone, else kept in memory.
    const fileName = name || `${(this.clips[0].name || 'film').replace(/\.[^.]+$/, '')}_film.mp4`;
    const uploader = dest === 'host' ? await Uploader.start(fileName) : null;
    const target = uploader
      ? new StreamTarget({ onData: (data, pos) => uploader.write(data, pos), chunked: true, chunkSize: 8 * 2 ** 20 })
      : new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width: outW, height: outH, frameRate: Math.round(outFps) },
      audio: audio ? { codec: audio.muxCodec, sampleRate: audio.cfg.sampleRate, numberOfChannels: audio.cfg.numberOfChannels } : undefined,
      fastStart: uploader ? false : 'in-memory',
      firstTimestampBehavior: 'offset',
    });
    let encError = null;
    const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { encError = e; } });
    encoder.configure({ codec: encCodec, width: outW, height: outH, bitrate, framerate: outFps, latencyMode: 'quality' });

    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = inW; frameCanvas.height = inH;
    const fctx = frameCanvas.getContext('2d');
    const evenCanvas = document.createElement('canvas');
    evenCanvas.width = outW; evenCanvas.height = outH;
    const ectx = evenCanvas.getContext('2d');
    const totalFrames = Math.max(1, Math.round(total * outFps));
    console.info('Film export', { clips: this.clips.length, seconds: total, srcFps, outFps, outW, outH });
    let emitted = 0;

    const encodeAt = (T, kind) => {
      this.developFrame(frameCanvas, inW, inH, kind, T, outFps, params, ectx, outW, outH);
      const vf = new VideoFrame(evenCanvas, { timestamp: Math.round(T * 1e6), duration: Math.round(1e6 / outFps) });
      encoder.encode(vf, { keyFrame: emitted % Math.max(1, Math.round(outFps * 2)) === 0 });
      vf.close();
      emitted++;
    };
    const progress = async () => {
      const f = Math.min(1, emitted / totalFrames);
      ui.bar.style.width = `${Math.max(2, f * 92).toFixed(1)}%`;
      const el = (performance.now() - t0) / 1000;
      const left = f > 0.02 ? el / f - el : null;
      say(`Developing frame ${emitted} of ${totalFrames}…`);
      ui.time.textContent = `${Math.round(f * 92)} %  ·  ${ui.fmtTime(el)} so far${left != null ? `  ·  about ${ui.fmtTime(left)} left` : ''}`;
      if (ui.host) {
        fetch('api/progress', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: 'working', name: fileName, label: `Frame ${emitted} of ${totalFrames}`, percent: Math.round(f * 92), remaining: left == null ? null : Math.round(left) }),
        }).catch(() => {});
      }
      while (encoder.encodeQueueSize > 6) await sleep(4);
      if (uploader) await uploader.drain();
      await sleep(0);
    };

    for (const l of this.layout()) {
      const c = l.clip;
      const kind = this.kindFor(c, params);
      if (c.kind === 'photo') {
        // A still held on screen: new grain and weave every frame keep it alive.
        const n = Math.max(1, Math.round((l.end - l.start) * outFps));
        for (let k = 0; k < n; k++) {
          fctx.globalAlpha = 1;
          drawCover(fctx, c.img, c.width, c.height, inW, inH);
          encodeAt(l.start + k / outFps, kind);
          if (k % 4 === 0) await progress();
          if (encError) throw encError;
        }
        continue;
      }
      const m = media.get(c.id);
      // Decode from the keyframe before the in point up to the out point.
      const ts = (s) => (s.cts / s.timescale) - m.t0;
      let startIdx = 0;
      for (let i = 0; i < m.vs.length; i++) { if (ts(m.vs[i]) > c.in) break; if (m.vs[i].is_sync) startIdx = i; }
      let decError = null;
      let slot = -1, accN = 0;
      const flushSlot = () => {
        if (slot >= 0 && accN > 0) encodeAt(slot / 24, kind);
        accN = 0;
      };
      const decoder = new VideoDecoder({
        output: (frame) => {
          try {
            const local = frame.timestamp / 1e6 - m.t0;
            if (local < c.in - 1e-3 || local >= c.out) { frame.close(); return; }
            const T = l.start + (local - c.in);
            if (!cad) {
              fctx.globalAlpha = 1;
              drawCover(fctx, frame, frame.displayWidth, frame.displayHeight, inW, inH);
              frame.close();
              encodeAt(T, kind);
            } else {
              // 24 fps: average the source frames in the first half of each 1/24 s
              // (a 180-degree shutter) for film-like motion blur.
              const s0 = Math.floor(T * 24 + 1e-6);
              if (s0 !== slot) { flushSlot(); slot = s0; }
              if (accN === 0 || T - slot / 24 < 1 / 48 + 1e-6) {
                fctx.globalAlpha = 1 / (accN + 1);
                drawCover(fctx, frame, frame.displayWidth, frame.displayHeight, inW, inH);
                fctx.globalAlpha = 1;
                accN++;
              }
              frame.close();
            }
          } catch (e) { decError = e; }
        },
        error: (e) => { decError = e; },
      });
      decoder.configure(m.decConfig);
      for (let i = startIdx; i < m.vs.length; i++) {
        const s = m.vs[i];
        if (ts(s) > c.out + 0.5 && s.is_sync) break;
        decoder.decode(new EncodedVideoChunk({
          type: s.is_sync ? 'key' : 'delta',
          timestamp: Math.round((1e6 * s.cts) / s.timescale),
          duration: Math.round((1e6 * s.duration) / s.timescale),
          data: s.data,
        }));
        while (decoder.decodeQueueSize > 6) await sleep(4);
        if (i % 5 === 0) await progress();
        if (decError || encError) break;
      }
      await decoder.flush();
      if (cad) flushSlot();
      decoder.close();
      if (decError || encError) throw decError || encError;
    }
    await encoder.flush();
    encoder.close();
    this.engine.seed = this.baseSeed;

    if (audio) {
      say('Encoding sound…');
      await encodeAudio(audio, muxer, params.opticalSound || 0);
    }
    muxer.finalize();
    ui.bar.style.width = '97%';
    let msg;
    if (uploader) {
      say('Saving…');
      const savedTo = await uploader.finish(fileName);
      msg = `Saved ${fileName} to ${savedTo}.`;
    } else {
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      msg = `Downloaded ${fileName} (${(blob.size / 1e6).toFixed(0)} MB).`;
    }
    if (!audio && withSound.length) msg += ' The sound could not be carried over on this device.';
    return msg;
  }
}


// Optical soundtrack: mono, about 100 Hz to 8 kHz, warmer, with faint hiss and crackle.
async function opticalSound(buffer, amount) {
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 60 + 60 * amount;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 12000 - 5000 * amount;
  const warm = ctx.createBiquadFilter(); warm.type = 'peaking'; warm.frequency.value = 400; warm.gain.value = 2 * amount;
  const mono = ctx.createChannelMerger(1);
  const splitGain = ctx.createGain(); splitGain.channelCount = 1; splitGain.channelCountMode = 'explicit'; splitGain.channelInterpretation = 'speakers';
  src.connect(hp).connect(lp).connect(warm).connect(splitGain);
  splitGain.connect(ctx.destination);
  // Hiss and the odd crackle.
  const noise = ctx.createBuffer(1, buffer.length, buffer.sampleRate);
  const nd = noise.getChannelData(0);
  let last = 0;
  for (let i = 0; i < nd.length; i++) {
    last = last * 0.85 + (Math.random() * 2 - 1) * 0.15;      // soft, pinkish hiss
    nd[i] = last * 0.012 * amount;
    if (Math.random() < 0.00004 * amount) nd[i] += (Math.random() - 0.5) * 0.25 * amount;
  }
  const ns = ctx.createBufferSource();
  ns.buffer = noise;
  const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 3000; nf.Q.value = 0.5;
  ns.connect(nf).connect(ctx.destination);
  src.start(); ns.start();
  void mono;
  return ctx.startRendering();
}

async function encodeAudio(audio, muxer, optical = 0) {
  let { decoded } = audio;
  const { cfg } = audio;
  if (optical > 0) decoded = await opticalSound(decoded, optical);
  let err = null;
  const enc = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => { err = e; },
  });
  enc.configure(cfg);
  const ch = cfg.numberOfChannels;
  const block = 4096;
  const chans = [];
  for (let c = 0; c < ch; c++) chans.push(decoded.getChannelData(Math.min(c, decoded.numberOfChannels - 1)));
  for (let i = 0; i < decoded.length; i += block) {
    const n = Math.min(block, decoded.length - i);
    const data = new Float32Array(n * ch);
    for (let c = 0; c < ch; c++) data.set(chans[c].subarray(i, i + n), c * n);
    const ad = new AudioData({
      format: 'f32-planar', sampleRate: decoded.sampleRate, numberOfFrames: n, numberOfChannels: ch,
      timestamp: Math.round((i / decoded.sampleRate) * 1e6), data,
    });
    enc.encode(ad);
    ad.close();
    if (enc.encodeQueueSize > 20) await sleep(1);
    if (err) throw err;
  }
  await enc.flush();
  enc.close();
}
