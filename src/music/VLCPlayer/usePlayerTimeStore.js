// stores/playerTimeStore.js
import { create } from 'zustand';

const usePlayerTimeStore = create((set, get) => ({
  currentTime: 0,
  duration: 0,
  isPlaying: false,

  // --- moved out of VLCPlayerComponent ---
  isPaused: false,
  controlsVisible: true,
  // Lives here rather than in VLCPlayerComponent so a stall doesn't re-render
  // <VLCPlayer> itself — only the two small pieces of chrome that show it.
  isBuffering: true,
  skipDirection: null,      // 'forward' | 'backward' | null
  showSkipIndicator: false,

  setCurrentTime: time => set(state => state.currentTime === time ? state : {currentTime: time}),
  setDuration: duration => set(state => state.duration === duration ? state : {duration}),
  setIsPlaying: isPlaying => set(state => state.isPlaying === isPlaying ? state : {isPlaying}),
  setIsPaused: isPaused => set(state => state.isPaused === isPaused ? state : {isPaused}),
  setControlsVisible: controlsVisible => set(state => state.controlsVisible === controlsVisible ? state : {controlsVisible}),
  setIsBuffering: isBuffering => set(state => state.isBuffering === isBuffering ? state : {isBuffering}),
  setSkipDirection: skipDirection => set(state => state.skipDirection === skipDirection ? state : {skipDirection}),
  setShowSkipIndicator: showSkipIndicator => set(state => state.showSkipIndicator === showSkipIndicator ? state : {showSkipIndicator}),

  // Read without subscribing (use in callbacks to avoid stale closures)
  getCurrentTime: () => get().currentTime,
  getDuration: () => get().duration,
  getIsPaused: () => get().isPaused,
  getIsBuffering: () => get().isBuffering,
}));

export default usePlayerTimeStore;
