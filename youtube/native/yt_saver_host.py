#!/usr/bin/env python3
"""YT Saver – program local (native messaging host) pentru extensia Firefox.

Primește comenzi JSON de la extensie pe stdin și rulează yt-dlp.
Fișierele se salvează în ~/Downloads/YouTube (sau în $YT_SAVER_DIR).
"""
import importlib.util
import json
import os
import re
import shutil
import struct
import subprocess
import sys

DOWNLOAD_DIR = os.environ.get("YT_SAVER_DIR") or os.path.join(
    os.path.expanduser("~"), "Downloads", "YouTube"
)
VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
PLAYLIST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{2,64}$")
FORMATS = {
    "best": "bv*+ba/b",
    "1080": "bv*[height<=1080]+ba/b[height<=1080]/b",
    "720": "bv*[height<=720]+ba/b[height<=720]/b",
    "480": "bv*[height<=480]+ba/b[height<=480]/b",
    "audio": "ba/b",
}
IS_WIN = sys.platform == "win32"

# Firefox pornit din Finder/meniu are un PATH minimal: adăugăm locurile uzuale.
_extra = [
    os.path.expanduser("~/.local/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    os.path.dirname(os.path.abspath(__file__)),  # yt-dlp/ffmpeg puse lângă script
]
if IS_WIN:
    # Firefox pornit înainte de instalarea cu winget are un PATH vechi:
    # citim PATH-ul actual din registry + folderul de link-uri winget.
    import winreg

    for _root, _key in (
        (winreg.HKEY_CURRENT_USER, r"Environment"),
        (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
    ):
        try:
            with winreg.OpenKey(_root, _key) as k:
                _extra += os.path.expandvars(winreg.QueryValueEx(k, "Path")[0]).split(os.pathsep)
        except OSError:
            pass
    _local = os.environ.get("LOCALAPPDATA", "")
    if _local:
        _extra.append(os.path.join(_local, "Microsoft", "WinGet", "Links"))
    _extra.append(os.path.expanduser(r"~\.deno\bin"))
os.environ["PATH"] = os.pathsep.join([os.environ.get("PATH", "")] + [p for p in _extra if p])


# ---------- protocol native messaging ----------
def read_message():
    raw = sys.stdin.buffer.read(4)
    if len(raw) < 4:
        return None
    (length,) = struct.unpack("@I", raw)
    return json.loads(sys.stdin.buffer.read(length).decode("utf-8"))


def send(obj):
    data = json.dumps(obj).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("@I", len(data)))
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


# ---------- utilitare ----------
def ytdlp_cmd():
    exe = shutil.which("yt-dlp")
    if exe:
        return [exe]
    if importlib.util.find_spec("yt_dlp"):
        return [sys.executable, "-m", "yt_dlp"]
    return None


def js_runtime_args():
    """yt-dlp are nevoie de un runtime JS pentru YouTube; implicit caută doar deno."""
    if shutil.which("deno"):
        return []
    for rt in ("node", "bun"):
        if shutil.which(rt):
            return ["--js-runtimes", rt]
    return []


def has_js_runtime():
    return any(shutil.which(x) for x in ("deno", "node", "bun"))


def fmt_time(sec):
    sec = int(sec)
    h, rem = divmod(sec, 3600)
    m, s = divmod(rem, 60)
    return f"{h}h{m:02d}m{s:02d}s" if h else f"{m}m{s:02d}s"


def as_seconds(v):
    if v is None:
        return None
    v = float(v)
    if v < 0 or v > 24 * 3600:
        raise ValueError("timp în afara limitelor")
    return v


# ---------- acțiuni ----------
def ping():
    send({
        "type": "pong",
        "ytdlp": ytdlp_cmd() is not None,
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "js": has_js_runtime(),
        "dir": DOWNLOAD_DIR,
    })


def open_folder():
    os.makedirs(DOWNLOAD_DIR, exist_ok=True)
    if IS_WIN:
        os.startfile(DOWNLOAD_DIR)  # noqa: S606
    else:
        opener = "open" if sys.platform == "darwin" else "xdg-open"
        subprocess.Popen([opener, DOWNLOAD_DIR], stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=True)
    send({"type": "ok"})


def download(msg):
    playlist_id = msg.get("playlistId")
    video_id = str(msg.get("videoId") or "")
    if playlist_id is not None:
        playlist_id = str(playlist_id)
        if not PLAYLIST_ID_RE.match(playlist_id):
            return send({"type": "error", "message": "ID playlist invalid"})
    elif not VIDEO_ID_RE.match(video_id):
        return send({"type": "error", "message": "ID video invalid"})
    quality = msg.get("quality", "best")
    if quality not in FORMATS:
        return send({"type": "error", "message": "Format necunoscut"})
    try:
        start, end = as_seconds(msg.get("start")), as_seconds(msg.get("end"))
    except (TypeError, ValueError):
        return send({"type": "error", "message": "Interval de timp invalid"})
    if end is not None and (start or 0) >= end:
        return send({"type": "error", "message": "Sfârșitul trebuie să fie după început"})
    if playlist_id is not None:
        start = end = None  # porțiunile au sens doar pentru un singur clip

    base = ytdlp_cmd()
    if not base:
        return send({"type": "error", "message": "yt-dlp nu este instalat (pip install -U yt-dlp)"})
    os.makedirs(DOWNLOAD_DIR, exist_ok=True)

    if playlist_id is not None:
        template = "%(playlist_title).100B/%(playlist_index)03d - %(title).120B [%(id)s].%(ext)s"
        url = f"https://www.youtube.com/playlist?list={playlist_id}"
        mode = ["--yes-playlist", "--ignore-errors"]
    else:
        suffix = f" (clip {fmt_time(start or 0)}-{fmt_time(end)})" if end is not None else ""
        template = f"%(title).150B [%(id)s]{suffix}.%(ext)s"
        url = f"https://www.youtube.com/watch?v={video_id}"
        mode = ["--no-playlist"]

    cmd = base + js_runtime_args() + mode + [
        "--newline", "--progress", "--no-simulate", "--no-colors",
        "-P", DOWNLOAD_DIR,
        "-o", template,
        "-f", FORMATS[quality],
        "--progress-template",
        "download:@@P %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s"
        "|%(info.playlist_index)s|%(info.n_entries)s",
        "--print", "after_move:@@F %(filepath)s",
    ]
    if quality == "audio":
        cmd += ["-x", "--audio-format", "mp3", "--audio-quality", "0"]
    else:
        cmd += ["--merge-output-format", "mp4"]
    if end is not None:
        cmd += ["--download-sections", f"*{start or 0}-{end}", "--force-keyframes-at-cuts"]
    cmd.append(url)

    send({"type": "status", "state": "pornire"})
    kwargs = {}
    if IS_WIN:
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    proc = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                            errors="replace", bufsize=1, env=env, **kwargs)

    files, errors, tail = [], [], []
    for line in proc.stdout:
        line = line.strip()
        if not line:
            continue
        if line.startswith("@@P "):
            parts = [x.strip() for x in line[4:].split("|")]
            parts += [""] * (5 - len(parts))
            pct, speed, eta, index, total = parts[:5]
            try:
                percent = float(pct.rstrip("%"))
            except ValueError:
                continue
            send({"type": "progress", "percent": percent,
                  "speed": "" if "N/A" in speed else speed,
                  "eta": "" if "N/A" in eta else eta,
                  "item": int(index) if index.isdigit() else None,
                  "total": int(total) if total.isdigit() else None})
        elif line.startswith("@@F "):
            files.append(line[4:])
        else:
            tail = (tail + [line])[-5:]
            if line.startswith("ERROR:"):
                errors.append(line[6:].strip())
            elif line.startswith(("[Merger]", "[ExtractAudio]", "[VideoRemuxer]", "[FixupM3u8]")):
                send({"type": "status", "state": "procesare"})
    code = proc.wait()

    if code == 0 or (playlist_id is not None and files):
        done = {"type": "done", "file": files[-1] if files else None, "count": len(files)}
        if errors:
            done["skipped"] = len(errors)
        send(done)
    else:
        last = errors[-1] if errors else (tail[-1] if tail else f"yt-dlp a ieșit cu codul {code}")
        send({"type": "error", "message": last})


def main():
    msg = read_message()
    if msg is None:
        return
    action = msg.get("action")
    try:
        if action == "ping":
            ping()
        elif action == "open_folder":
            open_folder()
        elif action == "download":
            download(msg)
        else:
            send({"type": "error", "message": f"Acțiune necunoscută: {action}"})
    except Exception as e:  # trimitem eroarea înapoi în loc să murim în tăcere
        send({"type": "error", "message": f"{type(e).__name__}: {e}"})


if __name__ == "__main__":
    main()
