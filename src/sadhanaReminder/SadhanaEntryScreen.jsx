import React, {useEffect, useRef, useState} from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {GoogleSignin} from '@react-native-google-signin/google-signin';
import AsyncStorage from '@react-native-async-storage/async-storage';
import UserAvatar from '../appMentor/UserAvatar';
import {getSadhanaScore, saveSadhanaScore as saveSadhanaScoreRow} from '../database/sadhanaScores';
import {
  completeSadhanaReminder,
  completeManualSadhanaEntry,
  endManualSadhanaSession,
  cancelSadhanaRetry,
  dismissSadhanaNotifications,
  showSadhanaReminderAgain,
  snoozeSadhanaReminder,
  getOldestPendingSadhanaDate,
  getYesterdaySadhanaDate,
  SADHANA_ACTIVE_DATE_KEY,
} from '../notification/notificationService';
import {SADHANA_FIELDS} from './sadhanaFields';
import {uploadSadhanaScore} from '../appMentorBackend/reportMgt';
import {useAppState} from '../contexts/AppStateContext';

const initialValues = saved =>
  Object.fromEntries(
    SADHANA_FIELDS.map(field => {
      const value = saved?.[field.key];
      return [
        field.key,
        field.type === 'yesNo'
          ? typeof value === 'boolean'
            ? value
            : null
          : value == null
            ? ''
            : String(value),
      ];
    }),
  );

const saveSadhanaScore = async (date, score, previous) => {
  const values = Object.fromEntries(
    SADHANA_FIELDS.map(field => [
      field.key,
      field.numeric && score[field.key].trim() !== ''
        ? Number(score[field.key])
        : score[field.key],
    ]),
  );
  const value = {
    ...previous,
    ...values,
    date,
    updatedAt: new Date().toISOString(),
  };
  await saveSadhanaScoreRow(date, value);
};
const snoozeStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '50%',
    gap: 4,
  },
  step: {
    width: 36,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#d8e2ee',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDisabled: {opacity: 0.4},
  stepText: {fontSize: 24, lineHeight: 28, color: '#1976d2'},
  choices: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#e8eef4',
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  choice: {
    flex: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
  },
  selected: {backgroundColor: '#1976d2', elevation: 2},
  choiceText: {color: '#444', fontSize: 14, fontWeight: '600'},
  selectedText: {color: '#fff', fontWeight: '700'},
  disabled: {opacity: 0.45},
});

const FieldLabel = ({label, icon}) => (
  <View style={styles.fieldLabel}>
    <MaterialIcons name={icon || 'check-circle'} size={19} color="#1976d2" />
    <Text style={styles.label}>{label}</Text>
  </View>
);

const Field = ({
  label,
  icon,
  value,
  onChangeText,
  onStartFilling,
  placeholder,
  suffix,
  numeric,
  multiline,
}) => (
  <View style={styles.field}>
    <FieldLabel label={label} icon={icon} />
    <View style={styles.inputRow}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onPressIn={onStartFilling}
        placeholder={placeholder}
        placeholderTextColor="#888"
        keyboardType={
          numeric === 'decimal'
            ? 'decimal-pad'
            : numeric === 'integer'
              ? 'number-pad'
              : 'default'
        }
        multiline={multiline}
        style={[styles.input, multiline && styles.multilineInput]}
      />
      {!!suffix && <Text style={styles.suffix}>{suffix}</Text>}
    </View>
  </View>
);
const SadhanaEntryScreen = ({navigation, route}) => {
  const manualQueue = route?.params?.manualQueue === true;
  const appState = useAppState();
  const closeAllBottomSheets = appState?.closeAllBottomSheets || (() => {});
  const [profile] = useState(() => {
    try {
      return GoogleSignin.getCurrentUser()?.user || null;
    } catch (error) {
      console.warn('Could not load Sadhana profile:', error);
      return null;
    }
  });
  const startedFilling = useRef(false);
  const stopReminderSound = () => {
    if (startedFilling.current) return;
    startedFilling.current = true;
    dismissSadhanaNotifications().catch(error =>
      console.warn('Could not dismiss sadhana reminder:', error),
    );
  };
  const [date, setDate] = useState(route?.params?.date || null);
  const [values, setValues] = useState(() => initialValues());
  const [previousScore, setPreviousScore] = useState(null);
  const [loadingScore, setLoadingScore] = useState(true);
  const [snoozeMinutes, setSnoozeMinutes] = useState(2);
  const [busy, setBusy] = useState(false);
  const retryScheduling = useRef(Promise.resolve());
  const handled = useRef(false);

  // Sadhana is a direct, full-screen destination. This guard covers every
  // entry path: notification, report Fill button, cold-start routing, and a
  // direct navigation action. It also covers sheets that were opened before
  // the route transition began.
  useEffect(() => {
    closeAllBottomSheets();
  }, [closeAllBottomSheets]);

  useEffect(() => {
    if (route?.params?.date) {
      setDate(route.params.date);
      return;
    }
    let active = true;
    getOldestPendingSadhanaDate({includeYesterday: true}).then(async pending => {
      if (!active) return;
      if (pending) {
        await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, pending);
        if (active) setDate(pending);
      } else {
        await dismissSadhanaNotifications();
        if (navigation?.canGoBack?.()) navigation.goBack();
        else BackHandler.exitApp();
      }
    }).catch(error => {
      console.warn('Could not load pending Sadhana date:', error);
      if (active) Alert.alert('Could not load report', 'Please reopen the reminder and try again.');
    });
    return () => { active = false; };
  }, [route?.params?.date]);
  useEffect(() => {
    if (manualQueue) return;
    let away = false;
    const queue = operation => {
      retryScheduling.current = retryScheduling.current
        .then(operation)
        .catch(error => console.warn('Could not update sadhana retry:', error));
    };
    const cancelWhileOpen = () => {
      if (!handled.current && navigation?.isFocused?.() !== false) {
        if (away) startedFilling.current = false;
        away = false;
        queue(async () => {
          if (away || handled.current) return;
          await cancelSadhanaRetry();
        });
      }
    };
    const scheduleAfterLeaving = () => {
      if (!handled.current && !away) {
        away = true;
        queue(() => {
          if (!handled.current && away) return showSadhanaReminderAgain();
        });
      }
    };
    cancelWhileOpen();
    const appState = AppState.addEventListener('change', state => {
      if (state === 'background') scheduleAfterLeaving();
      else if (state === 'active' && away) cancelWhileOpen();
    });
    const unsubscribeBlur = navigation?.addListener?.('blur', scheduleAfterLeaving);
    const unsubscribeFocus = navigation?.addListener?.('focus', cancelWhileOpen);
    return () => {
      appState.remove();
      unsubscribeBlur?.();
      unsubscribeFocus?.();
    };
  }, [navigation, manualQueue]);
  useEffect(() => {
    if (!manualQueue) return;
    return () => {
      endManualSadhanaSession().catch(error =>
        console.warn('Could not restore Sadhana reminders:', error),
      );
    };
  }, [manualQueue]);
  useEffect(() => {
    if (!date) return;
    let active = true;
    setLoadingScore(true);
    getSadhanaScore(date)
      .then(saved => {
        if (!active) return;
        setPreviousScore(saved);
        setValues(initialValues(saved));
        setLoadingScore(false);
      })
      .catch(() => {
        if (active)
          Alert.alert(
            'Could not load score',
            'Please reopen the reminder and try again.',
          );
      });
    return () => {
      active = false;
    };
  }, [date]);
  useEffect(() => {
    if (manualQueue) return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => true,
    );
    return () => subscription.remove();
  }, [manualQueue]);
  const isValidNumber = (value, integer = false) => {
    const text = value.trim();
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return false;
    const number = Number(text);
    return (
      Number.isFinite(number) &&
      number >= 0 &&
      (!integer || Number.isInteger(number))
    );
  };
  const canSave =
    !loadingScore &&
    SADHANA_FIELDS.every(field => {
      const value = values[field.key];
      if (field.type === 'yesNo')
        return field.required === false || typeof value === 'boolean';
      if (!value.trim()) return field.required === false;
      return (
        !field.numeric || isValidNumber(value, field.numeric === 'integer')
      );
    });
  const close = () => {
    if (navigation?.canGoBack?.()) navigation.goBack();
    else BackHandler.exitApp();
  };
  const save = async () => {
    if (busy || !canSave) return;
    stopReminderSound();
    setBusy(true);
    handled.current = true;
    try {
      await retryScheduling.current;
      await saveSadhanaScore(date, values, previousScore);
      const nextDate = manualQueue
        ? await completeManualSadhanaEntry(date, route.params.queueStartDate)
        : null;
      if (!manualQueue) await completeSadhanaReminder();
      uploadSadhanaScore({
        ...values,
        date,
        updatedAt: new Date().toISOString(),
      }).catch(error => console.warn('Could not upload Sadhana score:', error));
      if (nextDate) {
        startedFilling.current = false;
        setLoadingScore(true);
        setValues(initialValues());
        setPreviousScore(null);
        setDate(nextDate);
        handled.current = false;
      } else close();
    } catch (error) {
      handled.current = false;
      if (!manualQueue && AppState.currentState === 'background') {
        showSadhanaReminderAgain().catch(retryError => console.warn('Could not show sadhana reminder:', retryError));
      }
      Alert.alert('Could not save', 'Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const snooze = async () => {
    if (busy) return;
    stopReminderSound();
    setBusy(true);
    handled.current = true;
    try {
      await retryScheduling.current;
      await snoozeSadhanaReminder(snoozeMinutes);
      close();
    } catch (error) {
      handled.current = false;
      if (AppState.currentState === 'background') {
        showSadhanaReminderAgain().catch(retryError => console.warn('Could not show sadhana reminder:', retryError));
      }
      Alert.alert(
        'Could not set reminder',
        'Please check alarm access and try again.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}>
          <View style={styles.header}>
            {profile ? <UserAvatar user={profile} size={44} /> : (
              <View style={styles.headerIcon}>
                <MaterialIcons name="person" size={25} color="#1976d2" />
              </View>
            )}
            <View style={styles.headerText}>
              <Text style={styles.title}>Sadhana scores</Text>
              <Text style={styles.date}>{date}{date === getYesterdaySadhanaDate() ? ' (Yesterday)' : ''}</Text>
            </View>
          </View>
        <ScrollView contentContainerStyle={styles.content}>
          {date && date < getYesterdaySadhanaDate() && (
            <View style={styles.pastDateBanner}>
              <MaterialIcons name="info-outline" size={20} color="#a45b0a" />
              <Text style={styles.pastDateBannerText}>
                This Sadhana report is from an earlier day and still needs to be filled.{'\n'}
                <Text style={styles.pastDateBannerHint}>Save to continue to more recent reports.</Text>
              </Text>
            </View>
          )}
          {SADHANA_FIELDS.map(field => {
            const label =
              field.required === false
                ? `${field.label} (optional)`
                : field.label;
            const setValue = value => {
              stopReminderSound();
              setValues(current => ({...current, [field.key]: value}));
            };
            if (field.type === 'yesNo') {
              return (
                <View key={field.key} style={styles.field}>
                  <FieldLabel label={label} icon={field.icon} />
                  <View style={snoozeStyles.choices}>
                    {[true, false].map(value => (
                      <TouchableOpacity
                        key={String(value)}
                        accessibilityRole="radio"
                        accessibilityState={{
                          checked: values[field.key] === value,
                        }}
                        onPress={() => setValue(value)}
                        style={[
                          snoozeStyles.choice,
                          values[field.key] === value && snoozeStyles.selected,
                        ]}>
                        <Text
                          style={[
                            snoozeStyles.choiceText,
                            values[field.key] === value &&
                              snoozeStyles.selectedText,
                          ]}>
                          {value ? 'Yes' : 'No'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              );
            }
            return (
              <Field
                key={field.key}
                label={label}
                icon={field.icon}
                value={values[field.key]}
                onChangeText={setValue}
                onStartFilling={stopReminderSound}
                placeholder={field.placeholder}
                suffix={field.suffix}
                numeric={field.numeric}
                multiline={field.multiline}
              />
            );
          })}
        </ScrollView>
          <View style={styles.actionsRow}>
          {manualQueue ? (
            <TouchableOpacity onPress={close} disabled={busy} style={[styles.laterButton, styles.manualCancelButton]}>
              <Text style={styles.laterText}>Cancel</Text>
            </TouchableOpacity>
          ) : <View style={snoozeStyles.row}>
            <TouchableOpacity
              accessibilityLabel="Decrease snooze time"
              disabled={busy || snoozeMinutes <= 2}
              onPress={() => setSnoozeMinutes(value => Math.max(2, value - 2))}
              style={[snoozeStyles.step, (busy || snoozeMinutes <= 2) && snoozeStyles.stepDisabled]}>
              <Text style={snoozeStyles.stepText}>−</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={busy}
              onPress={snooze}
              accessibilityLabel={`Remind me in ${snoozeMinutes} minutes`}
              style={styles.laterButton}>
              <Text style={styles.laterText}>
                Snooze {snoozeMinutes}m
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel="Increase snooze time"
              disabled={busy || snoozeMinutes >= 10}
              onPress={() =>
                setSnoozeMinutes(value => Math.min(10, value + 2))
              }
              style={[snoozeStyles.step, (busy || snoozeMinutes >= 10) && snoozeStyles.stepDisabled]}>
              <Text style={snoozeStyles.stepText}>+</Text>
            </TouchableOpacity>
          </View>}
          <TouchableOpacity
            disabled={busy || !canSave}
            onPress={save}
            style={[styles.saveButton, !canSave && snoozeStyles.disabled]}>
            <Text style={styles.saveText}>Save</Text>
          </TouchableOpacity>
          </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};
const styles = StyleSheet.create({
  flex: {flex: 1},
  container: {flex: 1, backgroundColor: '#f5f5f5'},
  content: {padding: 16, paddingBottom: 24},
  pastDateBanner: {flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff3df', borderRadius: 10, padding: 12, marginBottom: 14},
  pastDateBannerText: {flex: 1, color: '#824b0b', fontSize: 13, fontWeight: '600'},
  pastDateBannerHint: {fontSize: 11, fontWeight: '400'},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  headerIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#e3f0fc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {flex: 1, marginLeft: 10, marginRight: 6},
  title: {
    fontSize: 14,
    color: '#4b5563',
    fontWeight: '700',
  },
  date: {fontSize: 16, lineHeight: 23, color: '#1565c0', fontWeight: '800'},
  field: {flexDirection: 'row', alignItems: 'center', marginBottom: 10},
  label: {flex: 1, fontSize: 14, fontWeight: '700', color: '#444'},
  fieldLabel: {width: '44%', paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 6},
  inputRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fafafa',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#ddd',
  },
  input: {
    flex: 1,
    minHeight: 42,
    paddingHorizontal: 12,
    color: '#333',
    fontSize: 16,
  },
  suffix: {color: '#616161', paddingRight: 15},
  multilineInput: {
    minHeight: 48,
    textAlignVertical: 'top',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  saveButton: {
    width: '30%',
    backgroundColor: '#1976d2',
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 18,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 9,
  },
  saveText: {color: '#fff', fontSize: 15, fontWeight: '800'},
  manualCancelButton: {flex: 0, width: '50%'},
  laterButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e3f0fc',
    borderRadius: 12,
    paddingHorizontal: 2,
  },
  laterText: {color: '#1976d2', fontSize: 15, fontWeight: '600', textAlign: 'center'},
});
export default SadhanaEntryScreen;
