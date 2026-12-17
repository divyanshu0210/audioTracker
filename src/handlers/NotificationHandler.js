import notifee, {EventType} from '@notifee/react-native';
import { useEffect } from "react";
import {AppState} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { navigationRef } from "./navigationRef";
import {handleTransferNotificationAction} from '../notification/notificationService';
import {setPendingRoute} from './navigationIntent';
import {useAppState} from '../contexts/AppStateContext';

export function NotificationHandler() {
  const {closeAllBottomSheets} = useAppState();

  useEffect(() => {
    const openSadhana = () => {
      // A notification is a direct destination, so remove every global sheet
      // before changing routes.
      closeAllBottomSheets();
      const currentRoute = navigationRef.isReady() && navigationRef.getCurrentRoute()?.name;
      if (!currentRoute || currentRoute === 'GoogleLoginScreen' || currentRoute === 'PermissionGate') {
        setPendingRoute('SadhanaEntry');
      } else if (currentRoute !== 'SadhanaEntry') {
        navigationRef.navigate('SadhanaEntry');
      }
    };
    const resume = AppState.addEventListener('change', async state => {
      if (state !== 'active') return;
      try {
        if (await AsyncStorage.getItem('sadhana-reminder-open-pending')) {
          await AsyncStorage.removeItem('sadhana-reminder-open-pending');
          openSadhana();
        }
      } catch (error) {
        console.warn('Could not open sadhana reminder:', error);
      }
    });
    const unsubscribe = notifee.onForegroundEvent(({type, detail}) => {
      handleTransferNotificationAction({type, detail});
      if (
        type === EventType.PRESS &&
        detail.pressAction?.id === 'open-notifications'
      ) {
        navigationRef.navigate('Notifications');
      }
      if (type === EventType.PRESS && ['open-sadhana', 'open-sadhana-screen'].includes(detail.pressAction?.id)) {
        openSadhana();
      }
    });

    return () => { unsubscribe(); resume.remove(); };
  }, [closeAllBottomSheets]);

  return null;
}
