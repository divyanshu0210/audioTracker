import {create} from 'zustand';

const useRestoreStore = create((set, get) => ({
  isRestoring: false,
  checkingAvailableBackup: false,
  setCheckingAvailableBackup: val => set({checkingAvailableBackup: val}),

  startRestore: () => {
    set({isRestoring: true});
  },

  setOnComplete: fn => set({_onComplete: fn}),

  notifyComplete: () => {
    const {_onComplete} = get();
    if (_onComplete) {
      set({isRestoring: false});
      _onComplete(); // navigateToMain
    }
  },
}));

export default useRestoreStore;
