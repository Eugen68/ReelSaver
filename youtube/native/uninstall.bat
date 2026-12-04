@echo off
reg delete "HKCU\Software\Mozilla\NativeMessagingHosts\yt_saver" /f
del "%~dp0yt_saver.json" 2>nul
echo Dezinstalat.
pause
