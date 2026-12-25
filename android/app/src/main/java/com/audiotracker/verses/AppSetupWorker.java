package com.audiotracker.verses;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.ForegroundInfo;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.WorkRequest;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.audiotracker.R;
import com.facebook.react.ReactApplication;
import com.facebook.react.ReactHost;
import com.facebook.react.ReactInstanceEventListener;
import com.facebook.react.ReactInstanceManager;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlags;
import com.facebook.react.jstasks.HeadlessJsTaskConfig;
import com.facebook.react.jstasks.HeadlessJsTaskContext;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Owns the one-time restore and Sanskrit model preparation flow. */
public class AppSetupWorker extends Worker {
    private static final String TAG = "AppSetupWorker";
    private static final String WORK_NAME = "app-setup";
    private static final String OLD_WORK_NAME = "verse-model-download";
    private static final String CHANNEL_ID = "app_setup";
    private static final int NOTIFICATION_ID = 7732;
    private static volatile String currentError;

    private static final class SetupRun {
        final String token = UUID.randomUUID().toString();
        final CountDownLatch done = new CountDownLatch(1);
        volatile boolean success;
        volatile String error;
    }

    private static final ConcurrentHashMap<String, SetupRun> SETUPS = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, AppSetupWorker> ACTIVE_WORKERS = new ConcurrentHashMap<>();
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile String activeToken;
    private volatile boolean restoreSelected;
    private volatile boolean modelRequired;

    public AppSetupWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    public static String workName() { return WORK_NAME; }
    public static String oldWorkName() { return OLD_WORK_NAME; }
    public static String currentError() { return currentError; }
    public static void clearError() { currentError = null; }

    public static void enqueue(Context context, String userId, boolean restore) {
        boolean modelNeeded = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !VerseModelStore.isReady(context);
        if (!restore && !modelNeeded) return;

        WorkManager manager = WorkManager.getInstance(context);
        manager.cancelUniqueWork(OLD_WORK_NAME);
        Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true)
                .setRequiresStorageNotLow(true)
                .build();
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(AppSetupWorker.class)
                .setInputData(new androidx.work.Data.Builder()
                        .putString("user_id", userId == null ? "" : userId)
                        .putBoolean("restore", restore)
                        .build())
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, WorkRequest.MIN_BACKOFF_MILLIS, TimeUnit.MILLISECONDS)
                .build();
        manager.enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.KEEP, request);
    }

    public static void cancel(Context context) {
        WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME);
        WorkManager.getInstance(context).cancelUniqueWork(OLD_WORK_NAME);
    }

    public static void reportSetupProgress(String token, String phase, int percent, long read, long total) {
        AppSetupWorker worker = ACTIVE_WORKERS.get(token);
        if (worker != null) worker.publishSetupProgress(phase, percent, read, total);
    }

    public static boolean isSetupStopped(String token) {
        AppSetupWorker worker = ACTIVE_WORKERS.get(token);
        return worker == null || worker.isStopped();
    }

    public static void finishSetup(String token, boolean success, String error) {
        SetupRun run = null;
        for (SetupRun candidate : SETUPS.values()) {
            if (candidate.token.equals(token)) { run = candidate; break; }
        }
        if (run != null) {
            run.success = success;
            run.error = error;
            run.done.countDown();
        }
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        restoreSelected = getInputData().getBoolean("restore", false);
        String userId = getInputData().getString("user_id");
        modelRequired = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !VerseModelStore.isReady(context);
        if (!restoreSelected && !modelRequired) return Result.success();

        currentError = null;
        try {
            setForegroundAsync(foregroundInfo(0, true)).get();
            publish(restoreSelected ? "restore" : "model", 0, 0, 0);

            if (restoreSelected && (userId == null || userId.isEmpty())) {
                throw new IllegalStateException("Missing signed-in account for restore");
            }
            if (!runSetup(userId == null ? "" : userId)) {
                if (currentError == null) currentError = "Setup paused and will retry";
                return Result.retry();
            }
            publish("complete", 100, 100, 100);
            Log.i(TAG, "App setup complete");
            return Result.success(new androidx.work.Data.Builder()
                    .putBoolean("restore", restoreSelected)
                    .build());
        } catch (Throwable error) {
            currentError = error.getMessage() == null ? "Setup could not finish" : error.getMessage();
            Log.w(TAG, "Setup will retry", error);
            return Result.retry();
        } finally {
            if (activeToken != null) ACTIVE_WORKERS.remove(activeToken, this);
        }
    }

    private boolean runSetup(String userId) throws InterruptedException {
        SetupRun run = SETUPS.get(userId);
        boolean startTask = false;
        if (run == null) {
            SetupRun fresh = new SetupRun();
            SetupRun existing = SETUPS.putIfAbsent(userId, fresh);
            run = existing == null ? fresh : existing;
            startTask = existing == null;
        }
        activeToken = run.token;
        ACTIVE_WORKERS.put(run.token, this);
        if (startTask) startHeadlessSetup(userId, run);

        while (!run.done.await(1, TimeUnit.SECONDS)) {
            if (isStopped()) return false;
        }
        ACTIVE_WORKERS.remove(run.token, this);
        SETUPS.remove(userId, run);
        if (!run.success) currentError = run.error;
        return run.success;
    }

    private void startHeadlessSetup(String userId, SetupRun run) {
        ReactApplication application = (ReactApplication) getApplicationContext();
        ReactInstanceEventListener listener = new ReactInstanceEventListener() {
            @Override public void onReactContextInitialized(@NonNull ReactContext context) {
                main.post(() -> startTask(context, userId, run));
            }
        };
        main.post(() -> {
            try {
                if (ReactNativeFeatureFlags.enableBridgelessArchitecture()) {
                    ReactHost host = application.getReactHost();
                    ReactContext context = host.getCurrentReactContext();
                    if (context != null && context.hasActiveReactInstance()) startTask(context, userId, run);
                    else { host.addReactInstanceEventListener(listener); host.start(); }
                } else {
                    ReactInstanceManager manager = application.getReactNativeHost().getReactInstanceManager();
                    ReactContext context = manager.getCurrentReactContext();
                    if (context != null && context.hasActiveReactInstance()) startTask(context, userId, run);
                    else { manager.addReactInstanceEventListener(listener); manager.createReactContextInBackground(); }
                }
            } catch (Throwable error) {
                run.error = error.getMessage();
                run.done.countDown();
            }
        });
    }

    private void startTask(ReactContext context, String userId, SetupRun run) {
        if (run.done.getCount() == 0) return;
        try {
            WritableMap data = Arguments.createMap();
            data.putString("token", run.token);
            data.putString("userId", userId);
            data.putBoolean("restore", restoreSelected);
            data.putBoolean("downloadModel", modelRequired);
            HeadlessJsTaskContext.getInstance(context).startTask(
                    new HeadlessJsTaskConfig("AppSetupTask", data, Integer.MAX_VALUE, true));
        } catch (Throwable error) {
            run.error = error.getMessage();
            run.done.countDown();
        }
    }

    private void publishSetupProgress(String phase, int phasePercent, long read, long total) {
        int bounded = Math.max(0, Math.min(100, phasePercent));
        int overall;
        if ("restore".equals(phase) && modelRequired) {
            overall = Math.min(49, bounded / 2);
        } else if ("model".equals(phase) && restoreSelected) {
            overall = 50 + bounded / 2;
        } else {
            overall = bounded;
        }
        publish(phase, overall, read, total);
    }

    private void publish(String phase, int percent, long read, long total) {
        int bounded = Math.max(0, Math.min(100, percent));
        setProgressAsync(new androidx.work.Data.Builder()
                .putString("phase", phase)
                .putInt("percent", bounded)
                .putLong("read", read)
                .putLong("total", total)
                .putBoolean("restore", restoreSelected)
                .build());
        NotificationManager manager = (NotificationManager) getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(NOTIFICATION_ID, notification(bounded, total <= 0));
    }

    private ForegroundInfo foregroundInfo(int percent, boolean indeterminate) {
        Notification notification = notification(percent, indeterminate);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
            return new ForegroundInfo(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        return new ForegroundInfo(NOTIFICATION_ID, notification);
    }

    private Notification notification(int percent, boolean indeterminate) {
        Context context = getApplicationContext();
        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null)
            manager.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "App setup", NotificationManager.IMPORTANCE_LOW));
        Intent intent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Making things ready...")
                .setContentText(indeterminate ? "Preparing..." : percent + "%")
                .setProgress(100, percent, indeterminate)
                .setOngoing(true)
                .setOnlyAlertOnce(true);
        if (intent != null) {
            PendingIntent pending = PendingIntent.getActivity(context, 0, intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            builder.setContentIntent(pending);
        }
        return builder.build();
    }
}
