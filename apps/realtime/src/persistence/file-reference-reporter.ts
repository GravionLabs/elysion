import { REQUEST_ID_HEADER, currentRequestId } from '@elysion/node-logging';
import type { InternalTokenSigner } from '../auth/internal-token-signer.js';

const REQUEST_TIMEOUT_MS = 10_000;

/** What the backend answers to a report of a board's files. */
export interface FileReportAnswer {
  /** The kept versions whose list of files the backend asks for. */
  snapshotsWithoutFileList: string[];
  /** Entries of the `files` map whose file the backend wants to delete. */
  removableFileIds: string[];
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id) => typeof id === 'string') : [];

/**
 * Tells the business backend which files a board's canvas uses, so its limit of files counts those, and which files its
 * kept versions use (ADR 0039).
 */
export abstract class FileReferenceReporter {
  /**
   * `version` is the version of the stored document the ids were read from: `fileIds` those the canvas uses,
   * `listedFileIds` those of its `files` map. Throws when the backend did not take the report; the next save reports
   * again.
   */
  abstract report(
    boardId: string,
    version: number,
    fileIds: readonly string[],
    listedFileIds: readonly string[],
  ): Promise<FileReportAnswer>;

  /** Stores the list of a kept version; a version that was deleted meanwhile is ignored. Throws otherwise. */
  abstract reportSnapshot(
    boardId: string,
    snapshotId: string,
    fileIds: readonly string[],
  ): Promise<void>;
}

export class HttpFileReferenceReporter extends FileReferenceReporter {
  private readonly baseUrl: string;

  constructor(
    private readonly tokens: InternalTokenSigner,
    baseUrl = process.env.BUSINESS_BACKEND_URL ?? 'http://localhost:5174',
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
  ) {
    super();
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async report(
    boardId: string,
    version: number,
    fileIds: readonly string[],
    listedFileIds: readonly string[],
  ): Promise<FileReportAnswer> {
    const response = await this.put(`${encodeURIComponent(boardId)}/file-references`, {
      version,
      fileIds,
      listedFileIds,
    });
    // 204: a backend from before it asked for the lists of versions (during an update).
    if (response.status === 204) return { snapshotsWithoutFileList: [], removableFileIds: [] };
    if (response.status !== 200) {
      throw new Error(`The file report was answered with ${response.status}, expected 200`);
    }
    const answer = (await response.json()) as Record<string, unknown>;
    // A backend from before it removed files names none to remove.
    return {
      snapshotsWithoutFileList: strings(answer.snapshotsWithoutFileList),
      removableFileIds: strings(answer.removableFileIds),
    };
  }

  async reportSnapshot(
    boardId: string,
    snapshotId: string,
    fileIds: readonly string[],
  ): Promise<void> {
    const response = await this.put(
      `${encodeURIComponent(boardId)}/snapshots/${encodeURIComponent(snapshotId)}/file-references`,
      { fileIds },
    );
    if (response.status !== 204 && response.status !== 404) {
      throw new Error(`The list of a version was answered with ${response.status}, expected 204`);
    }
  }

  private async put(path: string, body: unknown): Promise<Response> {
    const requestId = currentRequestId();
    return fetch(`${this.baseUrl}/internal/boards/${path}`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${await this.tokens.sign()}`,
        ...(requestId === undefined ? {} : { [REQUEST_ID_HEADER]: requestId }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }
}
