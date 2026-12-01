@echo off
rem Planviewer ohne Installation aus dem Quellcode starten (zum Testen von Änderungen)
cd /d "%~dp0"
if not exist node_modules call npm install
call npm start
