import 'react-native-url-polyfill/auto';
import {AppRegistry, NativeModules} from 'react-native';
import App from './src/App';
import {name as appName} from './app.json';
import "./src/appNotification/appFCMNotification/firebase-messaging.js"; 
import notifee from '@notifee/react-native';
import {handleSadhanaNotificationEvent, handleTransferNotificationAction, getOldestPendingSadhanaDate, SADHANA_ACTIVE_DATE_KEY, recoverSadhanaAfterBoot} from './src/notification/notificationService';
import {registerTransferForegroundService} from './src/backgroundService/backgroundDownloadService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {EventType} from '@notifee/react-native';
import SadhanaEntryScreen from './src/sadhanaReminder/SadhanaEntryScreen';
import {runAppSetup} from './src/backgroundService/setupWorkerTask';

notifee.onBackgroundEvent(async event => {
  if (event.type === EventType.PRESS && ['open-sadhana', 'open-sadhana-screen'].includes(event.detail.pressAction?.id)) {
    await AsyncStorage.setItem('sadhana-reminder-open-pending', '1');
    const date = await getOldestPendingSadhanaDate({includeYesterday: true});
    if (date) await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, date);
  }
  await handleTransferNotificationAction(event);
  await handleSadhanaNotificationEvent(event);
});

AppRegistry.registerHeadlessTask('SadhanaBoot', () => async ({token}) => {
  let success = false;
  try {
    // No signed-in account means there is no configured reminder to restore.
    success = !(await AsyncStorage.getItem('userId')) || await recoverSadhanaAfterBoot();
  } catch (error) {
    console.warn('Sadhana boot recovery failed:', error);
  } finally {
    NativeModules.AlarmPermissionModule?.finishSadhanaBootRecovery(token, success);
  }
});

AppRegistry.registerHeadlessTask('AppSetupTask', () => runAppSetup);
notifee.onForegroundEvent(event => {
  handleSadhanaNotificationEvent(event).catch(error =>
    console.warn('Could not reschedule dismissed sadhana reminder:', error),
  );
});
registerTransferForegroundService();

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent('SadhanaReminder', () => SadhanaEntryScreen);
