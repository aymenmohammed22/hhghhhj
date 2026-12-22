@echo off
chcp 65001 >nul
title Omni System Pro ERP - بناء تطبيق سطح المكتب

echo.
echo =======================================================
echo    Omni System Pro ERP - بناء وتجهيز تطبيق سطح المكتب (.exe)
echo =======================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo [خطأ] Node.js غير مثبت على جهازك!
    echo يرجى تحميله وتثبيته من: https://nodejs.org
    pause
    exit /b 1
)

echo [1/4] جاري التحقق من الحزم والمكتبات وتثبيتها...
call npm install --no-audit
if errorlevel 1 (
    echo [تنبيه] حدث انقطاع في الاتصال أثناء تثبيت الحزم، جاري إعادة المحاولة مع زيادة المهلة...
    call npm config delete proxy >nul 2>&1
    call npm config delete https-proxy >nul 2>&1
    call npm config set fetch-retries 5
    call npm config set fetch-retry-mintimeout 20000
    call npm config set fetch-retry-maxtimeout 120000
    call npm config set fetch-timeout 300000
    call npm install --no-audit
    if errorlevel 1 (
        echo [خطأ] فشل تثبيت الحزم والمكتبات. يمكنك تشغيل fix-install.bat أولاً.
        pause
        exit /b 1
    )
)

echo.
echo [2/4] جاري بناء الواجهة والسيرفر الموحد (Vite + Express)...
call npm run build
if errorlevel 1 (
    echo [خطأ] فشل بناء الواجهة والسيرفر.
    pause
    exit /b 1
)

echo.
echo [3/4] جاري بناء مشغل سطح المكتب (Electron Main & Preload)...
call npm run build:electron
if errorlevel 1 (
    echo [خطأ] فشل بناء مشغل سطح المكتب.
    pause
    exit /b 1
)

echo.
echo [4/4] جاري التحقق من نواة Electron وتجميع التطبيق المكتبي (.exe)...
call node scripts/ensure-electron.mjs
if errorlevel 1 (
    echo [خطأ] تعذر تنزيل نواة Electron بسبب انقطاع الاتصال بـ GitHub.
    pause
    exit /b 1
)
call npm run electron:package
if errorlevel 1 (
    echo [تنبيه] فشل التجميع الكامل، جاري محاولة إنشاء النسخة المحمولة...
    call npm run electron:portable
    if errorlevel 1 (
        echo [خطأ] فشل بناء النسخة المحمولة.
        pause
        exit /b 1
    )
)

echo.
echo =======================================================
echo    تم بناء تطبيق سطح المكتب بنجاح تام!
echo    تجد التطبيق التنفيذي (.exe) جاهزاً داخل مجلد:
echo    dist-desktop\
echo =======================================================
echo.
pause
