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
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  completeSadhanaReminder,
  cancelSadhanaRetry,
  dismissSadhanaNotifications,
  showSadhanaReminderAgain,
  snoozeSadhanaReminder,
} from '../notification/notificationService';

// Add fields here. Use a unique, stable key, type 'text' or 'yesNo', and
// required: false for optional fields. Text fields can also specify numeric:
// 'integer' or 'decimal', a placeholder, suffix, and multiline. Set icon to
// a MaterialIcons name; new fields without one use a default icon.
const SADHANA_FIELDS = [
  {key: 'wakebefore', label: 'WakeUp before 4am', type: 'yesNo', icon: 'wb-sunny'},
  {key: 'fullMorningProgram', label: 'Full Morning Program', type: 'yesNo', icon: 'groups'},
  {
    key: 'chantingRounds',
    label: 'Chanting rounds',
    icon: 'self-improvement',
    type: 'text',
    numeric: 'integer',
    placeholder: 'e.g. 16',
    suffix: 'rounds',
  },
  {key: 'japaCompletebefore', label: 'Japa before 10am', type: 'yesNo', icon: 'schedule'},
  {key: 'mangalArati', label: 'Mangal Arati', type: 'yesNo', icon: 'flare'},
  {key: 'morningClass', label: 'Morning Class', type: 'yesNo', icon: 'hearing'},
  {
    key: 'bookReading',
    label: 'SP Books Pathan',
    icon: 'menu-book',
    type: 'text',
    numeric: 'decimal',
    placeholder: 'e.g. 1.5',
    suffix: 'hours',
  },
  {
    key: 'personalHearing',
    label: 'Personal Hearing',
    icon: 'headphones',
    type: 'text',
    numeric: 'decimal',
    placeholder: 'e.g. 1.5',
    suffix: 'hours',
  },
  {
    key: 'studyHours',
    label: 'Study',
    icon: 'book',
    type: 'text',
    numeric: 'decimal',
    placeholder: 'e.g. 1.5',
    suffix: 'hours',
  },
  {
    key: 'sevaHours',
    label: 'Seva',
    icon: 'favorite',
    type: 'text',
    numeric: 'decimal',
    placeholder: 'e.g. 2',
    suffix: 'hours',
  },
  {key: 'sleepbefore', label: 'Sleep before 10pm', type: 'yesNo', icon: 'bedtime'},
  {
    key: 'notes',
    label: 'Notes',
    icon: 'notes',
    type: 'text',
    required: false,
    placeholder: 'Add a note',
    multiline: true,
  },
];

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

const keyFor = async date =>
  `sadhana-score:${(await AsyncStorage.getItem('userId')) || 'local'}:${date}`;
const getSadhanaScore = async date => {
  const raw = await AsyncStorage.getItem(await keyFor(date));
  return raw ? JSON.parse(raw) : null;
};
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
  await AsyncStorage.setItem(await keyFor(date), JSON.stringify(value));
};
const todayKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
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
  const startedFilling = useRef(false);
  const stopReminderSound = () => {
    if (startedFilling.current) return;
    startedFilling.current = true;
    dismissSadhanaNotifications().catch(error =>
      console.warn('Could not dismiss sadhana reminder:', error),
    );
  };
  const date = route?.params?.date || todayKey();
  const [values, setValues] = useState(() => initialValues());
  const [previousScore, setPreviousScore] = useState(null);
  const [loadingScore, setLoadingScore] = useState(true);
  const [snoozeMinutes, setSnoozeMinutes] = useState(2);
  const [busy, setBusy] = useState(false);
  const retryScheduling = useRef(Promise.resolve());
  const handled = useRef(false);
  useEffect(() => {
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
  }, [navigation]);
  useEffect(() => {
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
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => true,
    );
    return () => subscription.remove();
  }, []);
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
      await completeSadhanaReminder();
      close();
    } catch (error) {
      handled.current = false;
      if (AppState.currentState === 'background') {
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
            <View style={styles.headerIcon}>
              <MaterialIcons name="self-improvement" size={25} color="#1976d2" />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.title}>Sadhana scores</Text>
              <Text style={styles.date}>{date}</Text>
            </View>
          </View>
        <ScrollView contentContainerStyle={styles.content}>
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
          <View style={snoozeStyles.row}>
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
          </View>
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
  headerText: {flex: 1, marginLeft: 12},
  title: {
    fontSize: 23,
    lineHeight: 28,
    color: '#333',
    fontWeight: '800',
  },
  date: {fontSize: 13, color: '#616161', marginTop: 2},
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
