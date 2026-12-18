import {Innertube, Platform} from 'youtubei.js';
import {NativeModules} from 'react-native';
import {getYouTubeDownloadFormat} from '../src/Search/YouTube/youtubeSearch';

jest.mock('../src/Search/YouTube/textEncodingPolyfill', () => ({}));
jest.mock('youtubei.js', () => ({Innertube: {create: jest.fn()}, Platform: {shim: {}, load: jest.fn()}}));

const mockGetBasicInfo = jest.fn();

beforeAll(() => {
  NativeModules.YouTubeEvaluator = {evaluate: jest.fn()};
  Innertube.create.mockResolvedValue({getBasicInfo: mockGetBasicInfo, session: {player: {}}});
});

beforeEach(() => mockGetBasicInfo.mockReset());

test('selects a combined MP4 format', async () => {
  mockGetBasicInfo.mockResolvedValue({streaming_data: {formats: [
    {itag: 18, url: 'https://example.com/video', has_video: true, has_audio: true,
      mime_type: 'video/mp4', decipher: jest.fn().mockResolvedValue('https://example.com/deciphered')},
  ]}});
  await expect(getYouTubeDownloadFormat('abc')).resolves.toMatchObject({itag: 18, url: 'https://example.com/deciphered'});
  expect(mockGetBasicInfo).toHaveBeenCalledWith('abc', {client: 'MWEB'});
});

test('refreshes the specific format used for a partial download', async () => {
  mockGetBasicInfo.mockResolvedValue({streaming_data: {formats: [
    {itag: 18, url: 'https://example.com/fresh', has_video: true, has_audio: true,
      mime_type: 'video/mp4', decipher: jest.fn().mockResolvedValue('https://example.com/fresh')},
  ]}});
  await getYouTubeDownloadFormat('abc', 18);
  expect(mockGetBasicInfo).toHaveBeenCalledWith('abc', {client: 'MWEB'});
});

test('selects an audio-only MP4 and deciphers its URL', async () => {
  mockGetBasicInfo.mockResolvedValue({streaming_data: {adaptive_formats: [
    {itag: 18, url: 'https://example.com/video', has_video: true, has_audio: true, mime_type: 'video/mp4'},
    {itag: 140, url: 'https://example.com/audio', has_video: false, has_audio: true,
      mime_type: 'audio/mp4; codecs="mp4a.40.2"', is_original: true,
      decipher: jest.fn().mockResolvedValue('https://example.com/audio-deciphered')},
  ]}});
  await expect(getYouTubeDownloadFormat('abc', undefined, 'audio')).resolves.toMatchObject({
    itag: 140, url: 'https://example.com/audio-deciphered',
  });
  expect(mockGetBasicInfo).toHaveBeenCalledWith('abc', {client: 'VISIONOS'});
});

test('prefers the tested audio format over a higher bitrate format', async () => {
  mockGetBasicInfo.mockResolvedValue({streaming_data: {adaptive_formats: [
    {itag: 140, url: 'https://example.com/high', has_audio: true, mime_type: 'audio/mp4', is_original: true},
    {itag: 139, url: 'https://example.com/low', has_audio: true, mime_type: 'audio/mp4', is_original: true,
      decipher: jest.fn().mockResolvedValue('https://example.com/low')},
  ]}});
  await expect(getYouTubeDownloadFormat('abc', undefined, 'audio')).resolves.toMatchObject({itag: 139});
});

test('rejects audio selection if only combined video is available', async () => {
  mockGetBasicInfo.mockResolvedValue({streaming_data: {formats: [
    {itag: 18, url: 'https://example.com/video', has_video: true, has_audio: true, mime_type: 'video/mp4'},
  ]}});
  await expect(getYouTubeDownloadFormat('abc', undefined, 'audio')).rejects.toThrow('audio format');
});

test('reports ciphered formats with no usable URL', async () => {
  mockGetBasicInfo.mockResolvedValue({streaming_data: {formats: [
    {itag: 18, url: '', has_video: true, has_audio: true, mime_type: 'video/mp4'},
  ]}});
  await expect(getYouTubeDownloadFormat('abc')).rejects.toThrow('combined video/audio MP4');
});

test('deciphers through the isolated Android evaluator', async () => {
  NativeModules.YouTubeEvaluator.evaluate.mockResolvedValue(JSON.stringify(JSON.stringify({value: {n: 'transformed'}})));
  const evaluator = Platform.load.mock.calls[0][0].eval;
  await expect(evaluator({output: 'player code'})).resolves.toEqual({n: 'transformed'});
  expect(NativeModules.YouTubeEvaluator.evaluate).toHaveBeenCalledWith('player code');
});
