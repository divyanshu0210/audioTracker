import React from 'react';
import {DownloadProgressIndicator} from '../../components/buttons/DownloadProgressIndicator';
import {cancelDownload} from '../../backgroundService/backgroundDownloadService';
import useDownloadStore from '../../stores/useDownloadStore';
import {getYouTubeDownloadSourceId} from './youtubeDownloadSource';

export const useYouTubeDownloadState = videoId => {
  const sourceId = getYouTubeDownloadSourceId(videoId);
  return useDownloadStore(state => sourceId ? state.downloads[sourceId] : undefined);
};

export const isYouTubeDownloadActive = download =>
  download?.status === 'queued' || download?.status === 'downloading';

export default function YouTubeDownloadProgress({videoId, download}) {
  if (!isYouTubeDownloadActive(download)) return null;
  return (
    <DownloadProgressIndicator
      progress={download.progress}
      onCancel={event => {
        event?.stopPropagation?.();
        cancelDownload(getYouTubeDownloadSourceId(videoId)).catch(error =>
          console.warn('Could not cancel YouTube download:', error),
        );
      }}
    />
  );
}
