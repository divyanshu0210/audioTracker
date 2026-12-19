package com.audiotracker;

import android.content.Context;
import fasttext.FastText;
import fasttext.FastTextPrediction;
import java.io.IOException;

/** On-device binary policy classifier backed by the bundled quantized FastText model. */
public final class YouTubePolicyClassifier implements AutoCloseable {
  private static final String MODEL_ASSET = "youtube_policy_fasttext.ftz";
  private static final String BLOCK_LABEL = "__label__block";
  private static final String PASS_LABEL = "__label__pass";
  private final FastText model;

  public YouTubePolicyClassifier(Context context) throws IOException {
    model = FastText.loadModel(context.getAssets().open(MODEL_ASSET));
  }

  public static boolean isReady(Context context) {
    try (java.io.InputStream ignored = context.getAssets().open(MODEL_ASSET)) {
      return true;
    } catch (Exception ignored) {
      return false;
    }
  }

  public static long sizeBytes(Context context) {
    try (java.io.InputStream stream = context.getAssets().open(MODEL_ASSET)) {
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
    FastTextPrediction prediction = model.predict(text == null ? "" : text);
    if (prediction == null) return new Decision(false, 0f, 0f, "");
    String label = prediction.label();
    float probability = clamp((float) prediction.probability());
    return new Decision(BLOCK_LABEL.equals(label),
        BLOCK_LABEL.equals(label) ? probability : 1f - probability,
        PASS_LABEL.equals(label) ? probability : 1f - probability,
        label);
  }

  @Override public void close() {
    try { model.close(); } catch (IOException ignored) { }
  }

  private static float clamp(float value) { return Math.max(0f, Math.min(1f, value)); }

  public static final class Decision {
    public final boolean blocked;
    public final float blockScore;
    public final float passScore;
    public final String label;
    Decision(boolean blocked, float blockScore, float passScore, String label) {
      this.blocked = blocked;
      this.blockScore = blockScore;
      this.passScore = passScore;
      this.label = label;
    }
  }
}
