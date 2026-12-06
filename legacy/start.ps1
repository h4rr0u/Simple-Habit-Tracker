# Habit Tracker — launch the whole stack (web + optional Telegram bot).
Set-Location -Path (Join-Path $PSScriptRoot '..')
node legacy\scripts\start.mjs
Read-Host "Press Enter to close this window"
