/*
 * ReelSaver pentru Firefox – fundal.
 * Urmărește cererile .mp4 către fbcdn.net din fiecare tab (fluxuri DASH video/audio),
 * iar la cerere le descarcă întregi, le unește cu ReelMux și salvează în Descărcări/ReelSaver.
 */
"use strict";

/** tabId -> Map(url -> candidat) */
const perTab = new Map();
let seq = 0;

function decodeEfg(url) {
  try {
    const raw = new URL(url).searchParams.get("efg");
    if (!raw) return null;
    let b = raw.replace(/-/g, "+").replace(/_/g, "/");
    while (b.length % 4) b += "=";
    return JSON.parse(atob(b));
  } catch (e) {
    return null;
  }
}

/** Scoate bytestart/byteend ca să cerem fișierul întreg al reprezentării. */
function cleanUrl(url) {
  const u = new URL(url);
  u.searchParams.delete("bytestart");
  u.searchParams.delete("byteend");
  return u.toString();
}

function classify(url) {
  const clean = cleanUrl(url);
  const efg = decodeEfg(clean);
  const tag = (efg && efg.vencode_tag) || "";
  const isAudio = /audio/i.test(tag);
  const m = tag.match(/(\d{3,4})p/);
  return {
    url: clean,
    kind: isAudio ? "audio" : "video",
    videoId: efg && efg.video_id != null ? String(efg.video_id) : null,
    height: m ? parseInt(m[1], 10) : 0,
    bitrate: (efg && Number(efg.bitrate)) || 0,
    seq: ++seq,
  };
}

/** Diagnostic: câte cereri fbcdn am văzut în total / câte arătau a video. */
const stats = { fbcdn: 0, video: 0, noTab: 0 };
/** Cereri fără tab (ex. făcute de un service worker) – folosite dacă tab-ul n-are nimic. */
const NO_TAB = -1;

browser.webRequest.onBeforeRequest.addListener(
  (d) => {
    stats.fbcdn++;
    let u;
    try { u = new URL(d.url); } catch (e) { return; }
    // Video Facebook: cale .mp4 sau parametrul efg (descrierea fluxului).
    if (!u.pathname.includes(".mp4") && !u.searchParams.has("efg")) return;
    if (/\.(jpg|jpeg|png|webp|gif)$/i.test(u.pathname)) return;
    stats.video++;
    const tabId = d.tabId >= 0 ? d.tabId : NO_TAB;
    if (tabId === NO_TAB) stats.noTab++;
    const c = classify(d.url);
    let m = perTab.get(tabId);
    if (!m) { m = new Map(); perTab.set(tabId, m); }
    m.set(c.url, c); // re-setarea actualizează seq → cel mai recent clip redat câștigă
    if (tabId >= 0) updateBadge(tabId);
  },
  { urls: ["*://*.fbcdn.net/*", "*://*.facebook.com/*video*"] }
);

browser.tabs.onRemoved.addListener((id) => perTab.delete(id));

// Încărcare completă a paginii (nu navigare internă Facebook) → golim lista.
browser.webNavigation.onCommitted.addListener((d) => {
  if (d.frameId === 0) { perTab.delete(d.tabId); updateBadge(d.tabId); }
});

/** Cea mai bună combinație pentru clipul redat cel mai recent. */
function bestPlan(tabId) {
  let m = perTab.get(tabId);
  if (!m || !m.size) m = perTab.get(NO_TAB);
  if (!m || !m.size) return null;
  const all = [...m.values()];
  const videos = all.filter((c) => c.kind === "video");
  if (!videos.length) return null;
  const id = videos.reduce((a, b) => (b.seq > a.seq ? b : a)).videoId;
  const v = videos.filter((c) => c.videoId === id)
    .reduce((a, b) => (b.height * 1e8 + b.bitrate > a.height * 1e8 + a.bitrate ? b : a));
  const audios = all.filter((c) => c.kind === "audio" && c.videoId === id);
  const a = audios.length ? audios.reduce((x, y) => (y.bitrate > x.bitrate ? y : x)) : null;
  const label = (v.height ? v.height + "p" : "video") + (a ? " + sunet" : " (fără sunet încă)");
  return { video: v, audio: a, label };
}

function updateBadge(tabId) {
  const p = bestPlan(tabId);
  browser.browserAction.setBadgeText({ tabId, text: p ? (p.audio ? "✓" : "…") : "" });
  browser.browserAction.setBadgeBackgroundColor({ tabId, color: p && p.audio ? "#2e7d32" : "#888" });
}

async function fetchAll(url, onProgress) {
  const r = await fetch(url, { credentials: "omit" });
  if (!r.ok) throw new Error("Serverul a răspuns HTTP " + r.status);
  const total = Number(r.headers.get("content-length")) || 0;
  const reader = r.body.getReader();
  const chunks = [];
  let done = 0;
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    chunks.push(value);
    done += value.length;
    if (total) onProgress(done / total);
  }
  const out = new Uint8Array(done);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  if (done < 1024) throw new Error("Fișier prea mic (" + done + " octeți)");
  return out;
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function save(tabId, port) {
  const plan = bestPlan(tabId);
  if (!plan) throw new Error("Niciun video găsit. Pornește reel-ul și mai încearcă.");
  const send = (msg) => { try { port.postMessage(msg); } catch (e) { /* popup închis */ } };

  let parts;
  if (plan.audio) {
    const v = await fetchAll(plan.video.url, (p) => send({ progress: p * 0.8, text: "Descarc video…" }));
    const a = await fetchAll(plan.audio.url, (p) => send({ progress: 0.8 + p * 0.15, text: "Descarc sunetul…" }));
    send({ progress: 0.97, text: "Unesc video și sunet…" });
    parts = ReelMux.muxDash(v, a);
  } else {
    parts = [await fetchAll(plan.video.url, (p) => send({ progress: p * 0.95, text: "Descarc video…" }))];
  }

  const blobUrl = URL.createObjectURL(new Blob(parts, { type: "video/mp4" }));
  const id = await browser.downloads.download({
    url: blobUrl,
    filename: `ReelSaver/reel_${stamp()}.mp4`,
    saveAs: false,
  });
  const cleanup = (delta) => {
    if (delta.id === id && delta.state && delta.state.current !== "in_progress") {
      URL.revokeObjectURL(blobUrl);
      browser.downloads.onChanged.removeListener(cleanup);
    }
  };
  browser.downloads.onChanged.addListener(cleanup);
  return plan.label;
}

browser.runtime.onConnect.addListener((port) => {
  port.onMessage.addListener(async (msg) => {
    if (msg.type === "status") {
      const p = bestPlan(msg.tabId);
      const mine = perTab.get(msg.tabId);
      port.postMessage({
        plan: p ? p.label : null, hasAudio: !!(p && p.audio),
        diag: `fbcdn: ${stats.fbcdn} · video: ${stats.video} · fără tab: ${stats.noTab} · tab: ${mine ? mine.size : 0}`,
      });
    } else if (msg.type === "save") {
      try {
        const label = await save(msg.tabId, port);
        port.postMessage({ done: true, text: `Salvat (${label}) în Descărcări/ReelSaver ✔` });
      } catch (e) {
        port.postMessage({ error: e.message || String(e) });
      }
    }
  });
});
