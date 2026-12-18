import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {cancelDownload} from '../src/backgroundService/backgroundDownloadService';
import YouTubeDownloadProgress, {useYouTubeDownloadState} from '../src/Search/YouTube/YouTubeDownloadProgress';
import useDownloadStore from '../src/stores/useDownloadStore';

jest.mock('../src/backgroundService/backgroundDownloadService', () => ({cancelDownload: jest.fn()}));
jest.mock('../src/components/buttons/DownloadProgressIndicator', () => {
  const React = require('react');
  return {DownloadProgressIndicator: props => React.createElement('ProgressRing', props)};
});

const Row = () => {
  const download = useYouTubeDownloadState('abc');
  return <YouTubeDownloadProgress videoId="abc" download={download} />;
};

afterEach(() => {
  useDownloadStore.getState().removeDownload('youtube_download:abc');
  jest.clearAllMocks();
});

test('shows the current progress and cancels the matching YouTube transfer', async () => {
  cancelDownload.mockResolvedValue();
  let tree;
  await ReactTestRenderer.act(async () => { tree = ReactTestRenderer.create(<Row />); });
  expect(tree.root.findAllByType('ProgressRing')).toHaveLength(0);
  await ReactTestRenderer.act(async () => {
    useDownloadStore.getState().setDownload('youtube_download:abc', {status: 'downloading', progress: 55});
  });
  const ring = tree.root.findByType('ProgressRing');
  expect(ring.props.progress).toBe(55);
  const event = {stopPropagation: jest.fn()};
  await ReactTestRenderer.act(async () => { ring.props.onCancel(event); });
  expect(event.stopPropagation).toHaveBeenCalled();
  expect(cancelDownload).toHaveBeenCalledWith('youtube_download:abc');
  await ReactTestRenderer.act(async () => {
    useDownloadStore.getState().setDownload('youtube_download:abc', {status: 'done'});
  });
  expect(tree.root.findAllByType('ProgressRing')).toHaveLength(0);
  tree.unmount();
});
