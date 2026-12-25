import {NativeModules} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import useDbStore from '../database/dbStore';
import {configureGoogleSignin} from '../auth/tokenManager';
import {
  attemptRestore,
  hasRestoreCheckCompleted,
  loadPendingBackups,
} from '../backupRestore/restoreManager';
import {repairAllDeviceFiles} from '../utils/fileIdentity';
import useRestoreStore from '../backupRestore/restoreStore';
import {downloadSanskritModel, reportModelProgress} from '../verses/modelDownload';

const {AppSetup} = NativeModules;

export const runAppSetup = async ({token, userId, restore, downloadModel}) => {
  let success = false;
  let errorMessage = null;
  try {
    if (userId) await AsyncStorage.setItem('userId', userId);
    configureGoogleSignin();

    if (restore) {
      await useDbStore.getState().initDb(userId);
      if (!(await hasRestoreCheckCompleted(userId))) {
        const backups = await loadPendingBackups(userId);
        if (!backups) throw new Error('Saved restore files are unavailable');
        await attemptRestore({user: {id: userId}}, backups, percent => {
          AppSetup?.updateSetupProgress(token, 'restore', percent, percent, 100);
        });
      }
      try {
        await repairAllDeviceFiles();
      } catch (error) {
        console.warn('[Setup] Post-restore file repair failed:', error?.message);
      }
    }

    if (downloadModel) {
      await downloadSanskritModel(token, (read, total) =>
        reportModelProgress(token, read, total),
      );
    }
    success = true;
  } catch (error) {
    errorMessage = error?.message || 'App setup failed';
    console.error('[Setup] Setup phase failed:', error);
  } finally {
    AppSetup?.finishSetup(token, success, errorMessage);
  }
  if (!success) throw new Error(errorMessage || 'App setup failed');
  if (restore) useRestoreStore.getState().notifyComplete();
};
