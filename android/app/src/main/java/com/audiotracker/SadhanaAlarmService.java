package com.audiotracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.service.notification.StatusBarNotification;
import android.util.Log;

/** Plays the alarm independently while reusing Notifee's reminder notification. */
public class SadhanaAlarmService extends Service {
    private static final String TAG = "SadhanaAlarm";
    private MediaPlayer player;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String id = intent == null ? null : intent.getStringExtra("notificationId");
        if (!"sadhana-daily-reminder".equals(id) && !"sadhana-snooze-reminder".equals(id)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        int notificationId = id.hashCode();
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification reminder = null;
        for (StatusBarNotification active : manager.getActiveNotifications()) {
            if (active.getId() == notificationId && active.getTag() == null) {
                reminder = active.getNotification();
                break;
            }
        }
        if (reminder == null) {
            Log.w(TAG, "Reminder was removed before alarm playback started");
            stopSelf();
            return START_NOT_STICKY;
        }
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = manager.getNotificationChannel(reminder.getChannelId());
            if (channel == null || channel.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                stopSelf();
                return START_NOT_STICKY;
            }
        }
        // Preserve Notifee's tap and dismissal intents, but prevent the update
        // from starting a second notification-controlled sound or full-screen launch.
        reminder.flags |= Notification.FLAG_ONLY_ALERT_ONCE;
        reminder.flags &= ~Notification.FLAG_INSISTENT;
        reminder.fullScreenIntent = null;
        startForeground(notificationId, reminder);
        if (player == null) startSound(sound);
        return START_NOT_STICKY;
    }

    private void startSound(Uri sound) {
        try {
            MediaPlayer next = new MediaPlayer();
            player = next;
            next.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            next.setDataSource(this, sound);
            next.setLooping(true);
            next.setOnPreparedListener(prepared -> {
                if (player == prepared) {
                    prepared.start();
                    Log.i(TAG, "Alarm playback started");
                }
            });
            next.setOnErrorListener((failed, what, extra) -> {
                Log.e(TAG, "Alarm playback failed: " + what + "/" + extra);
                stopSelf();
                return true;
            });
            next.prepareAsync();
        } catch (Exception error) {
            Log.e(TAG, "Could not play alarm", error);
            stopSelf();
        }
    }

    @Override public void onDestroy() {
        if (player != null) { player.release(); player = null; }
        // Keep the reminder available if playback fails; the normal save,
        // snooze and dismiss handlers explicitly remove or replace it.
        stopForeground(STOP_FOREGROUND_DETACH);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
