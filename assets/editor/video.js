// Film look and moving grain for video clips.
//
// Preview: the clip plays in a hidden <video>; each frame is drawn small, run
// through the film engine and shown on the main canvas.
// Export: the file is demuxed (mp4box), each frame decoded with WebCodecs,
// developed by the engine with fresh grain, re-encoded as H.264 and muxed into
// an MP4 (mp4-muxer). Audio is decoded by the browser and re-encoded as AAC,
// or Opus where AAC encoding isn't available.

import { drawFilmDirt, motionAt } from './frame.js';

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

export class VideoSession {
  static async open(item, blob, engine, { videoEl, canvas }) {
    const s = new VideoSession();
    s.item = item;
    s.blob = blob;
    s.engine = engine;
    s.canvas = canvas;
    s.video = videoEl;
    s.url = URL.createObjectURL(blob);
    s.small = document.createElement('canvas');
    s.frameNo = 0;
    s.baseSeed = engine.seed;
    videoEl.src = s.url;
    // Kept in the layout (but invisible) so the browser keeps decoding frames.
    videoEl.hidden = false;
    Object.assign(videoEl.style, { position: 'absolute', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
    await new Promise((resolve, reject) => {
      videoEl.onloadeddata = resolve;
      videoEl.onerror = () => reject(new Error(
        'This browser cannot play this clip. X100VI H.265 4:2:2 10-bit clips need a device that decodes that format; H.264 or 4:2:0 clips work more widely.'));
    });
    s.width = videoEl.videoWidth;
    s.height = videoEl.videoHeight;
    s.detected = detectLog(videoEl);
    s.duration = videoEl.duration;
    s.description = `${s.width} × ${s.height}  ${Math.round(s.duration)} s${s.detected ? '  ·  looks like log' : ''}  ·  tap to play or pause`;
    videoEl.play().catch(() => {});
    s.onTap = () => { if (videoEl.paused) videoEl.play(); else videoEl.pause(); };
    canvas.addEventListener('click', s.onTap);
    s.loop = () => {
      if (s.closed) return;
      if (s.params && (!videoEl.paused || s.dirty)) s._drawPreview();
      s.raf = requestAnimationFrame(s.loop);
    };
    s.raf = requestAnimationFrame(s.loop);
    return s;
  }

  renderPreview(params) {
    this.params = params;
    this.dirty = true;
  }

  _drawPreview() {
    this.dirty = false;
    const [w, h] = evenSize(this.width, this.height, 1280);
    if (this.small.width !== w || this.small.height !== h) { this.small.width = w; this.small.height = h; }
    this.small.getContext('2d').drawImage(this.video, 0, 0, w, h);
    const kind = sourceKind(this.params.profile, this.detected);
    const src = this.engine.upload({ kind, width: w, height: h, source: this.small });
    // New grain, weave and dirt every frame, like film moving through the gate.
    const fps = 24;
    const frameNo = Math.floor(this.video.currentTime * fps);
    this.engine.seed = this.baseSeed + frameNo * 7919;
    const mo = motionAt(this.video.currentTime, frameNo, this.baseSeed, this.params.weave || 0, this.params.flicker || 0, h);
    const p = { ...this.params, frame: 'none', dust: 0, dateStamp: false, exposure: (this.params.exposure || 0) + mo.ev };
    const out = this.engine.render(src, p, this.height, { weave: mo.weave });
    this.engine.release(src);
    if (this.canvas.width !== out.width || this.canvas.height !== out.height) {
      this.canvas.width = out.width; this.canvas.height = out.height;
    }
    const ctx = this.canvas.getContext('2d');
    ctx.drawImage(out, 0, 0);
    drawFilmDirt(ctx, out.width, out.height, frameNo, this.baseSeed, this.params.dirt || 0);
  }

  close() {
    this.closed = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('click', this.onTap);
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.video.hidden = true;
    URL.revokeObjectURL(this.url);
    this.engine.seed = this.baseSeed;
  }

  // ui: { bar, status, time, host, fmtTime }. Returns a message for the user.
  async export(params, dest, ui) {
    if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
      throw new Error('This browser has no WebCodecs, which video export needs. Use a recent Chrome, Edge or the app.');
    }
    const { Muxer, ArrayBufferTarget } = await mp4();
    const say = (t) => { ui.status.textContent = t; };
    const t0 = performance.now();
    this.video.pause();

    say('Reading the clip…');
    const buffer = await this.blob.arrayBuffer();
    const { file, info, samples } = await demux(buffer.slice(0));
    const vTrack = info.videoTracks?.[0];
    if (!vTrack) throw new Error('No video track in this file.');
    const vSamples = samples[vTrack.id] || [];
    const description = await decoderDescription(file, vTrack);
    const decConfig = {
      codec: vTrack.codec.startsWith('vp08') ? 'vp8' : vTrack.codec,
      codedWidth: vTrack.track_width || vTrack.video?.width,
      codedHeight: vTrack.track_height || vTrack.video?.height,
      description,
    };
    const decSupport = await VideoDecoder.isConfigSupported(decConfig).catch(() => ({ supported: false }));
    if (!decSupport.supported) {
      throw new Error(`This device cannot decode ${vTrack.codec}. X100VI H.265 4:2:2 10-bit clips often need a computer; H.264 or 4:2:0 clips work on more phones.`);
    }

    // Output size: the crop at source resolution, even, at most 3840 on the long edge
    // so H.264 can carry it.
    const c = params.crop || { w: 1, h: 1 };
    const srcW = this.width, srcH = this.height;
    const [inW, inH] = evenSize(srcW, srcH, Math.min(3840 / Math.max(c.w, c.h), Math.max(srcW, srcH)));
    const outW0 = Math.round(inW * (c.w ?? 1)), outH0 = Math.round(inH * (c.h ?? 1));
    const [outW, outH] = evenSize(outW0, outH0, 3840);
    const seconds = vTrack.duration && vTrack.timescale ? vTrack.duration / vTrack.timescale : this.duration;
    const fps = Math.min(120, Math.max(1, vSamples.length / (seconds || 1))) || 30;
    const bitrate = Math.round(Math.min(80e6, outW * outH * fps * 0.2));

    let encCodec = null;
    for (const codec of ['avc1.640034', 'avc1.640033', 'avc1.640028', 'avc1.4d0028']) {
      const sup = await VideoEncoder.isConfigSupported({ codec, width: outW, height: outH, bitrate, framerate: fps }).catch(() => null);
      if (sup?.supported) { encCodec = codec; break; }
    }
    if (!encCodec) throw new Error(`This device cannot encode ${outW} × ${outH} H.264. Try a smaller crop.`);

    // Audio: let the browser decode it, then encode AAC (or Opus).
    // mp4box lists the X100VI's 24-bit PCM sound as a "metadata" track, so try
    // whenever there is any track besides the video.
    let audio = null;
    const hasSound = info.tracks.some((t) => t.id !== vTrack.id);
    if (hasSound) {
      try {
        const ctx = new OfflineAudioContext(2, 1, 48000);
        const decoded = await ctx.decodeAudioData(buffer.slice(0));
        for (const codec of ['mp4a.40.2', 'opus']) {
          const cfg = { codec, sampleRate: decoded.sampleRate, numberOfChannels: Math.min(2, decoded.numberOfChannels), bitrate: 192000 };
          const sup = await AudioEncoder.isConfigSupported(cfg).catch(() => null);
          if (sup?.supported) { audio = { decoded, cfg, muxCodec: codec === 'opus' ? 'opus' : 'aac' }; break; }
        }
      } catch (e) {
        console.warn('Audio could not be decoded; exporting without sound.', e);
      }
    }

    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: 'avc', width: outW, height: outH, frameRate: fps },
      audio: audio ? { codec: audio.muxCodec, sampleRate: audio.cfg.sampleRate, numberOfChannels: audio.cfg.numberOfChannels } : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    let encError = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => { encError = e; },
    });
    encoder.configure({ codec: encCodec, width: outW, height: outH, bitrate, framerate: fps, latencyMode: 'quality' });

    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = inW; frameCanvas.height = inH;
    const fctx = frameCanvas.getContext('2d');
    const evenCanvas = document.createElement('canvas');
    evenCanvas.width = outW; evenCanvas.height = outH;
    const ectx = evenCanvas.getContext('2d');
    const p = { ...params, frame: 'none', dust: 0, dateStamp: false };
    const kind = sourceKind(params.profile, this.detected);
    const total = vSamples.length;
    let done = 0, decError = null;

    const decoder = new VideoDecoder({
      output: (frame) => {
        try {
          fctx.drawImage(frame, 0, 0, inW, inH);
          const ts = frame.timestamp, dur = frame.duration ?? Math.round(1e6 / fps);
          frame.close();
          const src = this.engine.upload({ kind, width: inW, height: inH, source: frameCanvas });
          const t = ts / 1e6;
          const frameNo = Math.round(t * fps);
          this.engine.seed = this.baseSeed + frameNo * 7919;
          const mo = motionAt(t, frameNo, this.baseSeed, params.weave || 0, params.flicker || 0, inH);
          const out = this.engine.render(src, { ...p, exposure: (p.exposure || 0) + mo.ev }, inH, { weave: mo.weave });
          this.engine.release(src);
          ectx.drawImage(out, 0, 0, outW, outH);
          drawFilmDirt(ectx, outW, outH, frameNo, this.baseSeed, params.dirt || 0);
          const vf = new VideoFrame(evenCanvas, { timestamp: ts, duration: dur });
          encoder.encode(vf, { keyFrame: done % Math.max(1, Math.round(fps * 2)) === 0 });
          vf.close();
          done++;
        } catch (e) { decError = e; }
      },
      error: (e) => { decError = e; },
    });
    decoder.configure(decConfig);

    for (let i = 0; i < vSamples.length; i++) {
      if (decError || encError) break;
      const s = vSamples[i];
      decoder.decode(new EncodedVideoChunk({
        type: s.is_sync ? 'key' : 'delta',
        timestamp: Math.round((1e6 * s.cts) / s.timescale),
        duration: Math.round((1e6 * s.duration) / s.timescale),
        data: s.data,
      }));
      while (decoder.decodeQueueSize > 6 || encoder.encodeQueueSize > 6) await sleep(4);
      if (i % 5 === 0) {
        const f = done / total;
        ui.bar.style.width = `${Math.max(2, f * 90).toFixed(1)}%`;
        const el = (performance.now() - t0) / 1000;
        const left = f > 0.02 ? el / f - el : null;
        say(`Developing frame ${done} of ${total}…`);
        ui.time.textContent = `${Math.round(f * 90)} %  ·  ${ui.fmtTime(el)} so far${left != null ? `  ·  about ${ui.fmtTime(left)} left` : ''}`;
        if (ui.host) {
          fetch('api/progress', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: 'working', name: this.item.name, label: `Frame ${done} of ${total}`, percent: Math.round(f * 90), remaining: left == null ? null : Math.round(left) }),
          }).catch(() => {});
        }
        await sleep(0);
      }
    }
    await decoder.flush();
    await encoder.flush();
    decoder.close();
    encoder.close();
    this.engine.seed = this.baseSeed;
    if (decError || encError) throw decError || encError;

    if (audio) {
      say('Encoding sound…');
      await encodeAudio(audio, muxer);
    }
    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    ui.bar.style.width = '96%';
    const name = `${this.item.name.replace(/\.[^.]+$/, '')}_film.mp4`;
    let msg;
    if (dest === 'host') {
      say('Saving…');
      const res = await fetch('api/export?name=' + encodeURIComponent(name), { method: 'POST', body: blob, headers: { 'Content-Type': 'video/mp4' } });
      if (!res.ok) throw new Error(await res.text());
      msg = `Saved ${name} to ${(await res.json()).savedTo}.`;
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      msg = `Downloaded ${name} (${(blob.size / 1e6).toFixed(0)} MB).`;
    }
    if (!audio && hasSound) msg += ' The sound could not be carried over on this device.';
    this.video.play().catch(() => {});
    return msg;
  }
}

async function encodeAudio(audio, muxer) {
  const { decoded, cfg } = audio;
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
