import {Alert, ToastAndroid} from 'react-native';
import RNFS from 'react-native-fs';
import {upsertItem} from '../../database/C';
import {enqueueDownload} from '../../backgroundService/backgroundDownloadService';
import {getYouTubeDownloadFormat} from './youtubeSearch';
import {durationToSeconds} from './youtubeItems';
import {getYouTubeDownloadSourceId} from './youtubeDownloadSource';

const safePart = value => String(value || 'youtube').replace(/[^a-zA-Z0-9._-]/g, '_');

export const getYouTubeLocalFilePath = (sourceId, title, extension = 'mp4') =>
  `${RNFS.ExternalDirectoryPath}/youtube_${safePart(sourceId)}_${safePart(title)}.${extension}`;

export const enqueueYouTubeDownload = async (video, mediaType = 'video') => {
  const sourceId = video?.source_id || video?.id;
  if (!sourceId) throw new Error('This result has no YouTube video id');

  const existingPath = video.file_path && !String(video.file_path).startsWith('http') ? video.file_path : null;
  const defaultPath = getYouTubeLocalFilePath(sourceId, video.title);
  if ((existingPath && await RNFS.exists(existingPath)) ||
      (mediaType === 'video' && await RNFS.exists(defaultPath))) {
    ToastAndroid.show('Already downloaded', ToastAndroid.SHORT);
    return {alreadyDownloaded: true, localPath: existingPath || defaultPath};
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
  if (item.file_path && !String(item.file_path).startsWith('http') && await RNFS.exists(item.file_path)) {
    ToastAndroid.show('Already downloaded. Remove the existing download to change format.', ToastAndroid.LONG);
    return {alreadyDownloaded: true, localPath: item.file_path};
  }

  const format = await getYouTubeDownloadFormat(sourceId, undefined, mediaType);
  const mimeType = (format.mime_type || 'video/mp4').split(';')[0];
  const extension = mediaType === 'audio' ? (mimeType === 'audio/webm' ? 'webm' : 'm4a') : 'mp4';
  const localPath = getYouTubeLocalFilePath(sourceId, video.title, extension);
  if (await RNFS.exists(localPath)) {
    ToastAndroid.show('Already downloaded', ToastAndroid.SHORT);
    return {alreadyDownloaded: true, localPath};
  }
  await enqueueDownload({
    id: item.id,
    sourceId: getYouTubeDownloadSourceId(sourceId),
    title: video.title || item.title,
    url: format.url,
    localPath,
    type: 'youtube_video',
    mimeType,
    youtubeVideoId: sourceId,
    youtubeItag: format.itag,
  });

  ToastAndroid.show('Preparing YouTube download. See notification for details', ToastAndroid.LONG);
  return {alreadyDownloaded: false, localPath, item};
};

export const chooseYouTubeDownload = (video, onError) => {
  const download = mediaType => enqueueYouTubeDownload(video, mediaType).catch(onError);
  Alert.alert('Download', 'Choose a format', [
    {text: 'Cancel', style: 'cancel'},
    {text: 'Audio only', onPress: () => download('audio')},
    {text: 'Video', onPress: () => download('video')},
  ]);
};
