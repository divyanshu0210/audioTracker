package com.audiotracker.verses;

import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.BatteryManager;
import android.os.Build;
import android.util.Log;

import androidx.work.WorkInfo;
import androidx.work.WorkManager;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;

import java.util.List;

/** React Native bridge for the app-wide restore and model setup job. */
public class AppSetupModule extends ReactContextBaseJavaModule {

    private static final String TAG = "AppSetup";
    private static final String ERR_FAILED = "failed";

    public AppSetupModule(ReactApplicationContext context) {
        super(context);
    }

    @Override
    public String getName() {
        return "AppSetup";
    }

    @ReactMethod
    public void enqueueAppSetup(String userId, boolean restore, Promise promise) {
        try {
            AppSetupWorker.enqueue(getReactApplicationContext(), userId, restore);
            promise.resolve(true);
        } catch (Throwable error) {
            promise.reject(ERR_FAILED, "Could not schedule app setup", error);
        }
    }

    @ReactMethod
    public void cancelAppSetup(Promise promise) {
        AppSetupWorker.cancel(getReactApplicationContext());
        promise.resolve(true);
    }

    @ReactMethod
    public void updateSetupProgress(String token, String phase, int percent, double read, double total) {
        AppSetupWorker.reportSetupProgress(token, phase, percent, (long) read, (long) total);
    }

    @ReactMethod
    public void isSetupStopped(String token, Promise promise) {
        promise.resolve(AppSetupWorker.isSetupStopped(token));
    }

    @ReactMethod
    public void finishSetup(String token, boolean success, String error) {
        AppSetupWorker.finishSetup(token, success, error);
    }

    /** Snapshot of the durable setup job, safe to poll while login waits. */
    @ReactMethod
    public void appSetupStatus(Promise promise) {
        Context context = getReactApplicationContext();
        new Thread(() -> {
            try {
                WritableMap result = Arguments.createMap();
                boolean modelReady = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || VerseModelStore.isReady(context);
                boolean ready = modelReady;
                result.putBoolean("supported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q);
                List<WorkInfo> infos = WorkManager.getInstance(context)
                        .getWorkInfosForUniqueWork(AppSetupWorker.workName()).get();
                WorkInfo info = null;
                if (!infos.isEmpty()) {
                    info = infos.get(0);
                    for (WorkInfo candidate : infos) {
                        if (!candidate.getState().isFinished()) {
                            info = candidate;
                            break;
                        }
                    }
                    result.putString("state", info.getState().name());
                    boolean restoreRequested = info.getProgress().getBoolean("restore",
                            info.getOutputData().getBoolean("restore", false));
                    result.putBoolean("restore", restoreRequested);
                    result.putString("phase", info.getProgress().getString("phase"));
                    result.putInt("percent", info.getProgress().getInt("percent", 0));
                    result.putDouble("read", info.getProgress().getLong("read", 0));
                    result.putDouble("total", info.getProgress().getLong("total", 0));
                    ready = modelReady && info.getState().isFinished()
                            && info.getState() == WorkInfo.State.SUCCEEDED;
                    if (info.getState().isFinished()
                            && !restoreRequested) ready = modelReady;
                }
                if (!ready) {
                    ConnectivityManager connectivity = (ConnectivityManager)
                            context.getSystemService(Context.CONNECTIVITY_SERVICE);
                    if (connectivity != null) {
                        Network network = connectivity.getActiveNetwork();
                        NetworkCapabilities caps = network == null ? null : connectivity.getNetworkCapabilities(network);
                        if (caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                            result.putString("networkState", "offline");
                        } else if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                            result.putString("networkState", caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL)
                                    ? "sign_in" : "unvalidated");
                        } else {
                            result.putString("networkState", "online");
                        }
                    }
                    Intent battery = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                    boolean batteryLow = battery != null && battery.getBooleanExtra(BatteryManager.EXTRA_BATTERY_LOW, false);
                    result.putBoolean("batteryLow", batteryLow);
                    IntentFilter storageFilter = new IntentFilter();
                    storageFilter.addAction(Intent.ACTION_DEVICE_STORAGE_LOW);
                    storageFilter.addAction(Intent.ACTION_DEVICE_STORAGE_OK);
                    Intent storage = context.registerReceiver(null, storageFilter);
                    boolean storageLow = storage != null && Intent.ACTION_DEVICE_STORAGE_LOW.equals(storage.getAction());
                    result.putBoolean("storageLow", storageLow);
                    if (batteryLow || storageLow || (connectivity != null &&
                            !"online".equals(result.getString("networkState")))) {
                        AppSetupWorker.clearError();
                    }
                }
                result.putBoolean("ready", ready);
                String error = AppSetupWorker.currentError();
                if (error != null) result.putString("error", error);
                promise.resolve(result);
            } catch (Throwable error) {
                Log.e(TAG, "could not read app setup status", error);
                promise.reject(ERR_FAILED, "Could not check app setup status", error);
            }
        }, "app-setup-status").start();
    }
}
