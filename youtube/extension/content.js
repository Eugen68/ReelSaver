// YT Saver – butonul „Salvează” de pe pagina clipului YouTube
(() => {
  const FORMATS = [
    ["best", "Video – cea mai bună calitate"],
    ["1080", "Video – max 1080p"],
    ["720", "Video – max 720p"],
    ["480", "Video – max 480p"],
    ["audio", "Doar audio (MP3)"],
  ];

  const videoId = () => {
    const u = new URL(location.href);
    return u.pathname === "/watch" ? u.searchParams.get("v") : null;
  };
  const title = () =>
    (document.querySelector("ytd-watch-metadata h1")?.textContent || document.title)
      .trim()
      .replace(/^\(\d+\)\s*/, "")
      .replace(/ - YouTube$/, "");

  let label;
  let menu;

  async function start(quality) {
    menu.hidden = true;
    const id = videoId();
    if (!id) return;
    await browser.storage.local.set({ quality });
    try {
      await browser.runtime.sendMessage({ type: "download", job: { videoId: id, title: title(), quality } });
      flash("✓ Pornit");
    } catch {
      flash("⚠ Eroare");
    }
  }

  function flash(text) {
    label.textContent = text;
    setTimeout(() => (label.textContent = "Salvează"), 2500);
  }

  function build() {
    const wrap = document.createElement("div");
    wrap.id = "ytsaver-btn";

    const main = document.createElement("button");
    main.className = "ytsaver-main";
    main.title = "Salvează cu formatul ales ultima dată (YT Saver)";
    const icon = document.createElement("span");
    icon.textContent = "⬇";
    label = document.createElement("span");
    label.textContent = "Salvează";
    main.append(icon, label);
    main.onclick = async () => {
      const { quality } = await browser.storage.local.get("quality");
      start(quality || "best");
    };

    const arrow = document.createElement("button");
    arrow.className = "ytsaver-arrow";
    arrow.title = "Alege formatul";
    arrow.textContent = "▾";
    arrow.onclick = (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
    };

    menu = document.createElement("div");
    menu.className = "ytsaver-menu";
    menu.hidden = true;
    for (const [value, text] of FORMATS) {
      const item = document.createElement("button");
      item.textContent = text;
      item.onclick = () => start(value);
      menu.append(item);
    }
    document.addEventListener("click", (e) => {
      if (!wrap.contains(e.target)) menu.hidden = true;
    });

    wrap.append(main, arrow, menu);
    return wrap;
  }

  function place() {
    const existing = document.getElementById("ytsaver-btn");
    if (!videoId()) {
      existing?.remove();
      return;
    }
    const anchor =
      document.querySelector("ytd-watch-metadata #actions-inner") ||
      document.querySelector("ytd-watch-metadata #top-level-buttons-computed");
    if (!anchor) return;
    if (existing && existing.parentElement === anchor) return;
    anchor.prepend(existing || build());
  }

  let timer = null;
  new MutationObserver(() => {
    if (!timer) timer = setTimeout(() => ((timer = null), place()), 400);
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("yt-navigate-finish", place);
  place();
})();
