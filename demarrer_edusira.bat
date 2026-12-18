@echo off
chcp 65001 >nul
cd /d "%~dp0"
title EDUSIRA - Serveur local
echo.
echo =============================
echo       EDUSIRA - Demarrage
echo =============================
echo.
py -c "import flask, vosk, pyttsx3" >nul 2>&1
if errorlevel 1 (
    echo Installation des dependances manquantes...
    py -m pip install -r requirements.txt
    if errorlevel 1 (
        echo.
        echo Echec de l'installation. Verifie ta connexion Internet et Python.
        pause
        exit /b 1
    )
)
py serveur.py
pause
