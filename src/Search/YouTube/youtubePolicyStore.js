import {create} from 'zustand';
import {NativeModules, Platform} from 'react-native';

const native = NativeModules.YouTubeContentPolicy;
let modelStatusRequest;

const useYouTubePolicyStore = create(set => ({
  modelStatus: Platform.OS === 'android' ? 'checking' : 'unavailable',
  modelSizeBytes: 0,

  checkModelStatus: () => {
    if (Platform.OS !== 'android' || !native?.capabilities) {
      set({modelStatus: 'unavailable', modelSizeBytes: 0});
      return Promise.resolve();
    }
    if (modelStatusRequest) return modelStatusRequest;

    set({modelStatus: 'checking'});
    modelStatusRequest = native.capabilities()
      .then(capabilities => {
        set({
          modelStatus: capabilities?.modelReady ? 'ready' : 'unavailable',
          modelSizeBytes: capabilities?.modelSizeBytes || 0,
        });
      })
      .catch(() => set({modelStatus: 'unavailable', modelSizeBytes: 0}))
      .finally(() => {
        modelStatusRequest = null;
      });
    return modelStatusRequest;
  },

  classifyResults: async items => {
    if (!items?.length || Platform.OS !== 'android' || !native?.classifyResults) return items || [];

    const inputs = items.map(item => ({
      text: [item.title, item.description, item.channelTitle, item.channel_title]
        .filter(Boolean)
        .join(' '),
    }));
    try {
      const decisions = await native.classifyResults(inputs);
      const byIndex = new Map((decisions || []).map(decision => [decision.index, decision]));
      return items.map((item, index) => {
        const decision = byIndex.get(index);
        return {
          ...item,
          policyCategory: decision?.category || '',
          policyCategoryScore: decision?.categoryScore || 0,
        };
      });
    } catch (error) {
      console.warn('YouTube content classification failed:', error?.message || error);
      return items;
    }
  },
}));

export default useYouTubePolicyStore;
