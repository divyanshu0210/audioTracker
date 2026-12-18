package com.audiotracker;

import android.os.Handler;
import android.os.Looper;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import java.util.concurrent.atomic.AtomicBoolean;

// Run the extracted player transform in an isolated WebView, without a JS
// bridge, file access, persistent DOM storage, or network access.
public class YouTubeEvaluatorModule extends ReactContextBaseJavaModule {
  public YouTubeEvaluatorModule(ReactApplicationContext context) { super(context); }
  @Override public String getName() { return "YouTubeEvaluator"; }

  @ReactMethod public void evaluate(String code, Promise promise) {
    new Handler(Looper.getMainLooper()).post(() -> {
      final WebView view;
      try {
        view = new WebView(getReactApplicationContext());
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setDomStorageEnabled(false);
        settings.setBlockNetworkLoads(true);
      } catch (Exception error) {
        promise.reject("E_EVALUATOR", "Could not start video URL evaluator", error);
        return;
      }
      Handler handler = new Handler(Looper.getMainLooper());
      AtomicBoolean finished = new AtomicBoolean(false);
      Runnable timeout = () -> {
        if (finished.compareAndSet(false, true)) {
          view.destroy();
          promise.reject("E_EVALUATOR_TIMEOUT", "Video URL evaluation timed out");
        }
      };
      handler.postDelayed(timeout, 15000);
      try {
        view.evaluateJavascript("(function(){try{return JSON.stringify({value:(function(){\n" + code +
          "\n})()});}catch(e){return JSON.stringify({error:String(e)});}})()", result -> {
          if (!finished.compareAndSet(false, true)) return;
          handler.removeCallbacks(timeout);
          view.destroy();
          promise.resolve(result);
        });
      } catch (Exception error) {
        if (finished.compareAndSet(false, true)) {
          handler.removeCallbacks(timeout);
          view.destroy();
          promise.reject("E_EVALUATOR", "Video URL evaluation failed", error);
        }
      }
    });
  }
}
