const assert = require('node:assert/strict');
const test = require('node:test');
const { spawn } = require('node:child_process');
const path = require('node:path');
const WebSocket = require('ws');
const xiangqi = require('../public/xiangqi/xiangqi');

const {
  RED,
  BLACK,
  createInitialBoard,
  boardFromFen,
  boardToKey,
  isInCheck,
  areKingsFacing,
  isMoveLegal,
  getLegalMovesForPiece,
  getAllLegalMoves,
  formatMoveNotation,
  isInsufficientMaterial,
  getCapturedPieces,
  playMove,
  undoMoves,
  evaluateOutcome,
  chooseComputerMove,
} = xiangqi;

function emptyBoard() {
  return Array.from({ length: 10 }, () => Array(9).fill(null));
}

function makeRoom(board, turn = RED) {
  return {
    board,
    initialPosKey: boardToKey(board, turn),
    history: [],
    turn,
    inCheck: isInCheck(board, turn),
    halfMoveClock: 0,
  };
}

test('initial board has 32 pieces and 44 legal opening moves for Red', () => {
  const board = createInitialBoard();
  let count = 0;
  for (const row of board) {
    for (const cell of row) {
      if (cell) count++;
    }
  }
  assert.equal(count, 32);
  assert.equal(isInCheck(board, RED), false);
  assert.equal(isInCheck(board, BLACK), false);
  assert.equal(areKingsFacing(board), false);
  assert.equal(getAllLegalMoves(board, RED).length, 44);
  assert.equal(getAllLegalMoves(board, BLACK).length, 44);
});

test('flying general rule forbids exposing facing kings and detects check', () => {
  const board = emptyBoard();
  board[0][4] = 'k';
  board[9][4] = 'K';
  board[5][4] = 'R';
  assert.equal(areKingsFacing(board), false);
  // Moving rook off the file exposes flying general -> illegal
  assert.equal(isMoveLegal(board, { row: 5, col: 4 }, { row: 5, col: 3 }, RED), false);
  // Moving rook along the file keeps blocking -> legal
  assert.equal(isMoveLegal(board, { row: 5, col: 4 }, { row: 3, col: 4 }, RED), true);
  // Black king moving sideways is legal
  assert.equal(isMoveLegal(board, { row: 0, col: 4 }, { row: 0, col: 3 }, BLACK), true);

  // Without blocker, kings face each other and cannot step into facing file
  board[5][4] = null;
  board[0][4] = null;
  board[0][3] = 'k';
  assert.equal(isMoveLegal(board, { row: 0, col: 3 }, { row: 0, col: 4 }, BLACK), false);
});

test('horse respects leg blocking (蹩马腿) for movement and check', () => {
  const board = emptyBoard();
  board[0][3] = 'k';
  board[9][5] = 'K';
  board[5][4] = 'N';
  // Unblocked horse has 8 moves
  assert.equal(getLegalMovesForPiece(board, 5, 4).length, 8);
  // Block upward leg
  board[4][4] = 'p';
  assert.equal(getLegalMovesForPiece(board, 5, 4).length, 6);
  assert.equal(isMoveLegal(board, { row: 5, col: 4 }, { row: 3, col: 3 }, RED), false);
  assert.equal(isMoveLegal(board, { row: 5, col: 4 }, { row: 3, col: 5 }, RED), false);
  // Check detection respects leg
  board[0][3] = null;
  board[0][4] = 'k';
  board[2][3] = 'N';
  assert.equal(isInCheck(board, BLACK), true);
  board[1][3] = 'a'; // blocks the horse leg toward (0,4)!
  assert.equal(isInCheck(board, BLACK), false);
});

test('elephant respects river boundary and eye blocking (塞象眼)', () => {
  const board = emptyBoard();
  board[0][3] = 'k';
  board[9][5] = 'K';
  board[5][2] = 'B';
  // Cannot cross river to row 3
  assert.equal(isMoveLegal(board, { row: 5, col: 2 }, { row: 3, col: 0 }, RED), false);
  assert.equal(isMoveLegal(board, { row: 5, col: 2 }, { row: 3, col: 4 }, RED), false);
  // Can go back to (7,0) and (7,4)
  assert.equal(isMoveLegal(board, { row: 5, col: 2 }, { row: 7, col: 0 }, RED), true);
  assert.equal(isMoveLegal(board, { row: 5, col: 2 }, { row: 7, col: 4 }, RED), true);
  // Block eye at (6,3)
  board[6][3] = 'p';
  assert.equal(isMoveLegal(board, { row: 5, col: 2 }, { row: 7, col: 4 }, RED), false);
  assert.equal(isMoveLegal(board, { row: 5, col: 2 }, { row: 7, col: 0 }, RED), true);
});

test('cannon moves without jumping and captures only with exactly one screen', () => {
  const board = emptyBoard();
  board[0][3] = 'k';
  board[9][5] = 'K';
  board[5][4] = 'C';
  board[2][4] = 'p'; // first piece (screen)
  board[1][4] = 'r'; // target behind 1 screen
  board[0][4] = 'n'; // behind 2 screens (unreachable)

  // Can slide to empty squares before screen
  assert.equal(isMoveLegal(board, { row: 5, col: 4 }, { row: 3, col: 4 }, RED), true);
  // Cannot capture screen directly
  assert.equal(isMoveLegal(board, { row: 5, col: 4 }, { row: 2, col: 4 }, RED), false);
  // Can capture rook behind exact 1 screen
  assert.equal(isMoveLegal(board, { row: 5, col: 4 }, { row: 1, col: 4 }, RED), true);
  // Cannot jump over 2 screens
  assert.equal(isMoveLegal(board, { row: 5, col: 4 }, { row: 0, col: 4 }, RED), false);
  // Must check king through exact 1 screen
  board[0][3] = null;
  board[0][4] = 'k';
  board[1][4] = null;
  assert.equal(isInCheck(board, BLACK), true);
  board[1][4] = 'r';
  assert.equal(isInCheck(board, BLACK), false);
});

test('pawn moves forward only before river, and sideways after crossing', () => {
  const board = emptyBoard();
  board[0][3] = 'k';
  board[9][5] = 'K';
  board[6][4] = 'P';
  assert.deepEqual(getLegalMovesForPiece(board, 6, 4), [{ row: 5, col: 4 }]);
  board[4][4] = 'P';
  const crossedMoves = getLegalMovesForPiece(board, 4, 4);
  assert.equal(crossedMoves.length, 3);
  assert.ok(crossedMoves.some((m) => m.row === 3 && m.col === 4));
  assert.ok(crossedMoves.some((m) => m.row === 4 && m.col === 3));
  assert.ok(crossedMoves.some((m) => m.row === 4 && m.col === 5));
  assert.ok(!crossedMoves.some((m) => m.row === 5 && m.col === 4));
});

test('Chinese move notation formats standard and disambiguated moves', () => {
  const board = createInitialBoard();
  assert.equal(formatMoveNotation(board, { row: 7, col: 7 }, { row: 7, col: 4 }), '炮二平五');
  assert.equal(formatMoveNotation(board, { row: 9, col: 7 }, { row: 7, col: 6 }), '马二进三');
  assert.equal(formatMoveNotation(board, { row: 0, col: 7 }, { row: 2, col: 6 }), '马8进7');
  assert.equal(formatMoveNotation(board, { row: 6, col: 2 }, { row: 5, col: 2 }), '兵七进一');
  assert.equal(formatMoveNotation(board, { row: 2, col: 7 }, { row: 2, col: 4 }), '炮8平5');

  const doubled = emptyBoard();
  doubled[0][3] = 'k';
  doubled[9][5] = 'K';
  doubled[3][4] = 'R';
  doubled[6][4] = 'R';
  assert.equal(formatMoveNotation(doubled, { row: 3, col: 4 }, { row: 2, col: 4 }), '前车进一');
  assert.equal(formatMoveNotation(doubled, { row: 6, col: 4 }, { row: 8, col: 4 }), '后车退二');

  doubled[2][2] = 'P';
  doubled[4][2] = 'P';
  doubled[6][2] = 'P';
  assert.equal(formatMoveNotation(doubled, { row: 2, col: 2 }, { row: 2, col: 3 }), '前兵平六');
  assert.equal(formatMoveNotation(doubled, { row: 4, col: 2 }, { row: 4, col: 1 }), '中兵平八');
  assert.equal(formatMoveNotation(doubled, { row: 6, col: 2 }, { row: 5, col: 2 }), '后兵进一');
});

test('checkmate and stalemate both win for the attacking side', () => {
  // Classic double-rook checkmate on back rank
  const mateBoard = emptyBoard();
  mateBoard[0][4] = 'k';
  mateBoard[9][5] = 'K';
  mateBoard[1][0] = 'R';
  mateBoard[2][1] = 'R';
  const room1 = makeRoom(mateBoard, RED);
  assert.ok(playMove(room1, { row: 2, col: 1 }, { row: 0, col: 1 }, RED));
  const out1 = evaluateOutcome(room1, RED);
  assert.equal(out1.winner, RED);
  assert.equal(out1.winType, 'checkmate');

  // Stalemate (困毙): Black king trapped at (0,3), not in check, every move attacked
  const staleBoard = emptyBoard();
  staleBoard[0][3] = 'k';
  staleBoard[9][5] = 'K';
  staleBoard[2][4] = 'R'; // controls col 4
  staleBoard[3][3] = 'R'; // will move to (1,7)? Wait: control row 1
  const room2 = makeRoom(staleBoard, RED);
  assert.ok(playMove(room2, { row: 3, col: 3 }, { row: 1, col: 7 }, RED) === null);
  staleBoard[1][7] = 'R';
  staleBoard[3][3] = null;
  // Move red king harmlessly while black king is stalemated
  assert.ok(playMove(room2, { row: 9, col: 5 }, { row: 9, col: 4 }, RED));
  assert.equal(isInCheck(room2.board, BLACK), false);
  const out2 = evaluateOutcome(room2, RED);
  assert.equal(out2.winner, RED);
  assert.equal(out2.winType, 'stalemate');
});

test('draw rules: insufficient material, 60-move clock, repetition, and perpetual check', () => {
  const bare = emptyBoard();
  bare[0][4] = 'k';
  bare[9][4] = 'K';
  bare[9][3] = 'A';
  bare[0][5] = 'a';
  bare[2][2] = 'b';
  assert.equal(isInsufficientMaterial(bare), true);
  bare[6][0] = 'P';
  assert.equal(isInsufficientMaterial(bare), false);

  // 60 full moves = 120 half-moves without capture
  const clockBoard = emptyBoard();
  clockBoard[0][3] = 'k';
  clockBoard[9][5] = 'K';
  clockBoard[5][0] = 'R';
  clockBoard[5][8] = 'r';
  const room = makeRoom(clockBoard, RED);
  room.halfMoveClock = 119;
  assert.ok(playMove(room, { row: 5, col: 0 }, { row: 4, col: 0 }, RED));
  assert.equal(evaluateOutcome(room, RED).winType, 'draw_60');

  // Perpetual check loses on 3rd occurrence of position (even when responder moves last to repeat)
  const pBoard = emptyBoard();
  pBoard[0][4] = 'k';
  pBoard[9][5] = 'K';
  pBoard[5][3] = 'R';
  const pRoom = makeRoom(pBoard, RED);
  const seq = [
    [{ row: 5, col: 3 }, { row: 5, col: 4 }, RED], // check
    [{ row: 0, col: 4 }, { row: 0, col: 3 }, BLACK],
    [{ row: 5, col: 4 }, { row: 5, col: 3 }, RED], // check
    [{ row: 0, col: 3 }, { row: 0, col: 4 }, BLACK], // pos repeat 2
    [{ row: 5, col: 3 }, { row: 5, col: 4 }, RED], // check
    [{ row: 0, col: 4 }, { row: 0, col: 3 }, BLACK],
    [{ row: 5, col: 4 }, { row: 5, col: 3 }, RED], // check
    [{ row: 0, col: 3 }, { row: 0, col: 4 }, BLACK], // pos repeat 3 -> Red perpetual check!
  ];
  let out = null;
  for (const [from, to, color] of seq) {
    assert.ok(playMove(pRoom, from, to, color));
    out = evaluateOutcome(pRoom, color);
    if (out) break;
  }
  assert.equal(out.winType, 'perpetual_check');
  assert.equal(out.winner, BLACK);

  // Quiet threefold repetition draws
  const qBoard = emptyBoard();
  qBoard[0][3] = 'k';
  qBoard[9][5] = 'K';
  qBoard[5][0] = 'R';
  qBoard[5][8] = 'r';
  const qRoom = makeRoom(qBoard, RED);
  const qSeq = [
    [{ row: 5, col: 0 }, { row: 6, col: 0 }, RED],
    [{ row: 5, col: 8 }, { row: 6, col: 8 }, BLACK],
    [{ row: 6, col: 0 }, { row: 5, col: 0 }, RED],
    [{ row: 6, col: 8 }, { row: 5, col: 8 }, BLACK],
    [{ row: 5, col: 0 }, { row: 6, col: 0 }, RED],
    [{ row: 5, col: 8 }, { row: 6, col: 8 }, BLACK],
    [{ row: 6, col: 0 }, { row: 5, col: 0 }, RED],
    [{ row: 6, col: 8 }, { row: 5, col: 8 }, BLACK],
  ];
  let qOut = null;
  for (const [from, to, color] of qSeq) {
    assert.ok(playMove(qRoom, from, to, color));
    qOut = evaluateOutcome(qRoom, color);
    if (qOut) break;
  }
  assert.equal(qOut.winner, 'draw');
  assert.equal(qOut.winType, 'draw_repetition');
});

test('playMove and undoMoves cleanly restore captures, check state, and clocks', () => {
  const board = createInitialBoard();
  const initialKey = boardToKey(board, RED);
  const room = makeRoom(board, RED);
  assert.ok(playMove(room, { row: 7, col: 7 }, { row: 7, col: 4 }, RED)); // 炮二平五
  assert.ok(playMove(room, { row: 0, col: 7 }, { row: 2, col: 6 }, BLACK)); // 马8进7
  assert.ok(playMove(room, { row: 7, col: 4 }, { row: 3, col: 4 }, RED)); // 炮五进四 (captures pawn)
  assert.equal(room.halfMoveClock, 0);
  const cap = getCapturedPieces(room.history);
  assert.deepEqual(cap.red, ['p']);
  assert.equal(cap.redLead, 1);

  undoMoves(room, 3);
  assert.equal(boardToKey(room.board, RED), initialKey);
  assert.equal(room.history.length, 0);
  assert.equal(room.halfMoveClock, 0);
});

test('AI finds mate in 1, captures hanging rook, and plays legal moves across difficulties', () => {
  // Mate in 1 with Rook
  const mateBoard = emptyBoard();
  mateBoard[0][4] = 'k';
  mateBoard[9][5] = 'K';
  mateBoard[1][0] = 'R';
  mateBoard[2][1] = 'R';
  const mateMove = chooseComputerMove(mateBoard, RED, { difficulty: 'normal', timeLimitMs: 300 });
  const mateRoom = makeRoom(mateBoard, RED);
  assert.ok(playMove(mateRoom, mateMove.from, mateMove.to, RED));
  assert.equal(evaluateOutcome(mateRoom, RED)?.winType, 'checkmate');

  // Hanging rook capture
  const hangBoard = emptyBoard();
  hangBoard[0][3] = 'k';
  hangBoard[9][5] = 'K';
  hangBoard[4][4] = 'R';
  hangBoard[4][7] = 'r';
  const capMove = chooseComputerMove(hangBoard, RED, { difficulty: 'hard', timeLimitMs: 300 });
  assert.deepEqual(capMove.to, { row: 4, col: 7 });

  // Legality across difficulties from initial position
  const start = createInitialBoard();
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const move = chooseComputerMove(start, RED, { difficulty, timeLimitMs: 250 });
    assert.ok(move, `AI returned null for ${difficulty}`);
    assert.equal(isMoveLegal(start, move.from, move.to, RED), true);
  }
});

test('boardFromFen parses standard Xiangqi starting FEN', () => {
  const fen = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';
  const parsed = boardFromFen(fen);
  assert.deepEqual(parsed, createInitialBoard());
  assert.equal(boardToKey(parsed, RED), fen);
});

test('WebSocket server supports full room lifecycle (create, join, move, undo, draw, rematch)', async () => {
  const port = 34567 + Math.floor(Math.random() * 1000);
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timeout')), 5000);
    proc.stdout.once('data', () => {
      clearTimeout(timer);
      resolve();
    });
    proc.once('error', reject);
  });

  function connectClient(id, name) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      const queue = [];
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        queue.push(msg);
      });
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'auth', playerId: id, nickname: name }));
        resolve({
          ws,
          queue,
          async waitFor(pred, timeout = 3000) {
            const start = Date.now();
            while (Date.now() - start < timeout) {
              const idx = queue.findIndex(pred);
              if (idx !== -1) return queue.splice(idx, 1)[0];
              await new Promise((r) => setTimeout(r, 15));
            }
            throw new Error('Timeout waiting for WS message');
          },
        });
      });
      ws.on('error', reject);
    });
  }

  let c1;
  let c2;
  try {
    c1 = await connectClient('u1', '红方测试');
    c2 = await connectClient('u2', '黑方测试');
    await c1.waitFor((m) => m.type === 'auth_ok');
    await c2.waitFor((m) => m.type === 'auth_ok');

    // Create room as Red (Xiangqi)
    c1.ws.send(JSON.stringify({ type: 'create_room', gameType: 'xiangqi', preferredColor: 'red' }));
    const created = await c1.waitFor((m) => m.type === 'room_state');
    const code = created.room.code;
    assert.equal(created.room.gameType, 'xiangqi');
    assert.equal(created.room.status, 'waiting');
    assert.equal(created.room.myRole, 'red');

    // lookup_room reports xiangqi
    c2.ws.send(JSON.stringify({ type: 'lookup_room', roomCode: code }));
    const looked = await c2.waitFor((m) => m.type === 'room_lookup');
    assert.equal(looked.found, true);
    assert.equal(looked.gameType, 'xiangqi');

    // Wrong gameType triggers room_redirect
    c2.ws.send(JSON.stringify({ type: 'join_room', roomCode: code, gameType: 'gomoku' }));
    const redir = await c2.waitFor((m) => m.type === 'room_redirect');
    assert.equal(redir.gameType, 'xiangqi');
    assert.equal(redir.roomCode, code);

    // Join room as Black
    c2.ws.send(JSON.stringify({ type: 'join_room', roomCode: code, gameType: 'xiangqi' }));
    const p2Joined = await c2.waitFor((m) => m.type === 'room_state' && m.room.status === 'playing');
    assert.equal(p2Joined.room.myRole, 'black');
    await c1.waitFor((m) => m.type === 'room_state' && m.room.status === 'playing');

    // Red plays illegal move (ignored) then legal 炮二平五
    c1.ws.send(JSON.stringify({ type: 'move', from: { row: 7, col: 7 }, to: { row: 5, col: 5 } }));
    c1.ws.send(JSON.stringify({ type: 'move', from: { row: 7, col: 7 }, to: { row: 7, col: 4 } }));
    const afterRedMove = await c2.waitFor((m) => m.type === 'room_state' && m.room.history.length === 1);
    assert.equal(afterRedMove.room.history[0].notation, '炮二平五');
    assert.equal(afterRedMove.room.turn, BLACK);

    // Undo request & accept
    c1.ws.send(JSON.stringify({ type: 'request_undo' }));
    await c2.waitFor((m) => m.type === 'room_state' && Boolean(m.room.undoPending));
    c2.ws.send(JSON.stringify({ type: 'respond_undo', accept: true }));
    const afterUndo = await c1.waitFor((m) => m.type === 'room_state' && m.room.history.length === 0 && !m.room.undoPending);
    assert.equal(afterUndo.room.turn, RED);

    // Draw offer & accept
    c1.ws.send(JSON.stringify({ type: 'request_draw' }));
    await c2.waitFor((m) => m.type === 'room_state' && Boolean(m.room.drawPending));
    c2.ws.send(JSON.stringify({ type: 'respond_draw', accept: true }));
    const afterDraw = await c1.waitFor((m) => m.type === 'room_state' && m.room.status === 'finished');
    assert.equal(afterDraw.room.winner, 'draw');
    assert.equal(afterDraw.room.winType, 'draw_agreed');

    // Rematch swaps Red/Black
    c1.ws.send(JSON.stringify({ type: 'request_rematch' }));
    c2.ws.send(JSON.stringify({ type: 'request_rematch' }));
    const rematch = await c1.waitFor((m) => m.type === 'room_state' && m.room.round === 2 && m.room.status === 'playing');
    assert.equal(rematch.room.myRole, 'black');
  } finally {
    c1?.ws.close();
    c2?.ws.close();
    proc.kill();
  }
});
