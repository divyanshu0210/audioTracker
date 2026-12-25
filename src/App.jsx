// import 'react-native-gesture-handler';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {createDrawerNavigator} from '@react-navigation/drawer';
import {NavigationContainer, useNavigation} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';
import React, {useEffect, useRef} from 'react';
import {
  ActivityIndicator,
  NativeEventEmitter,
  NativeModules,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {MenuProvider} from 'react-native-popup-menu';
import 'react-native-reanimated';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Feather from 'react-native-vector-icons/Feather';
import FontAwesome6 from 'react-native-vector-icons/FontAwesome6';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import GoogleLoginScreen from './auth/GoogleLoginScreen';
import PermissionGate from './auth/PermissionGate';
import CategoryDetailScreen from './categories/CategoryDetailScreen';
import CategoriesView from './categories/CategoriesView';
import AddNotebookBottomSheet from './components/bottomsheets/AddNotebookBottomSheet';
import NoteInfoBottomMenu from './components/bottomsheets/NoteInfoBottomMenu';
import {AppStateProvider, useAppState} from './contexts/AppStateContext';
import useDbStore from './database/dbStore';
import useLinkHandler from './Linking/LinkHandler';
import useSharedContentHandler from './Linking/ShareHandler';
import BacePlayer from './music/BacePlayer';
import NotebookNotesScreen from './StackScreens/NoteBook/NotebookNotesScreen';
import NotesListScreen from './notes/NotesListScreen';
import NotesSectionWithBack from './notes/NotesSectionWithBack';
import RichTextEditor from './notes/richEditor/RichTextEditor';
import DayReport from './report/DayReport';
import SettingsScreen from './Settings/Settings';
import DeviceFilesView from './StackScreens/DeviceFilesView';
import GDriveFolderOverview from './StackScreens/GDriveFolderOverview';
import GoogleDriveViewer from './StackScreens/GoogleDriveViewer';
import IskconFolderViewer from './iskcon/IskconFolderViewer';
import PlaylistView from './StackScreens/PlaylistView';
import HomeScreen from './TabScreens/HomeScreen';
import ProfileTab from './TabScreens/ProfileTab';
import ReportScreen from './report/ReportScreen';
import MenteeList from './appMentor/MenteeList';
import AssignScreen from './appMentor/AssignScreen';
import CreateCategoryModal from './components/modals/CreateCategoryModal';
import CategorySelectionModal from './components/modals/CategorySelectionModal';
import {debugAsyncStorage} from './contexts/utils';
import NotificationList from './appNotification/screens/NotificationList';
import notifee, {AndroidImportance, EventType} from '@notifee/react-native';
import ReportTab from './TabScreens/ReportTab';
import useMentorMenteeStore from './appMentor/useMentorMenteeStore';
import MentorshipRequestBottomSheet from './appMentor/MentorshipRequestBottomSheet';
import {BottomSheetModalProvider} from '@gorhom/bottom-sheet';
import {GlobalBottomSheets} from './components/bottomsheets/GlobalBottomSheets';
import MainHeader from './components/headers/MainHeader';
import SearchWrapper from './Search/SearchWrapper';
import YouTubeSearchScreen from './Search/YouTube/YouTubeSearchScreen';
import YouTubeCollectionScreen from './Search/YouTube/YouTubeCollectionScreen';
import FullHistoryScreen from './history/FullHistoryScreen';
import DownloadsView from './downloads/DownloadsView';
import {initDatabase, resetDatabase} from './database/database';
import BackupExplorerScreen from './Settings/BackupExplorerScreen';
import useBackupStore from './stores/backupStore';
import ItemNotesScreen from './notes/ItemNotesList';
import {VersePanelScreen} from './verses/VersePanel';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {useSelectionStore} from './stores/useSelectionStore';
import {useShallow} from 'zustand/react/shallow';
import GlobalModals from './components/modals/GlobalModals';
import {navigationRef} from './handlers/navigationRef';
import GlobalOverlays from './components/modals/GlobalOverlays';
import GlobalListeners from './handlers/GlobalLinkHandlers';
import {track} from './utils/rerenderTracker';
import SadhanaEntryScreen from './sadhanaReminder/SadhanaEntryScreen';
import ScriptureLibrary from './ScriptureLibrary.jsx';

// const Stack = createStackNavigator();
const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const RootNavigator = track(function RootNavigator() {
  useEffect(() => {
    useBackupStore.getState().initializeEventListeners();
    // Restore any downloads that were queued before the app was killed
    import('./backgroundService/backgroundDownloadService').then(m =>
      m.restoreDownloadState(),
    );
    // Resume an assignment job that was persisted before the app or its
    // screen was closed. Uploads and the final assignment call share the same
    // durable flow.
    import('./appMentor/assignmentQueue').then(async m => {
      if (!(await m.hasPendingAssignment())) return;
      const service = await import('./backgroundService/backgroundDownloadService');
      service.startAssignmentService();
    });
    return () => {
      useBackupStore.getState().cleanupEventListeners();
    };
  }, []);

  return (
    <>
      <Stack.Navigator>
        <Stack.Screen
          name="GoogleLoginScreen"
          component={GoogleLoginScreen}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="MainApp"
          component={MainApp}
          options={{headerShown: false}}
        />
        {/* Between login and MainApp, which is the whole point of it: the
            tabs and everything they mount are never built for someone who
            has not granted the permissions the app runs on. gestureEnabled
            off because a swipe back would be an exit the gate does not
            have; the hardware button is refused inside the screen. */}
        <Stack.Screen
          name="PermissionGate"
          component={PermissionGate}
          options={{headerShown: false, gestureEnabled: false}}
        />

        <Stack.Screen
          name="DayReport"
          component={DayReport}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="NotesSectionWithBack"
          component={NotesSectionWithBack}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="RichTextEditor"
          component={RichTextEditor}
          options={{headerShown: false}}
        />

        <Stack.Screen
          name="GDriveFolderOverview"
          component={GDriveFolderOverview}
        />
        <Stack.Screen
          name="GoogleDriveViewer"
          component={GoogleDriveViewer}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="IskconFolderViewer"
          component={IskconFolderViewer}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="PlaylistView"
          component={PlaylistView}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="NotebookNotesScreen"
          component={NotebookNotesScreen}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="BacePlayer"
          component={BacePlayer} // ← Use the wrapper
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="ItemNotesScreen"
          component={ItemNotesScreen}
          options={({route}) => ({
            headerShown: false,
            presentation: 'formSheet',
            sheetAllowedDetents: [route.params?.detent ?? 0.75],
            contentStyle: {
              backgroundColor: 'white',
            },
            sheetCornerRadius: 20,
            sheetLargestUndimmedDetentIndex: 0,
            sheetExpandsWhenScrolledToEdge: false,
            keyboardHandlingEnabled: true,
          })}
        />
        <Stack.Screen
          name="VersePanelScreen"
          component={VersePanelScreen}
          options={{
            headerShown: false,
            presentation: 'formSheet',
            sheetAllowedDetents: [0.75],
            contentStyle: {backgroundColor: '#0f172a'},
            sheetCornerRadius: 20,
            sheetLargestUndimmedDetentIndex: 0,
            sheetExpandsWhenScrolledToEdge: false,
            keyboardHandlingEnabled: true,
          }}
        />

        <Stack.Screen name="Settings" component={SettingsScreen} />
        <Stack.Screen name="DeviceFilesView" component={DeviceFilesView} />
        <Stack.Screen
          name="NotesListScreen"
          component={NotesListScreen}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="AssignScreen"
          component={AssignScreen}
          options={{headerShown: false}}
        />

        <Stack.Screen
          name="MyReportScreen"
          component={ReportScreen}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="CategoryDetailScreen"
          component={CategoryDetailScreen}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="CategoriesView"
          component={CategoriesView}
          options={{headerShown: false}}
        />

        <Stack.Screen
          name="Notifications"
          component={NotificationList}
          // options={{headerShown: false}}
        />
        <Stack.Screen name="SadhanaEntry" component={SadhanaEntryScreen} options={{headerShown: false, presentation: 'fullScreenModal', gestureEnabled: false}} />

        <Stack.Screen
          name="FullHistoryScreen"
          component={FullHistoryScreen}
          options={{title: 'Watch History'}}
        />
        <Stack.Screen
          name="DownloadsView"
          component={DownloadsView}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="ProfileTab"
          component={ProfileTab}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="SearchWrapper"
          component={SearchWrapper}
          options={{headerShown: false, unmountOnBlur: true}}
        />
        <Stack.Screen
          name="YouTubeSearch"
          component={YouTubeSearchScreen}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="YouTubeCollection"
          component={YouTubeCollectionScreen}
          options={{headerShown: false}}
        />
        <Stack.Screen
          name="BackupExplorerScreen"
          component={BackupExplorerScreen}
          options={{headerShown: false, unmountOnBlur: true}}
        />
      </Stack.Navigator>
    </>
  );
});

// 🔹 Main App (Tabs)
const MainApp = track(function MainApp() {
  return (
    <>
      <MainHeader />
      <Tab.Navigator
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#000',
          tabBarInactiveTintColor: '#999',
          tabBarLabelStyle: {fontSize: 11, fontWeight: '600'},
          tabBarShowLabel: true,
        }}>
        <Tab.Screen
          name="Home"
          component={HomeStack}
          options={{
            tabBarIcon: ({color}) => (
              <MaterialCommunityIcons name="home" size={25} color={color} />
            ),
          }}
        />
        <Tab.Screen
          name="Library"
          component={ScriptureLibrary}
          options={{
            tabBarIcon: ({color, focused}) => (
              <MaterialCommunityIcons
                name={focused ? 'bookshelf' : 'book-open-page-variant-outline'}
                size={23}
                color={color}
              />
            ),
          }}
        />
        <Tab.Screen
          name="Report"
          component={ReportTab}
          options={{
            tabBarIcon: ({color}) => (
              <Ionicons name="stats-chart" size={20} color={color} />
            ),
          }}
        />
      </Tab.Navigator>
    </>
  );
});

// 🔹 Home Stack Navigator (Stack inside Home)
function HomeStack() {
  // useEffect(() => {
  //   const unsubscribe = navigationRef.addListener('tabPress', e => {
  //     // Reset to a specific screen when Home tab is pressed
  //     navigationRef.navigate('Home', {
  //       screen: 'HomeScreen', // <-- name of the screen inside HomeStack
  //     });
  //   });

  //   return unsubscribe;
  // }, []);
  return (
    <Stack.Navigator>
      <Stack.Screen
        name="HomeScreen"
        component={HomeScreen}
        options={{headerShown: false}}
      />
    </Stack.Navigator>
  );
}

// 🔹 Root Stack Navigator (Login + MainApp)
export default App = track(function App() {
  // const {loading} = useDbStore();
  // const {backupRunning, syncRunning} = useBackupStore();
  // const isBackupInProgress = backupRunning || syncRunning;

  // useEffect(() => {
  //   resetDatabase();
  //   initDatabase();

  // }, []);

  return (
    <>
      <AppStateProvider>
        <GestureHandlerRootView>
          <MenuProvider>
            <NavigationContainer ref={navigationRef}>
              <RootNavigator />
              <GlobalModals />
              <GlobalBottomSheets />
              <GlobalListeners />
              <GlobalOverlays />
            </NavigationContainer>
          </MenuProvider>
        </GestureHandlerRootView>
      </AppStateProvider>

      {/* {loading && (
        <View style={styles.overlay}>
          <ActivityIndicator size="large" color="#fff" />
          <Text style={styles.loadingText}>
            {isBackupInProgress ? 'Saving your Progress' : 'Signing out...'}
          </Text>
        </View>
      )} */}
    </>
  );
});

const styles = StyleSheet.create({});
