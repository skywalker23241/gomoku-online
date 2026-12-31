const assert = require('node:assert/strict');
const test = require('node:test');
const { createEmptyBoard, playMove, isDraw, checkWin, chooseComputerMove } = require('../public/gomoku/gomoku');

test('winning line includes a chain longer than five in board order', () => {
  const board = createEmptyBoard();
  const line = Array.from({ length: 6 }, (_, row) => ({ row, col: 5 - row }));
  for (const { row, col } of line) board[row][col] = 1;
  assert.deepEqual(checkWin(board, 2, 3, 1), line);
  board[3][2] = 2;
  assert.equal(checkWin(board, 2, 3, 1), null);
});

test('the computer plays a winning move before blocking the opponent', () => {
  const board = createEmptyBoard();
  for (let col = 0; col < 4; col++) {
    board[0][col] = 1;
    board[1][col] = 2;
  }
  assert.deepEqual(chooseComputerMove(board, 2), { row: 1, col: 4 });
  board[1][3] = 0;
  assert.deepEqual(chooseComputerMove(board, 2), { row: 0, col: 4 });
  assert.equal(board[0][4], 0);
});

test('the computer takes a gapped double four through an opposing open three', () => {
  const board = createEmptyBoard();
  for (const [row, col] of [[9, 3], [9, 4], [10, 4], [11, 5], [11, 6], [4, 10]]) board[row][col] = 1;
  for (const [row, col] of [[7, 4], [7, 5], [7, 8], [4, 7], [5, 7], [8, 7]]) board[row][col] = 2;
  const snapshot = structuredClone(board);
  const move = chooseComputerMove(board, 2);
  assert.deepEqual(move, { row: 7, col: 7 });
  assert.deepEqual(board, snapshot);

  board[move.row][move.col] = 2;
  const gaps = [{ row: 7, col: 6 }, { row: 6, col: 7 }];
  for (const [index, blocked] of gaps.entries()) {
    board[blocked.row][blocked.col] = 1;
    assert.deepEqual(chooseComputerMove(board, 2), gaps[1 - index]);
    board[blocked.row][blocked.col] = 0;
  }
});

test('the computer looks ahead to start a forcing attack', () => {
  const room = { board: createEmptyBoard(), history: [] };
  const opening = [[7, 7], [9, 7], [8, 6], [9, 5], [9, 6], [10, 6], [8, 8], [11, 7], [8, 4], [8, 5], [12, 8]];
  for (const [turn, [row, col]] of opening.entries()) playMove(room, row, col, turn % 2 + 1);
  assert.deepEqual(chooseComputerMove(room.board, 2), { row: 10, col: 5 });
});

test('the computer opens at the center and skips a full board', () => {
  const board = createEmptyBoard();
  assert.deepEqual(chooseComputerMove(board, 1), { row: 7, col: 7 });
  const full = createEmptyBoard(25);
  for (const row of full) row.fill(1);
  assert.equal(chooseComputerMove(full, 2), null);
});

test('19 × 19 boards support the center, far edge, and larger dimensions', () => {
  const board = createEmptyBoard(19);
  assert.equal(board.length, 19);
  assert.ok(board.every((row) => row.length === 19));
  assert.deepEqual(chooseComputerMove(board, 2), { row: 9, col: 9 });
  for (let col = 15; col <= 18; col++) board[18][col] = 2;
  assert.deepEqual(chooseComputerMove(board, 2), { row: 18, col: 14 });
  board[18][14] = 2;
  assert.equal(checkWin(board, 18, 14, 2).length, 5);
});

test('only the adjacent perimeter expands the board and rebases earlier moves', () => {
  const room = { board: createEmptyBoard(), history: [] };
  assert.deepEqual(playMove(room, 14, 14, 1), { row: 14, col: 14, color: 1 });
  assert.equal(room.board.length, 15);
  assert.equal(playMove(room, -2, 0, 2), null);
  assert.deepEqual(playMove(room, -1, -1, 2), { row: 0, col: 0, color: 2 });
  assert.equal(room.board.length, 17);
  assert.deepEqual(room.history[0], { row: 15, col: 15, color: 1 });
  assert.equal(room.board[15][15], 1);
  assert.equal(playMove(room, 15, 15, 2), null);
});

test('the computer expands for a winning move beyond the edge', () => {
  const room = { board: createEmptyBoard(), history: [] };
  for (let col = 0; col < 4; col++) playMove(room, 2, col, 2);
  playMove(room, 2, 4, 1);
  const move = chooseComputerMove(room.board, 2);
  assert.deepEqual(move, { row: 2, col: -1 });
  const placed = playMove(room, move.row, move.col, 2);
  assert.equal(checkWin(room.board, placed.row, placed.col, 2).length, 5);
});

test('a filled board can continue until the maximum size is reached', () => {
  const room = { board: createEmptyBoard(), history: Array(15 * 15).fill(null) };
  assert.equal(isDraw(room), false);
  const maximum = { board: createEmptyBoard(25), history: Array(25 * 25).fill(null) };
  assert.equal(playMove(maximum, -1, 0, 1), null);
  assert.equal(isDraw(maximum), true);
});
