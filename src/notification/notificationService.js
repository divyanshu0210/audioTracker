import notifee, {AndroidImportance, EventType, RepeatFrequency, TriggerType} from '@notifee/react-native';
import {NativeModules, Platform, ToastAndroid} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {Linking} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {getDriveCopyId} from '../database/sharedDriveCopies';
import {driveFileLink} from '../Linking/utils/shareLink';
import {SADHANA_FIELDS} from '../sadhanaReminder/sadhanaFields';
import {getSadhanaScore} from '../database/sadhanaScores';
import {isRestoreComplete} from '../backupRestore/restoreManager';

const uploadChannelId = 'device-upload';
const uploadReadyChannelId = 'device-upload-ready';
let uploadNotificationReady;
let uploadReadyNotificationReady;

const getUploadNotificationId = itemId => `device-upload-${itemId}`;
const getUploadReadyNotificationId = itemId => `device-upload-ready-${itemId}`;
const SADHANA_DAILY_ID = 'sadhana-daily-reminder';
const SADHANA_SNOOZE_ID = 'sadhana-snooze-reminder';
const SADHANA_ACTIVITY = 'com.audiotracker.SadhanaReminderActivity';
const SADHANA_VERSION_KEY = 'sadhana-reminder-notification-version';
export const SADHANA_ACTIVE_DATE_KEY = 'sadhana-active-date';
const SADHANA_START_DATE_KEY = 'sadhana-reminder-start-date';
const SADHANA_VERSION = '8';
let manualSadhanaSession = null;

// A silent channel leaves alarm playback entirely to SadhanaAlarmService.
const sadhanaChannel = () =>
  notifee.createChannel({id: 'sadhana-alarm-silent-v4', name: 'Sadhana alarms', importance: AndroidImportance.HIGH});

const sadhanaNotification = (id, channelId) => ({
  id,
  title: 'Time to record your sadhana',
  body: 'Tap to record your Sadhana for the previous day.',
  data: {type: 'sadhana-reminder'},
  android: {
    channelId,
    pressAction: {id: 'open-sadhana-screen', launchActivity: SADHANA_ACTIVITY},
    fullScreenAction: {id: 'open-sadhana-screen', launchActivity: SADHANA_ACTIVITY},
    category: 'alarm',
    autoCancel: false,
  },
});

const todayKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const addDate = (date, days) => {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + days);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
};

export const getYesterdaySadhanaDate = () => addDate(todayKey(), -1);

const getScore = async date => {
  return getSadhanaScore(date);
};

const isScoreComplete = score =>
  score && SADHANA_FIELDS.filter(field => field.required !== false).every(field => {
    const value = score[field.key];
    return field.type === 'yesNo'
      ? typeof value === 'boolean'
      : value !== null && value !== undefined && String(value).trim() !== '';
  });

const hasReminderTimePassed = async () => {
  const saved = await AsyncStorage.getItem('sadhana-reminder-time');
  const {hour = 21, minute = 30} = saved ? JSON.parse(saved) : {};
  const now = new Date();
  const scheduled = new Date(now);
  scheduled.setHours(hour, minute, 0, 0);
  return now >= scheduled;
};

export const getOldestPendingSadhanaDate = async ({includeYesterday = false, startDate} = {}) => {
  const yesterday = getYesterdaySadhanaDate();
  const configuredStart = (await AsyncStorage.getItem(SADHANA_START_DATE_KEY)) || yesterday;
  const start = startDate && startDate < configuredStart ? startDate : configuredStart;
  if (start > yesterday) return null;

  const yesterdayIsDue = includeYesterday || await hasReminderTimePassed();
  for (let date = start; date <= yesterday; date = addDate(date, 1)) {
    if (date === yesterday && !yesterdayIsDue) break;
    if (!isScoreComplete(await getScore(date))) return date;
  }
  return null;
};

export async function showNextPendingSadhanaReminder({includeYesterday = false} = {}) {
  const date = await getOldestPendingSadhanaDate({includeYesterday});
  if (!date) {
    await AsyncStorage.removeItem(SADHANA_ACTIVE_DATE_KEY);
    return false;
  }
  // A recovered overdue card replaces any stale snooze trigger. The daily
  // schedule remains untouched, so changing the queue never changes tomorrow's
  // configured reminder time.
  const displayed = await notifee.getDisplayedNotifications();
  const dailyIsAlreadyDisplayed = displayed.some(
    item => item.notification?.id === SADHANA_DAILY_ID,
  );
  if (!dailyIsAlreadyDisplayed) await cancelSadhanaRetry();
  const channelId = await sadhanaChannel();
  await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, date);
  await notifee.displayNotification({
    ...sadhanaNotification(dailyIsAlreadyDisplayed ? SADHANA_DAILY_ID : SADHANA_SNOOZE_ID, channelId),
    body: `Complete your Sadhana for ${date}.`,
    data: {type: 'sadhana-reminder', date},
  });
  return true;
}

export async function dismissSadhanaNotifications() {
  if (Platform.OS === 'android') {
    await NativeModules.AlarmPermissionModule?.stopSadhanaAlarm?.();
  }
  await Promise.all([
    notifee.cancelDisplayedNotification(SADHANA_DAILY_ID),
    notifee.cancelDisplayedNotification(SADHANA_SNOOZE_ID),
  ]);
}

async function scheduleSadhanaRetry(minutes) {
  const channelId = await sadhanaChannel();
  const date = (await AsyncStorage.getItem(SADHANA_ACTIVE_DATE_KEY)) || getYesterdaySadhanaDate();
  await notifee.createTriggerNotification({
    ...sadhanaNotification(SADHANA_SNOOZE_ID, channelId),
    body: `Complete your Sadhana for ${date}.`,
    data: {type: 'sadhana-reminder', date},
  }, {
    type: TriggerType.TIMESTAMP,
    timestamp: Date.now() + minutes * 60 * 1000,
    alarmManager: {allowWhileIdle: true},
  });
  if (Platform.OS === 'android') {
    ToastAndroid.show(`Sadhana reminder set for ${minutes} minutes`, ToastAndroid.SHORT);
  }
}

export async function snoozeSadhanaReminder(minutes) {
  await scheduleSadhanaRetry(minutes);
  await dismissSadhanaNotifications();
}

export async function cancelSadhanaRetry() {
  const triggers = await notifee.getTriggerNotifications();
  if (triggers.some(item => item.notification?.id === SADHANA_SNOOZE_ID || item.id === SADHANA_SNOOZE_ID)) {
    await notifee.cancelTriggerNotification(SADHANA_SNOOZE_ID);
  }
}

export async function showSadhanaReminderAgain() {
  const channelId = await sadhanaChannel();
  const date = await getOldestPendingSadhanaDate({includeYesterday: true});
  if (!date) return;
  await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, date);
  await notifee.displayNotification({
    ...sadhanaNotification(SADHANA_SNOOZE_ID, channelId),
    body: `Complete your Sadhana for ${date}.`,
    data: {type: 'sadhana-reminder', date},
  });
  if (Platform.OS === 'android') {
    ToastAndroid.show('Sadhana reminder shown again', ToastAndroid.SHORT);
  }
}

export async function handleSadhanaNotificationEvent({type, detail}) {
  if (detail?.notification?.data?.type !== 'sadhana-reminder') return;
  if (manualSadhanaSession) {
    await dismissSadhanaNotifications();
    return;
  }
  if (type === EventType.DELIVERED && Platform.OS === 'android') {
    const date = await getOldestPendingSadhanaDate({includeYesterday: true});
    if (!date) {
      await dismissSadhanaNotifications();
      return;
    }
    await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, date);
    await NativeModules.AlarmPermissionModule?.startSadhanaAlarm?.(detail.notification.id);
  } else if (type === EventType.DISMISSED) {
    if (Platform.OS === 'android') await NativeModules.AlarmPermissionModule?.stopSadhanaAlarm?.();
    await showSadhanaReminderAgain();
  }
}

export async function beginManualSadhanaSession() {
  const triggers = await notifee.getTriggerNotifications();
  const snooze = triggers.find(item => (item.notification?.id || item.id) === SADHANA_SNOOZE_ID);
  manualSadhanaSession = {snooze};
  try {
    await cancelSadhanaRetry();
    await dismissSadhanaNotifications();
    const saved = await AsyncStorage.getItem('sadhana-reminder-time');
    if (!(await scheduleSadhanaReminder({... (saved ? JSON.parse(saved) : {}), skipToday: true}))) {
      throw new Error('Could not pause today’s reminder');
    }
  } catch (error) {
    try {
      await endManualSadhanaSession();
    } catch (restoreError) {
      console.warn('Could not restore Sadhana reminders:', restoreError);
    }
    throw error;
  }
}

export async function endManualSadhanaSession() {
  const session = manualSadhanaSession;
  if (!session) return;
  manualSadhanaSession = null;
  const saved = await AsyncStorage.getItem('sadhana-reminder-time');
  if (!(await scheduleSadhanaReminder(saved ? JSON.parse(saved) : undefined))) {
    throw new Error('Could not restore the daily reminder');
  }
  const pending = await getOldestPendingSadhanaDate();
  if (!pending) return;
  if (session.snooze?.trigger?.timestamp > Date.now()) {
    await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, pending);
    await notifee.createTriggerNotification({
      ...session.snooze.notification,
      body: `Complete your Sadhana for ${pending}.`,
      data: {...session.snooze.notification.data, date: pending},
    }, session.snooze.trigger);
  } else {
    await showNextPendingSadhanaReminder();
  }
}

export async function completeSadhanaReminder() {
  await cancelSadhanaRetry();
  await dismissSadhanaNotifications();
  await showNextPendingSadhanaReminder({includeYesterday: true});
}

// Manual catch-up advances inside the entry screen instead of showing another
// full-screen notification between cards.
export async function completeManualSadhanaEntry(date, startDate) {
  if ((await AsyncStorage.getItem(SADHANA_ACTIVE_DATE_KEY)) === date) {
    await cancelSadhanaRetry();
    await dismissSadhanaNotifications();
  }
  const next = await getOldestPendingSadhanaDate({includeYesterday: true, startDate});
  if (next) await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, next);
  else await AsyncStorage.removeItem(SADHANA_ACTIVE_DATE_KEY);
  return next;
}

export const canScheduleExactAlarms = () => {
  if (Platform.OS !== 'android') return true;
  return Boolean(NativeModules.AlarmPermissionModule?.canScheduleExactAlarms?.());
};

export const canUseSadhanaFullScreen = () => {
  if (Platform.OS !== 'android' || Platform.Version < 34) return true;
  return Boolean(NativeModules.AlarmPermissionModule?.canUseFullScreenIntent?.());
};

export const openSadhanaFullScreenSettings = async () => {
  const nativeModule = NativeModules.AlarmPermissionModule;
  if (!nativeModule?.openFullScreenIntentSettings) {
    throw new Error('Full-screen permission settings are unavailable. Rebuild the app.');
  }
  await nativeModule.openFullScreenIntentSettings();
};

export const openExactAlarmSettings = async () => {
  if (Platform.OS !== 'android') return;
  const nativeModule = NativeModules.AlarmPermissionModule;
  if (nativeModule?.openExactAlarmSettings) {
    await nativeModule.openExactAlarmSettings();
    return;
  }

  // Fallback for an APK built before the custom native module was added.
  // This still opens Android's exact-alarm settings page, but the APK must be
  // rebuilt to include SCHEDULE_EXACT_ALARM for the permission to be grantable.
  await notifee.openAlarmPermissionSettings();
};

const ensureUploadChannel = () => {
  if (!uploadNotificationReady) {
    uploadNotificationReady = notifee
      .requestPermission()
      .then(() =>
        notifee.createChannel({
          id: uploadChannelId,
          name: 'Device file uploads',
          importance: AndroidImportance.LOW,
        }),
      );
  }
  return uploadNotificationReady;
};

const ensureUploadReadyChannel = () => {
  if (!uploadReadyNotificationReady) {
    uploadReadyNotificationReady = notifee
      .requestPermission()
      .then(() =>
        notifee.createChannel({
          id: uploadReadyChannelId,
          name: 'Completed uploads',
          importance: AndroidImportance.DEFAULT,
        }),
      );
  }
  return uploadReadyNotificationReady;
};

export async function onDisplayNotification(title, body) {
  try {
    await notifee.requestPermission();

    // Create a channel (required for Android)
    const channelId = await notifee.createChannel({
      id: 'default',
      name: 'Default Channel',
      importance: AndroidImportance.HIGH,
    });

    // Display a notification
    await notifee.displayNotification({
      title: title,
      body: body,
      android: {
        channelId,
        pressAction: {
          id: 'open-notifications', // Unique ID for the press action
          launchActivity: 'default', // Ensures the app opens
        },
      },
    });
  } catch (error) {
    console.error('Notification error:', error);
  }
}

export async function scheduleSadhanaReminder({hour = 10, minute = 0, skipToday = false} = {}) {
  try {
    await notifee.requestPermission();
    const channelId = await sadhanaChannel();
    const next = new Date(); next.setHours(hour, minute, 0, 0);
    if (skipToday || next.getTime() <= Date.now() || !(await getOldestPendingSadhanaDate({includeYesterday: true}))) next.setDate(next.getDate() + 1);
    await notifee.createTriggerNotification(sadhanaNotification(SADHANA_DAILY_ID, channelId), {type: TriggerType.TIMESTAMP, timestamp: next.getTime(), repeatFrequency: RepeatFrequency.DAILY, alarmManager: true});
    await AsyncStorage.setItem('sadhana-reminder-time', JSON.stringify({hour, minute}));
    if (!(await AsyncStorage.getItem(SADHANA_START_DATE_KEY))) {
      await AsyncStorage.setItem(SADHANA_START_DATE_KEY, getYesterdaySadhanaDate());
    }
    await AsyncStorage.setItem(SADHANA_VERSION_KEY, SADHANA_VERSION);
    return true;
  } catch (error) { console.warn('Could not schedule sadhana reminder:', error?.message || error); }
  return false;
}

export async function ensureSadhanaReminder() {
  try {
    const triggers = await notifee.getTriggerNotifications();
    const existing = triggers.find(item => item.notification?.id === 'sadhana-daily-reminder' || item.id === 'sadhana-daily-reminder');
    const version = await AsyncStorage.getItem(SADHANA_VERSION_KEY);
    if (version !== SADHANA_VERSION) {
      const start = await AsyncStorage.getItem(SADHANA_START_DATE_KEY);
      const yesterday = getYesterdaySadhanaDate();
      if (!start || start > yesterday) await AsyncStorage.setItem(SADHANA_START_DATE_KEY, yesterday);
      const pendingSnooze = triggers.find(item => item.notification?.id === SADHANA_SNOOZE_ID || item.id === SADHANA_SNOOZE_ID);
      if (pendingSnooze?.trigger?.timestamp > Date.now()) {
        const channelId = await sadhanaChannel();
        const date = await getOldestPendingSadhanaDate({includeYesterday: true});
        if (date) {
          await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, date);
          await notifee.createTriggerNotification({
            ...sadhanaNotification(SADHANA_SNOOZE_ID, channelId),
            body: `Complete your Sadhana for ${date}.`,
            data: {type: 'sadhana-reminder', date},
          }, pendingSnooze.trigger);
        } else await cancelSadhanaRetry();
      }
    }
    if (existing) {
      if (existing.trigger?.timestamp) {
        const date = new Date(existing.trigger.timestamp);
        if (version !== SADHANA_VERSION) {
          await scheduleSadhanaReminder({hour: date.getHours(), minute: date.getMinutes()});
        }
        await AsyncStorage.setItem('sadhana-reminder-time', JSON.stringify({hour: date.getHours(), minute: date.getMinutes()}));
      }
      if (!(await AsyncStorage.getItem(SADHANA_START_DATE_KEY))) {
        await AsyncStorage.setItem(SADHANA_START_DATE_KEY, getYesterdaySadhanaDate());
      }
      await showNextPendingSadhanaReminder();
      return true;
    }
    const saved = await AsyncStorage.getItem('sadhana-reminder-time');
    const scheduled = await scheduleSadhanaReminder(saved ? JSON.parse(saved) : undefined);
    if (scheduled) await showNextPendingSadhanaReminder();
    return scheduled;
  } catch (error) {
    console.warn('Could not ensure sadhana reminder:', error?.message || error);
    return false;
  }
}

// Called by the Android boot headless task. A user id prevents a device that
// has never signed in from creating a reminder before the app is configured.
export async function recoverSadhanaAfterBoot() {
  const userId = await AsyncStorage.getItem('userId');
  // Login owns the initial backup decision and any restore. It will set up
  // the reminder afterwards, using the restored scores.
  if (!userId || !(await isRestoreComplete(userId))) return true;
  return ensureSadhanaReminder();
}

// A notification that stays on screen and is rewritten in place, for work that
// takes a while. Passing the same id is what makes notifee replace the existing
// one instead of stacking a new one per update.
//
// Its own channel, at LOW importance: the default channel is HIGH, which would
// buzz the phone on every progress update. onlyAlertOnce covers the same ground
// for anyone whose channel settings differ, and ongoing stops it being swiped
// away while the work is still running.
export async function showProgressNotification({id, title, body, percent}) {
  try {
    await notifee.requestPermission();

    const channelId = await notifee.createChannel({
      id: 'progress',
      name: 'In progress',
      importance: AndroidImportance.LOW,
    });

    await notifee.displayNotification({
      id,
      title,
      body,
      android: {
        channelId,
        onlyAlertOnce: true,
        ongoing: true,
        progress:
          percent == null
            ? {indeterminate: true}
            : {max: 100, current: percent},
        pressAction: {id: 'default', launchActivity: 'default'},
      },
    });
  } catch (error) {
    console.error('Progress notification error:', error);
  }
}

// Ongoing notifications cannot be dismissed by the user, so whatever posted one
// has to take it down — including on the failure path.
export async function dismissNotification(id) {
  try {
    await notifee.cancelNotification(id);
  } catch (error) {
    console.error('Could not dismiss notification:', error);
  }
}

export async function showUploadReadyNotification({itemId, sourceId, title, driveFileId}) {
  try {
    // Completion must be a new notification. Reusing the ongoing progress ID
    // makes Android silently replace it, and the LOW progress channel suppresses
    // the alert even when the upload has just finished.
    await dismissNotification(getUploadNotificationId(itemId));
    const channelId = await ensureUploadReadyChannel();
    await notifee.displayNotification({
      id: getUploadReadyNotificationId(itemId),
      title: 'Share link ready',
      body: `${title || 'Device file'} is ready to share`,
      data: {
        kind: 'device-upload',
        itemId: String(itemId),
        sourceId: String(sourceId || ''),
        driveFileId: String(driveFileId || ''),
      },
      android: {
        channelId,
        onlyAlertOnce: true,
        ongoing: false,
        actions: [
          {title: 'Copy link', pressAction: {id: 'copy-device-link'}},
          {title: 'Share link', pressAction: {id: 'share-device-link'}},
        ],
        pressAction: {id: 'open-notifications', launchActivity: 'default'},
      },
    });
  } catch (error) {
    console.warn('Could not show upload-ready notification:', error?.message);
  }
}

export async function handleTransferNotificationAction({type, detail}) {
  if (type !== EventType.ACTION_PRESS) return false;
  const actionId = detail?.pressAction?.id;
  const data = detail?.notification?.data || {};
  if (
    (actionId === 'cancel-all-transfers' || actionId === 'cancel-transfers') &&
    (data.kind === 'transfer-service' || data.kind === 'share-transfer')
  ) {
    const {cancelAllTransfers} = await import('../backgroundService/backgroundDownloadService');
    await cancelAllTransfers();
    return true;
  }
  if (
    actionId === 'cancel-transfer-item' &&
    (data.kind === 'transfer-service' || data.kind === 'share-transfer') &&
    data.sourceId
  ) {
    const {cancelTransferItem} = await import('../backgroundService/backgroundDownloadService');
    await cancelTransferItem(data.sourceId);
    return true;
  }
  if (actionId === 'cancel-share-transfer' && data.kind === 'share-transfer') {
    const {cancelPriorityShareTransfer} = await import('../backgroundService/backgroundDownloadService');
    await cancelPriorityShareTransfer();
    return true;
  }
  if (data.kind !== 'device-upload' || !data.itemId) return false;

  const itemId = Number(data.itemId);
  const sourceId = data.sourceId || '';
  if (actionId !== 'copy-device-link' && actionId !== 'share-device-link') {
    return false;
  }
  let driveId = data.driveFileId;
  if (!driveId) {
    try {
      driveId = await getDriveCopyId(itemId);
    } catch (error) {
      console.warn('Could not resolve uploaded Drive link:', error?.message);
      return false;
    }
  }
  if (!driveId) return false;
  const link = driveFileLink(driveId);
  if (actionId === 'copy-device-link') {
    Clipboard.setString(link);
    await onDisplayNotification('Link copied', 'The Drive link is on your clipboard.');
  } else {
    await Linking.openURL(
      `audiotracker://share-device-link?url=${encodeURIComponent(link)}`,
    );
  }
  return true;
}
