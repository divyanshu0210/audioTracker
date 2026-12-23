import {NativeModules} from 'react-native';
import useYouTubePolicyStore from '../src/Search/YouTube/youtubePolicyStore';

const cleanResult = {
  videoId: 'clean-video',
  title: 'Sanskrit pronunciation lecture for beginners',
  channelTitle: 'Language Study',
};
const sportsResult = {
  videoId: 'sports-video',
  title: 'Sports sample result',
  channelTitle: 'Sample Channel',
};

jest.mock('react-native', () => ({
  NativeEventEmitter: jest.fn(),
  NativeModules: {
    YouTubeContentPolicy: {
      classifyResults: jest.fn(),
    },
  },
  Platform: {OS: 'android'},
}));

describe('YouTube model category suggestions', () => {
  beforeEach(() => {
    NativeModules.YouTubeContentPolicy.classifyResults.mockClear();
    NativeModules.YouTubeContentPolicy.classifyResults.mockImplementation(items =>
      items.map((item, index) => ({
        index,
        category: item.text.includes('Sports sample result') ? 'sports' : 'education',
        categoryScore: 0.9,
      })),
    );
  });

  it('keeps every result and attaches the model category and score', async () => {
    const results = [cleanResult, sportsResult];

    const classified = await useYouTubePolicyStore.getState().classifyResults(results);

    expect(classified).toHaveLength(2);
    expect(classified).toEqual([
      {...cleanResult, policyCategory: 'education', policyCategoryScore: 0.9},
      {...sportsResult, policyCategory: 'sports', policyCategoryScore: 0.9},
    ]);
  });

  it('passes title and channel name to the native classifier', async () => {
    await useYouTubePolicyStore.getState().classifyResults([cleanResult]);

    expect(NativeModules.YouTubeContentPolicy.classifyResults).toHaveBeenCalledWith([
      {text: `${cleanResult.title} ${cleanResult.channelTitle}`},
    ]);
  });

  it('keeps all results visible when native classification is unavailable', async () => {
    const results = [{title: 'Result', channelTitle: 'Channel'}];
    NativeModules.YouTubeContentPolicy.classifyResults.mockRejectedValueOnce(new Error('offline'));

    await expect(useYouTubePolicyStore.getState().classifyResults(results)).resolves.toEqual(results);
  });
});
