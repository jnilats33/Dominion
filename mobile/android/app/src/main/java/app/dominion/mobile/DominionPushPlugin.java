package app.dominion.mobile;

import android.Manifest;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import com.google.firebase.messaging.FirebaseMessaging;

@CapacitorPlugin(name="DominionPush", permissions={
    @Permission(alias="notifications", strings={Manifest.permission.POST_NOTIFICATIONS})
})
public class DominionPushPlugin extends Plugin {
    private final java.util.concurrent.atomic.AtomicLong generation = new java.util.concurrent.atomic.AtomicLong();
    @PluginMethod public void enable(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "permissionResult");
        } else permissionResult(call);
    }
    @PermissionCallback private void permissionResult(PluginCall call) {
        if (!NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) {
            call.reject("Notifications disabled"); return;
        }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful() || task.getResult() == null) { call.reject("FCM token unavailable"); return; }
            JSObject result = new JSObject();
            result.put("token", task.getResult());
            call.resolve(result);
        });
    }
    @PluginMethod public synchronized void setDiscretion(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) { call.reject("Missing discretion mode"); return; }
        synchronized (DominionMessagingService.PUSH_LOCK) {
        boolean saved = getContext().getSharedPreferences(DominionMessagingService.PREFS, 0)
            .edit().putBoolean("discretion", enabled).commit();
        if (enabled) getContext().getSystemService(android.app.NotificationManager.class).cancelAll();
        if (!saved) { call.reject("Discretion mode not saved"); return; }
        call.resolve();
        }
    }
    @PluginMethod public synchronized void deactivate(PluginCall call) {
        synchronized (DominionMessagingService.PUSH_LOCK) {
        generation.incrementAndGet();
        boolean saved = getContext().getSharedPreferences(DominionMessagingService.PREFS, 0).edit().putBoolean("registered", false).putBoolean("discretion", true).commit();
        getContext().getSystemService(android.app.NotificationManager.class).cancelAll();
        if (!saved) { call.reject("Deactivation not saved"); return; }
        call.resolve();
        }
    }
    @PluginMethod public void confirmRegistration(PluginCall call) {
        final long epoch = generation.get();
        String token = call.getString("token");
        String role = call.getString("role");
        if (!("Master".equals(role) || "Daisy".equals(role))) { call.reject("Invalid role"); return; }
        if (token == null) { call.reject("Missing token"); return; }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
            if (!task.isSuccessful() || !token.equals(task.getResult())) { call.reject("Token changed"); return; }
            synchronized (DominionMessagingService.PUSH_LOCK) {
                if (epoch != generation.get()) { call.reject("Session changed"); return; }
                if (!getContext().getSharedPreferences(DominionMessagingService.PREFS, 0).edit().putString("role", role).putBoolean("registered", true).commit()) { call.reject("Registration not saved"); return; }
                call.resolve();
            }
        });
    }
}
