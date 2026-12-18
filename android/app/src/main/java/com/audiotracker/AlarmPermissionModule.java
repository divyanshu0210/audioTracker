package com.audiotracker;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import android.os.Build;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.Promise;

public class AlarmPermissionModule extends ReactContextBaseJavaModule {
    public AlarmPermissionModule(ReactApplicationContext reactContext) {
        super(reactContext);
    }

    @Override
    public String getName() {
        return "AlarmPermissionModule";
    }

    @ReactMethod
    public void finishSadhanaBootRecovery(String token, boolean success) {
        SadhanaBootWorker.finishRecovery(token, success);
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public boolean canScheduleExactAlarms() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        AlarmManager alarmManager = (AlarmManager) getReactApplicationContext()
                .getSystemService(Context.ALARM_SERVICE);
        return alarmManager != null && alarmManager.canScheduleExactAlarms();
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    public boolean canUseFullScreenIntent() {
        if (Build.VERSION.SDK_INT < 34) return true;
        NotificationManager manager = (NotificationManager) getReactApplicationContext()
                .getSystemService(Context.NOTIFICATION_SERVICE);
        return manager != null && manager.canUseFullScreenIntent();
    }

    @ReactMethod
    public void startSadhanaAlarm(String notificationId, Promise promise) {
        try {
            Context context = getReactApplicationContext();
            Intent intent = new Intent(context, SadhanaAlarmService.class);
            intent.putExtra("notificationId", notificationId);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent);
            else context.startService(intent);
            promise.resolve(null);
        } catch (Exception error) {
            promise.reject("SADHANA_ALARM_START", error);
        }
    }

    @ReactMethod
    public void stopSadhanaAlarm(Promise promise) {
        Context context = getReactApplicationContext();
        context.stopService(new Intent(context, SadhanaAlarmService.class));
        promise.resolve(null);
    }

    @ReactMethod
    public void openFullScreenIntentSettings() {
        if (Build.VERSION.SDK_INT < 34) return;
        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
        intent.setData(Uri.parse("package:" + getReactApplicationContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getReactApplicationContext().startActivity(intent);
    }

    @ReactMethod
    public void openExactAlarmSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
        intent.setData(Uri.parse("package:" + getReactApplicationContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getReactApplicationContext().startActivity(intent);
    }
}
