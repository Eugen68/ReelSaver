// YT Saver – background: pornește descărcările prin programul local (native messaging)
const HOST = "yt_saver";
const jobs = {};
const ready = browser.storage.session.get("jobs").then((r) => Object.assign(jobs, r.jobs || {}));

let saveTimer = null;
function save(now = false) {
  if (now) {
    clearTimeout(saveTimer);
    saveTimer = null;
    return browser.storage.session.set({ jobs });
  }
  if (!saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      browser.storage.session.set({ jobs });
    }, 300);
  }
}

function notify(title, message) {
  browser.notifications.create({ type: "basic", iconUrl: "icon.svg", title, message });
}

async function startJob(job) {
  await ready;
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  jobs[id] = { ...job, id, state: "pornire", percent: 0, created: Date.now() };
  await save(true);

  let port;
  try {
    port = browser.runtime.connectNative(HOST);
  } catch (e) {
    jobs[id].state = "eroare";
    jobs[id].error = "Nu pot porni programul local: " + e.message;
    await save(true);
    return { id };
  }

  port.onMessage.addListener((m) => {
    const j = jobs[id];
    if (!j) return;
    switch (m.type) {
      case "progress":
        j.state = "descărcare";
        j.percent = m.percent;
        j.speed = m.speed;
        j.eta = m.eta;
        if (m.item) j.item = m.item;
        if (m.total) j.total = m.total;
        save();
        break;
      case "status":
        j.state = m.state;
        save();
        break;
      case "done":
        j.state = "gata";
        j.percent = 100;
        j.file = m.file;
        j.count = m.count;
        j.skipped = m.skipped || 0;
        save(true);
        notify(
          "Descărcare terminată",
          j.playlistId
            ? `${j.title}: ${m.count} clipuri salvate` + (j.skipped ? `, ${j.skipped} indisponibile` : "")
            : j.title || m.file || ""
        );
        break;
      case "error":
        j.state = "eroare";
        j.error = m.message;
        save(true);
        notify("Descărcarea a eșuat", m.message);
        break;
    }
  });

  port.onDisconnect.addListener((p) => {
    const j = jobs[id];
    if (j && j.state !== "gata" && j.state !== "eroare") {
      j.state = "eroare";
      j.error =
        (p.error && p.error.message) ||
        "Programul local s-a oprit neașteptat. E instalat (vezi README)?";
      save(true);
    }
  });

  port.postMessage({ action: "download", ...job });
  return { id };
}

browser.runtime.onMessage.addListener(async (msg) => {
  await ready;
  switch (msg.type) {
    case "download":
      return startJob(msg.job);
    case "ping":
    case "open_folder":
      try {
        return await browser.runtime.sendNativeMessage(HOST, { action: msg.type });
      } catch (e) {
        return { type: "error", message: e.message };
      }
    case "clear":
      for (const [id, j] of Object.entries(jobs)) {
        if (j.state === "gata" || j.state === "eroare") delete jobs[id];
      }
      await save(true);
      return true;
  }
});
