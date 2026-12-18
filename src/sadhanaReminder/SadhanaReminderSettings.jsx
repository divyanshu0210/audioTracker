import React, {useCallback, useEffect, useState} from 'react';
import {AppState, StyleSheet, Text, View} from 'react-native';
import {Button} from 'react-native-paper';
import {Picker} from '@react-native-picker/picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee from '@notifee/react-native';
import {scheduleSadhanaReminder} from '../notification/notificationService';

const REMINDER_ID = 'sadhana-daily-reminder';

const SadhanaReminderSettings = () => {
  const [schedule, setSchedule] = useState(null);
  const [hour, setHour] = useState('10');
  const [minute, setMinute] = useState('0');
  const [format, setFormat] = useState('24');
  const [period, setPeriod] = useState('AM');
  const [working, setWorking] = useState(false);

  const refresh = useCallback(async () => {
    const savedFormat = (await AsyncStorage.getItem('sadhana-time-format')) || '24';
    const items = await notifee.getTriggerNotifications();
    const found = items.find(item => item.notification?.id === REMINDER_ID || item.id === REMINDER_ID);
    setSchedule(found || false);
    setFormat(savedFormat);
    if (found?.trigger?.timestamp) {
      const date = new Date(found.trigger.timestamp);
      const hour24 = date.getHours();
      setHour(String(savedFormat === '12' ? hour24 % 12 || 12 : hour24));
      setMinute(String(date.getMinutes()));
      setPeriod(hour24 >= 12 ? 'PM' : 'AM');
    }
  }, []);

  useEffect(() => {
    refresh().catch(() => setSchedule(false));
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh().catch(() => setSchedule(false));
    });
    return () => subscription.remove();
  }, [refresh]);

  const save = async () => {
    setWorking(true);
    let hour24 = Number(hour);
    if (format === '12') hour24 = period === 'PM' ? (hour24 % 12) + 12 : hour24 % 12;
    await AsyncStorage.setItem('sadhana-time-format', format);
    await scheduleSadhanaReminder({hour: hour24, minute: Number(minute)});
    await refresh();
    setWorking(false);
  };

  const changeFormat = next => {
    let hour24 = Number(hour);
    if (format === '12') hour24 = period === 'PM' ? (hour24 % 12) + 12 : hour24 % 12;
    setFormat(next);
    if (next === '12') {
      setHour(String(hour24 % 12 || 12));
      setPeriod(hour24 >= 12 ? 'PM' : 'AM');
    } else setHour(String(hour24));
  };

  return (
    <View style={styles.section}>
      <Text style={styles.label}>Sadhana reminder</Text>
      {!schedule ? (
        <Text style={styles.description}>Sadhana reminders are enabled from the startup permission screen.</Text>
      ) : (
        <>
          <View style={styles.formatRow}>
            <Text style={styles.formatLabel}>Time format</Text>
            <Picker selectedValue={format} onValueChange={changeFormat} style={styles.formatPicker} mode="dialog"><Picker.Item color="#000" label="24-hour" value="24" /><Picker.Item color="#000" label="12-hour" value="12" /></Picker>
          </View>
          <View style={styles.timeRow}>
            <Picker selectedValue={hour} onValueChange={setHour} style={styles.picker} mode="dialog">{Array.from({length: format === '12' ? 12 : 24}, (_, index) => { const value = format === '12' ? index + 1 : index; return <Picker.Item color="#000" key={value} label={String(value).padStart(2, '0')} value={String(value)} />; })}</Picker>
            <Text style={styles.colon}>:</Text>
            <Picker selectedValue={minute} onValueChange={setMinute} style={styles.picker} mode="dialog">{Array.from({length: 60}, (_, value) => <Picker.Item color="#000" key={value} label={String(value).padStart(2, '0')} value={String(value)} />)}</Picker>
            {format === '12' && <Picker selectedValue={period} onValueChange={setPeriod} style={styles.picker} mode="dialog"><Picker.Item color="#000" label="AM" value="AM" /><Picker.Item color="#000" label="PM" value="PM" /></Picker>}
          </View>
          <Button mode="contained" onPress={save} loading={working} disabled={working} style={styles.button}>Save reminder time</Button>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({section: {marginBottom: 25, backgroundColor: 'white', borderRadius: 10, padding: 15, elevation: 2, shadowColor: '#000', shadowOffset: {width: 0, height: 1}, shadowOpacity: 0.2}, label: {fontSize: 16, fontWeight: '600', color: '#000'}, description: {color: '#000', marginTop: 4}, button: {marginTop: 10}, formatRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}, formatLabel: {color: '#000', fontSize: 15}, formatPicker: {width: 150, height: 52, color: '#000'}, timeRow: {flexDirection: 'row', alignItems: 'center', backgroundColor: '#fafafa', borderWidth: 1, borderColor: '#ddd', borderRadius: 6, marginTop: 6}, picker: {flex: 1, height: 52, color: '#000'}, colon: {fontSize: 22, fontWeight: '700', color: '#000'}});

export default SadhanaReminderSettings;
