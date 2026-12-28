import {trace} from '../util/logging.js';
import {
  DecodeMessageResponse,
  MessageRequest,
} from '../minesweeper/board_id_worker.js';
import {
  EncodedBoardState,
  KnownBoardState,
  KnownCell,
  assertBoardState,
  assertEncodedBoardState,
  decodeBoardState,
  encodeBoardId,
  encodeElapsedTime,
  encodeViewState,
} from '../minesweeper/minesweeper_storage.js';

export class CachedDecoder {
  // The decoded board state
  private width?: number;
  private height?: number;
  private cellData?: KnownCell[];
  private cachedElapsedTime?: number;
  private cachedStartPos?: {x: number; y: number};

  // The encoded board state
  private boardId?: string;
  private viewState?: string;
  private elapsedTime?: string;

  constructor() {}

  encodeBoardState(boardState: KnownBoardState): EncodedBoardState {
    const {
      width,
      height,
      cellData,
      elapsedTime: knownElapsedTime,
      startPos,
    } = boardState;
    const startMatch =
      startPos?.x === this.cachedStartPos?.x &&
      startPos?.y === this.cachedStartPos?.y;
    let minesMatch = false;
    let cellsMatch = false;
    if (
      width === this.width &&
      height === this.height &&
      this.boardId !== undefined &&
      this.cellData !== undefined &&
      this.cellData.length === cellData.length
    ) {
      minesMatch = true;
      cellsMatch = true;
      const cachedCellData = this.cellData;
      for (let i = 0; i < cellData.length; i++) {
        const cur = cellData[i];
        const prev = cachedCellData[i];
        if (
          cur.isMine !== prev.isMine ||
          Boolean(cur.isWall) !== Boolean(prev.isWall)
        ) {
          minesMatch = false;
          cellsMatch = false;
          break;
        }
        if (cur.openState !== prev.openState) {
          cellsMatch = false;
        }
      }
    }
    const boardId = minesMatch ? this.boardId! : encodeBoardId(boardState);
    const viewState =
      cellsMatch && startMatch ? this.viewState : encodeViewState(boardState);
    const elapsedTime =
      knownElapsedTime === this.cachedElapsedTime
        ? this.elapsedTime
        : encodeElapsedTime(knownElapsedTime);

    this.width = width;
    this.height = height;
    this.cellData = cellData.map(c => ({
      isMine: c.isMine,
      isWall: c.isWall,
      openState: c.openState,
    }));
    this.cachedElapsedTime = knownElapsedTime;
    this.cachedStartPos = startPos ? {x: startPos.x, y: startPos.y} : undefined;
    this.boardId = boardId;
    this.viewState = viewState;
    this.elapsedTime = elapsedTime;

    return {boardId, viewState, elapsedTime};
  }
}

/**
 * Window is undefined when this is loaded as a worker module, and onmessage is
 * undefined when loaded as a node test
 */
if (typeof window === 'undefined' && typeof onmessage !== 'undefined') {
  const cachedDecoder = new CachedDecoder();

  // setLoggingLevel(LoggingLevel.TRACE);
  onmessage = (e: MessageEvent) => {
    trace('Processing web worker event: %o', e);
    const message = e.data as Partial<MessageRequest>;
    switch (message.messageType) {
      case 'ENCODE': {
        const {boardState} = message;
        assertBoardState(boardState);
        const encodedBoardState = cachedDecoder.encodeBoardState(boardState);
        postMessage({
          messageType: 'ENCODE',
          encodedBoardState,
        });
        break;
      }
      case 'DECODE': {
        const {encodedBoardState} = message;
        assertEncodedBoardState(encodedBoardState);
        const boardState = decodeBoardState(encodedBoardState);
        postMessage({
          messageType: 'DECODE',
          boardState,
        } as DecodeMessageResponse);
        break;
      }
      default:
        throw new Error('Unknown message type: ' + message.messageType);
    }
  };
}
