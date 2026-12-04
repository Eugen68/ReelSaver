"use strict";
const $ = (id) => document.getElementById(id);
const port = browser.runtime.connect();
let tabId = null;
let tabUrl = null;
let busy = false;

function show(text, cls) {
  $("status").textContent = text;
  $("status").className = cls || "";
}

port.onMessage.addListener((m) => {
  if (m.diag) $("diag").textContent = m.diag;
  if ("plan" in m && !busy) {
    if (m.plan) {
      show("Video găsit: " + m.plan + (m.hasAudio ? "" : ". Lasă clipul să mai ruleze, cu sunetul pornit."));
      $("save").disabled = false;
      $("save").textContent = "Salvează (" + m.plan + ")";
    } else {
      show("Niciun video încă. Pornește reel-ul în tab-ul ăsta.");
      $("save").disabled = true;
    }
  }
  if (m.progress != null) {
    $("bar").hidden = false;
    $("fill").style.width = Math.round(m.progress * 100) + "%";
    show(m.text);
  }
  if (m.done) { busy = false; $("fill").style.width = "100%"; show(m.text, "ok"); }
  if (m.error) { busy = false; $("bar").hidden = true; $("save").disabled = false; show("Eroare: " + m.error, "err"); }
});

$("save").addEventListener("click", () => {
  busy = true;
  $("save").disabled = true;
  port.postMessage({ type: "save", tabId, url: tabUrl });
});

browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  tabId = tab.id;
  const poll = async () => {
    if (busy) return;
    try { tabUrl = (await browser.tabs.get(tabId)).url; } catch (e) { /* tab închis */ }
    port.postMessage({ type: "status", tabId, url: tabUrl });
  };
  poll();
  setInterval(poll, 1500);
});
