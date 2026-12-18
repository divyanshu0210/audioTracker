import React, {useState} from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import WatchTimePieChart from './WatchTimePieChart';
import WeekReport from './WeekReport';
import SadhanaWeeklyReport from './SadhanaWeeklyReport';
import MenteeYouTubeSearches from './MenteeYouTubeSearches';

const WeeklyReportCard = ({currentWeek, mentee, mentorId}) => {
  const [weeklyExpanded, setWeeklyExpanded] = useState(false);

  if (!currentWeek) return null;

  return (
    <View
      style={{
        // flex:1,
        padding: 5,
        // No top margin: the chart card above carries the gap, so the two do
        // not add up to one bigger than the spacing everywhere else.
        backgroundColor: '#fff',
        borderRadius: 12,
        // marginBottom: 16,
        shadowColor: '#000',
        shadowOffset: {width: 0, height: 2},
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
      }}>
      <TouchableOpacity
        onPress={() => setWeeklyExpanded(prev => !prev)}
        style={{
          padding: 10,
          //   borderBottomWidth: 1,
          //   borderBottomColor: '#f0f0f0',
          flexDirection: 'row',
          alignItems: 'center',
        }}>
        <Text style={{fontSize: 14, fontWeight: 'bold', color: '#333'}}>
          Weekly Report
        </Text>
        <MaterialIcons
          name={!weeklyExpanded ? 'arrow-drop-down' : 'arrow-right'}
          size={30}
          color="#000"
          style={{marginTop: 1}}
        />
      </TouchableOpacity>

      {weeklyExpanded && (
        <>
          {!mentee && (
            <>
              <WatchTimePieChart
                startDate={currentWeek[0]}
                endDate={currentWeek[currentWeek.length - 1]}
                remoteUserId={mentee?.id}
                mentorId={mentorId}
                dates={currentWeek}
              />
              <WeekReport
                startDate={currentWeek[0]}
                endDate={currentWeek[currentWeek.length - 1]}
                remoteUserId={mentee?.id}
                mentorId={mentorId}
                dates={currentWeek}
              />
              <View style={styles.sectionDivider} />
              <SadhanaWeeklyReport dates={currentWeek} heading="Weekly Sadhana Scores" />
            </>
          )}
          {mentee?.id && (
            <>
              <WatchTimePieChart
                startDate={currentWeek[0]}
                endDate={currentWeek[currentWeek.length - 1]}
                remoteUserId={mentee.id}
                mentorId={mentorId}
                dates={currentWeek}
              />
              <WeekReport
                startDate={currentWeek[0]}
                endDate={currentWeek[currentWeek.length - 1]}
                remoteUserId={mentee.id}
                mentorId={mentorId}
                dates={currentWeek}
              />
            </>
          )}
          {mentee?.id && (
            <SadhanaWeeklyReport
              dates={currentWeek}
              heading="Weekly Sadhana Scores"
              remoteUserId={mentee.id}
              mentorId={mentorId}
            />
          )}
          {(mentee?.id || (__DEV__ && !mentee)) && (
            <MenteeYouTubeSearches
              local={!mentee}
              menteeId={mentee?.id}
              mentorId={mentorId}
              startDate={currentWeek[0]}
              endDate={currentWeek[currentWeek.length - 1]}
            />
          )}
        </>
      )}
    </View>
  );
};

const styles = {
  sectionDivider: {height: 1, backgroundColor: '#e5e7eb', marginVertical: 12},
};

export default WeeklyReportCard;
