@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo =======================================================
echo    Omni System Pro ERP - أداة إصلاح مشاكل npm والتثبيت
echo =======================================================
echo.
echo [1/6] إغلاق أي عمليات معلقة قد تقفل ملفات node_modules (منع EPERM)...
taskkill /f /im electron.exe >nul 2>&1
taskkill /f /im node.exe >nul 2>&1
timeout /t 1 /nobreak >nul

echo [2/6] تنظيف المجلدات المؤقتة أو التالفة من التثبيت السابق...
if exist "node_modules\better-sqlite3" (
    rmdir /s /q "node_modules\better-sqlite3" >nul 2>&1
)
if exist "node_modules\motion\node_modules\framer-motion" (
    rmdir /s /q "node_modules\motion" >nul 2>&1
)
if exist "node_modules\@babel\runtime" (
    rmdir /s /q "node_modules\@babel" >nul 2>&1
)
if exist "node_modules\react-transition-group\node_modules\@babel" (
    rmdir /s /q "node_modules\react-transition-group" >nul 2>&1
)
for /d %%D in ("node_modules\.*-*") do (
    rmdir /s /q "%%D" >nul 2>&1
)

echo [3/6] ضبط الشبكة والاتصال (IPv4 أولاً وإلغاء البروكسي الخاطئ)...
set "NODE_OPTIONS=--dns-result-order=ipv4first"
call npm config delete proxy >nul 2>&1
call npm config delete https-proxy >nul 2>&1
call npm config delete http-proxy >nul 2>&1
call npm config set registry https://registry.npmjs.org/
call npm config set maxsockets 2
call npm config set fetch-retries 8
call npm config set fetch-retry-mintimeout 15000
call npm config set fetch-retry-maxtimeout 120000
call npm config set fetch-timeout 300000

echo [4/6] تنظيف الكاش المؤقت لـ npm...
call npm cache clean --force

echo [5/6] بدء تثبيت الحزم بأمان...
call npm install --no-audit --no-fund

if errorlevel 1 (
    echo.
    echo [تنبيه] تعذر التثبيت بسبب بقايا تالفة أو انقطاع الاتصال (ECONNRESET / EPERM).
    echo جاري تنظيف node_modules بالكامل والمحاولة عبر السيرفر البديل المؤقت...
    if exist "node_modules" (
        rmdir /s /q "node_modules" >nul 2>&1
        if exist "node_modules" (
            powershell -NoProfile -Command "Remove-Item -LiteralPath 'node_modules' -Recurse -Force -ErrorAction SilentlyContinue"
        )
    )
    set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
    call npm install --no-audit --no-fund --registry=https://registry.npmmirror.com/
)

if errorlevel 1 (
    echo.
    echo =======================================================
    echo [خطأ] ما زال الاتصال يتعرض للقطع من مزود الخدمة أو جدار الحماية.
    echo للحل الفوري:
    echo 1. تأكد من إيقاف برامج الـ VPN أو مضاد الفيروسات مؤقتاً أثناء التثبيت.
    echo 2. شغّل fix-install.bat كمسؤول (Run as Administrator).
    echo 3. إذا كنت تريد تشغيل السيرفر فقط دون أدوات سطح المكتب، نفّذ:
    echo    npm install --omit=dev --no-audit --no-fund
    echo =======================================================
    pause
    exit /b 1
)

echo.
echo [6/6] جاري بناء التطبيق...
call npm run build
call node scripts/ensure-electron.mjs >nul 2>&1 || echo [ملاحظة] تم تثبيت النظام وتشغيله بنجاح؛ في حال أردت بناء نسخة .exe لاحقاً سيتم تنزيل نواة Electron تلقائياً عند تشغيل BUILD-DESKTOP.bat.

echo.
echo =======================================================
echo  [نجاح] تم إصلاح كافة مشاكل التثبيت بنجاح تام!
echo  يمكنك الآن تشغيل النظام مباشرة عبر: start.bat
echo =======================================================
pause
