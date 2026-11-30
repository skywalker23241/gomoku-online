const gomoku = (() => {
  const defaultBoardSize = 15;
  const maxBoardSize = 25;
  const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];

  function createEmptyBoard(size = defaultBoardSize) {
    return Array.from({ length: size }, () => Array(size).fill(0));
  }

  function canExpand(boardSize) {
    return boardSize < maxBoardSize;
  }

  function isOutside(boardSize, row, col) {
    return row < 0 || col < 0 || row >= boardSize || col >= boardSize;
  }

  function isOpenCell(board, row, col) {
    if (!Number.isInteger(row) || !Number.isInteger(col)) return false;
    const size = board.length;
    if (!isOutside(size, row, col)) return board[row][col] === 0;
    return canExpand(size) && row >= -1 && col >= -1 && row <= size && col <= size;
  }

  function expandBoard(board) {
    const expanded = createEmptyBoard(board.length + 2);
    for (const [row, cells] of board.entries()) {
      expanded[row + 1] = [0, ...cells, 0];
    }
    return expanded;
  }

  function playMove(room, row, col, color) {
    if (!isOpenCell(room.board, row, col)) return null;
    if (isOutside(room.board.length, row, col)) {
      room.board = expandBoard(room.board);
      for (const move of room.history) {
        move.row++;
        move.col++;
      }
      row++;
      col++;
    }
    const move = { row, col, color };
    room.board[row][col] = color;
    room.history.push(move);
    return move;
  }

  function isDraw(room) {
    const size = room.board.length;
    return !canExpand(size) && room.history.length === size * size;
  }

  function trace(board, row, col, color, dr, dc) {
    const stones = [];
    while (board[row]?.[col] === color) {
      stones.push({ row, col });
      row += dr;
      col += dc;
    }
    return { stones, open: board[row]?.[col] === 0 };
  }

  function checkWin(board, row, col, color) {
    for (const [dr, dc] of directions) {
      const before = trace(board, row - dr, col - dc, color, -dr, -dc).stones;
      const after = trace(board, row + dr, col + dc, color, dr, dc).stones;
      if (before.length + after.length >= 4) {
        return [...before.reverse(), { row, col }, ...after];
      }
    }
    return null;
  }

  // Score a potential placement by chain length and escape space at either end.
  const lineWeights = [
    [],
    [0, 0, 0],
    [0, 5, 18],
    [0, 32, 320],
    [0, 1700, 9500],
  ];

  function scoreMove(board, row, col, color) {
    let score = 0;
    for (const [dr, dc] of directions) {
      const before = trace(board, row - dr, col - dc, color, -dr, -dc);
      const after = trace(board, row + dr, col + dc, color, dr, dc);
      const length = before.stones.length + after.stones.length + 1;
      if (length >= 5) return Infinity;
      score += lineWeights[length][Number(before.open) + Number(after.open)];
    }
    return score;
  }

  function chooseComputerMove(board, color) {
    const originalSize = board.length;
    const border = Number(canExpand(originalSize));
    const candidates = border ? expandBoard(board) : board;
    const move = bestComputerMove(candidates, color, border);
    return move && { row: move.row - border, col: move.col - border };
  }

  function bestComputerMove(board, color, border) {
    const size = board.length;
    const center = (size - 1) / 2;
    let best = null;
    let bestScore = -Infinity;
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (board[row][col] !== 0) continue;
        const expands = border && (row === 0 || col === 0 || row === size - 1 || col === size - 1);
        const attack = scoreMove(board, row, col, color);
        if (attack === Infinity && !expands) return { row, col };
        const defense = scoreMove(board, row, col, 3 - color);
        const centerBonus = (size - Math.abs(row - center) - Math.abs(col - center)) / size;
        const tactics = attack === Infinity ? 200000 : defense === Infinity ? 100000 : attack + defense * 1.15;
        const score = tactics + centerBonus - (expands ? 1 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = { row, col };
        }
      }
    }
    return best;
  }

  return { defaultBoardSize, canExpand, isOutside, isOpenCell, createEmptyBoard, playMove, isDraw, checkWin, chooseComputerMove };
})();

if (typeof module !== 'undefined') module.exports = gomoku;
