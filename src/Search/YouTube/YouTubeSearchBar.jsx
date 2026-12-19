import React, {useEffect} from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import {navigationRef} from '../../handlers/navigationRef';
import useYouTubePolicyStore from './youtubePolicyStore';

export default function YouTubeSearchBar() {
  const modelStatus = useYouTubePolicyStore(state => state.modelStatus);
  const modelSizeBytes = useYouTubePolicyStore(state => state.modelSizeBytes);
  const checkModelStatus = useYouTubePolicyStore(state => state.checkModelStatus);

  useEffect(() => {
    checkModelStatus();
  }, [checkModelStatus]);

  const status = modelStatus === 'ready'
    ? {icon: 'verified', color: '#2e7d32', label: 'Content filter ready'}
    : modelStatus === 'checking'
      ? {icon: 'sync', color: '#b26a00', label: 'Checking content filter'}
      : {icon: 'cloud-off', color: '#777', label: 'Content filter unavailable'};

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel="Search YouTube"
      onPress={() => navigationRef.navigate('YouTubeSearch')}
      style={styles.searchBar}>
      <MaterialIcons name="search" size={21} color="#606060" />
      <Text style={styles.searchPlaceholder}>Search YouTube</Text>
      {__DEV__ && modelSizeBytes > 0 && (
        <Text style={styles.modelSize}>{(modelSizeBytes / (1024 * 1024)).toFixed(1)} MB</Text>
      )}
      <View style={styles.modelStatus} accessibilityLabel={status.label}>
        <MaterialIcons name={status.icon} size={17} color={status.color} />
      </View>
      <MaterialIcons name="keyboard-voice" size={21} color="#606060" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  searchBar: {
    minHeight: 46,
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 10,
    paddingHorizontal: 14,
    borderRadius: 24,
    backgroundColor: '#f2f2f2',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  searchPlaceholder: {
    color: '#606060',
    fontSize: 15,
    flex: 1,
  },
  modelStatus: {
    width: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modelSize: {fontSize: 10, color: '#777'},
});
