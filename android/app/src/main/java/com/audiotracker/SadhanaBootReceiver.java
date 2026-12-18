package com.audiotracker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;

public class SadhanaBootReceiver extends BroadcastReceiver {
  private static final String TAG = "SadhanaBoot";

  @Override
  public void onReceive(Context context, Intent intent) {
    String action = intent.getAction();
    if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
        && !Intent.ACTION_USER_UNLOCKED.equals(action)
        && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
        && !"android.intent.action.QUICKBOOT_POWERON".equals(action)
        && !"com.htc.intent.action.QUICKBOOT_POWERON".equals(action)) {
      return;
    }

    try {
      WorkManager.getInstance(context).enqueueUniqueWork(
          "sadhanaBootRecovery", ExistingWorkPolicy.KEEP,
          new OneTimeWorkRequest.Builder(SadhanaBootWorker.class).build());
      Log.i(TAG, "Boot recovery queued for " + action);
    } catch (Exception error) {
      Log.e(TAG, "Could not start boot recovery for " + action, error);
    }
  }
}
