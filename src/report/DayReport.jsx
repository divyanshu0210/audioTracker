import React, {useState, useRef, useMemo, useCallback, useEffect} from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  SafeAreaView,
  ScrollView,
} from 'react-native';
import {fetchNotes, getWatchHistoryByDate} from '../database/R';
import NotesListComponent from '../notes/notesListing/NotesListComponent';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import ViewShot from 'react-native-view-shot';
import Share from 'react-native-share';
import useSettingsStore from '../Settings/settingsStore';
import {useAppState} from '../contexts/AppStateContext';
import {fetchWatchHistoryByDatefromBackend} from '../appMentorBackend/reportMgt';
import VideoReportItem from './VideoReportItem';
import SummaryCard from './SummaryCard';
import { useNotesStore } from '../stores/useNotesStore';
import { useShallow } from 'zustand/react/shallow';
import {useFocusEffect, useIsFocused} from '@react-navigation/native';
import {useMenteeRefresh} from '../appMentor/useMenteeStatusRefresh';
import {fetchMenteeNotes} from '../database/menteeNotesDB';
import {
  useMenteeNotesStore,
  useMenteeNotesSync,
} from '../appMentor/menteeNotesSync';
import SadhanaWeeklyReport from './SadhanaWeeklyReport';
import MenteeYouTubeSearches from './MenteeYouTubeSearches';
import {getSadhanaScore} from '../database/sadhanaScores';
import {beginManualSadhanaSession, endManualSadhanaSession, getOldestPendingSadhanaDate, getYesterdaySadhanaDate, SADHANA_ACTIVE_DATE_KEY} from '../notification/notificationService';
import AsyncStorage from '@react-native-async-storage/async-storage';

const DayReport = ({route, navigation}) => {
  const [isLoading, setIsLoading] = useState(true);
  const {date, mentee} = route.params;
  const [videos, setVideos] = useState([]);
  const [menteeNotes, setMenteeNotes] = useState([]);
  const [sadhanaFilled, setSadhanaFilled] = useState(null);
  const [sadhanaRefresh, setSadhanaRefresh] = useState(0);
  const sadhanaDates = useMemo(() => [date], [date]);
  const yesterday = getYesterdaySadhanaDate();
const {notesList, setNotesList} = useNotesStore(
  useShallow(state => ({
    notesList: state.notesList,
    setNotesList: state.setNotesList,
  })),
);
  const [showNotes, setShowNotes] = useState(false);
  const {settings} = useSettingsStore();
  const {userInfo} = useAppState();

  const viewShotRef = useRef();

  const startSadhanaCatchUp = async () => {
    try {
      const oldest = await getOldestPendingSadhanaDate({includeYesterday: true, startDate: date});
      if (!oldest) return;
      await beginManualSadhanaSession();
      await AsyncStorage.setItem(SADHANA_ACTIVE_DATE_KEY, oldest);
      navigation.navigate('SadhanaEntry', {date: oldest, manualQueue: true, queueStartDate: date});
    } catch (error) {
      await endManualSadhanaSession().catch(restoreError =>
        console.warn('Could not restore Sadhana reminders:', restoreError),
      );
      console.warn('Could not open Sadhana catch-up:', error);
    }
  };

  // A mentee's day is assembled on their phone and only reaches the server when
  // their player closes, so what is on screen here goes out of date without
  // anything on this device knowing. Re-read it on every focus - coming back
  // from the player is the likeliest moment for it to have moved - rather than
  // only when the screen is first built.
  const loadVideos = useCallback(async () => {
    const videoList = mentee
      ? await fetchWatchHistoryByDatefromBackend(date, mentee.id)
      : await getWatchHistoryByDate(date);
    setVideos(videoList || []);
  }, [date, mentee?.id]);

  const fetchData = useCallback(async () => {
    try {
      await loadVideos();

      if (mentee?.id) {
        // Read out of mentee_notes, never the shared notesList store: that one
        // also backs the player's notes panel, and BacePlayer clears it on
        // mount. A mentee's notes landing there would surface in the mentor's
        // own player.
        const theirs = await fetchMenteeNotes({
          menteeId: mentee.id,
          date,
          limit: 200,
        });
        setMenteeNotes(theirs || []);
      } else {
        const notes = await fetchNotes({date: date});
        setNotesList(notes || []);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setIsLoading(false);
    }
  }, [loadVideos, date, setNotesList, mentee?.id]);

  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [fetchData]),
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (!mentee) {
        getSadhanaScore(date).then(score => {
          if (active) {
            setSadhanaFilled(Boolean(score));
            setSadhanaRefresh(value => value + 1);
          }
        }).catch(error => console.warn('Could not load Sadhana score:', error));
      }
      return () => { active = false; };
    }, [date, mentee]),
  );

  // And while the mentor simply sits here reading it. Videos only - the notes
  // below are this device's own and cannot change while nobody is typing.
  // Quiet: a failed poll leaves the list that is already on screen.
  // Asks the native worker for this mentee's notes, and hears when it has
  // them. Picking the mentee in the drawer already asked once; this covers
  // coming back to the app, and live pushes while their day is on screen.
  useMenteeNotesSync(mentee);

  // The sync lands asynchronously and usually after this screen has already
  // drawn, so the rows have to be re-read when it finishes rather than only
  // on focus.
  const notesSyncedAt = useMenteeNotesStore(state => state.syncedAt);
  const notesSyncing = useMenteeNotesStore(state => state.syncing);
  useEffect(() => {
    if (!mentee?.id || !notesSyncedAt) return;
    fetchMenteeNotes({menteeId: mentee.id, date, limit: 200})
      .then(rows => setMenteeNotes(rows || []))
      .catch(error =>
        console.warn('Could not read the mentee notes:', error?.message),
      );
  }, [notesSyncedAt, mentee?.id, date]);

  const isFocused = useIsFocused();
  useMenteeRefresh(
    useCallback(() => {
      loadVideos().catch(error =>
        console.warn('Could not refresh the day report:', error?.message ?? error),
      );
    }, [loadVideos]),
    Boolean(mentee?.id) && isFocused,
  );

  // Sort videos by new watch time (descending)
  const sortedVideos = useMemo(() => {
    return [...videos].sort(
      (a, b) => (b.newWatchTimePerDay || 0) - (a.newWatchTimePerDay || 0),
    );
  }, [videos]);

  // Calculate max unfiltered time across all videos (in seconds)
  // const maxUnfilteredTime = useMemo(() => {
  //   return Math.max(...sortedVideos.map(v => v.unfltrdWatchTimePerDay || 0), 0);
  // }, [sortedVideos]);

  // Summed from the rows on screen rather than read from route.params, which
  // is a snapshot the calendar took at the moment it pushed this screen. The
  // list underneath refreshes; the card was left stating the totals from
  // whenever the mentor tapped the day, and the two could disagree in front of
  // them. Same figures either way - the calendar's totals are these per-video
  // fields summed by the server - only these cannot go stale.
  const {totalUnfiltered, totalNew, totalWatch} = useMemo(
    () =>
      videos.reduce(
        (totals, video) => ({
          totalUnfiltered:
            totals.totalUnfiltered + (video.unfltrdWatchTimePerDay || 0),
          totalNew: totals.totalNew + (video.newWatchTimePerDay || 0),
          totalWatch: totals.totalWatch + (video.watchTimePerDay || 0),
        }),
        {totalUnfiltered: 0, totalNew: 0, totalWatch: 0},
      ),
    [videos],
  );

  // Whichever list this day's card is showing, so the count in its header and
  // the rows under it can never disagree.
  const dayNotes = mentee ? menteeNotes : notesList;

  // The fixed scale for all progress bars (max time)
  const progressBarScale = totalUnfiltered;

  const renderVideoItem = ({item, index}) => {
    const totalSeconds = item.watchTimePerDay || 0;
    const newSeconds = item.newWatchTimePerDay || 0;
    const unfilteredSeconds = item.unfltrdWatchTimePerDay || 0;
    const revisedSeconds = totalSeconds - newSeconds;
    const repeatedSeconds = unfilteredSeconds - totalSeconds;
    return (
      <VideoReportItem
        item={item}
        newSeconds={newSeconds}
        unfilteredSeconds={unfilteredSeconds}
        revisedSeconds={revisedSeconds}
        repeatedSeconds={repeatedSeconds}
        progressBarScale={progressBarScale}
        intervals={item.todayIntervals}
      />
    );
  };

  const handleDeleteNoteCallback = noteId => {
    setNotesList(prev => prev.filter(note => note.rowid !== noteId));
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <Text style={{marginTop: 20, textAlign: 'center'}}>Loading...</Text>
      </SafeAreaView>
    );
  }

  const handleShareScreenshot = async () => {
    try {
      const uri = await viewShotRef.current.capture();
      await Share.open({
        url: uri,
        type: 'image/png',
        failOnCancel: false,
        title: 'Share Daily Report',
        message: `Here's my report for ${date}`,
        social: Share.Social.WHATSAPP,
      });
    } catch (error) {
      console.error('Error sharing screenshot:', error);
    }
  };
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.iconButton}>
          <MaterialIcons name={'arrow-back'} size={24} color="black" />
        </TouchableOpacity>
        <Text style={styles.title}>Daily Report for {date}</Text>
        <View style={{flex: 1}} />
        <TouchableOpacity
          onPress={handleShareScreenshot}
          style={styles.shareButton}>
          <MaterialIcons name={'share'} size={24} color="black" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContainer}
        showsVerticalScrollIndicator={false}>
        <ViewShot
          ref={viewShotRef}
          options={{format: 'png', quality: 0.9}}
          style={styles.screenshotContainer}>
          {/* Summary Card */}
          <SummaryCard
            totalUnfiltered={totalUnfiltered}
            totalNew={totalNew}
            totalWatch={totalWatch}
          />

          {/* Videos Card */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>
                Videos ({sortedVideos.length})
              </Text>
            </View>
            <View style={styles.cardContent}>
              <FlatList
                data={sortedVideos}
                keyExtractor={item =>
                  item.id?.toString() || Math.random().toString()
                }
                renderItem={renderVideoItem}
                ListEmptyComponent={
                  <Text style={styles.emptyText}>No videos watched</Text>
                }
                scrollEnabled={false}
              />
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardContent}>
              {!mentee && date > yesterday && sadhanaFilled === false ? (
                <View style={styles.unavailableSadhana}>
                  <Text style={styles.unavailableSadhanaTitle}>Sadhana Scores</Text>
                  <Text style={styles.unavailableSadhanaText}>Today's report will be available tomorrow.</Text>
                </View>
              ) : (
                <SadhanaWeeklyReport
                  dates={sadhanaDates}
                  refreshKey={sadhanaRefresh}
                  heading="Sadhana Scores"
                  daily
                  remoteUserId={mentee?.id}
                  mentorId={userInfo?.id}
                  onFill={!mentee && date <= yesterday && sadhanaFilled === false
                    ? startSadhanaCatchUp
                    : undefined}
                />
              )}
            </View>
          </View>
        </ViewShot>

        {/* Notes Card — the mentor's own notes, or the mentee's read off
            their Drive. Same card, same rows: a note is a note, and the only
            difference is which table it came out of and that someone else's
            cannot be deleted from here. */}
        {(
          <View style={styles.card}>
            <TouchableOpacity
              onPress={() => setShowNotes(!showNotes)}
              style={styles.cardHeader}>
              <View style={{flexDirection: 'row', alignItems: 'center'}}>
                <Text style={styles.cardTitle}>Notes ({dayNotes.length})</Text>
                <MaterialIcons
                  name={showNotes ? 'arrow-drop-down' : 'arrow-right'}
                  size={30}
                  color="#000"
                  style={{marginTop: 1}}
                />
                {/* Only for a mentee's, and only while the worker is
                    actually running. An empty card during a first sync reads
                    as "they have written nothing", which is a different and
                    wrong answer. */}
                {mentee && notesSyncing && (
                  <ActivityIndicator
                    size="small"
                    color="#007AFF"
                    style={{marginLeft: 8}}
                  />
                )}
              </View>
            </TouchableOpacity>
            {showNotes && (
              <View style={styles.cardContent}>
                <NotesListComponent
                  isLoading={false}
                  loadMoreData={() => {}}
                  // The prop wins over the store, which is what keeps a
                  // mentee's notes out of notesList — that one also backs the
                  // player's notes panel, and BacePlayer clears it on mount.
                  notes={mentee ? menteeNotes : undefined}
                  onDeleteNote={mentee ? undefined : handleDeleteNoteCallback}
                  scrollEnabled={false}
                />
              </View>
            )}
          </View>
        )}
        {(mentee?.id || (__DEV__ && !mentee)) && (
          <MenteeYouTubeSearches local={!mentee} menteeId={mentee?.id} mentorId={userInfo?.id} startDate={date} endDate={date} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 10,
    backgroundColor: '#f5f5f5', // Lighter background for contrast
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
  },
  iconButton: {
    paddingRight: 10,
  },
  title: {
    padding: 5,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#000',
  },
  shareButton: {
    paddingHorizontal: 10,
  },
  screenshotContainer: {
    backgroundColor: 'transparent',
  },
  scrollContainer: {
    paddingBottom: 20,
  },

  // Card Styles
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  cardHeader: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#000',
  },
  cardContent: {
    padding: 10,
  },
  unavailableSadhana: {paddingHorizontal: 10, paddingVertical: 8},
  unavailableSadhanaTitle: {fontSize: 13, fontWeight: '700', color: '#333'},
  unavailableSadhanaText: {fontSize: 12, color: '#6b7280', marginTop: 6},

  // Empty state
  emptyText: {
    padding: 15,
    color: '#888',
    textAlign: 'center',
  },
});

export default DayReport;
