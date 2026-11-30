const gomoku = (() => {
  const BOARD_SIZE = 15;
  const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];

  function createEmptyBoard() {
    return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(0));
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
    const center = (BOARD_SIZE - 1) / 2;
    let best = null;
    let bestScore = -Infinity;
    for (let row = 0; row < BOARD_SIZE; row++) {
      for (let col = 0; col < BOARD_SIZE; col++) {
        if (board[row][col] !== 0) continue;
        const attack = scoreMove(board, row, col, color);
        if (attack === Infinity) return { row, col };
        const defense = scoreMove(board, row, col, 3 - color);
        const centerBonus = (BOARD_SIZE - Math.abs(row - center) - Math.abs(col - center)) / BOARD_SIZE;
        const score = (defense === Infinity ? 100000 : attack + defense * 1.15) + centerBonus;
        if (score > bestScore) {
          bestScore = score;
          best = { row, col };
        }
      }
    }
    return best;
  }

  return { BOARD_SIZE, createEmptyBoard, checkWin, chooseComputerMove };
})();

if (typeof module !== 'undefined') module.exports = gomoku;
