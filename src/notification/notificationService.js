import notifee, {AndroidImportance, EventType, RepeatFrequency, TriggerType} from '@notifee/react-native';
import {NativeModules, Platform, ToastAndroid} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {Linking} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {getDriveCopyId} from '../database/sharedDriveCopies';
import {driveFileLink} from '../Linking/utils/shareLink';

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
const SADHANA_VERSION = '7';

// A silent channel leaves alarm playback entirely to SadhanaAlarmService.
const sadhanaChannel = () =>
  notifee.createChannel({id: 'sadhana-alarm-silent-v4', name: 'Sadhana alarms', importance: AndroidImportance.HIGH});

const sadhanaNotification = (id, channelId) => ({
  id,
  title: 'Time to record your sadhana',
  body: 'Tap to enter chanting, arati, study and seva for today.',
  data: {type: 'sadhana-reminder'},
  android: {
    channelId,
    pressAction: {id: 'open-sadhana-screen', launchActivity: SADHANA_ACTIVITY},
    fullScreenAction: {id: 'open-sadhana-screen', launchActivity: SADHANA_ACTIVITY},
    category: 'alarm',
    autoCancel: false,
  },
});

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
  await notifee.createTriggerNotification(sadhanaNotification(SADHANA_SNOOZE_ID, channelId), {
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
  await notifee.displayNotification(sadhanaNotification(SADHANA_SNOOZE_ID, channelId));
  if (Platform.OS === 'android') {
    ToastAndroid.show('Sadhana reminder shown again', ToastAndroid.SHORT);
  }
}

export async function handleSadhanaNotificationEvent({type, detail}) {
  if (detail?.notification?.data?.type !== 'sadhana-reminder') return;
  if (type === EventType.DELIVERED && Platform.OS === 'android') {
    await NativeModules.AlarmPermissionModule?.startSadhanaAlarm?.(detail.notification.id);
  } else if (type === EventType.DISMISSED) {
    if (Platform.OS === 'android') await NativeModules.AlarmPermissionModule?.stopSadhanaAlarm?.();
    await showSadhanaReminderAgain();
  }
}

export async function completeSadhanaReminder() {
  await cancelSadhanaRetry();
  await dismissSadhanaNotifications();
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

export async function scheduleSadhanaReminder({hour = 21, minute = 30} = {}) {
  try {
    await notifee.requestPermission();
    const channelId = await sadhanaChannel();
    const next = new Date(); next.setHours(hour, minute, 0, 0);
    if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
    await notifee.createTriggerNotification(sadhanaNotification(SADHANA_DAILY_ID, channelId), {type: TriggerType.TIMESTAMP, timestamp: next.getTime(), repeatFrequency: RepeatFrequency.DAILY, alarmManager: true});
    await AsyncStorage.setItem('sadhana-reminder-time', JSON.stringify({hour, minute}));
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
      const pendingSnooze = triggers.find(item => item.notification?.id === SADHANA_SNOOZE_ID || item.id === SADHANA_SNOOZE_ID);
      if (pendingSnooze?.trigger?.timestamp > Date.now()) {
        const channelId = await sadhanaChannel();
        await notifee.createTriggerNotification(sadhanaNotification(SADHANA_SNOOZE_ID, channelId), pendingSnooze.trigger);
      }
    }
    if (existing) {
      if (existing.trigger?.timestamp) {
        const date = new Date(existing.trigger.timestamp);
        if (version !== SADHANA_VERSION) {
          return scheduleSadhanaReminder({hour: date.getHours(), minute: date.getMinutes()});
        }
        await AsyncStorage.setItem('sadhana-reminder-time', JSON.stringify({hour: date.getHours(), minute: date.getMinutes()}));
      }
      return true;
    }
    const saved = await AsyncStorage.getItem('sadhana-reminder-time');
    return scheduleSadhanaReminder(saved ? JSON.parse(saved) : undefined);
  } catch (error) {
    console.warn('Could not ensure sadhana reminder:', error?.message || error);
    return false;
  }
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
