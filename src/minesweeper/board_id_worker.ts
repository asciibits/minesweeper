import {error, info, trace} from '../util/logging.js';
import {assert} from '../util/assert.js';
import {
  EncodedBoardState,
  KnownBoardState,
  assertBoardState,
  assertEncodedBoardState,
} from './minesweeper_storage.js';

/** Request to decode an `EncodedBoardState` into a `KnownBoardState`. */
export interface DecodeMessageRequest {
  messageType: 'DECODE';
  encodedBoardState: EncodedBoardState;
}

/** Worker reply carrying the decoded `KnownBoardState`. */
export interface DecodeMessageResponse {
  messageType: 'DECODE';
  boardState: KnownBoardState;
}

/** Request to encode a `KnownBoardState` into a URL-safe `EncodedBoardState`. */
export interface EncodeMessageRequest {
  messageType: 'ENCODE';
  boardState: KnownBoardState;
}

/** Worker reply carrying the encoded `EncodedBoardState`. */
export interface EncodeMessageResponse {
  messageType: 'ENCODE';
  encodedBoardState: EncodedBoardState;
}

export type MessageRequest = DecodeMessageRequest | EncodeMessageRequest;
export type MessageResponse = DecodeMessageResponse | EncodeMessageResponse;

/** Listener notified when a board encoding request completes. */
export interface EncodeBoardIdListener {
  handleEncodeResponse(encodedBoardState: EncodedBoardState): void;
}

/** Listener notified when a board decoding request completes. */
export interface DecodeBoardIdListener {
  handleDecodeResponse(boardState: KnownBoardState): void;
}

/**
 * Wraps the dedicated Web Worker that encodes and decodes URL board IDs off the
 * main thread.
 */
export class BoardIdWorker {
  private readonly worker: Worker;
  private readonly encodeListeners = new Set<EncodeBoardIdListener>();
  private readonly decodeListeners = new Set<DecodeBoardIdListener>();
  private terminated = false;

  constructor() {
    info('[BoardIdWorker] Starting Board ID worker');
    // deveoper mode - pull in the library directly
    this.worker = new Worker('../lib/ui/board_id_worker_entry.js', {
      type: 'module',
      name: 'BoardIdWorker',
    });
    this.worker.onerror = (e: ErrorEvent) => {
      error(
        '[BoardIdWorker.worker.onerror] Got error. Message: %o\nError: %o\n' +
          'filename: % o\nlineno: % o\nevent: % o',
        e.message,
        e.error,
        e.filename,
        e.lineno,
        e,
      );
    };
    this.worker.onmessageerror = (e: MessageEvent) => {
      error(
        '[BoardIdWorker.worker.onerror] Got error. Data: %oevent: %o',
        e.data,
        e,
      );
    };
    this.worker.onmessage = (e: MessageEvent) => {
      trace(
        '[BoardIdWorker.worker.onmessage] Message to worker received: %o',
        e,
      );
      const messageResponse = e.data as Partial<MessageResponse>;
      switch (messageResponse.messageType) {
        case 'DECODE':
          const {boardState: boardInfo} = messageResponse;
          assertBoardState(boardInfo);
          this.decodeListeners.forEach(l => l.handleDecodeResponse(boardInfo));
          break;
        case 'ENCODE':
          const {encodedBoardState} = messageResponse;
          assertEncodedBoardState(encodedBoardState);
          this.encodeListeners.forEach(l =>
            l.handleEncodeResponse(encodedBoardState),
          );
          break;
        default:
          throw new Error(
            'Unrecognized message response type: ' +
              JSON.stringify(messageResponse),
          );
      }
    };
    info('[BoardIdWorker] Board ID worker initialized');
  }

  requestEncode(boardState: KnownBoardState) {
    assert(!this.terminated, 'BoardIdWorker has been terminated');
    trace(
      '[BoardIdWorker.requestEncode] Sending encode request: %o',
      boardState,
    );
    this.worker.postMessage({
      messageType: 'ENCODE',
      boardState,
    } as EncodeMessageRequest);
  }

  requestDecode(encodedBoardState: EncodedBoardState) {
    assert(!this.terminated, 'BoardIdWorker has been terminated');
    trace(
      '[BoardIdWorker.requestDecode] Sending decode request: %o',
      encodedBoardState,
    );
    this.worker.postMessage({
      messageType: 'DECODE',
      encodedBoardState,
    } as DecodeMessageRequest);
  }

  addEncodeListener(listener: EncodeBoardIdListener) {
    assert(!this.terminated, 'BoardIdWorker has been terminated');
    trace('[BoardIdWorker.addEncodeListener]');
    this.encodeListeners.add(listener);
  }

  removeEncodeListener(listener: EncodeBoardIdListener) {
    assert(!this.terminated, 'BoardIdWorker has been terminated');
    trace('[BoardIdWorker.removeEncodeListener]');
    this.encodeListeners.delete(listener);
  }

  addDecodeListener(listener: DecodeBoardIdListener) {
    assert(!this.terminated, 'BoardIdWorker has been terminated');
    trace('[BoardIdWorker.addDecodeListener]');
    this.decodeListeners.add(listener);
  }

  removeDecodeListener(listener: DecodeBoardIdListener) {
    assert(!this.terminated, 'BoardIdWorker has been terminated');
    trace('[BoardIdWorker.removeDecodeListener]');
    this.decodeListeners.delete(listener);
  }

  terminate() {
    this.terminated = true;
    this.encodeListeners.clear();
    this.decodeListeners.clear();
    this.worker.terminate();
  }
}
