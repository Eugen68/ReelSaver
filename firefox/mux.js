/*
 * ReelSaver – unește un MP4 fragmentat doar-video cu unul doar-audio (fluxuri DASH Facebook)
 * într-un singur MP4 fragmentat cu două piste, fără re-encodare.
 *
 * Fișierele DASH arată așa: ftyp, moov (o pistă + mvex), [sidx], apoi perechi moof+mdat.
 * Rezultatul: ftyp, moov(mvhd, trak video, trak audio, mvex cu ambele trex),
 * apoi fragmentele ambelor piste intercalate după timp. Pista audio primește un track_ID nou.
 */
(function (global) {
  "use strict";

  const CONTAINERS = new Set(["moov", "trak", "mdia", "minf", "stbl", "mvex", "moof", "traf", "edts", "dinf"]);

  function type(bytes, pos) {
    return String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
  }

  /** Lista de cutii între start și end: {type, start, size, hdr}. */
  function boxes(bytes, start = 0, end = bytes.length) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = [];
    let p = start;
    while (p + 8 <= end) {
      let size = dv.getUint32(p);
      let hdr = 8;
      if (size === 1) { size = Number(dv.getBigUint64(p + 8)); hdr = 16; }
      else if (size === 0) size = end - p;
      if (size < hdr || p + size > end) throw new Error("MP4 corupt la poziția " + p);
      out.push({ type: type(bytes, p), start: p, size, hdr });
      p += size;
    }
    return out;
  }

  function child(bytes, box, name) {
    return boxes(bytes, box.start + box.hdr, box.start + box.size).find(b => b.type === name);
  }

  function path(bytes, box, names) {
    let b = box;
    for (const n of names) { b = b && child(bytes, b, n); }
    return b;
  }

  function dvOf(bytes) { return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }

  /** Copie independentă a unei cutii (ca s-o putem modifica). */
  function copyBox(bytes, box) { return bytes.slice(box.start, box.start + box.size); }

  function makeBox(name, parts) {
    const len = 8 + parts.reduce((s, x) => s + x.length, 0);
    const out = new Uint8Array(len);
    dvOf(out).setUint32(0, len);
    for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i);
    let o = 8;
    for (const x of parts) { out.set(x, o); o += x.length; }
    return out;
  }

  /** Câmpuri din cutii "full box" (version + flags la payload). */
  function tkhdTrackIdPos(b, box) { const v = b[box.start + box.hdr]; return box.start + box.hdr + (v === 1 ? 20 : 12); }
  function mdhdTimescale(b, box) { const v = b[box.start + box.hdr]; return dvOf(b).getUint32(box.start + box.hdr + (v === 1 ? 20 : 12)); }

  /** Analizează un fișier DASH: init (ftyp, moov), pista, scara de timp, fragmentele. */
  function parse(bytes, label) {
    const top = boxes(bytes);
    const ftyp = top.find(b => b.type === "ftyp");
    const moov = top.find(b => b.type === "moov");
    if (!moov) throw new Error(label + ": lipsește moov");
    const trak = boxes(bytes, moov.start + moov.hdr, moov.start + moov.size).find(b => b.type === "trak");
    if (!trak) throw new Error(label + ": lipsește pista");
    const tkhd = path(bytes, trak, ["tkhd"]);
    const trackId = dvOf(bytes).getUint32(tkhdTrackIdPos(bytes, tkhd));
    const mdhd = path(bytes, trak, ["mdia", "mdhd"]);
    const timescale = mdhdTimescale(bytes, mdhd);

    const frags = [];
    for (let i = 0; i < top.length; i++) {
      if (top[i].type !== "moof") continue;
      const moof = top[i];
      const parts = [moof];
      // mdat (și eventuale cutii între ele) până la următorul moof
      for (let j = i + 1; j < top.length && top[j].type !== "moof"; j++) {
        if (top[j].type === "mdat") parts.push(top[j]);
      }
      const tfdt = path(bytes, moof, ["traf", "tfdt"]);
      let t = 0;
      if (tfdt) {
        const v = bytes[tfdt.start + tfdt.hdr];
        const dv = dvOf(bytes);
        t = v === 1 ? Number(dv.getBigUint64(tfdt.start + tfdt.hdr + 4)) : dv.getUint32(tfdt.start + tfdt.hdr + 4);
      }
      frags.push({ bytes, moof, parts, time: t / timescale });
    }
    if (!frags.length) throw new Error(label + ": nu e MP4 fragmentat (lipsesc moof)");
    return { bytes, ftyp, moov, trak, trackId, frags };
  }

  /**
   * Unește video (Uint8Array) și audio (Uint8Array).
   * Întoarce o listă de bucăți (Uint8Array) – se pune direct într-un Blob.
   */
  function muxDash(videoBytes, audioBytes) {
    const V = parse(videoBytes, "video");
    const A = parse(audioBytes, "audio");
    const vb = V.bytes, ab = A.bytes;
    const newAudioId = V.trackId + 1;

    // --- moov nou ---
    const moovChildren = [];
    let videoMvex = null;
    for (const c of boxes(vb, V.moov.start + V.moov.hdr, V.moov.start + V.moov.size)) {
      if (c.type === "mvex") { videoMvex = c; continue; }
      const copy = copyBox(vb, c);
      if (c.type === "mvhd") {
        // next_track_ID = ultimii 4 octeți ai mvhd
        dvOf(copy).setUint32(copy.length - 4, newAudioId + 1);
      }
      moovChildren.push(copy);
    }
    // pista audio, cu track_ID nou
    const aTrak = copyBox(ab, A.trak);
    {
      const tkhd = path(aTrak, { start: 0, size: aTrak.length, hdr: 8 }, ["tkhd"]);
      dvOf(aTrak).setUint32(tkhdTrackIdPos(aTrak, tkhd), newAudioId);
    }
    moovChildren.push(aTrak);

    // mvex: copiii video + trex audio cu ID nou
    const mvexParts = [];
    if (videoMvex) {
      for (const c of boxes(vb, videoMvex.start + videoMvex.hdr, videoMvex.start + videoMvex.size)) mvexParts.push(copyBox(vb, c));
    }
    const aMvex = boxes(ab, A.moov.start + A.moov.hdr, A.moov.start + A.moov.size).find(b => b.type === "mvex");
    if (aMvex) {
      for (const c of boxes(ab, aMvex.start + aMvex.hdr, aMvex.start + aMvex.size)) {
        if (c.type !== "trex") continue;
        const copy = copyBox(ab, c);
        dvOf(copy).setUint32(12, newAudioId);
        mvexParts.push(copy);
      }
    }
    moovChildren.push(makeBox("mvex", mvexParts));
    const moov = makeBox("moov", moovChildren);

    // --- fragmente intercalate după timp ---
    const all = V.frags.map(f => ({ ...f, audio: false }))
      .concat(A.frags.map(f => ({ ...f, audio: true })))
      .sort((x, y) => x.time - y.time || (x.audio ? 1 : -1));

    const ftyp = V.ftyp ? copyBox(vb, V.ftyp) : null;
    const out = ftyp ? [ftyp, moov] : [moov];
    let pos = out.reduce((s, x) => s + x.length, 0);
    let seq = 1;

    for (const f of all) {
      const b = f.bytes;
      const moofCopy = copyBox(b, f.moof);
      const mBox = { start: 0, size: moofCopy.length, hdr: 8 };
      const dv = dvOf(moofCopy);
      const mfhd = path(moofCopy, mBox, ["mfhd"]);
      if (mfhd) dv.setUint32(mfhd.start + mfhd.hdr + 4, seq++);
      for (const traf of boxes(moofCopy, 8, moofCopy.length).filter(x => x.type === "traf")) {
        const tfhd = path(moofCopy, traf, ["tfhd"]);
        if (!tfhd) continue;
        const p = tfhd.start + tfhd.hdr;
        const flags = dv.getUint32(p) & 0xffffff;
        if (f.audio) dv.setUint32(p + 4, newAudioId);
        // base_data_offset absolut → îl mutăm odată cu fragmentul
        if (flags & 0x1) {
          const old = Number(dv.getBigUint64(p + 8));
          dv.setBigUint64(p + 8, BigInt(old - f.moof.start + pos));
        }
      }
      out.push(moofCopy);
      pos += moofCopy.length;
      for (const part of f.parts.slice(1)) {
        const sub = b.subarray(part.start, part.start + part.size);
        out.push(sub);
        pos += sub.length;
      }
    }
    return out;
  }

  global.ReelMux = { muxDash, _boxes: boxes };
  if (typeof module !== "undefined") module.exports = global.ReelMux;
})(typeof window !== "undefined" ? window : globalThis);
