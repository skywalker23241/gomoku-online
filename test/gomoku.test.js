const assert = require('node:assert/strict');
const test = require('node:test');
const { createEmptyBoard, checkWin, chooseComputerMove } = require('../public/gomoku');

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

test('the computer opens at the center and skips a full board', () => {
  const board = createEmptyBoard();
  assert.deepEqual(chooseComputerMove(board, 1), { row: 7, col: 7 });
  for (const row of board) row.fill(1);
  assert.equal(chooseComputerMove(board, 2), null);
});

test('19 × 19 boards support the center, far edge, and larger dimensions', () => {
  const board = createEmptyBoard(19);
  assert.equal(board.length, 19);
  assert.ok(board.every((row) => row.length === 19));
  assert.equal(createEmptyBoard(500).length, 15);
  assert.deepEqual(chooseComputerMove(board, 2), { row: 9, col: 9 });
  for (let col = 15; col <= 18; col++) board[18][col] = 2;
  assert.deepEqual(chooseComputerMove(board, 2), { row: 18, col: 14 });
  board[18][14] = 2;
  assert.equal(checkWin(board, 18, 14, 2).length, 5);
});
