import RNFS from 'react-native-fs';
import RNFetchBlob from 'react-native-blob-util';
import {downloadResumable} from '../src/backgroundService/resumableTransfer';

jest.mock('react-native-fs', () => ({
  exists: jest.fn(), stat: jest.fn(), readFile: jest.fn(), appendFile: jest.fn(),
  unlink: jest.fn(), moveFile: jest.fn(),
}));
jest.mock('react-native-blob-util', () => ({config: jest.fn()}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn(),
}));

const response = (status, headers, path = '/chunk') => ({
  info: () => ({status, headers}), path: () => path,
});

beforeEach(() => {
  jest.resetAllMocks();
  RNFS.exists.mockResolvedValue(false);
  RNFS.unlink.mockResolvedValue();
  RNFS.moveFile.mockResolvedValue();
  RNFS.appendFile.mockResolvedValue();
  RNFS.readFile.mockResolvedValue('YQ==');
});

test('saves a complete range before publishing the finished file', async () => {
  RNFS.stat.mockResolvedValue({size: 1});
  RNFetchBlob.config.mockReturnValue({fetch: jest.fn().mockResolvedValue(
    response(206, {'content-range': 'bytes 0-0/1'}),
  )});
  await expect(downloadResumable({sourceId: 'v', url: 'https://example.test', localPath: '/v.mp4'}))
    .resolves.toEqual({written: 1, total: 1});
  expect(RNFS.appendFile).toHaveBeenCalledWith('/v.mp4.part', 'YQ==', 'base64');
  expect(RNFS.moveFile).toHaveBeenCalledWith('/v.mp4.part', '/v.mp4');
});

test('does not publish an HTTP error as a video', async () => {
  RNFetchBlob.config.mockReturnValue({fetch: jest.fn().mockResolvedValue(response(403, {}))});
  await expect(downloadResumable({sourceId: 'v', url: 'https://example.test', localPath: '/v.mp4'}))
    .rejects.toThrow('HTTP 403');
  expect(RNFS.moveFile).not.toHaveBeenCalled();
});

test('does not append a mismatched or truncated range', async () => {
  RNFS.stat.mockResolvedValue({size: 1});
  RNFetchBlob.config.mockReturnValue({fetch: jest.fn().mockResolvedValue(
    response(206, {'content-range': 'bytes 0-9/20'}),
  )});
  await expect(downloadResumable({sourceId: 'v', url: 'https://example.test', localPath: '/v.mp4'}))
    .rejects.toThrow('incomplete chunk');
  expect(RNFS.appendFile).not.toHaveBeenCalled();
  expect(RNFS.moveFile).not.toHaveBeenCalled();
});
