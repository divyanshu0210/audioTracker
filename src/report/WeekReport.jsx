import React, {useCallback, useEffect, useState} from 'react';
import {SafeAreaView, Text} from 'react-native';

import WeeklyWatchReport from './WeeklyWatchReport';
import { getAggregatedWatchHistory } from '../database/R';
import {fetchWeeklyWatchDataFromBackend} from '../appMentorBackend/reportMgt';
import { useFocusEffect } from '@react-navigation/core';

const WeekReport = ({startDate, endDate, remoteUserId, mentorId, dates}) => {
  const [weeklyData, setWeeklyData] = useState([]);

useFocusEffect(
  useCallback(() => {
    const fetchData = async () => {
      const data = remoteUserId
        ? await fetchWeeklyWatchDataFromBackend(
            dates || [startDate, endDate],
            remoteUserId,
            mentorId,
          )
        : await getAggregatedWatchHistory(startDate, endDate);
      console.log('weekly data',data)
      setWeeklyData(data);
    };
    fetchData();
  }, [startDate, endDate, remoteUserId, mentorId, dates])
);

  return (
    <SafeAreaView style={{flex: 1,paddingVertical:12}}>
    
      <WeeklyWatchReport watchData={weeklyData} />
    </SafeAreaView>
  );
};

   

export default WeekReport;
