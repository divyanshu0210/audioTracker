package com.audiotracker;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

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

import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Restores the existing JS reminder flow without starting a background service. */
public class SadhanaBootWorker extends Worker {
  private static final String TAG = "SadhanaBoot";
  private static final ConcurrentHashMap<String, Recovery> RECOVERIES = new ConcurrentHashMap<>();

  private static final class Recovery {
    final CountDownLatch done = new CountDownLatch(1);
    volatile boolean success;
  }

  public SadhanaBootWorker(@NonNull Context context, @NonNull WorkerParameters params) {
    super(context, params);
  }

  static void finishRecovery(String token, boolean success) {
    Recovery recovery = RECOVERIES.get(token);
    if (recovery != null) {
      recovery.success = success;
      recovery.done.countDown();
    }
  }

  @NonNull
  @Override
  public Result doWork() {
    String token = UUID.randomUUID().toString();
    Recovery recovery = new Recovery();
    RECOVERIES.put(token, recovery);
    Handler main = new Handler(Looper.getMainLooper());
    ReactApplication application = (ReactApplication) getApplicationContext();
    ReactInstanceEventListener listener = new ReactInstanceEventListener() {
      @Override
      public void onReactContextInitialized(@NonNull ReactContext context) {
        main.post(() -> startRecovery(context, token));
      }
    };

    main.post(() -> {
      try {
        if (ReactNativeFeatureFlags.enableBridgelessArchitecture()) {
          ReactHost host = application.getReactHost();
          ReactContext context = host.getCurrentReactContext();
          if (context != null && context.hasActiveReactInstance()) {
            startRecovery(context, token);
          } else {
            host.addReactInstanceEventListener(listener);
            host.start();
          }
        } else {
          ReactInstanceManager manager = application.getReactNativeHost().getReactInstanceManager();
          ReactContext context = manager.getCurrentReactContext();
          if (context != null && context.hasActiveReactInstance()) {
            startRecovery(context, token);
          } else {
            manager.addReactInstanceEventListener(listener);
            manager.createReactContextInBackground();
          }
        }
      } catch (Exception error) {
        Log.e(TAG, "Could not initialize boot recovery", error);
        finishRecovery(token, false);
      }
    });

    try {
      boolean completed = recovery.done.await(90, TimeUnit.SECONDS);
      if (completed && recovery.success) {
        Log.i(TAG, "Boot recovery completed");
        return Result.success();
      }
      Log.w(TAG, completed ? "Boot recovery failed; retrying" : "Boot recovery timed out; retrying");
      return Result.retry();
    } catch (InterruptedException error) {
      Thread.currentThread().interrupt();
      return Result.retry();
    } finally {
      RECOVERIES.remove(token);
      main.post(() -> {
        if (ReactNativeFeatureFlags.enableBridgelessArchitecture()) {
          application.getReactHost().removeReactInstanceEventListener(listener);
        } else {
          application.getReactNativeHost().getReactInstanceManager().removeReactInstanceEventListener(listener);
        }
      });
    }
  }

  private static void startRecovery(ReactContext context, String token) {
    if (!RECOVERIES.containsKey(token)) return;
    try {
      WritableMap data = Arguments.createMap();
      data.putString("token", token);
      HeadlessJsTaskContext.getInstance(context).startTask(
          new HeadlessJsTaskConfig("SadhanaBoot", data, 60_000, true));
      Log.i(TAG, "Boot recovery task started");
    } catch (Exception error) {
      Log.e(TAG, "Could not start boot recovery task", error);
      finishRecovery(token, false);
    }
  }
}
