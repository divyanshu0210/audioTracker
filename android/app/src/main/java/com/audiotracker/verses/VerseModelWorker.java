package com.audiotracker.verses;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/** Compatibility shim for persisted work from versions before AppSetupWorker. */
public class VerseModelWorker extends Worker {

    private static final String WORK_NAME = "verse-model-download";

    public VerseModelWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    public static String workName() {
        return WORK_NAME;
    }

    @NonNull
    @Override
    public Result doWork() {
        // A persisted legacy job must not bypass the account's backup decision.
        // The login flow will enqueue AppSetupWorker after that check.
        return Result.success();
    }
}
