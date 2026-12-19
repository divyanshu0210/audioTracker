package com.audiotracker;

import android.util.Log;
import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.*;
import com.facebook.react.uimanager.ViewManager;
import java.util.*;

public class YouTubeContentPolicyPackage implements ReactPackage {
  @Override public List<NativeModule> createNativeModules(ReactApplicationContext context) {
    return Collections.singletonList(new YouTubeContentPolicyModule(context));
  }

  @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) {
    return Collections.emptyList();
  }
}

final class YouTubeContentPolicyModule extends ReactContextBaseJavaModule {
  private static final String TAG = "YouTubeContentPolicy";
  private YouTubePolicyClassifier classifier;
  private final Object classifierLock = new Object();

  YouTubeContentPolicyModule(ReactApplicationContext context) { super(context); }

  @Override public String getName() { return "YouTubeContentPolicy"; }

  @ReactMethod public void capabilities(Promise promise) {
    ReactApplicationContext context = getReactApplicationContext();
    WritableMap result = Arguments.createMap();
    result.putBoolean("supported", true);
    result.putBoolean("modelReady", YouTubePolicyClassifier.isReady(context));
    result.putBoolean("bundled", true);
    result.putDouble("modelSizeBytes", YouTubePolicyClassifier.sizeBytes(context));
    promise.resolve(result);
  }

  @ReactMethod public void filterResults(ReadableArray items, Promise promise) {
    new Thread(() -> {
      try {
        synchronized (classifierLock) {
          ReactApplicationContext context = getReactApplicationContext();
          if (!YouTubePolicyClassifier.isReady(context)) {
            WritableArray output = Arguments.createArray();
            for (int i = 0; items != null && i < items.size(); i++) {
              WritableMap row = Arguments.createMap();
              row.putInt("index", i);
              row.putBoolean("blocked", false);
              output.pushMap(row);
            }
            promise.resolve(output);
            return;
          }
          if (classifier == null) classifier = new YouTubePolicyClassifier(context);
          WritableArray output = Arguments.createArray();
          for (int i = 0; items != null && i < items.size(); i++) {
            ReadableMap item = items.getMap(i);
            String text = item.hasKey("text") && !item.isNull("text") ? item.getString("text") : "";
            YouTubePolicyClassifier.Decision decision = classifier.predict(text);
            WritableMap row = Arguments.createMap();
            row.putInt("index", i);
            row.putBoolean("blocked", decision.blocked);
            row.putDouble("blockScore", decision.blockScore);
            row.putDouble("passScore", decision.passScore);
            row.putString("label", decision.label);
            output.pushMap(row);
          }
          promise.resolve(output);
        }
      } catch (Throwable error) {
        Log.e(TAG, "inference failed; leaving results visible", error);
        promise.reject("inference_failed", error.getMessage(), error);
      }
    }, "youtube-policy-inference").start();
  }
}
