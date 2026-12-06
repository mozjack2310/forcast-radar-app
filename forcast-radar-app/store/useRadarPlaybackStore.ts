import { create } from "zustand";

export interface RadarFrame {
  timestamp: number;
  isoTime: string;
  tileUrlTemplate: string;
}

export interface RadarPlaybackState {
  frames: RadarFrame[];
  currentFrameIndex: number;
  isPlaying: boolean;
  playbackSpeedMs: number;
  radarOpacity: number;
  setFrames: (frames: RadarFrame[]) => void;
  setCurrentFrameIndex: (index: number) => void;
  stepForward: () => void;
  stepBackward: () => void;
  togglePlay: () => void;
  setPlaying: (playing: boolean) => void;
  setPlaybackSpeedMs: (speedMs: number) => void;
  setRadarOpacity: (opacity: number) => void;
}

export const useRadarPlaybackStore = create<RadarPlaybackState>((set) => ({
  frames: [],
  currentFrameIndex: 0,
  isPlaying: false,
  playbackSpeedMs: 650,
  radarOpacity: 0.75,

  setFrames: (frames) =>
    set({
      frames,
      currentFrameIndex: frames.length > 0 ? frames.length - 1 : 0,
    }),

  setCurrentFrameIndex: (index) =>
    set((state) => {
      if (state.frames.length === 0) {
        return { currentFrameIndex: 0 };
      }
      const bounded = Math.max(0, Math.min(index, state.frames.length - 1));
      return { currentFrameIndex: bounded };
    }),

  stepForward: () =>
    set((state) => {
      if (state.frames.length === 0) {
        return { currentFrameIndex: 0 };
      }
      return {
        currentFrameIndex: (state.currentFrameIndex + 1) % state.frames.length,
      };
    }),

  stepBackward: () =>
    set((state) => {
      if (state.frames.length === 0) {
        return { currentFrameIndex: 0 };
      }
      return {
        currentFrameIndex:
          (state.currentFrameIndex - 1 + state.frames.length) %
          state.frames.length,
      };
    }),

  togglePlay: () => set((state) => ({ isPlaying: !state.isPlaying })),
  setPlaying: (playing) => set({ isPlaying: playing }),
  setPlaybackSpeedMs: (speedMs) => set({ playbackSpeedMs: speedMs }),
  setRadarOpacity: (opacity) =>
    set({ radarOpacity: Math.max(0, Math.min(1, opacity)) }),
}));
