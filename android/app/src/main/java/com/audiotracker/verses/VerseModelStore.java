package com.audiotracker.verses;

import android.content.Context;
import android.util.Log;

import java.io.File;

/** Native path/readiness boundary for the Sanskrit ONNX model. */
public class VerseModelStore {

    private static final String TAG = "VerseModel";
    private static final String MODEL_DIR = "sushrota-sa-v13b";

    public static final String CTC = "sushrota_sanskrit_ctc_int8.onnx";
    public static final String PREPROCESSOR = "preprocessor.onnx";
    public static final String VOCAB = "sanskrit_vocab.json";

    private VerseModelStore() {}

    public static File modelDir(Context context) {
        return new File(context.getFilesDir(), MODEL_DIR);
    }

    public static File file(Context context, String name) {
        return new File(modelDir(context), name);
    }

    /** JS writes the completion marker only after all model files are verified. */
    public static boolean isReady(Context context) {
        File dir = modelDir(context);
        return new File(dir, ".complete").isFile()
                && file(context, CTC).isFile()
                && file(context, PREPROCESSOR).isFile()
                && file(context, VOCAB).isFile();
    }

    public static void delete(Context context) {
        deleteRecursively(modelDir(context));
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteRecursively(child);
        if (!file.delete()) Log.w(TAG, "could not delete " + file);
    }
}
