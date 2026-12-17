jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    requestPermission: jest.fn(),
    createChannel: jest.fn(async () => 'sadhana-channel'),
    createTriggerNotification: jest.fn(),
    displayNotification: jest.fn(),
    getTriggerNotifications: jest.fn(async () => []),
    getDisplayedNotifications: jest.fn(async () => []),
    cancelDisplayedNotification: jest.fn(),
  },
  AndroidImportance: {HIGH: 4},
  EventType: {DELIVERED: 1, DISMISSED: 2},
  RepeatFrequency: {DAILY: 1},
  TriggerType: {TIMESTAMP: 0},
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn()},
}));
jest.mock('@react-native-clipboard/clipboard', () => ({__esModule: true, default: {}}));
jest.mock('../src/database/sharedDriveCopies', () => ({getDriveCopyId: jest.fn()}));
jest.mock('../src/Linking/utils/shareLink', () => ({driveFileLink: jest.fn()}));
jest.mock('../src/database/sadhanaScores', () => ({getSadhanaScore: jest.fn()}));

import notifee from '@notifee/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {getSadhanaScore} from '../src/database/sadhanaScores';
import {SADHANA_FIELDS} from '../src/sadhanaReminder/sadhanaFields';
import {
  getOldestPendingSadhanaDate,
  getYesterdaySadhanaDate,
  completeManualSadhanaEntry,
  scheduleSadhanaReminder,
  recoverSadhanaAfterBoot,
} from '../src/notification/notificationService';

const completeScore = Object.fromEntries(
  SADHANA_FIELDS.filter(field => field.required !== false).map(field => [
    field.key, field.type === 'yesNo' ? false : '0',
  ]),
);

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 11, 18, 12, 0));
  jest.clearAllMocks();
  AsyncStorage.getItem.mockImplementation(async key => ({
    'sadhana-reminder-start-date': '2026-12-15',
    'sadhana-reminder-time': JSON.stringify({hour: 21, minute: 30}),
  })[key] || null);
  getSadhanaScore.mockResolvedValue(completeScore);
});

afterEach(() => jest.useRealTimers());

test('manual catch-up starts with the oldest missing date and never includes today', async () => {
  getSadhanaScore.mockImplementation(async date =>
    ['2026-12-15', '2026-12-17', '2026-12-18'].includes(date) ? null : completeScore,
  );
  expect(await getOldestPendingSadhanaDate({includeYesterday: true})).toBe('2026-12-15');
  getSadhanaScore.mockImplementation(async date => date === '2026-12-17' ? null : completeScore);
  expect(await getOldestPendingSadhanaDate({includeYesterday: true})).toBe('2026-12-17');
  getSadhanaScore.mockResolvedValue(completeScore);
  expect(await getOldestPendingSadhanaDate({includeYesterday: true})).toBeNull();
  expect(getYesterdaySadhanaDate()).toBe('2026-12-17');
});

test('yesterday is available manually before the alarm but is only due after its time', async () => {
  getSadhanaScore.mockImplementation(async date => date === '2026-12-17' ? null : completeScore);
  expect(await getOldestPendingSadhanaDate()).toBeNull();
  expect(await getOldestPendingSadhanaDate({includeYesterday: true})).toBe('2026-12-17');
  jest.setSystemTime(new Date(2026, 11, 18, 21, 30));
  expect(await getOldestPendingSadhanaDate()).toBe('2026-12-17');
});

test('early completion skips the upcoming alarm but keeps its configured time tomorrow', async () => {
  expect(await scheduleSadhanaReminder({hour: 21, minute: 30})).toBe(true);
  const trigger = notifee.createTriggerNotification.mock.calls[0][1];
  expect(new Date(trigger.timestamp)).toEqual(new Date(2026, 11, 19, 21, 30));
});

test('a missing earlier day keeps the next alarm scheduled for today', async () => {
  getSadhanaScore.mockImplementation(async date => date === '2026-12-15' ? null : completeScore);
  expect(await scheduleSadhanaReminder({hour: 21, minute: 30})).toBe(true);
  const trigger = notifee.createTriggerNotification.mock.calls[0][1];
  expect(new Date(trigger.timestamp)).toEqual(new Date(2026, 11, 18, 21, 30));
});

test('boot recovery prompts for the oldest missed day before today’s alarm time', async () => {
  AsyncStorage.getItem.mockImplementation(async key => ({
    userId: 'user-1',
    'sadhana-reminder-start-date': '2026-12-15',
    'sadhana-reminder-time': JSON.stringify({hour: 21, minute: 30}),
    'sadhana-reminder-notification-version': '8',
  })[key] || null);
  notifee.getTriggerNotifications.mockResolvedValue([{
    notification: {id: 'sadhana-daily-reminder'},
    trigger: {timestamp: new Date(2026, 11, 18, 21, 30).getTime()},
  }]);
  getSadhanaScore.mockImplementation(async date => date === '2026-12-15' ? null : completeScore);
  expect(await recoverSadhanaAfterBoot()).toBe(true);
  expect(notifee.displayNotification).toHaveBeenCalledWith(expect.objectContaining({
    data: {type: 'sadhana-reminder', date: '2026-12-15'},
  }));
});

test('yesterday is calculated correctly across the new year', () => {
  jest.setSystemTime(new Date(2027, 0, 1, 8, 0));
  expect(getYesterdaySadhanaDate()).toBe('2026-12-31');
});

test('saving an old card advances to yesterday but never opens today', async () => {
  getSadhanaScore.mockImplementation(async date => date === '2026-12-17' ? null : completeScore);
  expect(await completeManualSadhanaEntry('2026-12-15')).toBe('2026-12-17');
  getSadhanaScore.mockResolvedValue(completeScore);
  expect(await completeManualSadhanaEntry('2026-12-17')).toBeNull();
});
