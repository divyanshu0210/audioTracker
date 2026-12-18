import {useEffect, useState} from 'react';
import RNFS from 'react-native-fs';
import {getItemBySourceId} from '../../database/C';
import useDownloadStore from '../../stores/useDownloadStore';

export default function useYouTubeDownloaded(videoId) {
  const [result, setResult] = useState({videoId: null, downloaded: false});
  const downloadsVersion = useDownloadStore(state => state.downloadsVersion);

  useEffect(() => {
    let active = true;
    if (!videoId) {
      return () => { active = false; };
    }
    (async () => {
      try {
        const item = await getItemBySourceId(videoId, 'youtube_video');
        const path = item?.file_path;
        const exists = path && !String(path).startsWith('http') && await RNFS.exists(path);
        if (active) setResult({videoId, downloaded: !!exists});
      } catch (error) {
        if (active) setResult({videoId, downloaded: false});
        console.warn('Could not check YouTube download:', error?.message || error);
      }
    })();
    return () => { active = false; };
  }, [videoId, downloadsVersion]);

  return !!videoId && result.videoId === videoId && result.downloaded;
}
