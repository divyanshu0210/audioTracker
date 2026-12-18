import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {ToastAndroid} from 'react-native';
import RNFS from 'react-native-fs';
import {getItemBySourceId} from '../src/database/C';
import {updateItemFields} from '../src/database/U';
import {chooseYouTubeDownload} from '../src/Search/YouTube/youtubeDownload';
import useDownloadStore from '../src/stores/useDownloadStore';
import YTMenuItems from '../src/components/menu/YTMenuItems';

jest.mock('react-native-fs', () => ({exists: jest.fn(), unlink: jest.fn()}));
jest.mock('react-native-material-menu', () => {
  const React = require('react');
  return {MenuItem: props => React.createElement('MenuItem', props), MenuDivider: () => null};
});
jest.mock('../src/database/C', () => ({getItemBySourceId: jest.fn()}));
jest.mock('../src/database/U', () => ({updateItemFields: jest.fn()}));
jest.mock('../src/database/D', () => ({softDeleteItem: jest.fn()}));
jest.mock('../src/Search/YouTube/youtubeDownload', () => ({
  chooseYouTubeDownload: jest.fn(), getYouTubeLocalFilePath: jest.fn(() => '/fallback.mp4'),
}));
jest.mock('../src/stores/useMediaStore', () => ({useMediaStore: selector => selector({setItems: jest.fn()})}));

const item = {id: 42, source_id: 'abc', type: 'youtube_video', title: 'Example', file_path: null};
const menuItem = tree => tree.root.findByType('MenuItem');
const label = tree => menuItem(tree).findByType('Text').props.children;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  getItemBySourceId.mockResolvedValue({file_path: null});
  RNFS.exists.mockResolvedValue(true);
  RNFS.unlink.mockResolvedValue();
  updateItemFields.mockResolvedValue();
});

afterEach(() => {
  useDownloadStore.getState().removeDownload('youtube_download:abc');
  jest.restoreAllMocks();
});

test('refreshes after download and removal even when the item prop is stale', async () => {
  let tree;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<YTMenuItems item={item} visible hideMenu={jest.fn()} />);
  });
  expect(label(tree)).toBe('Download');

  getItemBySourceId.mockResolvedValue({file_path: '/audio.m4a'});
  await ReactTestRenderer.act(async () => {
    useDownloadStore.getState().notifyDownloadsChanged();
  });
  expect(label(tree)).toBe('Remove Download');

  getItemBySourceId.mockResolvedValue({file_path: null});
  await ReactTestRenderer.act(async () => { await menuItem(tree).props.onPress(); });
  expect(RNFS.unlink).toHaveBeenCalledWith('/audio.m4a');
  expect(updateItemFields).toHaveBeenCalledWith(42, {file_path: null});
  expect(label(tree)).toBe('Download');
  await ReactTestRenderer.act(async () => { menuItem(tree).props.onPress(); });
  expect(chooseYouTubeDownload).toHaveBeenCalledWith(expect.objectContaining({file_path: null}), expect.any(Function));
  tree.unmount();
});

test('rechecks the database when opening a menu with an outdated item', async () => {
  let tree;
  const staleItem = {...item, file_path: '/removed.m4a'};
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<YTMenuItems item={staleItem} visible={false} hideMenu={jest.fn()} />);
  });
  await ReactTestRenderer.act(async () => {
    tree.update(<YTMenuItems item={staleItem} visible hideMenu={jest.fn()} />);
  });
  expect(label(tree)).toBe('Download');
  tree.unmount();
});

test('hides download actions while the YouTube transfer is queued or downloading', async () => {
  let tree;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<YTMenuItems item={item} visible hideMenu={jest.fn()} />);
    useDownloadStore.getState().setDownload('youtube_download:abc', {status: 'queued'});
  });
  expect(tree.root.findAllByType('MenuItem')).toHaveLength(0);
  await ReactTestRenderer.act(async () => {
    useDownloadStore.getState().setDownload('youtube_download:abc', {status: 'downloading', progress: 50});
  });
  expect(tree.root.findAllByType('MenuItem')).toHaveLength(0);
  await ReactTestRenderer.act(async () => {
    useDownloadStore.getState().removeDownload('youtube_download:abc');
  });
  expect(label(tree)).toBe('Download');
  tree.unmount();
});
