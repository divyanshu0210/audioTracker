import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';

const LoginPreparationProgress = ({status}) => {
  const hasProgress = status.total > 0;
  const percent = Math.max(0, Math.min(100, Number(status.percent) || 0));
  const title = status.phase === 'restore'
    ? 'Restoring your data...'
    : 'Making things ready...';
  const needsInternet = ['offline', 'sign_in', 'unvalidated'].includes(status.networkState);
  const needsAction = needsInternet || status.batteryLow || status.storageLow;

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      <View
        style={styles.barTrack}
        accessibilityRole="progressbar"
        accessibilityLabel={title}
        accessibilityValue={hasProgress ? {min: 0, max: 100, now: percent} : {text: 'Preparing'}}>
        <View style={[styles.barFill, {width: `${percent}%`}]} />
      </View>
      {!hasProgress && !status.error && !needsAction && (
        <ActivityIndicator style={styles.indicator} size="small" color="#4fc3f7" />
      )}
      {status.networkState === 'offline' && (
        <Text style={styles.detail}>
          Connect to the internet to continue.
        </Text>
      )}
      {status.networkState === 'sign_in' && (
        <Text style={styles.detail}>Sign in to your Wi-Fi network to continue.</Text>
      )}
      {status.networkState === 'unvalidated' && (
        <Text style={styles.detail}>
          Internet access could not be verified. Check your connection or try another network.
        </Text>
      )}
      {status.batteryLow && <Text style={styles.detail}>Charge your device to continue.</Text>}
      {status.storageLow && <Text style={styles.detail}>Free up device storage to continue.</Text>}
      {hasProgress && <Text style={styles.detail}>{percent}%</Text>}
      {!!status.error && !needsAction && (
        <Text accessibilityRole="alert" style={styles.error}>
          Setup issue: {status.error}. It will retry automatically when setup can continue.
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {width: '100%', alignItems: 'center'},
  title: {
    fontSize: 16,
    color: '#e8f0f7',
    fontWeight: '600',
    marginBottom: 18,
    letterSpacing: 0.3,
  },
  barTrack: {
    width: '100%',
    height: 6,
    backgroundColor: '#1e3045',
    borderRadius: 3,
    overflow: 'hidden',
  },
  barFill: {height: '100%', backgroundColor: '#4fc3f7', borderRadius: 3},
  indicator: {marginTop: 10},
  detail: {marginTop: 12, fontSize: 14, color: '#ccc', textAlign: 'center'},
  error: {marginTop: 10, color: '#ffd0c7', textAlign: 'center', fontSize: 13},
});

export default LoginPreparationProgress;
