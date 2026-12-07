$ErrorActionPreference = "Stop"
$mobile = $PSScriptRoot
$repo = Split-Path $mobile -Parent
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Push-Location $mobile
try {
    if (!(Test-Path (Join-Path $mobile "android\app\google-services.json"))) { throw "Missing production google-services.json." }
    New-Item -ItemType Directory -Force www | Out-Null
    foreach ($file in @("index.html","rule-tree.js","firebase-messaging-sw.js")) {
        Copy-Item (Join-Path $repo $file) ".\www\$file" -Force
    }
    Copy-Item (Join-Path $mobile "native-version.js") ".\www\native-version.js" -Force
    Copy-Item (Join-Path $mobile "native-push.js") ".\www\native-push.js" -Force
    foreach ($file in @("file-policy.js","private-files.js","profile-images.js","profile-image-store.js","discretion.js","discretion-pin.js","discretion-controller.js")) {
        Copy-Item (Join-Path $mobile $file) ".\www\$file" -Force
    }
    $index = Join-Path $mobile "www\index.html"
    $html = [System.IO.File]::ReadAllText($index)
    $gradle = [System.IO.File]::ReadAllText((Join-Path $mobile "android\app\build.gradle"))
    $versions = [regex]::Matches($gradle, '(?m)^\s*versionName\s+"([0-9]+\.[0-9]+(?:\.[0-9]+)?)"\s*$')
    if ($versions.Count -ne 1) { throw "Expected exactly one Android versionName." }
    $version = $versions[0].Groups[1].Value
    $pattern = "const APP_VERSION = '[0-9.]+';"
    if ([regex]::Matches($html, $pattern).Count -ne 1) { throw "Expected exactly one APP_VERSION constant." }
    $html = [regex]::Replace($html, $pattern, "const APP_VERSION = '$version';")
    $html = [regex]::Replace($html, '<title>Dominion [^<]*</title>', "<title>Dominion - v$version</title>")
    Write-Host "Android UI version: $version"
    if ([regex]::Matches($html, '</body>').Count -ne 1) { throw "Expected exactly one closing body tag." }
    foreach ($hook in @('function activateRoleSession() {')) {
        if ([regex]::Matches($html, [regex]::Escape($hook)).Count -ne 1) { throw "Missing native push session hook: $hook" }
        $html = $html.Replace($hook, $hook + ' window.DominionNativePush?.invalidate();')
    }
    foreach ($hook in @('function registerTestPushToken() {', 'async function requestPushPermissions() {')) {
        if ([regex]::Matches($html, [regex]::Escape($hook)).Count -ne 1) { throw "Missing or ambiguous native push hook: $hook" }
    }
    $html = $html.Replace('function registerTestPushToken() {', 'function registerTestPushToken() { if (window.DominionNativePush) return window.DominionNativePush.register(false);')
    $html = $html.Replace('async function requestPushPermissions() {', 'async function requestPushPermissions() { if (window.DominionNativePush) return window.DominionNativePush.register(true);')
    $nativeHooks = @(
        @('async function prepareRoleCallable(app) {', 'async function prepareRoleCallable(app) { if (window.DominionNativePush) return window.DominionNativePush.prepareCallable(app);'),
        @(('await app.auth().signOut();' + [char]10 + '        verifiedSessions.delete(app);'), ('if (window.DominionNativePush) await window.DominionNativePush.invalidate();' + [char]10 + '        await app.auth().signOut();' + [char]10 + '        verifiedSessions.delete(app);'))
    )
    $html = $html.Replace("`r`n", "`n")
    foreach ($pair in $nativeHooks) {
        if ([regex]::Matches($html, [regex]::Escape($pair[0])).Count -ne 1) { throw "Missing or ambiguous native hook: $($pair[0])" }
        $html = $html.Replace($pair[0], $pair[1])
    }
    $html = $html.Replace('</body>', '<script src="file-policy.js"></script><script src="private-files.js"></script><script src="profile-images.js"></script><script src="profile-image-store.js"></script><script src="discretion.js"></script><script src="discretion-pin.js"></script><script src="discretion-controller.js"></script><script src="native-version.js"></script><script src="native-push.js"></script></body>')
    [System.IO.File]::WriteAllText($index, $html, [System.Text.UTF8Encoding]::new($false))
    & npx.cmd cap sync android
    if ($LASTEXITCODE -ne 0) { throw "Capacitor sync failed." }
    Set-Location "$mobile\android"
    & .\gradlew.bat assembleDebug
    if ($LASTEXITCODE -ne 0) { throw "Android build failed." }
    Get-Item .\app\build\outputs\apk\debug\app-debug.apk | Select-Object Name, Length, LastWriteTime
} finally {
    Pop-Location
}
