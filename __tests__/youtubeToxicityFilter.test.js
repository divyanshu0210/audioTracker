import {NativeModules} from 'react-native';
import useYouTubePolicyStore from '../src/Search/YouTube/youtubePolicyStore';

const cleanResult = {
  videoId: 'clean-video',
  title: 'Sanskrit pronunciation lecture for beginners',
  channelTitle: 'Language Study',
};
const blockedResult = {
  videoId: 'blocked-video',
  title: 'Policy-blocked sample result',
  channelTitle: 'Sample Channel',
};

jest.mock('react-native', () => ({
  NativeEventEmitter: jest.fn(),
  NativeModules: {
    YouTubeContentPolicy: {
      filterResults: jest.fn(),
    },
  },
  Platform: {OS: 'android'},
}));

describe('YouTube content policy filtering', () => {
  beforeEach(() => {
    useYouTubePolicyStore.getState().setFilteringEnabled(true);
    NativeModules.YouTubeContentPolicy.filterResults.mockClear();
    NativeModules.YouTubeContentPolicy.filterResults.mockImplementation(items =>
      items.map((item, index) => ({
        index,
        blocked: item.text.includes('Policy-blocked sample result'),
      })),
    );
  });

  it('bypasses classification when the development switch is off', async () => {
    const results = [blockedResult];
    useYouTubePolicyStore.getState().setFilteringEnabled(false);

    await expect(useYouTubePolicyStore.getState().filterResults(results)).resolves.toEqual(results);
    expect(NativeModules.YouTubeContentPolicy.filterResults).not.toHaveBeenCalled();

    useYouTubePolicyStore.getState().setFilteringEnabled(true);
    await expect(useYouTubePolicyStore.getState().filterResults(results)).resolves.toEqual([]);
  });

  it('removes results classified as blocked and keeps clean results', async () => {
    const results = [cleanResult, blockedResult];

    const filtered = await useYouTubePolicyStore.getState().filterResults(results);

    expect(filtered).toEqual([cleanResult]);
  });

  it('passes title and channel name to the native classifier', async () => {
    await useYouTubePolicyStore.getState().filterResults([cleanResult]);

    expect(NativeModules.YouTubeContentPolicy.filterResults).toHaveBeenCalledWith([
      {text: `${cleanResult.title} ${cleanResult.channelTitle}`},
    ]);
  });

  it('fails open when native classification is unavailable', async () => {
    const results = [{title: 'Result', channelTitle: 'Channel'}];
    NativeModules.YouTubeContentPolicy.filterResults.mockRejectedValueOnce(new Error('offline'));

    await expect(useYouTubePolicyStore.getState().filterResults(results)).resolves.toEqual(results);
  });
});
