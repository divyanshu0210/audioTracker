import {upsertItem, upsertYoutubeMeta} from '../../database/C';
import {updateItemFields} from '../../database/U';
import {useMediaStore} from '../../stores/useMediaStore';

export const durationToSeconds = duration => {
  if (Number.isFinite(duration)) return duration;
  if (typeof duration !== 'string') return null;

  const parts = duration.trim().split(':');
  if (!parts.length || parts.some(part => !/^\d+$/.test(part))) return null;

  return parts.reduce((seconds, part) => seconds * 60 + Number(part), 0);
};

// Save a search result directly into the user's YouTube list without opening
// it first. Search results already contain the metadata needed for the list;
// the result is also persisted so it survives the next database reload.
export const addYouTubeSearchResultToList = async result => {
  if (!result?.id || !['video', 'playlist'].includes(result.kind)) {
    throw new Error('This YouTube result cannot be added to the list');
  }

  const type = result.kind === 'playlist' ? 'youtube_playlist' : 'youtube_video';
  const saved = await upsertItem({
    source_id: result.source_id || result.id,
    type,
    title: result.title || (result.kind === 'playlist' ? 'YouTube playlist' : 'YouTube video'),
    parent_id: null,
    out_show: 1,
    duration: result.kind === 'video' ? durationToSeconds(result.duration) : null,
  });
  if (!saved?.id) throw new Error('Could not save this YouTube result');

  // upsertItem preserves an existing visibility value, including 0, so an
  // item previously opened but not kept must be explicitly made visible.
  const visible = await updateItemFields(saved.id, {out_show: 1});
  const item = await upsertYoutubeMeta({
    item_id: saved.id,
    channel_title: result.channelTitle || result.channel_title || '',
    thumbnail: result.thumbnail || null,
  });
  const listItem = item || visible || saved;

  useMediaStore.getState().setItems(current => [
    listItem,
    ...current.filter(
      existing =>
        existing.type !== type || existing.source_id !== (result.source_id || result.id),
    ),
  ]);

  return listItem;
};

// Search results are not library items until playback is requested. Persist
// the current YouTube queue as hidden items so watch history can join against
// the normal items table when each video is played.
export const persistYouTubeVideosForPlayback = async videos =>
  Promise.all(
    videos.map(async video => {
      if (!video) return video;
      const sourceId = video.source_id || video.id;
      if (!sourceId) return video;

      try {
        const item = await upsertItem({
          source_id: sourceId,
          type: 'youtube_video',
          title: video.title || 'YouTube video',
          duration: durationToSeconds(video.duration),
          out_show: 0,
          in_show: 0,
        });

        return item
          ? {
              ...video,
              ...item,
              source_id: sourceId,
              thumbnail: video.thumbnail,
              channelTitle: video.channelTitle,
              channel_title: video.channel_title,
            }
          : video;
      } catch (error) {
        console.warn('Could not save YouTube video for playback:', error?.message || error);
        return video;
      }
    }),
  );
