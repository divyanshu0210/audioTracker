import React, {useEffect, useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View} from 'react-native';
import {SADHANA_FIELDS} from '../sadhanaReminder/sadhanaFields';
import {getSadhanaScore} from '../database/sadhanaScores';
import {commentSadhanaScores, fetchSadhanaScoresFromBackend} from '../appMentorBackend/reportMgt';

const fieldDefinitions = SADHANA_FIELDS.map(field => ({
  ...field,
  reportType: field.type === 'yesNo' ? 'yesNo' : field.required === false ? 'notes' : 'number',
}));

const requiredFields = fieldDefinitions
  .filter(field => field.reportType !== 'notes')
  .map(field => field.key);

const isComplete = score =>
  score && requiredFields.every(key =>
    typeof score[key] === 'boolean' ||
    (score[key] !== null && score[key] !== undefined && String(score[key]).trim() !== ''),
  );

const wasFilledByNextDay = (score, date) => {
  if (!isComplete(score) || !score.updatedAt) return false;
  const submitted = new Date(score.updatedAt);
  if (Number.isNaN(submitted.getTime())) return false;
  const localDate = `${submitted.getFullYear()}-${String(submitted.getMonth() + 1).padStart(2, '0')}-${String(submitted.getDate()).padStart(2, '0')}`;
  const next = new Date(`${date}T12:00:00`);
  next.setDate(next.getDate() + 1);
  const nextDate = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
  return localDate >= date && localDate <= nextDate;
};

const numberValue = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatNumber = value =>
  Number.isInteger(value) ? String(value) : value.toFixed(1);

const loadScores = async (dates, remoteUserId, mentorId) => {
  if (remoteUserId) return fetchSadhanaScoresFromBackend(remoteUserId, mentorId, dates);
  const entries = await Promise.all(
    dates.map(async date => {
      return [date, await getSadhanaScore(date)];
    }),
  );
  return Object.fromEntries(entries);
};

const SadhanaWeeklyReport = ({dates, heading, daily = false, remoteUserId, mentorId, onFill, refreshKey}) => {
  const [scores, setScores] = useState(null);
  const [comment, setComment] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

  useEffect(() => {
    let active = true;
    loadScores(dates, remoteUserId, mentorId).then(result => {
      if (active) setScores(result);
    }).catch(error => console.warn('Could not load Sadhana scores:', error));
    return () => {
      active = false;
    };
  }, [dates, remoteUserId, mentorId, refreshKey]);

  const submittedDates = dates.filter(date => scores?.[date]);

  const submitComment = async () => {
    const text = comment.trim();
    if (!remoteUserId || !mentorId || !submittedDates.length || !text) return;
    setCommentBusy(true);
    try {
      await commentSadhanaScores({
        userId: remoteUserId,
        mentorId,
        dates: submittedDates,
        comment: text,
      });
      const refreshed = await loadScores(dates, remoteUserId, mentorId);
      setScores(refreshed);
      setComment('');
    } catch (error) {
      console.warn('Could not send Sadhana comment:', error);
    } finally {
      setCommentBusy(false);
    }
  };

  if (!scores) return <ActivityIndicator style={styles.loading} color="#1976d2" />;

  const values = dates.map(date => scores[date]);
  const onTimeCount = dates.filter(date => wasFilledByNextDay(scores[date], date)).length;
  return (
    <View style={styles.container}>
      <View style={styles.sectionHeading}>
        <View style={styles.headingActions}>
          <Text style={styles.sectionTitle}>{heading || (daily ? 'Sadhana Scores' : 'Weekly Sadhana Scores')}</Text>
          {onFill && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Fill Sadhana scores" onPress={onFill} style={styles.fillButton}>
              <Text style={styles.fillButtonText}>Fill</Text>
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.headerStat}>
          <Text style={styles.headerStatLabel}>Submitted by next day</Text>
          <Text style={[
            daily ? styles.dailyStatus : styles.completedCount,
            daily && (onTimeCount ? styles.present : styles.absent),
          ]}>
            {daily ? (onTimeCount ? 'Yes' : 'No') : `${onTimeCount}/${dates.length} days`}
          </Text>
        </View>
      </View>

      <View style={styles.fieldsTable}>
        {fieldDefinitions.filter(field => daily || field.reportType !== 'notes').map(field => {
          const yesCount = field.reportType === 'yesNo'
            ? values.filter(score => score?.[field.key] === true).length
            : null;
          const total = field.reportType === 'number'
            ? values.reduce((sum, score) => sum + numberValue(score?.[field.key]), 0)
            : null;
          const value = field.reportType === 'yesNo'
            ? daily
              ? values[0]?.[field.key] === true ? 'P' : 'A'
              : `${yesCount}/${dates.length} days`
            : field.reportType === 'number'
              ? field.averagePerDay
                ? daily
                  ? `${formatNumber(total)} rounds`
                  : `${formatNumber(total)} rnds (${formatNumber(total / dates.length)} rnds/day)`
                : `${formatNumber(total)} ${field.suffix}`
              : values[0]?.[field.key]?.trim() || '—';

          return (
            <View key={field.key} style={[styles.fieldRow, field.reportType === 'notes' && styles.notesRow]}>
              <Text style={styles.fieldLabel}>{field.label}</Text>
              <Text
                style={[
                  styles.fieldValue,
                  field.reportType === 'notes' && styles.notesValue,
                  daily && field.reportType === 'yesNo' &&
                    (value === 'P' ? styles.present : styles.absent),
                ]}>
                {value}
              </Text>
            </View>
          );
        })}
      </View>
      {remoteUserId && mentorId && (
        <View style={[styles.reviewBox, !submittedDates.length && styles.disabledReviewBox]}>
          <View style={styles.reviewHeader}>
            <Text style={styles.reviewTitle}>{daily ? 'Comment on this day' : 'Comment on this week'}</Text>
            <Text style={styles.reviewStatus}>
              {submittedDates.length
                ? `${submittedDates.length} submitted day${submittedDates.length === 1 ? '' : 's'}`
                : 'Not submitted'}
            </Text>
          </View>
          {submittedDates.flatMap(date => (scores[date]?.comments || []).map(item => (
            <View key={`${date}-${item.id}`} style={styles.existingComment}>
              {!daily && <Text style={styles.commentDate}>{date}</Text>}
              <Text style={styles.existingCommentText}>{item.remarks}</Text>
            </View>
          )))}
          <TextInput
            value={comment}
            onChangeText={setComment}
            placeholder="Write a comment"
            placeholderTextColor="#777"
            multiline
            editable={submittedDates.length > 0 && !commentBusy}
            style={styles.reviewInput}
          />
          <View style={styles.reviewActions}>
            <TouchableOpacity
              disabled={commentBusy || !comment.trim() || !submittedDates.length}
              onPress={submitComment}
              style={[styles.sendButton, (commentBusy || !comment.trim() || !submittedDates.length) && styles.disabledButton]}>
              <Text style={styles.sendButtonText}>{commentBusy ? 'Sending…' : 'Send comment'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {paddingHorizontal: 10, paddingBottom: 10},
  loading: {paddingVertical: 20},
  sectionHeading: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 5, marginBottom: 8},
  sectionTitle: {fontSize: 13, fontWeight: '700', color: '#333'},
  headingActions: {flexDirection: 'row', alignItems: 'center', gap: 6},
  fillButton: {backgroundColor: '#1976d2', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 5},
  fillButtonText: {color: '#fff', fontSize: 11, fontWeight: '700'},
  headerStat: {flexDirection: 'row', alignItems: 'center', marginLeft: 8},
  headerStatLabel: {fontSize: 9, color: '#6b7280', marginRight: 5},
  completedCount: {fontSize: 13, fontWeight: '800', color: '#1976d2'},
  dailyStatus: {fontSize: 18, fontWeight: '900'},
  present: {color: '#16803c'},
  absent: {color: '#c62828'},
  fieldsTable: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between'},
  fieldRow: {width: '48.5%', minHeight: 34, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f7f9fb', borderRadius: 6, paddingHorizontal: 7, marginBottom: 5},
  fieldLabel: {flex: 1, fontSize: 10, color: '#4b5563', marginRight: 4},
  fieldValue: {fontSize: 10, fontWeight: '700', color: '#1976d2', textAlign: 'right'},
  notesRow: {width: '100%', alignItems: 'flex-start', paddingVertical: 8},
  notesValue: {flex: 1, textAlign: 'right', color: '#4b5563', fontWeight: '500'},
  reviewBox: {marginTop: 8, padding: 8, backgroundColor: '#fff8e1', borderRadius: 7, borderWidth: 1, borderColor: '#f0d889'},
  disabledReviewBox: {backgroundColor: '#f1f3f5', borderColor: '#d1d5db', opacity: 0.85},
  reviewHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5},
  reviewTitle: {fontSize: 11, fontWeight: '700', color: '#333'},
  reviewStatus: {fontSize: 11, fontWeight: '700', color: '#b26a00'},
  existingComment: {paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: '#f0e2b6'},
  commentDate: {fontSize: 9, color: '#8a6d1d', marginBottom: 1},
  existingCommentText: {fontSize: 10, color: '#4b5563'},
  approved: {color: '#16803c'},
  reviewInput: {minHeight: 34, maxHeight: 70, paddingHorizontal: 7, paddingVertical: 5, backgroundColor: '#fff', borderWidth: 1, borderColor: '#ddd', borderRadius: 5, color: '#000', fontSize: 11},
  reviewActions: {flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginTop: 6},
  sendButton: {paddingHorizontal: 10, paddingVertical: 6, borderRadius: 5, backgroundColor: '#16803c'},
  sendButtonText: {fontSize: 10, fontWeight: '700', color: '#fff'},
  disabledButton: {opacity: 0.5},
});

export default SadhanaWeeklyReport;
