#!/usr/bin/env bash
# Instalează programul local YT Saver pentru Firefox (Linux / macOS)
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
HOST="$DIR/yt_saver_host.py"
chmod +x "$HOST"

case "$(uname -s)" in
  Darwin) TARGET="$HOME/Library/Application Support/Mozilla/NativeMessagingHosts" ;;
  *)      TARGET="$HOME/.mozilla/native-messaging-hosts" ;;
esac
mkdir -p "$TARGET"
cat > "$TARGET/yt_saver.json" <<JSON
{
  "name": "yt_saver",
  "description": "YT Saver native host",
  "path": "$HOST",
  "type": "stdio",
  "allowed_extensions": ["ytsaver@yo9va.ro"]
}
JSON
echo "✔ Manifest instalat în: $TARGET/yt_saver.json"

command -v yt-dlp >/dev/null || python3 -c "import yt_dlp" 2>/dev/null \
  || echo "⚠ yt-dlp lipsește:  python3 -m pip install -U yt-dlp   (sau: brew install yt-dlp)"
command -v ffmpeg >/dev/null || echo "⚠ ffmpeg lipsește: instalează-l (apt install ffmpeg / brew install ffmpeg)"
