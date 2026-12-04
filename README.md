# ReelSaver

Salvează în galerie reel-urile de pe Facebook (Movies/ReelSaver).

## Compilare
1. Android Studio → Open → folderul `ReelSaver`.
2. Lasă-l să facă Gradle sync (descarcă Gradle 8.11.1 și AGP 8.7.3).
3. Run pe telefon, sau Build → Build APK(s).

Dacă Android Studio cere wrapper: Terminal → `gradle wrapper` (sau acceptă propunerea IDE-ului).

## Utilizare
1. Prima dată: deschide aplicația, apasă „Facebook (login)” și loghează-te în WebView
   (cookie-urile rămân salvate, deci o faci o singură dată).
2. În Facebook: pe reel → Share → Mai multe / Copiază link → alege **ReelSaver**
   (sau lipește link-ul în câmpul de sus).
3. Așteaptă „Video găsit: HD/SD”, apoi **Salvează în galerie**.

## Cum funcționează
- Facebook trimite de obicei video și audio separat (DASH). Aplicația prinde ambele fluxuri din
  traficul WebView-ului, le descarcă și le unește local cu MediaMuxer (fără re-encodare).
- `VideoExtractor` caută și URL-uri progresive (video+audio) în pagină:
  `browser_native_hd_url`, `playable_url_quality_hd`, `browser_native_sd_url`, `playable_url`…,
  plus `src`-ul elementelor `<video>`. Pagina e re-scanată la 2 s, 60 s în total.
- `VideoSaver` descarcă cu cookie-urile WebView-ului și scrie prin MediaStore (minSdk 29,
  fără permisiuni de stocare).
- Dacă o descărcare eșuează, URL-ul e scos din listă și următoarea apăsare încearcă alt URL.

Facebook își schimbă des structura paginilor; dacă nu mai găsește videoclipul,
cheile de căutat sunt în `VideoExtractor.KEYS`.

---

# ReelSaver pentru Firefox (Windows / Linux / macOS)

Extensia din folderul `firefox/` face același lucru în Firefox pe PC: prinde fluxurile video
și audio ale reel-ului, le descarcă și le unește direct în browser (fără ffmpeg) într-un MP4
salvat în `Descărcări/ReelSaver`.

## Instalare
Fișierul `ReelSaver-firefox.xpi` e în release-ul „latest” de pe GitHub.

- **Rapid, pentru test:** `about:debugging` → *Acest Firefox* → *Încarcă un supliment temporar* →
  alege `manifest.json` din folderul `firefox` (sau fișierul `.xpi`). Rămâne până închizi Firefox.
- **Permanent:** Firefox standard instalează doar extensii semnate de Mozilla. Fă-ți cont pe
  https://addons.mozilla.org/developers/ → *Submit a New Add-on* → *On your own* (nelistat) și
  încarcă `.xpi`-ul; semnarea automată durează câteva minute, apoi instalezi fișierul semnat.
- Alternativ, în Firefox Developer Edition / Nightly / ESR poți pune
  `xpinstall.signatures.required = false` în `about:config` și instala `.xpi`-ul direct.

## Utilizare
1. Deschide reel-ul pe facebook.com și lasă-l să ruleze câteva secunde, cu sunetul pornit.
2. Iconița ReelSaver din bara Firefox primește o bifă verde când are video + sunet.
3. Click pe iconiță → **Salvează**.

## Cum funcționează
- `background.js` ascultă cererile `*.fbcdn.net/*.mp4` per tab și citește parametrul `efg`
  (rezoluție, audio/video, id-ul clipului).
- `mux.js` unește cele două MP4 fragmentate: construiește un `moov` cu ambele piste, renumerotează
  pista audio și intercalează fragmentele `moof/mdat` după timp.

---

# YT Saver – clipuri YouTube în Firefox

Folderul `youtube/` conține o extensie Firefox care salvează clipuri YouTube (întregi, doar o porțiune
sau doar audio MP3) prin **yt-dlp**, rulat de un mic program local. Din release-ul „latest” iei
`YTSaver-firefox-semnat.xpi` (extensia) și `YTSaver-program-local.zip` (programul local).
Instrucțiunile complete sunt în [`youtube/README.md`](youtube/README.md).
