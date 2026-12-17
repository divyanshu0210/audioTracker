import React, {createContext, useCallback, useContext, useRef, useState} from 'react';

const AppStateContext = createContext(null);

export const AppStateProvider = ({children}) => {
  const [userInfo, setUserInfo] = useState(null);
  const bottomSheetRef = useRef(null);
  const addNBbottomSheetRef = useRef(null);
  const mentorMenteeRequestBottomSheetRef = useRef(null);
  const continueWatchingSheetRef = useRef(null);

  const closeAllBottomSheets = useCallback(() => {
    bottomSheetRef.current?.close?.();
    addNBbottomSheetRef.current?.close?.();
    mentorMenteeRequestBottomSheetRef.current?.close?.();
    continueWatchingSheetRef.current?.close?.();
  }, []);

  return (
    <AppStateContext.Provider
      value={{
        userInfo,
        setUserInfo,
        bottomSheetRef,
        addNBbottomSheetRef,
        mentorMenteeRequestBottomSheetRef,
        continueWatchingSheetRef,
        closeAllBottomSheets,
      }}>
      {children}
    </AppStateContext.Provider>
  );
};

export const useAppState = () => useContext(AppStateContext);
