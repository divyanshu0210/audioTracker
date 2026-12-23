package com.audiotracker;

import android.content.Context;
import fasttext.FastText;
import fasttext.FastTextPrediction;
import java.io.IOException;

/** Single on-device category classifier used to annotate YouTube results. */
public final class YouTubePolicyClassifier implements AutoCloseable {
  private static final String MODEL_ASSET = "youtube_policy_category_fasttext.ftz";
  private final FastText model;

  public YouTubePolicyClassifier(Context context) throws IOException {
    try (java.io.InputStream stream = context.getAssets().open(MODEL_ASSET)) {
      model = FastText.loadModel(stream);
    }
  }

  public static boolean isReady(Context context) {
    try (java.io.InputStream ignored = context.getAssets().open(MODEL_ASSET)) {
      return true;
    } catch (Exception ignored) {
      return false;
    }
  }

  public static long sizeBytes(Context context) {
    return assetSize(context, MODEL_ASSET);
  }

  private static long assetSize(Context context, String name) {
    try (java.io.InputStream stream = context.getAssets().open(name)) {
      byte[] buffer = new byte[16 * 1024];
      long total = 0;
      int count;
      while ((count = stream.read(buffer)) != -1) total += count;
      return total;
    } catch (Exception ignored) {
      return 0L;
    }
  }

  public synchronized Decision predict(String text) {
    String value = text == null ? "" : text;
    FastTextPrediction prediction = model.predict(value);
    if (prediction == null) return new Decision("", 0f);
    String categoryLabel = prediction.label();
    String category = categoryLabel.startsWith("__label__")
        ? categoryLabel.substring("__label__".length()) : categoryLabel;
    float categoryScore = clamp((float) prediction.probability());
    return new Decision(category, categoryScore);
  }

  @Override public void close() {
    try { model.close(); } catch (IOException ignored) { }
  }

  private static float clamp(float value) { return Math.max(0f, Math.min(1f, value)); }

  public static final class Decision {
    public final String category;
    public final float categoryScore;
    Decision(String category, float categoryScore) {
      this.category = category;
      this.categoryScore = categoryScore;
    }
  }
}
