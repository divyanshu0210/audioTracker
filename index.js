import 'react-native-url-polyfill/auto';
import {AppRegistry} from 'react-native';
import App from './src/App';
import {name as appName} from './app.json';
import "./src/appNotification/appFCMNotification/firebase-messaging.js"; 
import notifee from '@notifee/react-native';
import {handleSadhanaNotificationEvent, handleTransferNotificationAction} from './src/notification/notificationService';
import {registerTransferForegroundService} from './src/backgroundService/backgroundDownloadService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {EventType} from '@notifee/react-native';
import SadhanaEntryScreen from './src/sadhanaReminder/SadhanaEntryScreen';

notifee.onBackgroundEvent(async event => {
  if (event.type === EventType.PRESS && ['open-sadhana', 'open-sadhana-screen'].includes(event.detail.pressAction?.id)) {
    await AsyncStorage.setItem('sadhana-reminder-open-pending', '1');
  }
  await handleTransferNotificationAction(event);
  await handleSadhanaNotificationEvent(event);
});
notifee.onForegroundEvent(event => {
  handleSadhanaNotificationEvent(event).catch(error =>
    console.warn('Could not reschedule dismissed sadhana reminder:', error),
  );
});
registerTransferForegroundService();

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('SadhanaReminder', () => SadhanaEntryScreen);
