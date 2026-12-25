import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  GoogleSignin,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import {configureGoogleSignin} from './tokenManager';
import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  InteractionManager,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import useSettingsStore from '../Settings/settingsStore';
import {ensureModelDownload, getModelDownloadStatus} from '../verses/verseRecognition';
import {syncUserToBackend} from '../appMentorBackend/userMgt';
import {useAppState} from '../contexts/AppStateContext';
import {initUserDatabase} from '../database/UserDatabaseInstance';
import useDbStore from '../database/dbStore';
import {setupFCM} from '../appNotification/appFCMNotification/fcmNotificationService';
import {getOrCreateDefaultNotebookId} from '../database/C';
import useBackupStore from '../stores/backupStore';
import useRestoreStore from '../backupRestore/restoreStore';
import {useNotesStore} from '../stores/useNotesStore';
import LoginPreparationProgress from './LoginPreparationProgress';
import { checkAndPromptRestore } from '../backupRestore/restoreManager';
import {consumePendingRoute, landAfterLogin} from '../handlers/navigationIntent';
import {hasMediaReadPermission} from '../utils/mediaFile';
import notifee from '@notifee/react-native';
import {isAllowed} from '../appNotification/notificationPermission';
import {canScheduleExactAlarms, canUseSadhanaFullScreen, ensureSadhanaReminder} from '../notification/notificationService';
import {hasWalkingPermission} from '../music/useFocusSignals';
import {hideSplashScreen} from '../utils/splashScreen';

const GoogleLoginScreen = ({navigation}) => {
  // Starts true, because the first thing this screen does is look for a
  // session. Starting false meant the sign-in button was painted on the
  // frame before that check began, and anyone already signed in saw an
  // invitation to sign in again on the way past.
  const [isLoading, setIsLoading] = useState(true);
  const [modelStatus, setModelStatus] = useState(null);
  const navigationStarted = useRef(false);

  const {setUserInfo} = useAppState();
  const {initDb} = useDbStore();
  const {initialize: initializeSettings} = useSettingsStore();
  const {appStartupBackupRoutine} = useBackupStore();
  const {isRestoring, checkingAvailableBackup} = useRestoreStore();

  useEffect(() => {
    if (!isRestoring) return undefined;
    let active = true;
    const poll = async () => {
      const status = await getModelDownloadStatus();
      if (active) setModelStatus(status);
    };
    poll();
    const timer = setInterval(poll, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isRestoring]);

  // The native splash is still up at this point, and it is this screen it is
  // covering for. One frame, so it lifts onto something drawn rather than onto
  // the empty root view — and onto the same #18222d it was already showing,
  // which is why the two are kept the same colour.
  //
  // Deliberately not waiting on restoreSession below: that path can raise a
  // restore prompt and a progress bar, and holding a splash over those would
  // hide the one part of launch the user actually needs to see.
  useEffect(() => {
    const frame = requestAnimationFrame(hideSplashScreen);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    configureGoogleSignin();

    const restoreSession = async () => {
      setIsLoading(true);
      try {
        const userInfo = GoogleSignin.getCurrentUser();
        console.log('userInfo', userInfo);
        await handleUserSession(userInfo);
      } catch (error) {
        console.log('Session check error:', error);
      } finally {
        setIsLoading(false);
      }
    };

    restoreSession();
  }, []);

  const signIn = async () => {
    try {
      setIsLoading(true);
      await GoogleSignin.hasPlayServices();
      const response = await GoogleSignin.signIn();

      console.log('Logged in', response?.data?.user);

      if (response?.data.user) {
        await handleUserSession(response?.data, 'signIn');
      }
    } catch (error) {
      setIsLoading(false);
      handleSignInError(error);
    }
  };

  // All three, because the app needs all three — see PermissionGate, which is
  // where they are explained and asked for. This has to agree with the gate's
  // own `satisfied`: anything missing here is a permission the gate would sit
  // waiting on and nobody would ever be sent to it for.
  const hasAllPermissions = async () => {
    try {
      const [media, notifications, activity, sadhana] = await Promise.all([
        hasMediaReadPermission(),
        notifee.getNotificationSettings().then(isAllowed),
        hasWalkingPermission(),
        Promise.resolve(canScheduleExactAlarms()),
      ]);
      return media && notifications && activity && sadhana && canUseSadhanaFullScreen();
    } catch (error) {
      // Unanswerable is not the same as granted, but sending someone to the
      // gate they can satisfy is the better failure: it reads the same two
      // values again and lets them straight through if they are fine.
      console.log('[Login] Could not read permissions:', error?.message);
      return false;
    }
  };

    const navigateToMain = async (userInfo) => {
    // Restore completion can be delivered more than once; only one caller may
    // own the model gate and subsequent navigation.
    if (navigationStarted.current) return;
    navigationStarted.current = true;
    // The restore has just switched isRestoring off, and what comes next is
    // several awaits before the replace: a default notebook, settings, the
    // startup backup routine. With nothing claiming the screen for that
    // stretch it fell through to the sign-in button — an app that finished
    // restoring someone's library and then asked them who they were.
    setIsLoading(true);
    try {
      const defaultNotebookIdValue = await getOrCreateDefaultNotebookId();
      useNotesStore.getState().setDefaultNotebookId(defaultNotebookIdValue);
      await initializeSettings();
      appStartupBackupRoutine();
      const user = userInfo.user ?? userInfo;
      // If a deep link (e.g. the downloads notification) launched the app, land
      // straight on that screen WITHOUT MainApp in the stack, so MainApp's
      // heavy mount/data-loading is skipped entirely. It's built lazily when
      // the user leaves that screen via back (launchedDirectly → goHome).
      const initialNotification = await notifee.getInitialNotification().catch(error => {
        console.warn('Could not read the opening notification:', error);
        return null;
      });
      const pendingSadhana = await AsyncStorage.getItem('sadhana-reminder-open-pending');
      if (pendingSadhana) await AsyncStorage.removeItem('sadhana-reminder-open-pending');
      const notificationRoute = initialNotification?.pressAction?.id === 'open-sadhana' || initialNotification?.notification?.data?.type === 'sadhana-reminder'
        ? 'SadhanaEntry'
        : pendingSadhana ? 'SadhanaEntry' : null;
      const queuedRoute = consumePendingRoute();
      const pendingRoute = notificationRoute || queuedRoute;
      let status = await ensureModelDownload();
      setModelStatus(status);
      let polls = 0;
      while (!status.ready) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        status = await getModelDownloadStatus();
        // If enqueue failed or the work was cancelled/failed, try again. KEEP
        // preserves a worker already running or waiting on constraints.
        if (!status.ready && (!status.state || status.state === 'FAILED' || status.state === 'CANCELLED') && ++polls >= 5) {
          status = await ensureModelDownload();
          polls = 0;
        }
        setModelStatus(status);
      }
      landAfterLogin(navigation, {pendingRoute, user});
      // Restored scores must be available before checking overdue reminders,
      // and the login/restore/model gate should finish before showing one.
      InteractionManager.runAfterInteractions(() => {
        ensureSadhanaReminder().catch(error =>
          console.warn('[Login] Could not prepare Sadhana reminder:', error),
        );
      });
    } catch (e) {
      navigationStarted.current = false;
      console.error('[Login] Post-restore nav error:', e);
      Alert.alert('Error', 'Failed to complete setup. Please restart the app.');
    }
  };

  const handleUserSession = async (userInfo, mode) => {
    if (!userInfo) return;
    await AsyncStorage.setItem('userId', userInfo.user.id);
    await useBackupStore.getState().setNativePreference('userId', userInfo.user.id);
    try {
      // Awaited: initDb builds the schema before it hands the db over, and
      // everything below this line reads from it.
      await initDb(userInfo.user.id);
      await initUserDatabase(userInfo.user.id);

      setUserInfo(userInfo.user);
      mode === 'signIn'
        ? syncUserToBackend(userInfo.user).then(() => setupFCM(userInfo.user))
        : setupFCM(userInfo.user);

      // Permissions before the backup check, not after it.
      //
      // The restore is where a device file's address is at its most broken —
      // every row arrives holding one from another install — and repairing
      // that needs the media permission. Asked for afterwards, the repair
      // had nothing to work with and the library came up full of warnings
      // instead. So the gate goes first, and the restore runs knowing the
      // app can read what it is about to rebuild.
      //
      // The gate hands back to this screen rather than carrying the flow
      // onwards: restoreSession runs again, the session is still there, and
      // this time the check below passes straight through to the restore.
      // One owner for what happens after login, which is this function.
      if (!(await hasAllPermissions())) {
        navigation.replace('PermissionGate');
        return;
      }

      await checkAndPromptRestore(userInfo, navigateToMain);
    } catch (error) {
      console.error('Error handling user session:', error);
      setIsLoading(false);
    }
  };
  const handleSignInError = error => {
    let errorMessage = 'An unknown error occurred. Please try again.';

    switch (error.code) {
      case statusCodes.SIGN_IN_CANCELLED:
        errorMessage = 'You cancelled the sign in process.';
        break;
      case statusCodes.IN_PROGRESS:
        errorMessage = 'Sign in is already in progress.';
        break;
      case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
        errorMessage = 'Google Play services are not available or outdated.';
        break;
    }

    Alert.alert('Problem in sign in', errorMessage);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Image
          source={require('../assets/appIcon.png')}
          style={styles.appIcon}
        />
        <Text style={styles.title}>Welcome To MediaTracker</Text>
        <Text style={styles.subtitle}>
          Your Media, Your Notes, Your Progress
        </Text>
        <Text style={styles.subtitle}>All in One Place!</Text>
        <View style={{marginBottom: 80}} />

        {isLoading || isRestoring || (modelStatus && !modelStatus.ready) ? (
          <View style={styles.loaderContainer}>
            {!modelStatus && !isRestoring && <ActivityIndicator size="large" color="#ffffff" />}
            {checkingAvailableBackup && (
              <Text style={styles.loaderText}>Checking for backups...</Text>
            )}
            {(isRestoring || (modelStatus && !modelStatus.ready)) && (
              <LoginPreparationProgress status={modelStatus || {}} />
            )}
          </View>
        ) : (
          <TouchableOpacity
            style={styles.googleButton}
            onPress={signIn}
            activeOpacity={0.7}>
            <View style={styles.buttonContent}>
              <Text style={styles.googleButtonText}>Sign in with Google</Text>
            </View>
          </TouchableOpacity>
        )}

        <View style={styles.footer}>
          <Text style={styles.footerText}>
            By continuing, you agree to our Terms and Conditions
          </Text>
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#18222d',
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 30,
  },
  appIcon: {
    width: 220,
    height: 220,
    marginBottom: 30,
    borderRadius: 20,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFFFFF',
    marginBottom: 8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 18,
    color: '#DDD',
    marginBottom: 10,
    textAlign: 'center',
  },
  googleButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingVertical: 15,
    paddingHorizontal: 50,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 3,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleButtonText: {
    color: '#4285F4',
    fontSize: 16,
    fontWeight: '600',
  },
  loaderContainer: {
    marginVertical: 20,
    alignItems: 'center',
    width: '100%',
  },
  loaderText: {
    marginTop: 12,
    fontSize: 14,
    color: '#ccc',
    textAlign: 'center',
  },
  footer: {
    marginTop: 30,
    paddingHorizontal: 20,
  },
  footerText: {
    fontSize: 12,
    color: '#ccc',
    textAlign: 'center',
  },
});

export default GoogleLoginScreen;
