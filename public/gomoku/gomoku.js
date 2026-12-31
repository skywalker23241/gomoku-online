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

  const winScore = 1_000_000;
  const forkScore = 24_000;
  const openThree = /0(1110|1101|1011|0111)0/;
  const lineScores = new Map();

  function scoreLine(line) {
    const cached = lineScores.get(line);
    if (cached) return cached;

    let score = 0;
    let fours = 0;
    let win = false;
    // Overlapping windows can share the same winning point.
    let lastWinningPoint = -1;
    for (let start = 0; start < 5; start++) {
      const window = line.slice(start, start + 5);
      if (window.includes('2')) continue;
      const empty = window.indexOf('0');
      if (empty === -1) {
        win = true;
        break;
      }
      const secondEmpty = window.indexOf('0', empty + 1);
      if (secondEmpty === -1) {
        const winningPoint = start + empty;
        if (winningPoint !== lastWinningPoint) fours++;
        lastWinningPoint = winningPoint;
      } else if (window.indexOf('0', secondEmpty + 1) === -1) {
        score += 18;
      } else if (window.indexOf('1') !== window.lastIndexOf('1')) {
        score += 3;
      }
    }
    const result = { score, fours, three: Number(openThree.test(line)), win };
    lineScores.set(line, result);
    return result;
  }

  function scoreMove(board, row, col, color) {
    let score = 0;
    let fours = 0;
    let threes = 0;
    for (const [dr, dc] of directions) {
      if (board[row - dr]?.[col - dc] !== color && board[row + dr]?.[col + dc] !== color &&
          board[row - 2 * dr]?.[col - 2 * dc] !== color && board[row + 2 * dr]?.[col + 2 * dc] !== color) continue;

      let line = '';
      for (let offset = -4; offset <= 4; offset++) {
        const cell = board[row + offset * dr]?.[col + offset * dc];
        line += offset === 0 || cell === color ? '1' : cell === 0 ? '0' : '2';
      }

      const shape = scoreLine(line);
      if (shape.win) return winScore;
      score += shape.score;
      fours += shape.fours;
      threes += shape.three;
    }
    if (fours > 1) return score + forkScore;
    if (fours && threes) return score + 6_000;
    if (threes > 1) return score + 3_000;
    return score + 1_400 * fours + 340 * threes;
  }

  function scoreCell(board, row, col) {
    return board[row]?.[col] === 0
      ? [scoreMove(board, row, col, 1), scoreMove(board, row, col, 2)]
      : null;
  }

  function scorePosition(board, previous, move) {
    const border = Number(canExpand(board.length));
    const padded = border ? expandBoard(board) : board;
    if (!previous || board.length !== previous.board.length) {
      const scores = padded.map((cells, row) => cells.map((_, col) => scoreCell(padded, row, col)));
      return { board, scores, border };
    }

    const scores = previous.scores.map((cells) => cells.slice());
    const row = move.row + border;
    const col = move.col + border;
    scores[row][col] = null;
    // A stone changes only the nine-cell lines that pass through its position.
    for (const [dr, dc] of directions) {
      for (let offset = -4; offset <= 4; offset++) {
        const r = row + dr * offset;
        const c = col + dc * offset;
        if (padded[r]?.[c] === 0) scores[r][c] = scoreCell(padded, r, c);
      }
    }
    return { board, scores, border };
  }

  function rankedMoves({ scores, border, board }, color) {
    const size = scores.length;
    const center = (size - 1) / 2;
    const moves = [];
    let fallback = null;
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const cell = scores[row][col];
        if (!cell) continue;
        const attack = cell[color - 1];
        const defense = cell[2 - color];
        const expands = border && isOutside(board.length, row - border, col - border);
        const centerBonus = (size - Math.abs(row - center) - Math.abs(col - center)) / size;
        const tactics = attack === winScore ? 2 * winScore
          : defense === winScore ? winScore
          : attack + defense * 1.15;
        const move = { row: row - border, col: col - border, attack, defense, priority: tactics + centerBonus - Number(expands) };
        if (attack || defense) moves.push(move);
        else if (!fallback || move.priority > fallback.priority) fallback = move;
      }
    }
    if (!moves.length) return fallback ? [fallback] : [];
    return moves.sort((a, b) => b.priority - a.priority);
  }

  function positionAfterMove(position, move, color) {
    const board = position.board.slice();
    if (!isOutside(board.length, move.row, move.col)) board[move.row] = board[move.row].slice();
    const room = { board, history: [] };
    playMove(room, move.row, move.col, color);
    return scorePosition(room.board, position, move);
  }

  function evaluateTurn(moves) {
    let bestAttack = 0;
    let bestDefense = 0;
    let total = 0;
    for (const { attack, defense } of moves) {
      bestAttack = Math.max(bestAttack, attack);
      bestDefense = Math.max(bestDefense, defense);
      total += attack - defense;
    }
    return bestAttack - bestDefense + total / 6;
  }

  const moveLimits = [10, 7, 5, 4, 3, 3];

  function search(position, color, ply, searchDepth, alpha, beta) {
    const moves = rankedMoves(position, color);
    if (!moves.length) return 0;
    const first = moves[0];
    if (first.attack === winScore) return winScore - ply;

    const mustBlock = first.defense === winScore;
    if (mustBlock && moves[1]?.defense === winScore) return -winScore + ply + 1;
    if (!mustBlock && moves.some((move) => move.attack >= forkScore)) return winScore - ply - 2;
    if (ply >= searchDepth) {
      if (!mustBlock) return evaluateTurn(moves);
      if (ply >= searchDepth + 6) return -forkScore;
    }

    let best = -Infinity;
    const limit = mustBlock ? 1 : moveLimits[ply];
    for (const move of moves.slice(0, limit)) {
      const next = positionAfterMove(position, move, color);
      const value = -search(next, 3 - color, ply + 1, searchDepth, -beta, -alpha);
      best = Math.max(best, value);
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
    return best;
  }

  function chooseComputerMove(board, color) {
    const position = scorePosition(board);
    const moves = rankedMoves(position, color);
    if (!moves.length) return null;
    let best = moves[0];
    if (best.attack !== winScore && best.defense !== winScore && best.attack + best.defense > 0) {
      const fork = moves.find((move) => move.attack >= forkScore);
      if (fork) return { row: fork.row, col: fork.col };

      const stoneCount = board.flat().filter(Boolean).length;
      const searchDepth = stoneCount <= 6 ? 6 : 5;
      let bestScore = -Infinity;
      for (const move of moves.slice(0, moveLimits[0])) {
        const next = positionAfterMove(position, move, color);
        const value = -search(next, 3 - color, 1, searchDepth, -Infinity, -bestScore);
        if (value > bestScore) {
          bestScore = value;
          best = move;
        }
      }
    }
    return { row: best.row, col: best.col };
  }

  return { defaultBoardSize, canExpand, isOutside, isOpenCell, createEmptyBoard, playMove, isDraw, checkWin, chooseComputerMove };
})();

if (typeof module !== 'undefined') module.exports = gomoku;
