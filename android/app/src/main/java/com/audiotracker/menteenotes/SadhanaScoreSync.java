package com.audiotracker.menteenotes;

import android.content.Context;
import android.database.Cursor;
import android.util.Log;

import org.json.JSONObject;
import org.json.JSONArray;

import io.requery.android.database.sqlite.SQLiteDatabase;

/** Uploads locally saved Sadhana rows when WorkManager has a network. */
public final class SadhanaScoreSync {

    private static final String TAG = "SadhanaScoreSync";

    private SadhanaScoreSync() {}

    public static void sync(Context context, String userId, SQLiteDatabase db) throws Exception {
        Cursor cursor = db.rawQuery(
                "SELECT date, wakebefore, fullMorningProgram, chantingRounds, " +
                "japaCompletebefore, mangalArati, morningClass, yoga, bookReading, " +
                "personalHearing, studyHours, sevaHours, sleepbefore, notes, updated_at " +
                "FROM sadhana_scores ORDER BY date",
                null);
        try {
            JSONArray scores = new JSONArray();
            while (cursor.moveToNext()) {
                JSONObject score = new JSONObject();
                score.put("date", cursor.getString(0));
                putNullableBoolean(score, "wakebefore", cursor, 1);
                putNullableBoolean(score, "fullMorningProgram", cursor, 2);
                putNullableNumber(score, "chantingRounds", cursor, 3);
                putNullableBoolean(score, "japaCompletebefore", cursor, 4);
                putNullableBoolean(score, "mangalArati", cursor, 5);
                putNullableBoolean(score, "morningClass", cursor, 6);
                putNullableBoolean(score, "yoga", cursor, 7);
                putNullableNumber(score, "bookReading", cursor, 8);
                putNullableNumber(score, "personalHearing", cursor, 9);
                putNullableNumber(score, "studyHours", cursor, 10);
                putNullableNumber(score, "sevaHours", cursor, 11);
                putNullableBoolean(score, "sleepbefore", cursor, 12);
                score.put("notes", cursor.isNull(13) ? "" : cursor.getString(13));
                score.put("updatedAt", cursor.getString(14));
                scores.put(score);
            }
            if (scores.length() > 0) uploadSadhanaScores(context, userId, scores);
            Log.d(TAG, "Sadhana scores synced");
        } finally {
            cursor.close();
        }
    }

    public static void syncYouTubeSearches(Context context, String userId, SQLiteDatabase db) throws Exception {
        db.execSQL("CREATE TABLE IF NOT EXISTS youtube_search_history (query_key TEXT PRIMARY KEY, query TEXT NOT NULL, searched_at TEXT, local_date TEXT, updated_at TEXT)");
        JSONArray searches = new JSONArray();
        try (Cursor cursor = db.rawQuery("SELECT query_key, query, searched_at, local_date FROM youtube_search_history WHERE searched_at IS NOT NULL AND local_date IS NOT NULL", null)) {
            while (cursor.moveToNext()) {
                JSONObject item = new JSONObject();
                item.put("queryKey", cursor.getString(0));
                item.put("query", cursor.getString(1));
                item.put("searchedAt", cursor.getString(2));
                item.put("date", cursor.getString(3));
                searches.put(item);
            }
        }
        if (searches.length() == 0) return;
        String base = MenteeNotesNet.baseUrl(context);
        if (base == null || userId == null) throw new Exception("No backend url or user id recorded yet");
        JSONObject body = new JSONObject();
        body.put("user", userId);
        body.put("searches", searches);
        MenteeNotesNet.httpPost(base + "/report/youtube-searches/", null, body.toString());
    }

    private static void uploadSadhanaScores(
            Context context, String userId, JSONArray scores) throws Exception {
        String base = MenteeNotesNet.baseUrl(context);
        if (base == null || userId == null) {
            throw new Exception("No backend url or user id recorded yet");
        }
        JSONObject body = new JSONObject();
        body.put("user", userId);
        body.put("scores", scores);
        MenteeNotesNet.httpPost(base + "/report/upload-sadhana-score/", null, body.toString());
    }

    private static void putNullableBoolean(JSONObject score, String key, Cursor cursor, int index)
            throws Exception {
        score.put(key, cursor.isNull(index) ? JSONObject.NULL : cursor.getInt(index) != 0);
    }

    private static void putNullableNumber(JSONObject score, String key, Cursor cursor, int index)
            throws Exception {
        score.put(key, cursor.isNull(index) ? JSONObject.NULL : cursor.getDouble(index));
    }
}
