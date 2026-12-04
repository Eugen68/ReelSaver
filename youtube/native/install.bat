@echo off
rem Instaleaza programul local YT Saver pentru Firefox (Windows)
setlocal
set "DIR=%~dp0"
set "MANIFEST=%DIR%yt_saver.json"
set "BAT=%DIR%yt_saver_host.bat"
set "BATJSON=%BAT:\=\\%"
> "%MANIFEST%" echo {
>>"%MANIFEST%" echo   "name": "yt_saver",
>>"%MANIFEST%" echo   "description": "YT Saver native host",
>>"%MANIFEST%" echo   "path": "%BATJSON%",
>>"%MANIFEST%" echo   "type": "stdio",
>>"%MANIFEST%" echo   "allowed_extensions": ["ytsaver@yo9va.ro"]
>>"%MANIFEST%" echo }
reg add "HKCU\Software\Mozilla\NativeMessagingHosts\yt_saver" /ve /t REG_SZ /d "%MANIFEST%" /f >nul
echo Manifest instalat: %MANIFEST%
where yt-dlp >nul 2>nul || echo ATENTIE: yt-dlp lipseste. Ruleaza: winget install yt-dlp.yt-dlp
where ffmpeg >nul 2>nul || echo ATENTIE: ffmpeg lipseste. Ruleaza: winget install Gyan.FFmpeg
pause
