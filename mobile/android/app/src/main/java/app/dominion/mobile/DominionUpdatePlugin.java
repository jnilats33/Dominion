package app.dominion.mobile;

import android.content.pm.PackageInfo;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DominionUpdate")
public class DominionUpdatePlugin extends Plugin {
    private final java.util.concurrent.atomic.AtomicBoolean busy = new java.util.concurrent.atomic.AtomicBoolean();
    private static final String CERT = "5bd0d9ca9ae3605069d468a3221c9816a6176cdce2c37ff575634fc26fcebb14";
    private static final String PKG = "app.dominion.mobile";
    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
        return out.toString();
    }
    private static long version(PackageInfo p) {
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }
    private static boolean trusted(PackageInfo p) throws Exception {
        android.content.pm.Signature[] signatures = Build.VERSION.SDK_INT >= 28
            ? p.signingInfo.getApkContentsSigners() : p.signatures;
        return signatures != null && signatures.length == 1 &&
            CERT.equals(hex(java.security.MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray())));
    }
    @PluginMethod
    public void installUpdate(PluginCall call) {
        String token = call.getString("token");
        String hash = call.getString("sha256");
        Integer code = call.getInt("versionCode");
        if (token == null || token.length() > 16384 || !token.matches("[A-Za-z0-9._-]+") ||
            hash == null || !hash.matches("[a-f0-9]{64}") || code == null || code <= 0) {
            call.reject("Invalid update parameters"); return;
        }
        if (!getContext().getPackageManager().canRequestPackageInstalls()) {
            try {
                getActivity().startActivity(new android.content.Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    android.net.Uri.parse("package:" + PKG)));
                JSObject result = new JSObject(); result.put("permissionRequired", true); call.resolve(result);
            } catch (Exception e) { call.reject("Installation permission unavailable"); }
            return;
        }
        if (!busy.compareAndSet(false, true)) { call.reject("Update already running"); return; }
        new Thread(() -> {
            java.io.File file = null;
            javax.net.ssl.HttpsURLConnection connection = null;
            String stage = "download";
            boolean handedOff = false;
            try {
                android.content.pm.PackageManager pm = getContext().getPackageManager();
                int flags = Build.VERSION.SDK_INT >= 28 ? android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES : android.content.pm.PackageManager.GET_SIGNATURES;
                PackageInfo installed = pm.getPackageInfo(PKG, flags);
                if (!trusted(installed) || code <= version(installed)) throw new SecurityException();
                java.io.File dir = new java.io.File(getContext().getCacheDir(), "dominion-updates");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException();
                file = java.io.File.createTempFile("update-", ".apk", dir);
                connection = (javax.net.ssl.HttpsURLConnection) new java.net.URL(
                    "https://firebasestorage.googleapis.com/v0/b/dominionapp-45bfa.firebasestorage.app/o/updates%2Fproduction%2FDominion-PROD-" + code + ".apk?alt=media").openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(15000); connection.setReadTimeout(30000);
                connection.setRequestProperty("Authorization", "Firebase " + token);
                connection.setRequestProperty("Cache-Control", "no-cache");
                if (connection.getResponseCode() != 200) throw new java.io.IOException();
                java.security.MessageDigest digest = java.security.MessageDigest.getInstance("SHA-256");
                long total = 0;
                long deadline = android.os.SystemClock.elapsedRealtime() + 180000;
                try (java.io.InputStream in = connection.getInputStream(); java.io.FileOutputStream out = new java.io.FileOutputStream(file)) {
                    byte[] buffer = new byte[32768]; int n;
                    while ((n = in.read(buffer)) != -1) {
                        total += n;
                        if (total > 100L * 1024 * 1024 || android.os.SystemClock.elapsedRealtime() > deadline) throw new java.io.IOException();
                        digest.update(buffer, 0, n); out.write(buffer, 0, n);
                    }
                }
                stage = "integrity";
                if (!hash.equals(hex(digest.digest()))) throw new SecurityException();
                stage = "package";
                PackageInfo candidate = pm.getPackageArchiveInfo(file.getAbsolutePath(), flags);
                if (candidate == null || !PKG.equals(candidate.packageName) || version(candidate) != code || !trusted(candidate)) throw new SecurityException();
                stage = "installer";
                android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(getContext(), PKG + ".updates", file);
                android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION | android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                handedOff = true;
                JSObject result = new JSObject(); result.put("installerOpened", true); call.resolve(result);
            } catch (Exception e) { call.reject("Update failed: " + stage); }
            finally {
                if (connection != null) connection.disconnect();
                if (!handedOff && file != null) file.delete();
                busy.set(false);
            }
        }).start();
    }
    @PluginMethod
    public void getVersion(PluginCall call) {
        try {
            String packageName = getContext().getPackageName();
            PackageInfo info = getContext().getPackageManager().getPackageInfo(packageName, 0);
            JSObject result = new JSObject();
            result.put("packageName", packageName);
            result.put("versionName", info.versionName);
            result.put("versionCode", Build.VERSION.SDK_INT >= 28
                ? info.getLongVersionCode() : (long) info.versionCode);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Unable to read installed app version");
        }
    }
}
