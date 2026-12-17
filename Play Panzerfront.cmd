@echo off
rem Opens Panzerfront in an Edge app window on the dedicated (NVIDIA) GPU.
rem A separate profile folder is needed for the GPU flag to take effect.
set "HERE=%~dp0"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" ( start "" "%HERE%Panzerfront.html" & exit /b )
start "" "%EDGE%" --user-data-dir="%LOCALAPPDATA%\PanzerfrontProfile" --force_high_performance_gpu --ignore-gpu-blocklist --autoplay-policy=no-user-gesture-required --start-maximized --app="file:///%HERE:\=/%Panzerfront.html"
