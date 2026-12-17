import 'react-native-url-polyfill/auto';
import {AppRegistry} from 'react-native';
import App from './src/App';
import {name as appName} from './app.json';
import "./src/appNotification/appFCMNotification/firebase-messaging.js"; 
import notifee from '@notifee/react-native';
import {handleSadhanaNotificationEvent, handleTransferNotificationAction, getOldestPendingSadhanaDate, SADHANA_ACTIVE_DATE_KEY, recoverSadhanaAfterBoot} from './src/notification/notificationService';
import {registerTransferForegroundService} from './src/backgroundService/backgroundDownloadService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {EventType} from '@notifee/react-native';
import SadhanaEntryScreen from './src/sadhanaReminder/SadhanaEntryScreen';

notifee.onBackgroundEvent(async event => {
  if (event.type === EventType.PRESS && ['open-sadhana', 'open-sadhana-screen'].includes(event.detail.pressAction?.id)) {
    await AsyncStorage.setItem('sadhana-reminder-open-pending', '1');
    const date = await getOldestPendingSadhanaDate({includeYesterday: true});
    if (date) await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, date);
  }
  await handleTransferNotificationAction(event);
  await handleSadhanaNotificationEvent(event);
});

AppRegistry.registerHeadlessTask('SadhanaBoot', () => recoverSadhanaAfterBoot);
notifee.onForegroundEvent(event => {
  handleSadhanaNotificationEvent(event).catch(error =>
    console.warn('Could not reschedule dismissed sadhana reminder:', error),
  );
});
registerTransferForegroundService();

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('SadhanaReminder', () => SadhanaEntryScreen);
