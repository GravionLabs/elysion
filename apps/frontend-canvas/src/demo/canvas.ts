import type { ExportFormat } from '../board-io';
import type { StartOptions } from '../facilitation/voting';

/** What the demo uses of `<elysion-canvas>`: its public methods and events. */
export interface DemoCanvas extends EventTarget {
  startTimer(durationMs: number): Promise<void>;
  pauseTimer(): Promise<void>;
  resumeTimer(): Promise<void>;
  extendTimer(ms: number): Promise<void>;
  stopTimer(): Promise<void>;
  startVoting(options: Omit<StartOptions, 'elementIds'>): Promise<void>;
  endVoting(): Promise<void>;
  clearVotingResults(): Promise<void>;
  scrollToElement(elementId: string): Promise<void>;
  exportBoard(format: ExportFormat): Promise<Blob | null>;
  exportThumbnail(): Promise<Blob | null>;
  importFile(file: Blob): Promise<number>;
}
