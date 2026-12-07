package app.dominion.mobile;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class DominionMessagingService extends FirebaseMessagingService {
    static final Object PUSH_LOCK = new Object();
    static final String PREFS = "dominion_native_push";
    static final String CHANNEL = "dominion_production_events";

    @Override public void onNewToken(String token) {
        // Require fresh authenticated registration before displaying messages.
        synchronized (PUSH_LOCK) {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("registered", false).putBoolean("discretion", true).commit();
            getSystemService(NotificationManager.class).cancelAll();
        }
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        synchronized (PUSH_LOCK) { displayMessage(message); }
    }

    private void displayMessage(RemoteMessage message) {
        if (!getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("registered", false)) return;
        String role = getSharedPreferences(PREFS, MODE_PRIVATE).getString("role", "");
        if (!("Master".equals(role) || "Daisy".equals(role)) || !role.equals(message.getData().get("recipient"))) return;
        if (MainActivity.foreground) return;
        boolean discretion = getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("discretion", true);
        String kind = message.getData().get("kind");
        boolean neutralKind = "task".equals(kind) || "task-review".equals(kind)
            || "calendar-created".equals(kind) || "calendar-updated".equals(kind)
            || "shopping".equals(kind) || "taskReminder".equals(kind) || "calendarReminder".equals(kind);
        if (discretion) {
            if (!(neutralKind && "true".equals(message.getData().get("neutral")))) return;
            try {
                long issuedAt = Long.parseLong(message.getData().get("issuedAt"));
                long now = System.currentTimeMillis();
                if (issuedAt <= 0 || issuedAt > now || now - issuedAt > 60000L) return;
            } catch (NumberFormatException ignored) { return; }
        }
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Dominion", NotificationManager.IMPORTANCE_HIGH));
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        NotificationCompat.Builder notification = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.dominion_notification_crown)
            .setContentTitle("Dominion")
            .setContentText("Neue Aktivität in Dominion")
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setContentIntent(open);
        try {
            manager.notify(java.util.UUID.randomUUID().hashCode(), notification.build());
        } catch (SecurityException ignored) {}
    }
}
