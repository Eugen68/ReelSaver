# YT Saver – add-on Firefox pentru salvat clipuri YouTube

**Pe pagina clipului** apare un buton **⬇ Salvează** lângă Like/Share: un click descarcă cu formatul
ales ultima dată, iar săgeata **▾** de lângă el îți lasă să alegi alt format.

Butonul din bara Firefox deschide un panou în care alegi:
- **formatul**: video la calitate maximă / 1080p / 720p / 480p sau **doar audio (MP3)**
- **doar o porțiune** (clip): „De la” / „Până la”, cu butonul **⏱ acum** care preia momentul curent din player
- **tot playlistul**, când clipul e deschis dintr-un playlist sau ești pe pagina playlistului:
  clipurile se salvează numerotate, într-un folder cu numele playlistului; cele indisponibile sunt sărite
- lista de descărcări cu progres, plus o notificare la final

Fișierele ajung în `~/Downloads/YouTube` (pe Windows: `C:\Users\<tu>\Downloads\YouTube`).

## Cum funcționează
O extensie de browser nu poate descărca singură clipuri YouTube în mod fiabil (YouTube își schimbă des protecțiile).
De aceea extensia trimite comanda, prin *native messaging*, unui mic program Python de pe calculatorul tău
(`native/yt_saver_host.py`), care rulează **yt-dlp**. Când YouTube schimbă ceva, actualizezi doar yt-dlp.

```
extension/   ← add-on-ul Firefox
native/      ← programul local + scripturile de instalare
```

## Instalare

### 1. Dependențe
| | Windows | macOS | Linux |
|---|---|---|---|
| Python 3 | `winget install Python.Python.3.12` | preinstalat / `brew install python` | preinstalat |
| yt-dlp | `winget install yt-dlp.yt-dlp` | `brew install yt-dlp` | `python3 -m pip install -U yt-dlp` |
| ffmpeg | `winget install Gyan.FFmpeg` | `brew install ffmpeg` | `sudo apt install ffmpeg` |
| deno (runtime JS cerut de yt-dlp pentru YouTube) | `winget install DenoLand.Deno` | `brew install deno` | `curl -fsSL https://deno.land/install.sh \| sh` |

(Dacă ai deja Node.js, merge și el în locul lui deno.)

### 2. Programul local
Din release descarcă `YTSaver-program-local.zip`, dezarhivează-l într-un loc permanent, apoi:
- **Windows:** dublu-click pe `native\install.bat`
- **Linux / macOS:** `./native/install.sh`

Nu muta folderul după instalare (manifestul reține calea). Dacă îl muți, rulează din nou scriptul.

### 3. Extensia
**Rapid, pentru test:** `about:debugging` → *Acest Firefox* → *Încarcă un supliment temporar* → alege `extension/manifest.json`.
Rămâne instalată până închizi Firefox.

**Permanent:** din release-ul „latest” al repo-ului ReelSaver descarcă `YTSaver-firefox-semnat.xpi`
(semnat automat de GitHub Actions cu cheile Mozilla din Secrets) și trage-l peste o fereastră Firefox,
sau *Gestionare suplimente → ⚙ → Instalează din fișier*.

## Probleme frecvente
- **„Programul local nu răspunde”** – n-ai rulat scriptul de instalare, sau Python nu e în PATH.
  Pe Ubuntu, Firefox instalat ca **Snap** blochează uneori native messaging; versiunea .deb de la Mozilla merge sigur.
- **Eroare 403 / „Sign in to confirm you're not a bot”** – actualizează yt-dlp (`yt-dlp -U` sau `pip install -U yt-dlp`).
- **Clipurile parțiale nu merg** – lipsește ffmpeg.
- Folder diferit de salvare: setează variabila de mediu `YT_SAVER_DIR`.

## Dezinstalare
`native/uninstall.bat` sau `native/uninstall.sh`, apoi elimini extensia din Firefox.

---
Folosește-l pentru conținut pe care ai dreptul să-l salvezi (clipurile tale, Creative Commons, uz personal permis de legislația locală).
Termenii YouTube interzic în general descărcarea fără buton oficial de download.
