import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import RNFS from 'react-native-fs';
import {getItemBySourceId} from '../src/database/C';
import useDownloadStore from '../src/stores/useDownloadStore';
import useYouTubeDownloaded from '../src/Search/YouTube/useYouTubeDownloaded';

jest.mock('react-native-fs', () => ({exists: jest.fn()}));
jest.mock('../src/database/C', () => ({getItemBySourceId: jest.fn()}));

const Probe = ({id}) => <status downloaded={useYouTubeDownloaded(id)} />;
const downloaded = tree => tree.root.findByType('status').props.downloaded;

beforeEach(() => {
  jest.clearAllMocks();
  getItemBySourceId.mockResolvedValue({file_path: null});
  RNFS.exists.mockResolvedValue(false);
});

test('tracks a local download and its removal even with a stale row', async () => {
  let tree;
  await ReactTestRenderer.act(async () => { tree = ReactTestRenderer.create(<Probe id="abc" />); });
  expect(downloaded(tree)).toBe(false);
  getItemBySourceId.mockResolvedValue({file_path: '/audio.m4a'});
  RNFS.exists.mockResolvedValue(true);
  await ReactTestRenderer.act(async () => { useDownloadStore.getState().notifyDownloadsChanged(); });
  expect(downloaded(tree)).toBe(true);
  expect(RNFS.exists).toHaveBeenCalledWith('/audio.m4a');
  getItemBySourceId.mockResolvedValue({file_path: null});
  await ReactTestRenderer.act(async () => { useDownloadStore.getState().notifyDownloadsChanged(); });
  expect(downloaded(tree)).toBe(false);
  tree.unmount();
});

test('does not mark missing or remote files as downloaded', async () => {
  getItemBySourceId.mockResolvedValue({file_path: 'https://example.test/video'});
  let tree;
  await ReactTestRenderer.act(async () => { tree = ReactTestRenderer.create(<Probe id="abc" />); });
  expect(downloaded(tree)).toBe(false);
  expect(RNFS.exists).not.toHaveBeenCalled();
  getItemBySourceId.mockResolvedValue({file_path: '/missing.mp4'});
  await ReactTestRenderer.act(async () => { useDownloadStore.getState().notifyDownloadsChanged(); });
  expect(downloaded(tree)).toBe(false);
  tree.unmount();
});
