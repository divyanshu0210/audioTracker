import RNFS from 'react-native-fs';
import {ToastAndroid} from 'react-native';
import {upsertItem} from '../src/database/C';
import {enqueueDownload} from '../src/backgroundService/backgroundDownloadService';
import {getYouTubeDownloadFormat} from '../src/Search/YouTube/youtubeSearch';
import {enqueueYouTubeDownload, getYouTubeLocalFilePath} from '../src/Search/YouTube/youtubeDownload';

jest.mock('react-native-fs', () => ({
  ExternalDirectoryPath: '/app/files',
  exists: jest.fn(),
}));
jest.mock('../src/database/C', () => ({upsertItem: jest.fn()}));
jest.mock('../src/backgroundService/backgroundDownloadService', () => ({enqueueDownload: jest.fn()}));
jest.mock('../src/Search/YouTube/youtubeSearch', () => ({getYouTubeDownloadFormat: jest.fn()}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  RNFS.exists.mockResolvedValue(false);
  upsertItem.mockResolvedValue({id: 42, title: 'Example'});
  getYouTubeDownloadFormat.mockResolvedValue({url: 'https://example.com/video', mime_type: 'video/mp4', itag: 18});
  enqueueDownload.mockResolvedValue();
});

test('queues a search result against its saved database row', async () => {
  await enqueueYouTubeDownload({id: 'abc123', title: 'Example', duration: '12:34'});
  expect(upsertItem).toHaveBeenCalledWith(expect.objectContaining({
    source_id: 'abc123', type: 'youtube_video', duration: 754,
  }));
  expect(enqueueDownload).toHaveBeenCalledWith(expect.objectContaining({
    id: 42,
    sourceId: 'youtube_download:abc123',
    type: 'youtube_video',
    url: 'https://example.com/video',
    localPath: '/app/files/youtube_abc123_Example.mp4',
    youtubeVideoId: 'abc123',
    youtubeItag: 18,
  }));
});

test('does not queue an already downloaded file', async () => {
  RNFS.exists.mockResolvedValue(true);
  await expect(enqueueYouTubeDownload({id: 'abc123', title: 'Example'}))
    .resolves.toEqual(expect.objectContaining({alreadyDownloaded: true}));
  expect(getYouTubeDownloadFormat).not.toHaveBeenCalled();
  expect(enqueueDownload).not.toHaveBeenCalled();
});

test('does not queue when a format cannot be resolved', async () => {
  getYouTubeDownloadFormat.mockRejectedValue(new Error('No playable format'));
  await expect(enqueueYouTubeDownload({id: 'abc123'})).rejects.toThrow('No playable format');
  expect(enqueueDownload).not.toHaveBeenCalled();
});

test('rejects a missing video id', async () => {
  await expect(enqueueYouTubeDownload({title: 'Example'})).rejects.toThrow('video id');
  expect(upsertItem).not.toHaveBeenCalled();
});

test('constructs a path without unsafe filename characters', () => {
  expect(getYouTubeLocalFilePath('abc', 'Title / one')).toBe('/app/files/youtube_abc_Title___one.mp4');
});
