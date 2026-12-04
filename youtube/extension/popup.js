const $ = (id) => document.getElementById(id);
let tab = null;
let videoId = null;
let playlistId = null;

function parsePlaylistId(url) {
  try {
    const u = new URL(url);
    if (!u.hostname.endsWith("youtube.com")) return null;
    const id = u.searchParams.get("list");
    return id && /^[\w-]{2,64}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function parseVideoId(url) {
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") return u.pathname.slice(1, 12);
    if (!u.hostname.endsWith("youtube.com")) return null;
    if (u.pathname === "/watch") return u.searchParams.get("v");
    const m = u.pathname.match(/^\/(shorts|live|embed)\/([\w-]{11})/);
    return m ? m[2] : null;
  } catch {
    return null;
  }
}

// "1:02:03", "2:15", "75", "1:15.5" -> secunde
function parseTime(s) {
  s = s.trim();
  if (!s) return null;
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return NaN;
  return s.split(":").reduce((acc, p) => acc * 60 + parseFloat(p), 0);
}

function fmtTime(sec) {
  sec = Math.max(0, sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = (sec % 60).toFixed(1).replace(/\.0$/, "");
  const ss = (sec % 60 < 10 ? "0" : "") + s;
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

async function currentTime() {
  const [res] = await browser.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const v = document.querySelector("video.html5-main-video") || document.querySelector("video");
      return v ? v.currentTime : null;
    },
  });
  return res && res.result;
}

async function setFromPlayer(inputId) {
  try {
    const t = await currentTime();
    if (t == null) throw new Error();
    $(inputId).value = fmtTime(t);
  } catch {
    $("msg").textContent = "Nu am putut citi timpul din player.";
  }
}

function renderJobs(jobs) {
  const list = Object.values(jobs || {}).sort((a, b) => b.created - a.created);
  const ul = $("jobs");
  ul.textContent = "";
  if (!list.length) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = "Nimic încă.";
    ul.append(li);
    return;
  }
  for (const j of list) {
    const li = document.createElement("li");
    if (j.state === "eroare") li.className = "err";
    const t = document.createElement("div");
    t.className = "t";
    t.textContent = j.title || j.videoId;
    t.title = j.file || j.title || "";
    const s = document.createElement("div");
    s.className = "s";
    let info = j.state;
    if (j.state === "descărcare" && j.item) info += ` clip ${j.item}` + (j.total ? `/${j.total}` : "") + " ·";
    if (j.state === "descărcare") info += ` ${j.percent.toFixed(1)}%` + (j.speed ? ` · ${j.speed}` : "") + (j.eta ? ` · ${j.eta} rămas` : "");
    if (j.state === "eroare" && j.error) info += ": " + j.error;
    if (j.state === "gata" && j.playlistId) info += ` · ${j.count || 0} clipuri` + (j.skipped ? `, ${j.skipped} indisponibile` : "");
    else if (j.state === "gata" && j.file) info += " · " + j.file.split(/[\\/]/).pop();
    s.textContent = info;
    li.append(t, s);
    if (j.state !== "gata" && j.state !== "eroare") {
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("div");
      fill.style.width = (j.percent || 0) + "%";
      bar.append(fill);
      li.append(bar);
    }
    ul.append(li);
  }
}

async function checkHost() {
  const r = await browser.runtime.sendMessage({ type: "ping" });
  const w = $("hostWarn");
  if (!r || r.type !== "pong") {
    w.textContent = "Programul local (native host) nu răspunde. Rulează scriptul de instalare din folderul „native” (vezi README).";
    w.hidden = false;
  } else if (!r.ytdlp) {
    w.textContent = "yt-dlp nu e instalat sau nu e găsit în PATH.";
    w.hidden = false;
  } else if (!r.ffmpeg) {
    w.textContent = "ffmpeg lipsește: unirea video+audio, MP3 și clipurile parțiale nu vor funcționa.";
    w.hidden = false;
  } else if (!r.js) {
    w.textContent = "Lipsește un runtime JavaScript (recomandat: deno). Fără el, yt-dlp poate eșua pe YouTube.";
    w.hidden = false;
  }
}

async function init() {
  [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  videoId = tab && parseVideoId(tab.url);
  playlistId = tab && parsePlaylistId(tab.url);
  if (videoId || playlistId) {
    $("main").hidden = false;
    $("title").textContent = (tab.title || "").replace(/^\(\d+\)\s*/, "").replace(/ - YouTube$/, "");
    if (playlistId) {
      $("plbox").hidden = false;
      if (!videoId) {
        $("all").checked = true;
        $("one").parentElement.hidden = true;
      }
      const sync = () => {
        $("cliprow").hidden = $("all").checked;
        $("clipbox").hidden = $("all").checked || !$("clip").checked;
      };
      $("one").onchange = $("all").onchange = sync;
      sync();
    }
  } else {
    $("notyt").hidden = false;
  }

  const saved = await browser.storage.local.get(["quality"]);
  if (saved.quality) $("quality").value = saved.quality;
  $("quality").onchange = () => browser.storage.local.set({ quality: $("quality").value });

  $("clip").onchange = () => ($("clipbox").hidden = !$("clip").checked);
  $("setStart").onclick = () => setFromPlayer("start");
  $("setEnd").onclick = () => setFromPlayer("end");

  $("download").onclick = async () => {
    $("msg").textContent = "";
    const job = { videoId, title: $("title").textContent, quality: $("quality").value };
    if (playlistId && $("all").checked) {
      delete job.videoId;
      job.playlistId = playlistId;
    } else if ($("clip").checked) {
      const start = parseTime($("start").value) ?? 0;
      const end = parseTime($("end").value);
      if (Number.isNaN(start) || Number.isNaN(end) || end == null) {
        $("msg").textContent = "Timp invalid. Folosește formatul m:ss sau h:mm:ss.";
        return;
      }
      if (end <= start) {
        $("msg").textContent = "Sfârșitul trebuie să fie după început.";
        return;
      }
      job.start = start;
      job.end = end;
      job.title += ` [${fmtTime(start)}–${fmtTime(end)}]`;
    }
    $("download").disabled = true;
    await browser.runtime.sendMessage({ type: "download", job });
    setTimeout(() => ($("download").disabled = false), 800);
  };

  $("openFolder").onclick = () => browser.runtime.sendMessage({ type: "open_folder" });
  $("clear").onclick = () => browser.runtime.sendMessage({ type: "clear" });

  const { jobs } = await browser.storage.session.get("jobs");
  renderJobs(jobs);
  browser.storage.session.onChanged.addListener((ch) => ch.jobs && renderJobs(ch.jobs.newValue));

  checkHost();
}

init();
