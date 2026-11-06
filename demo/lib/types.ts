import type { Page, Locator } from "@playwright/test";

export interface SceneHelpers {
  moveSmooth: (x: number, y: number, durationMs?: number) => Promise<void>;
  clickPoint: (x: number, y: number) => Promise<void>;
  moveAndClick: (target: Locator | string, label?: string) => Promise<void>;
  highlight: (target: Locator | string) => Promise<void>;
  showCaption: (text: string) => Promise<void>;
  hideCaption: () => Promise<void>;
  sleep: (ms: number) => Promise<void>;
}

export interface Scene {
  id: string;
  name: string;
  caption: string;
  voiceover: string;
  action: (page: Page, helpers: SceneHelpers, context: SceneContext) => Promise<void>;
  /** Optional fixed duration override in milliseconds */
  durationMs?: number;
}

export interface SceneContext {
  baseUrl: string;
  lectureId?: string;
  assetsDir: string;
}

export interface TTSOptions {
  voice?: string;
  rate?: string;
  pitch?: string;
}

export interface FFmpegOptions {
  fps?: number;
  crf?: number;
  preset?: string;
  videoBitrate?: string;
  audioBitrate?: string;
}
