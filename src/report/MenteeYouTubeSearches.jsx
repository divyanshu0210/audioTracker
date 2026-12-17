import React, {useCallback, useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import axios from 'axios';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {BASE_URL} from '../appMentorBackend/userMgt';
import {getYouTubeSearchHistoryForDates} from '../Search/YouTube/youtubeSearchHistory';

export default function MenteeYouTubeSearches({menteeId, mentorId, startDate, endDate, local = false}) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(true);
  useFocusEffect(useCallback(() => {
    let active = true;
    setRows(null);
    setError(false);
    if ((!local && (!menteeId || !mentorId)) || !startDate || !endDate) return () => { active = false; };
    const request = local
      ? Promise.resolve().then(() => getYouTubeSearchHistoryForDates(startDate, endDate))
      : axios.get(`${BASE_URL}/report/youtube-searches/`, {
          params: {userId: menteeId, mentor_id: mentorId, from: startDate, to: endDate},
        }).then(response => response.data);
    request.then(result => {
      if (active) setRows(result);
    }).catch(() => {
      if (active) { setError(true); setRows([]); }
    });
    return () => { active = false; };
  }, [menteeId, mentorId, startDate, endDate, local]));

  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.header}
        accessibilityRole="button"
        accessibilityState={{expanded}}
        onPress={() => setExpanded(value => !value)}>
        <Text style={styles.title}>YouTube searches{rows && !error ? ` (${rows.length})` : ''}</Text>
        {rows === null && <ActivityIndicator size="small" color="#1976d2" />}
        <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={20} color="#606060" />
      </TouchableOpacity>
      {expanded && (rows === null ? null : error ? (
        <Text style={styles.empty}>{local ? 'Could not load local searches.' : 'Could not load searches. Check your connection.'}</Text>
      ) : rows.length === 0 ? (
        <Text style={styles.empty}>No searches recorded for this period.</Text>
      ) : rows.map(item => (
        <View key={item.query.toLocaleLowerCase()} style={styles.row}>
          <Text style={styles.query}>{item.query}</Text>
          <Text style={styles.date}>{new Date(`${item.date}T12:00:00`).toLocaleDateString('en-IN', {day: '2-digit', month: 'short', year: 'numeric'})}</Text>
        </View>
      )))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {backgroundColor: '#fff', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 8},
  header: {flexDirection: 'row', alignItems: 'center', minHeight: 28},
  title: {flex: 1, fontSize: 13, fontWeight: '700', color: '#333'},
  row: {flexDirection: 'row', alignItems: 'center', paddingVertical: 3},
  query: {flex: 1, color: '#222', fontSize: 12, marginRight: 8},
  date: {color: '#6b7280', fontSize: 11},
  empty: {color: '#777', fontSize: 12},
});
