import React, {useEffect, useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {SADHANA_FIELDS} from '../sadhanaReminder/sadhanaFields';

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

const numberValue = value => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const formatNumber = value =>
  Number.isInteger(value) ? String(value) : value.toFixed(1);

const loadScores = async dates => {
  const userId = (await AsyncStorage.getItem('userId')) || 'local';
  const entries = await Promise.all(
    dates.map(async date => {
      const raw = await AsyncStorage.getItem(`sadhana-score:${userId}:${date}`);
      return [date, raw ? JSON.parse(raw) : null];
    }),
  );
  return Object.fromEntries(entries);
};

const SadhanaWeeklyReport = ({dates, heading = 'Sadhana report fully filled', daily = false}) => {
  const [scores, setScores] = useState(null);

  useEffect(() => {
    let active = true;
    setScores(null);
    loadScores(dates).then(result => {
      if (active) setScores(result);
    });
    return () => {
      active = false;
    };
  }, [dates]);

  if (!scores) return <ActivityIndicator style={styles.loading} color="#1976d2" />;

  const values = dates.map(date => scores[date]);
  const completedDays = values.filter(isComplete).length;
  const dailyScore = values[0];
  const dailyComplete = isComplete(dailyScore);
  return (
    <View style={styles.container}>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>{heading}</Text>
        {daily ? (
          <Text style={[styles.dailyStatus, dailyComplete ? styles.present : styles.absent]}>
            {dailyComplete ? 'P' : 'A'}
          </Text>
        ) : (
          <Text style={styles.completedCount}>{completedDays}/{dates.length} days</Text>
        )}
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
                  : `${formatNumber(total / dates.length)} rnds/day`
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
    </View>
  );
};

const styles = StyleSheet.create({
  container: {paddingHorizontal: 10, paddingBottom: 10},
  loading: {paddingVertical: 20},
  sectionHeading: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 5, marginBottom: 8},
  sectionTitle: {fontSize: 13, fontWeight: '700', color: '#333'},
  completedCount: {fontSize: 13, fontWeight: '800', color: '#1976d2'},
  dailyStatus: {fontSize: 18, fontWeight: '900'},
  present: {color: '#16803c'},
  absent: {color: '#c62828'},
  fieldsTable: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between'},
  fieldRow: {width: '48.5%', minHeight: 34, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f7f9fb', borderRadius: 6, paddingHorizontal: 7, marginBottom: 5},
  fieldLabel: {flex: 1, fontSize: 10, color: '#4b5563', marginRight: 4},
  fieldValue: {fontSize: 10, fontWeight: '700', color: '#1976d2'},
  notesRow: {width: '100%', alignItems: 'flex-start', paddingVertical: 8},
  notesValue: {flex: 1, textAlign: 'right', color: '#4b5563', fontWeight: '500'},
});

export default SadhanaWeeklyReport;
