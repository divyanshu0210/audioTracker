import {ToastAndroid} from 'react-native';
import RNFS from 'react-native-fs';
import {upsertItem} from '../../database/C';
import {enqueueDownload} from '../../backgroundService/backgroundDownloadService';
import {getYouTubeDownloadFormat} from './youtubeSearch';
import {durationToSeconds} from './youtubeItems';

const safePart = value => String(value || 'youtube').replace(/[^a-zA-Z0-9._-]/g, '_');

export const getYouTubeLocalFilePath = (sourceId, title) =>
  `${RNFS.ExternalDirectoryPath}/youtube_${safePart(sourceId)}_${safePart(title)}.mp4`;

export const enqueueYouTubeDownload = async video => {
  const sourceId = video?.source_id || video?.id;
  if (!sourceId) throw new Error('This result has no YouTube video id');

  const localPath = getYouTubeLocalFilePath(sourceId, video.title);
  if (await RNFS.exists(localPath)) {
    ToastAndroid.show('Already downloaded', ToastAndroid.SHORT);
    return {alreadyDownloaded: true, localPath};
  }

  const item = await upsertItem({
    source_id: sourceId,
    type: 'youtube_video',
    title: video.title || 'YouTube video',
    duration: durationToSeconds(video.duration),
    out_show: 0,
    in_show: 0,
  });
  if (!item?.id) throw new Error('Could not save the YouTube item');

  const format = await getYouTubeDownloadFormat(sourceId);
  await enqueueDownload({
    id: item.id,
    sourceId: `youtube_download:${sourceId}`,
    title: video.title || item.title,
    url: format.url,
    localPath,
    type: 'youtube_video',
    mimeType: format.mime_type || 'video/mp4',
    youtubeVideoId: sourceId,
    youtubeItag: format.itag,
  });

  ToastAndroid.show('Preparing YouTube download. See notification for details', ToastAndroid.LONG);
  return {alreadyDownloaded: false, localPath, item};
};
