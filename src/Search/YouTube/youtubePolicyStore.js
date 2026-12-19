import {create} from 'zustand';
import {NativeModules, Platform} from 'react-native';

const native = NativeModules.YouTubeContentPolicy;
let modelStatusRequest;

const useYouTubePolicyStore = create((set, get) => ({
  filteringEnabled: true,
  modelStatus: Platform.OS === 'android' ? 'checking' : 'unavailable',
  modelSizeBytes: 0,

  setFilteringEnabled: filteringEnabled => set({filteringEnabled}),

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

  filterResults: async items => {
    if (!items?.length || Platform.OS !== 'android' || !native?.filterResults) return items || [];
    if (__DEV__ && !get().filteringEnabled) return items;

    const inputs = items.map(item => ({
      text: [item.title, item.description, item.channelTitle, item.channel_title]
        .filter(Boolean)
        .join(' '),
    }));
    try {
      const decisions = await native.filterResults(inputs);
      const blocked = new Set(
        (decisions || []).filter(decision => decision?.blocked).map(decision => decision.index),
      );
      return items.filter((_item, index) => !blocked.has(index));
    } catch (error) {
      console.warn('YouTube content policy filtering failed:', error?.message || error);
      return items;
    }
  },
}));

export default useYouTubePolicyStore;
