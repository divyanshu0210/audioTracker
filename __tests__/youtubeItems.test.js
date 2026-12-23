import {upsertItem, upsertYoutubeMeta} from '../src/database/C';
import {updateItemFields} from '../src/database/U';
import {useMediaStore} from '../src/stores/useMediaStore';
import {addYouTubeSearchResultToList} from '../src/Search/YouTube/youtubeItems';

jest.mock('../src/database/C', () => ({
  upsertItem: jest.fn(),
  upsertYoutubeMeta: jest.fn(),
}));
jest.mock('../src/database/U', () => ({updateItemFields: jest.fn()}));
jest.mock('../src/stores/useMediaStore', () => ({
  useMediaStore: {getState: jest.fn()},
}));

describe('addYouTubeSearchResultToList', () => {
  const setItems = jest.fn();
  const saved = {id: 12, source_id: 'video-1', type: 'youtube_video'};
  const visible = {...saved, out_show: 1};
  const enriched = {...visible, channel_title: 'Channel', thumbnail: 'thumb.jpg'};

  beforeEach(() => {
    jest.clearAllMocks();
    useMediaStore.getState.mockReturnValue({setItems});
    upsertItem.mockResolvedValue(saved);
    updateItemFields.mockResolvedValue(visible);
    upsertYoutubeMeta.mockResolvedValue(enriched);
  });

  it('adds a video to the visible YouTube list with its metadata', async () => {
    const result = {
      id: 'video-1',
      kind: 'video',
      title: 'A video',
      duration: '3:25',
      channelTitle: 'Channel',
      thumbnail: 'thumb.jpg',
    };

    await expect(addYouTubeSearchResultToList(result)).resolves.toEqual(enriched);

    expect(upsertItem).toHaveBeenCalledWith({
      source_id: 'video-1',
      type: 'youtube_video',
      title: 'A video',
      parent_id: null,
      out_show: 1,
      duration: 205,
    });
    expect(updateItemFields).toHaveBeenCalledWith(saved.id, {out_show: 1});
    expect(upsertYoutubeMeta).toHaveBeenCalledWith({
      item_id: saved.id,
      channel_title: 'Channel',
      thumbnail: 'thumb.jpg',
    });
    expect(setItems).toHaveBeenCalledWith(expect.any(Function));
  });

  it('stores a playlist as a YouTube playlist without video duration', async () => {
    await addYouTubeSearchResultToList({
      id: 'playlist-1',
      kind: 'playlist',
      title: 'A playlist',
    });

    expect(upsertItem).toHaveBeenCalledWith(
      expect.objectContaining({
        source_id: 'playlist-1',
        type: 'youtube_playlist',
        duration: null,
      }),
    );
  });
});
