package com.audiotracker.verses;

import android.app.Instrumentation;
import android.os.Bundle;
import android.os.Debug;
import android.os.SystemClock;

/** Run with adb shell am instrument -w -e lowMemory true|false
 * com.audiotracker/com.audiotracker.verses.VerseMemoryBenchmark.
 * PSS is the whole instrumented process, not just model allocations. */
public final class VerseMemoryBenchmark extends Instrumentation {
    private volatile boolean sampling;
    private volatile long peakPssKb;
    private boolean lowMemory;

    @Override
    public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        lowMemory = Boolean.parseBoolean(arguments.getString("lowMemory", "true"));
        start();
    }

    private synchronized long sample() {
        long pss = Debug.getPss();
        peakPssKb = Math.max(peakPssKb, pss);
        return pss;
    }

    @Override
    public void onStart() {
        Bundle result = new Bundle();
        SanskritRecognizer recognizer = null;
        Thread sampler = null;
        try {
            result.putString("allocationMode", lowMemory ? "low-memory" : "default");
            result.putLong("baselinePssKb", sample());
            sampling = true;
            sampler = new Thread(() -> {
                while (sampling) {
                    sample();
                    SystemClock.sleep(250);
                }
            }, "verse-memory-sampler");
            sampler.start();
            long started = SystemClock.elapsedRealtime();
            recognizer = new SanskritRecognizer(getTargetContext(), lowMemory);
            result.putLong("loadMs", SystemClock.elapsedRealtime() - started);
            result.putLong("loadedPssKb", sample());
            result.putLong("loadPeakPssKb", peakPssKb);
            float[] silence = new float[16000 * 10];
            started = SystemClock.elapsedRealtime();
            for (int i = 0; i < 3; i++) recognizer.transcribe(silence, silence.length);
            result.putLong("threeInferencesMs", SystemClock.elapsedRealtime() - started);
            result.putLong("afterInferencePssKb", sample());
            result.putLong("overallPeakPssKb", peakPssKb);
            result.putString("note", "Process PSS; three 10-second silent windows; 250ms peak samples");
        } catch (Throwable t) {
            result.putString("error", t.toString());
        } finally {
            sampling = false;
            if (sampler != null) {
                try { sampler.join(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
            if (recognizer != null) recognizer.close();
            finish(result.containsKey("error") ? 0 : -1, result);
        }
    }
}
