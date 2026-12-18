import React, {useState, useEffect, useCallback, useRef, useMemo} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import {Calendar} from 'react-native-calendars';
import {generateWatchData} from './utils/ProgressDataCollector';
import {getHourlyWatchMap, getSumOfWatchTimesByDate} from '../database/R';
import {useFocusEffect, useIsFocused} from '@react-navigation/native';
import {SafeAreaView} from 'react-native-safe-area-context';
import WatchTimeChart from './WatchTimeChart';
import WatchTimeHeatGrid from './WatchTimeHeatGrid';
import {ScrollView} from 'react-native-gesture-handler';
import StreakInfo from './StreakInfo';
import useSettingsStore from '../Settings/settingsStore';
import WatchTimePieChart from './WatchTimePieChart';
import WeekReport from './WeekReport';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import WeeklyReportCard from './WeeklyReportCard';
import useMentorMenteeStore from '../appMentor/useMentorMenteeStore';
import {
  fetchHourlyWatchMapFromBackend,
  getMonthlyWatchTimefromBackend,
  getWatchTimefromBackend,
} from '../appMentorBackend/reportMgt';
import {useAppState} from '../contexts/AppStateContext';
import { navigationRef } from '../handlers/navigationRef';
import {useMenteeRefresh} from '../appMentor/useMenteeStatusRefresh';
import DotsLoader from '../components/DotsLoader';
import {getSadhanaScore} from '../database/sadhanaScores';
import {fetchSadhanaScoresFromBackend} from '../appMentorBackend/reportMgt';

const ACHIEVEMENT_BANDS = [
  {min: 100, color: '#1B5E20'}, // Goal crushed
  {min: 75, color: '#47c04dff'}, // On track
  {min: 40, color: '#F9A825'}, // Needs push
  {min: 15, color: '#FB8C00'}, // Behind
  {min: 0, color: '#FF6666'}, // Critical
];

const getAchievementColor = (time, target) => {
  if (!target || target <= 0) return null;

  const percentage = (time / target) * 100;

  const band = ACHIEVEMENT_BANDS.find(b => percentage >= b.min);
  return band?.color ?? null;
};

const CalendarProgress = () => {
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const [data, setData] = useState({});
  const [selectedDate, setSelectedDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [currentWeek, setCurrentWeek] = useState(null);
  const [currentMonth, setCurrentMonth] = useState(
    new Date().toISOString().slice(0, 7),
  ); // YYYY-MM
  const [loading, setLoading] = useState(false);
  // Month data, bucketed by whose it is: {self: {...}, '<menteeId>': {...}}.
  //
  // It used to be keyed by month alone, so a mentee's month could be read back
  // as the mentor's own. Guarding that by simply not caching a mentor's view
  // is what made every month change reload from the network — the loader on
  // each swipe. Bucketing keeps both: no mixing, and travel stays instant once
  // a month has been seen.
  const cache = useRef({});
  const cacheFor = ownerKey => {
    if (!cache.current[ownerKey]) cache.current[ownerKey] = {};
    return cache.current[ownerKey];
  };
  const {settings} = useSettingsStore();
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings; // Keep the ref in sync
  }, [settings]);

  const prevTargetNewWatchTime = useRef(settings.TARGET_NEW_WATCH_TIME);
  const mentee = useMentorMenteeStore(state => state.activeMentee);
  const ownerKey = mentee?.id ?? 'self';
  const {userInfo} = useAppState();
  const [hourlyMap, setHourlyMap] = useState([]);
  const [hourlyLoading, setHourlyLoading] = useState(true);
  const [sadhanaScores, setSadhanaScores] = useState({});
  const hourlyRequestRef = useRef(0);

  const getMonthDates = useCallback(month => {
    const [year, monthNumber] = month.split('-').map(Number);
    const lastDay = new Date(year, monthNumber, 0).getDate();
    return Array.from({length: lastDay}, (_, index) =>
      `${year}-${String(monthNumber).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`,
    );
  }, []);

  const loadSadhanaScores = useCallback(async () => {
    const dates = getMonthDates(currentMonth);
    try {
      if (mentee?.id) {
        setSadhanaScores(
          await fetchSadhanaScoresFromBackend(mentee.id, userInfo?.id, dates),
        );
        return;
      }
      const entries = await Promise.all(
        dates.map(async date => [date, await getSadhanaScore(date)]),
      );
      setSadhanaScores(Object.fromEntries(entries));
    } catch (error) {
      console.warn('Could not load Sadhana calendar status:', error);
      setSadhanaScores({});
    }
  }, [currentMonth, getMonthDates, mentee?.id, userInfo?.id]);

  useFocusEffect(
    useCallback(() => {
      loadSadhanaScores();
    }, [loadSadhanaScores]),
  );

  // Whichever week the bar chart is showing, so swiping it moves both. Wait
  // until the chart reports its week instead of briefly showing a separate
  // rolling seven-day range first.
  const refreshHourlyMap = useCallback(() => {
    const requestId = ++hourlyRequestRef.current;
    const dates = currentWeek;
    if (!dates?.length) {
      setHourlyMap([]);
      setHourlyLoading(true);
      return;
    }
    setHourlyLoading(true);
    const load = mentee
      ? fetchHourlyWatchMapFromBackend(userInfo?.id, mentee.id, dates)
      : getHourlyWatchMap(dates);

    load
      .then(nextMap => {
        if (requestId !== hourlyRequestRef.current) return;
        setHourlyMap(nextMap);
        setHourlyLoading(false);
      })
      .catch(error => {
        if (requestId !== hourlyRequestRef.current) return;
        console.error('Could not build the hourly watch map:', error);
        setHourlyMap([]);
        setHourlyLoading(false);
      });
  }, [currentWeek, mentee, userInfo?.id]);

  // Rebuilt whenever the week changes, and on focus - coming back from the
  // player is exactly when a session has just been recorded.
  useEffect(() => {
    refreshHourlyMap();
  }, [refreshHourlyMap]);

  useEffect(() => {
    if (
      prevTargetNewWatchTime.current !==
      settingsRef.current.TARGET_NEW_WATCH_TIME
    ) {
      cache.current = {};
      // Refetch current month data
      fetchWatchData(currentMonth, true, true);
      // Update the ref
      prevTargetNewWatchTime.current =
        settingsRef.current.TARGET_NEW_WATCH_TIME;
    }
  }, [
    settingsRef.current.TARGET_NEW_WATCH_TIME,
    settings.TARGET_NEW_WATCH_TIME,
    currentMonth,
  ]);

  useEffect(() => {
    setCurrentWeek(null);
    setHourlyMap([]);
    setHourlyLoading(true);
    fetchWatchData(currentMonth, true, true);
    const previousMonth = getPreviousMonth(currentMonth);
    fetchWatchData(previousMonth, false);
  }, [mentee]);

  const isViewingThisMonth =
    currentMonth === new Date().toISOString().slice(0, 7);

  // mentee?.id in the deps, not just the month.
  //
  // fetchWatchDataForToday reads `mentee` to decide whose day to ask for, and
  // this callback was memoized on isViewingThisMonth alone — so it kept the
  // copy built on whichever render that last changed, along with the mentee of
  // that moment. Open the screen with nobody selected, pick a mentee, come
  // back from the day report, and focus fired the old closure: today's cell
  // was refetched as the mentor's own.
  useFocusEffect(
    useCallback(() => {
      if (isViewingThisMonth) {
        fetchWatchDataForToday();
      }
      refreshHourlyMap();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isViewingThisMonth, mentee?.id]),
  );

  // A mentee's day keeps moving while their mentor is looking at it, and focus
  // alone only catches it on the way in. Today's cell is the only one that can
  // change under a mentor - every earlier day's reports are long uploaded - so
  // this asks about that one date rather than re-reading the month.
  const isFocused = useIsFocused();
  // Called through a closure, not passed by reference: this sits above where
  // fetchWatchDataForToday is declared, and naming it here would read it in
  // its own temporal dead zone.
  useMenteeRefresh(
    () => fetchWatchDataForToday(),
    Boolean(mentee?.id) && isFocused && isViewingThisMonth,
  );

  const fetchWatchData = async (
    month,
    updateUI = true,
    forceRefresh = false,
  ) => {
    const owned = cacheFor(ownerKey);

    // No blanket refetch for a mentor any more. A past month cannot change —
    // those reports were uploaded long ago — and today's cell has its own
    // refresh on focus and on the mentee poll, so the month around it does not
    // need re-reading to stay honest. Callers still force it explicitly when
    // something has actually invalidated it: picking a mentee, or the target
    // changing.
    if (!forceRefresh && owned[month]) {
      if (updateUI) setData(owned[month]);
      return;
    }

    const currentMonthNow = new Date().toISOString().slice(0, 7);
    if (month > currentMonthNow) {
      setData({});
      return;
    }

    if (updateUI) setLoading(true);

    try {
      const watchData = await generateWatchData(
        month,
        settingsRef.current.TARGET_NEW_WATCH_TIME,
        mentee?.id, // Pass mentee ID if exists
      );
      owned[month] = watchData;
      if (updateUI) setData(watchData);
    } catch (error) {
      console.error('Error fetching watch data:', error);
    }

    if (updateUI) setLoading(false);
  };

  const getTodayDatafromBackend = async () => {
    const data = await getWatchTimefromBackend(mentee.id, today, today);
    if (!data || Object.keys(data).length === 0) {
      return {
        totalWatchTime: 0,
        totalNewWatchTime: 0,
        totalUnfltrdWatchTime: 0,
      };
    }

    const firstKey = Object.keys(data)[0];
    const {
      totalWatchTime = 0,
      totalNewWatchTime = 0,
      totalUnfltrdWatchTime = 0,
    } = data[firstKey] || {};

    return {totalWatchTime, totalNewWatchTime, totalUnfltrdWatchTime};
  };

  const fetchWatchDataForToday = async () => {
    try {
      const {totalWatchTime, totalNewWatchTime, totalUnfltrdWatchTime} = mentee
        ? await getTodayDatafromBackend(today)
        : await getSumOfWatchTimesByDate(today);
      const totalWatchTimeInMinutes = totalWatchTime / 60;
      const totalNewWatchTimeInMinutes = totalNewWatchTime / 60;
      const totalUnfltrdWatchTimeInMinutes = totalUnfltrdWatchTime / 60;

      const updatedDayData = {
        totalWatchTime: totalWatchTimeInMinutes,
        totalNewWatchTime: totalNewWatchTimeInMinutes,
        totalUnfltrdWatchTime: totalUnfltrdWatchTimeInMinutes,
      };

      const month = today.slice(0, 7);
      const owned = cacheFor(ownerKey);
      owned[month] = {...(owned[month] ?? {}), [today]: updatedDayData};
      // console.log(updatedDayData);

      setData(prevData => ({
        ...prevData,
        [today]: updatedDayData,
      }));
    } catch (error) {
      console.error("Error fetching today's watch data:", error);
    }
  };

  const getPreviousMonth = month => {
    const [year, monthNum] = month.split('-').map(Number);
    const prevMonth =
      monthNum === 1
        ? `${year - 1}-12`
        : `${year}-${String(monthNum - 1).padStart(2, '0')}`;
    return prevMonth;
  };

  const handleMonthChange = month => {
    const newMonth = month.dateString.slice(0, 7);
    const currentMonthNow = new Date().toISOString().slice(0, 7);

    // Don't allow navigation to future months
    // if (newMonth > currentMonthNow) return;

    if (newMonth === currentMonth) return;

    setCurrentWeek(null);
    setHourlyMap([]);
    setHourlyLoading(true);
    cacheFor(ownerKey)[currentMonth] = data;
    setCurrentMonth(newMonth);
    fetchWatchData(newMonth, true);
    const previousMonth = getPreviousMonth(newMonth);
    fetchWatchData(previousMonth, false);
  };

  const handleDayPress = day => {
    // Don't allow clicking on dates after today
    if (day.dateString > today) return;

    setSelectedDate(day.dateString);
    // No totals passed along any more: DayReport sums the rows it fetches, so
    // a snapshot taken here could only ever disagree with them.
    navigationRef.navigate('DayReport', {
      date: day.dateString,
      mentee: mentee,
    });
  };

  const onWeekChange = useCallback(({weekIndex, weekDates}) => {
    setCurrentWeek(weekDates);
  }, []);

  const getColorIntensity = noteLength => {
    const scale = Math.min(noteLength / 1000, 1);
    return `rgba(0, 0, 128, ${scale})`;
  };

  const generateMarkedDates = () => {
    const markedDates = {};
    // console.log('from calender', data);
    Object.keys(data).forEach(date => {
      markedDates[date] = {
        customStyles: {
          container: {
            backgroundColor: 'transparent',
          },
        },
      };
    });

    // // Highlight current week if available
    if (currentWeek) {
      // console.log('currentWeek', currentWeek);
      currentWeek.forEach(date => {
        markedDates[date] = {
          ...markedDates[selectedDate],
          customStyles: {
            container: {
              ...(markedDates[date]?.customStyles?.container || {}),
              backgroundColor: 'rgba(135, 135, 255, 0.1)', // Week highlight
              borderRadius: 0,
            },
          },
        };
      });
    }

    if (selectedDate) {
      // console.log(typeof selectedDate, selectedDate);
      markedDates[selectedDate] = {
        ...markedDates[selectedDate],
        customStyles: {
          container: {
            ...(markedDates[selectedDate]?.customStyles?.container || {}),
            borderWidth: 1,
            borderColor: '#1E90FF',
            borderRadius: 5,
          },
        },
      };
    }

    if (today) {
      markedDates[today] = {
        ...markedDates[today],
        selected: true,
        selectedColor: 'rgba(100, 100, 255, 0.3)',
        customStyles: {
          container: {
            ...(markedDates[today]?.customStyles?.container || {}),
            borderRadius: 5,
          },
        },
      };
    }
    // console.log(markedDates);
    return markedDates;
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <DotsLoader />
      </SafeAreaView>
    );
  }

  return (
    <>
      <ScrollView>
        <Calendar
          key={settings.TARGET_NEW_WATCH_TIME}
          firstDay={1}
          markingType={'custom'}
          hideExtraDays={true}
          enableSwipeMonths={true}
          onDayPress={handleDayPress}
          onMonthChange={handleMonthChange}
          markedDates={generateMarkedDates()}
          style={{margin: -5}}
          theme={{
            'stylesheet.day.basic': {
              base: {
                // width: 20,
                // height: 20,
                alignItems: 'center',
                justifyContent: 'center',
              },
            },
          }}
          dayComponent={({date, state, marking}) => {
            // if (!date || state === 'disabled') return null;
            if (!date) return null;
            const isDisabled = state === 'disabled';
            const dateKey = date.dateString;
            const isFutureDate = dateKey > today;
            const dayData = data[dateKey] || {
              totalWatchTime: 0,
              totalNewWatchTime: 0,
              totalUnfltrdWatchTime: 0,
            };
            const isToday = dateKey === today;
            const isSelected = dateKey === selectedDate;
            const sadhanaScore = sadhanaScores[dateKey];
            const sadhanaStatus = sadhanaScore
              ? mentee && sadhanaScore.reviewStatus === 'approved'
                ? 'approved'
                : 'filled'
              : 'empty';
            // Get the color based on achievement percentage
            const achievementColor = getAchievementColor(
              dayData.totalUnfltrdWatchTime,
              // dayData.totalNewWatchTime,
              settingsRef.current.TARGET_NEW_WATCH_TIME,
            );
            return (
              <TouchableOpacity
                style={[
                  styles.dayContainer,
                  marking?.customStyles?.container,
                  isToday && !isSelected && styles.selectedDateContainer,
                  isSelected && styles.todayContainer,
                  marking?.selected && {backgroundColor: marking.selectedColor},
                  isFutureDate && styles.disabledDate,
                ]}
                onPress={() =>
                  !isFutureDate && handleDayPress({dateString: dateKey})
                }
                disabled={isFutureDate}>
                <View style={styles.dateContent}>
                  <View
                    style={[
                      styles.dateWrapper,
                      achievementColor && {
                        backgroundColor: achievementColor,
                        borderRadius: 12,
                      },
                      isDisabled && {opacity: 0.7},
                      isFutureDate && styles.disabledDateWrapper,
                    ]}>
                    <Text
                      style={[
                        styles.dayText,
                        achievementColor && styles.achievedDayText,
                        isFutureDate && styles.disabledDayText,
                      ]}>
                      {date.day}
                    </Text>
                    {!isFutureDate && (
                      <View style={[styles.sadhanaStatusDot, styles[`sadhanaStatus_${sadhanaStatus}`]]} />
                    )}
                  </View>

                  <View style={styles.spacer} />

                  <Text
                    style={[
                      styles.totalWatchTime,
                      isFutureDate && styles.disabledDayText,
                    ]}>
                    {isFutureDate
                      ? ''
                      : // : `${Math.round(dayData.totalNewWatchTime)} min`}
                        `${Math.round(dayData.totalUnfltrdWatchTime)} min`}
                  </Text>
                </View>

                {/* {!isFutureDate && (
              <View
                style={[
                  styles.intensityBar,
                  { backgroundColor: getColorIntensity(dayData.noteLength) },
                ]}
              />
            )} */}
              </TouchableOpacity>
            );
          }}
        />
        {Object.keys(data).length === 0 ? (
          <View style={styles.container}>
            <Text
              style={{
                color: 'gray',
                fontSize: 12,
                textAlign: 'center',
                padding: 20,
              }}>
              No Watch Data available
            </Text>
          </View>
        ) : (
          <View style={styles.card}>
            <WatchTimeChart
              watchData={data}
              newTarget={settings.TARGET_NEW_WATCH_TIME}
              onWeekChange={onWeekChange}
            />

            <WatchTimeHeatGrid
              data={hourlyMap}
              mentee={mentee}
              loading={hourlyLoading}
            />

            {currentWeek && (
              <WeeklyReportCard currentWeek={currentWeek} mentee={mentee} mentorId={userInfo?.id} />
            )}
          </View>
        )}
      </ScrollView>
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayContainer: {
    alignItems: 'center',
    justifyContent: 'flex-start',
    // minHeight: 30,
    width: '100%',
    paddingVertical: 5,
    marginVertical: -5,
    borderRadius: 5,
    color: '#000',
  },
  dateContent: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    width: '100%',
  },
  dateWrapper: {
    width: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  dayText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#000',
  },
  achievedDayText: {
    color: 'white',
  },
  totalWatchTime: {
    fontSize: 10,
    color: 'black',
    // marginVertical: 2,
  },
  sadhanaStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    position: 'absolute',
    right: -4,
    bottom: -2,
    borderWidth: 1,
    borderColor: '#fff',
  },
  sadhanaStatus_empty: {backgroundColor: '#d1d5db'},
  sadhanaStatus_filled: {backgroundColor: '#f59e0b'},
  sadhanaStatus_approved: {backgroundColor: '#16a34a'},
  sadhanaLegend: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2, marginBottom: 6},
  sadhanaLegendTitle: {fontSize: 9, fontWeight: '700', color: '#374151'},
  sadhanaLegendItem: {flexDirection: 'row', alignItems: 'center', gap: 3},
  sadhanaLegendText: {fontSize: 9, color: '#6b7280'},
  intensityBar: {
    height: 4,
    width: '80%',
    borderRadius: 2,
    // marginTop: 4,
  },
  spacer: {
    height: 2,
  },
  todayContainer: {
    borderWidth: 1,
    borderColor: 'rgb(100, 100, 255)',
    borderRadius: 5,
  },
  selectedDateContainer: {
    backgroundColor: 'rgba(100, 100, 255, 0.2)',
    borderRadius: 5,
  },
  disabledDate: {
    opacity: 0.9,
  },
  disabledDateWrapper: {
    backgroundColor: 'transparent',
  },
  disabledDayText: {
    color: '#aaa',
  },
  // Spacing only. This holds two things that are already cards - the watch
  // chart and the weekly summary, each with its own white background, radius
  // and elevation - so giving it those too stacked a white card inside a white
  // card, with both sets of rounded corners and roughly 22pt of padding a side.
  card: {
    margin: 10,
  },
});

export default CalendarProgress;
