import {
  KeyValueStorage,
  LocalTournamentStore,
  TOURNAMENT_TOKEN_PREFIX,
  decodeTournamentToken,
  encodeTournamentToken,
  hashTournamentKey,
  isTournamentToken,
} from './tournament_store.js';

function makeMemoryStorage(): KeyValueStorage & {data: Map<string, string>} {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string): string | null {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
  };
}

describe('tournament_store', () => {
  it('round-trips boardId with and without viewState in masked t1. tokens', () => {
    const startOnly = encodeTournamentToken({boardId: 'abc123XYZ_-9'});
    expect(isTournamentToken(startOnly)).toBeTrue();
    expect(startOnly.startsWith(TOURNAMENT_TOKEN_PREFIX)).toBeTrue();
    expect(startOnly).not.toContain('abc123XYZ');
    expect(decodeTournamentToken(startOnly)).toEqual({
      boardId: 'abc123XYZ_-9',
      viewState: undefined,
    });

    const withState = encodeTournamentToken({
      boardId: 'gZDo77ThXyDjnSJmyAkADZ2PC9M',
      viewState: 'AbCdEfGh_12345',
    });
    expect(isTournamentToken(withState)).toBeTrue();
    expect(withState).not.toContain('gZDo77Th');
    expect(withState).not.toContain('AbCdEfGh');
    expect(decodeTournamentToken(withState)).toEqual({
      boardId: 'gZDo77ThXyDjnSJmyAkADZ2PC9M',
      viewState: 'AbCdEfGh_12345',
    });
  });

  it('rejects tampered, truncated, or malformed tokens', () => {
    const token = encodeTournamentToken({
      boardId: 'rawBoardIdValue',
      viewState: 'rawState',
    });
    const lastChar = token[token.length - 1];
    const flipped = token.slice(0, -1) + (lastChar === 'A' ? 'B' : 'A');
    expect(decodeTournamentToken(flipped)).toBeNull();
    expect(decodeTournamentToken(token.slice(0, -2))).toBeNull();
    expect(decodeTournamentToken('not-a-token')).toBeNull();
    expect(decodeTournamentToken('t1.')).toBeNull();
    expect(decodeTournamentToken('t1.!!!')).toBeNull();
  });

  it('tracks hashed attempts and locks unfinished boards against Builder peeking', async () => {
    const storage = makeMemoryStorage();
    const store = new LocalTournamentStore(storage);
    const boardId = 'secretBoardId123';
    const attemptKey = `${boardId}|4,4`;

    const token = await store.create({boardId, viewState: 'startState'});
    expect(await store.resolve(token)).toEqual({
      boardId,
      viewState: 'startState',
    });
    expect(await store.getAttemptCount(attemptKey)).toBe(0);
    expect(store.isBoardLockedForBuilder(boardId)).toBeFalse();

    expect(await store.recordAttempt(attemptKey, boardId)).toBe(1);
    expect(await store.recordAttempt(attemptKey, boardId)).toBe(2);
    expect(await store.getAttemptCount(attemptKey)).toBe(2);
    expect(store.isBoardLockedForBuilder(boardId)).toBeTrue();

    // Ensure raw boardId is not written to localStorage.
    for (const value of storage.data.values()) {
      expect(value).not.toContain(boardId);
    }
    expect(storage.data.get('tournamentAttempts')).toContain(
      hashTournamentKey(attemptKey),
    );
    expect(storage.data.get('tournamentLockedBoards')).toContain(
      hashTournamentKey(boardId),
    );

    // Finishing unlocks the board and returns unmasked payload.
    const finished = await store.finish(
      token,
      {boardId},
      {outcome: 'WON', viewState: 'finalState', timing: 't1'},
    );
    expect(finished).toEqual({boardId, viewState: 'finalState'});
    expect(store.isBoardLockedForBuilder(boardId)).toBeFalse();
    expect(await store.getAttemptCount(attemptKey)).toBe(2);
  });

  it('accepts legacy unmasked boardIds in resolve()', async () => {
    const store = new LocalTournamentStore(makeMemoryStorage());
    expect(await store.resolve('legacyRawBoardId')).toEqual({
      boardId: 'legacyRawBoardId',
    });
  });

  it('caps stored attempt and lock entries at 100', async () => {
    const storage = makeMemoryStorage();
    const store = new LocalTournamentStore(storage);
    for (let i = 0; i < 120; i++) {
      await store.recordAttempt(`board-${i}|0,0`, `board-${i}`);
    }
    expect(store.isBoardLockedForBuilder('board-0')).toBeFalse();
    expect(store.isBoardLockedForBuilder('board-119')).toBeTrue();
    expect(await store.getAttemptCount('board-0|0,0')).toBe(0);
    expect(await store.getAttemptCount('board-119|0,0')).toBe(1);
  });
});
