import type { DemoData } from '../store/demo-data';
import type { FileChange } from '../store/demo-store';

/** Where the document of a version is stored. */
export const snapshotKey = (boardId: string, snapshotId: string) =>
  `snapshots/${boardId}/${snapshotId}`;

/** Removes the versions of a board with their documents. */
export function removeSnapshots(boardId: string, data: DemoData, files: FileChange[]): void {
  for (const { id } of data.snapshots[boardId] ?? []) {
    files.push({ kind: 'remove', key: snapshotKey(boardId, id) });
  }
  delete data.snapshots[boardId];
}
