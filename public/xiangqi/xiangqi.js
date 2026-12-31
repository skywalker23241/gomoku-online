const xiangqi = (() => {
  const ROWS = 10;
  const COLS = 9;
  const RED = 1;
  const BLACK = 2;
  const MAX_HALF_MOVES_NO_CAPTURE = 120; // 60 full rounds

  const PIECE_LABELS = {
    K: '帅',
    A: '仕',
    B: '相',
    N: '马',
    R: '车',
    C: '炮',
    P: '兵',
    k: '将',
    a: '士',
    b: '象',
    n: '马',
    r: '车',
    c: '炮',
    p: '卒',
  };

  const PIECE_NAMES = {
    K: '帅',
    A: '仕',
    B: '相',
    N: '马',
    R: '车',
    C: '炮',
    P: '兵',
    k: '将',
    a: '士',
    b: '象',
    n: '马',
    r: '车',
    c: '炮',
    p: '卒',
  };

  const PIECE_MATERIAL = {
    k: 0,
    r: 9,
    c: 4.5,
    n: 4,
    b: 2,
    a: 2,
    p: 1,
  };

  const INITIAL_ROWS = [
    'rnbakabnr',
    '.........',
    '.c.....c.',
    'p.p.p.p.p',
    '.........',
    '.........',
    'P.P.P.P.P',
    '.C.....C.',
    '.........',
    'RNBAKABNR',
  ];

  const RED_FILES = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
  const RED_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

  function createInitialBoard() {
    return INITIAL_ROWS.map((row) =>
      row.split('').map((ch) => (ch === '.' ? null : ch))
    );
  }

  function cloneBoard(board) {
    return board.map((row) => row.slice());
  }

  function boardFromFen(fen) {
    const [placement] = String(fen || '').trim().split(/\s+/);
    const rows = placement.split('/');
    if (rows.length !== ROWS) return null;
    const board = [];
    for (let r = 0; r < ROWS; r++) {
      const line = [];
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '9') {
          for (let i = 0; i < Number(ch); i++) line.push(null);
        } else if (Object.hasOwn(PIECE_LABELS, ch)) {
          line.push(ch);
        } else {
          return null;
        }
      }
      if (line.length !== COLS) return null;
      board.push(line);
    }
    return board;
  }

  function boardToKey(board, turn) {
    let out = '';
    for (let r = 0; r < ROWS; r++) {
      let empty = 0;
      for (let c = 0; c < COLS; c++) {
        const p = board[r][c];
        if (!p) {
          empty++;
        } else {
          if (empty > 0) {
            out += empty;
            empty = 0;
          }
          out += p;
        }
      }
      if (empty > 0) out += empty;
      if (r < ROWS - 1) out += '/';
    }
    return turn ? `${out} ${turn === RED ? 'w' : 'b'}` : out;
  }

  function inBounds(r, c) {
    return r >= 0 && r < ROWS && c >= 0 && c < COLS;
  }

  function pieceSide(piece) {
    if (!piece) return 0;
    return piece === piece.toUpperCase() ? RED : BLACK;
  }

  function pieceType(piece) {
    return piece ? piece.toLowerCase() : '';
  }

  function opponent(color) {
    return color === RED ? BLACK : RED;
  }

  function sideName(color) {
    return color === RED ? '红方' : '黑方';
  }

  function inPalace(r, c, color) {
    if (c < 3 || c > 5) return false;
    return color === RED ? r >= 7 && r <= 9 : r >= 0 && r <= 2;
  }

  function inOwnHalf(r, color) {
    return color === RED ? r >= 5 : r <= 4;
  }

  function hasCrossedRiver(r, color) {
    return color === RED ? r <= 4 : r >= 5;
  }

  function findKing(board, color) {
    const target = color === RED ? 'K' : 'k';
    const rStart = color === RED ? 7 : 0;
    const rEnd = color === RED ? 9 : 2;
    for (let r = rStart; r <= rEnd; r++) {
      for (let c = 3; c <= 5; c++) {
        if (board[r][c] === target) return { row: r, col: c };
      }
    }
    // Fallback scan in case of custom test boards
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (board[r][c] === target) return { row: r, col: c };
      }
    }
    return null;
  }

  function areKingsFacing(board) {
    const redKing = findKing(board, RED);
    const blackKing = findKing(board, BLACK);
    if (!redKing || !blackKing || redKing.col !== blackKing.col) return false;
    const col = redKing.col;
    const minR = Math.min(redKing.row, blackKing.row);
    const maxR = Math.max(redKing.row, blackKing.row);
    for (let r = minR + 1; r < maxR; r++) {
      if (board[r][col]) return false;
    }
    return true;
  }

  const ORTHO_DIRS = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  const DIAG_DIRS = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];

  // Reverse horse attackers relative to target (tr, tc): [hrOffset, hcOffset, legROffset, legCOffset]
  // Leg is adjacent orthogonally to the horse (hr, hc).
  const HORSE_ATTACKERS = [
    [-2, -1, -1, -1],
    [-2, 1, -1, 1],
    [2, -1, 1, -1],
    [2, 1, 1, 1],
    [-1, -2, -1, -1],
    [1, -2, 1, -1],
    [-1, 2, -1, 1],
    [1, 2, 1, 1],
  ];

  const HORSE_MOVES = [
    [-2, -1, -1, 0],
    [-2, 1, -1, 0],
    [2, -1, 1, 0],
    [2, 1, 1, 0],
    [-1, -2, 0, -1],
    [1, -2, 0, -1],
    [-1, 2, 0, 1],
    [1, 2, 0, 1],
  ];

  function isSquareAttacked(board, tr, tc, byColor) {
    const rook = byColor === RED ? 'R' : 'r';
    const cannon = byColor === RED ? 'C' : 'c';
    const horse = byColor === RED ? 'N' : 'n';
    const king = byColor === RED ? 'K' : 'k';
    const pawn = byColor === RED ? 'P' : 'p';

    // Rook, Cannon, and Flying King along orthogonal rays
    for (const [dr, dc] of ORTHO_DIRS) {
      let r = tr + dr;
      let c = tc + dc;
      let screenSeen = false;
      while (inBounds(r, c)) {
        const p = board[r][c];
        if (p) {
          if (!screenSeen) {
            if (p === rook) return true;
            if (p === king && Math.abs(r - tr) + Math.abs(c - tc) === 1) return true;
            screenSeen = true;
          } else {
            if (p === cannon) return true;
            break;
          }
        }
        r += dr;
        c += dc;
      }
    }

    // Horse
    for (const [hdr, hdc, ldr, ldc] of HORSE_ATTACKERS) {
      const hr = tr + hdr;
      const hc = tc + hdc;
      if (inBounds(hr, hc) && board[hr][hc] === horse) {
        if (!board[tr + ldr][tc + ldc]) return true;
      }
    }

    // Pawn
    const pawnForwardFromRow = byColor === RED ? tr + 1 : tr - 1;
    if (inBounds(pawnForwardFromRow, tc) && board[pawnForwardFromRow][tc] === pawn) return true;
    // Sideways pawn attack only valid after the pawn has crossed the river (i.e. inside target's half)
    if (inOwnHalf(tr, opponent(byColor))) {
      if (inBounds(tr, tc - 1) && board[tr][tc - 1] === pawn) return true;
      if (inBounds(tr, tc + 1) && board[tr][tc + 1] === pawn) return true;
    }

    return false;
  }

  function isInCheck(board, color) {
    const king = findKing(board, color);
    if (!king) return false;
    return isSquareAttacked(board, king.row, king.col, opponent(color)) || areKingsFacing(board);
  }

  function getPseudoLegalMovesForPiece(board, r, c) {
    const piece = board[r][c];
    if (!piece) return [];
    const color = pieceSide(piece);
    const type = pieceType(piece);
    const moves = [];

    const pushIfValid = (nr, nc) => {
      if (!inBounds(nr, nc)) return;
      const target = board[nr][nc];
      if (!target || pieceSide(target) !== color) {
        moves.push({ row: nr, col: nc });
      }
    };

    switch (type) {
      case 'k': {
        for (const [dr, dc] of ORTHO_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (inPalace(nr, nc, color)) pushIfValid(nr, nc);
        }
        break;
      }
      case 'a': {
        for (const [dr, dc] of DIAG_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (inPalace(nr, nc, color)) pushIfValid(nr, nc);
        }
        break;
      }
      case 'b': {
        for (const [dr, dc] of DIAG_DIRS) {
          const er = r + dr;
          const ec = c + dc;
          const nr = r + dr * 2;
          const nc = c + dc * 2;
          if (inBounds(nr, nc) && inOwnHalf(nr, color) && !board[er][ec]) {
            pushIfValid(nr, nc);
          }
        }
        break;
      }
      case 'n': {
        for (const [dr, dc, lr, lc] of HORSE_MOVES) {
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc) && !board[r + lr][c + lc]) {
            pushIfValid(nr, nc);
          }
        }
        break;
      }
      case 'r': {
        for (const [dr, dc] of ORTHO_DIRS) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc)) {
            const target = board[nr][nc];
            if (!target) {
              moves.push({ row: nr, col: nc });
            } else {
              if (pieceSide(target) !== color) moves.push({ row: nr, col: nc });
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
        break;
      }
      case 'c': {
        for (const [dr, dc] of ORTHO_DIRS) {
          let nr = r + dr;
          let nc = c + dc;
          let jumped = false;
          while (inBounds(nr, nc)) {
            const target = board[nr][nc];
            if (!jumped) {
              if (!target) {
                moves.push({ row: nr, col: nc });
              } else {
                jumped = true;
              }
            } else if (target) {
              if (pieceSide(target) !== color) moves.push({ row: nr, col: nc });
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
        break;
      }
      case 'p': {
        const forward = color === RED ? -1 : 1;
        pushIfValid(r + forward, c);
        if (hasCrossedRiver(r, color)) {
          pushIfValid(r, c - 1);
          pushIfValid(r, c + 1);
        }
        break;
      }
    }

    return moves;
  }

  function isMoveLegal(board, from, to, color) {
    if (!from || !to) return false;
    if (!Number.isInteger(from.row) || !Number.isInteger(from.col) ||
        !Number.isInteger(to.row) || !Number.isInteger(to.col)) return false;
    if (!inBounds(from.row, from.col) || !inBounds(to.row, to.col)) return false;
    if (from.row === to.row && from.col === to.col) return false;

    const piece = board[from.row][from.col];
    if (!piece || pieceSide(piece) !== color) return false;
    const target = board[to.row][to.col];
    if (target && pieceSide(target) === color) return false;

    const pseudo = getPseudoLegalMovesForPiece(board, from.row, from.col);
    if (!pseudo.some((m) => m.row === to.row && m.col === to.col)) return false;

    // Make & test self-check (also catches flying general)
    board[to.row][to.col] = piece;
    board[from.row][from.col] = null;
    const illegal = isInCheck(board, color) || areKingsFacing(board);
    board[from.row][from.col] = piece;
    board[to.row][to.col] = target;
    return !illegal;
  }

  function getLegalMovesForPiece(board, r, c) {
    if (!inBounds(r, c)) return [];
    const piece = board[r][c];
    if (!piece) return [];
    const color = pieceSide(piece);
    const pseudo = getPseudoLegalMovesForPiece(board, r, c);
    const legal = [];
    for (const to of pseudo) {
      const target = board[to.row][to.col];
      board[to.row][to.col] = piece;
      board[r][c] = null;
      const illegal = isInCheck(board, color) || areKingsFacing(board);
      board[r][c] = piece;
      board[to.row][to.col] = target;
      if (!illegal) legal.push(to);
    }
    return legal;
  }

  function getAllLegalMoves(board, color) {
    const moves = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const piece = board[r][c];
        if (!piece || pieceSide(piece) !== color) continue;
        const targets = getLegalMovesForPiece(board, r, c);
        for (const to of targets) {
          moves.push({ from: { row: r, col: c }, to, piece, captured: board[to.row][to.col] });
        }
      }
    }
    return moves;
  }

  function hasAnyLegalMove(board, color) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const piece = board[r][c];
        if (!piece || pieceSide(piece) !== color) continue;
        if (getLegalMovesForPiece(board, r, c).length > 0) return true;
      }
    }
    return false;
  }

  function formatFileLabel(col, color) {
    return color === RED ? RED_FILES[col] : String(col + 1);
  }

  function formatNumber(n, color) {
    return color === RED ? (RED_NUMS[n] || String(n)) : String(n);
  }

  function formatMoveNotation(board, from, to) {
    const piece = board[from.row][from.col];
    if (!piece) return '';
    const color = pieceSide(piece);
    const type = pieceType(piece);
    const label = PIECE_LABELS[piece];

    let prefix = `${label}${formatFileLabel(from.col, color)}`;

    // Disambiguate identical pieces on the same file
    if (type !== 'k' && type !== 'a' && type !== 'b') {
      const sameFileRows = [];
      for (let r = 0; r < ROWS; r++) {
        if (board[r][from.col] === piece) sameFileRows.push(r);
      }
      if (sameFileRows.length >= 2) {
        // Order from front (closest to enemy baseline) to back
        sameFileRows.sort((a, b) => (color === RED ? a - b : b - a));
        const idx = sameFileRows.indexOf(from.row);
        if (sameFileRows.length === 2) {
          let otherFileHasDup = false;
          if (type === 'p') {
            for (let c = 0; c < COLS; c++) {
              if (c === from.col) continue;
              let cnt = 0;
              for (let r = 0; r < ROWS; r++) if (board[r][c] === piece) cnt++;
              if (cnt >= 2) {
                otherFileHasDup = true;
                break;
              }
            }
          }
          const posWord = idx === 0 ? '前' : '后';
          prefix = otherFileHasDup
            ? `${posWord}${formatFileLabel(from.col, color)}`
            : `${posWord}${label}`;
        } else if (sameFileRows.length === 3) {
          const posWord = idx === 0 ? '前' : idx === 1 ? '中' : '后';
          prefix = `${posWord}${label}`;
        } else {
          prefix = `${formatNumber(idx + 1, color)}${label}`;
        }
      }
    }

    let action = '平';
    let target = formatFileLabel(to.col, color);
    if (to.row !== from.row) {
      const movingForward = color === RED ? to.row < from.row : to.row > from.row;
      action = movingForward ? '进' : '退';
      if (type === 'n' || type === 'b' || type === 'a') {
        target = formatFileLabel(to.col, color);
      } else {
        target = formatNumber(Math.abs(to.row - from.row), color);
      }
    }

    return `${prefix}${action}${target}`;
  }

  function isInsufficientMaterial(board) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = board[r][c];
        if (!p) continue;
        const t = pieceType(p);
        if (t === 'r' || t === 'c' || t === 'n' || t === 'p') return false;
      }
    }
    return true;
  }

  function checkRepetition(room, lastMoverColor) {
    const history = room.history;
    if (history.length < 4) return null;
    const currentKey = history[history.length - 1].posKey;
    const occurrences = [];
    if (room.initialPosKey === currentKey) occurrences.push(-1);
    for (let i = 0; i < history.length; i++) {
      if (history[i].posKey === currentKey) occurrences.push(i);
    }
    if (occurrences.length < 3) return null;

    // Check if the cycle from first occurrence to now contains perpetual check
    const startIdx = occurrences[0] + 1;
    let lastMoverMoves = 0;
    let lastMoverChecks = 0;
    let oppMoves = 0;
    let oppChecks = 0;
    for (let i = startIdx; i < history.length; i++) {
      const m = history[i];
      if (m.color === lastMoverColor) {
        lastMoverMoves++;
        if (m.inCheck) lastMoverChecks++;
      } else {
        oppMoves++;
        if (m.inCheck) oppChecks++;
      }
    }
    if (lastMoverMoves > 0 && lastMoverChecks === lastMoverMoves && oppChecks < oppMoves) {
      return { type: 'perpetual_check', offender: lastMoverColor };
    }
    const oppColor = opponent(lastMoverColor);
    if (oppMoves > 0 && oppChecks === oppMoves && lastMoverChecks < lastMoverMoves) {
      return { type: 'perpetual_check', offender: oppColor };
    }
    return { type: 'draw_repetition', offender: 0 };
  }

  function getCapturedPieces(history) {
    const red = []; // black pieces captured by red
    const black = []; // red pieces captured by black
    let redPoints = 0;
    let blackPoints = 0;
    const order = { r: 0, c: 1, n: 2, b: 3, a: 4, p: 5 };
    for (const m of history || []) {
      if (!m.captured) continue;
      const t = pieceType(m.captured);
      if (m.color === RED) {
        red.push(m.captured);
        redPoints += PIECE_MATERIAL[t] || 0;
      } else {
        black.push(m.captured);
        blackPoints += PIECE_MATERIAL[t] || 0;
      }
    }
    const cmp = (a, b) => (order[pieceType(a)] ?? 9) - (order[pieceType(b)] ?? 9);
    red.sort(cmp);
    black.sort(cmp);
    return {
      red,
      black,
      redLead: redPoints - blackPoints,
    };
  }

  function playMove(room, from, to, color) {
    if (!room.board || !isMoveLegal(room.board, from, to, color)) return null;
    if (!room.initialPosKey) room.initialPosKey = boardToKey(room.board, RED);

    const piece = room.board[from.row][from.col];
    const captured = room.board[to.row][to.col];
    const notation = formatMoveNotation(room.board, from, to);
    const prevHalfMoveClock = room.halfMoveClock || 0;

    room.board[to.row][to.col] = piece;
    room.board[from.row][from.col] = null;

    const nextColor = opponent(color);
    const inCheck = isInCheck(room.board, nextColor);
    const posKey = boardToKey(room.board, nextColor);

    room.halfMoveClock = captured ? 0 : prevHalfMoveClock + 1;

    const move = {
      from: { row: from.row, col: from.col },
      to: { row: to.row, col: to.col },
      piece,
      captured,
      color,
      notation,
      inCheck,
      prevHalfMoveClock,
      posKey,
    };
    room.history.push(move);
    room.inCheck = inCheck;
    return move;
  }

  function undoMoves(room, steps) {
    let lastPopped = null;
    for (let i = 0; i < steps && room.history.length > 0; i++) {
      const m = room.history.pop();
      room.board[m.from.row][m.from.col] = m.piece;
      room.board[m.to.row][m.to.col] = m.captured || null;
      room.halfMoveClock = m.prevHalfMoveClock || 0;
      lastPopped = m;
    }
    const prevLast = room.history[room.history.length - 1];
    room.inCheck = prevLast ? prevLast.inCheck : isInCheck(room.board, lastPopped ? lastPopped.color : RED);
    return lastPopped;
  }

  function evaluateOutcome(room, lastMoverColor) {
    const nextColor = opponent(lastMoverColor);
    const nextInCheck = isInCheck(room.board, nextColor);
    room.inCheck = nextInCheck;

    if (!hasAnyLegalMove(room.board, nextColor)) {
      return {
        winner: lastMoverColor,
        winType: nextInCheck ? 'checkmate' : 'stalemate',
        winReason: nextInCheck
          ? `${sideName(lastMoverColor)}绝杀获胜！`
          : `${sideName(nextColor)}困毙，${sideName(lastMoverColor)}获胜！`,
      };
    }

    const rep = checkRepetition(room, lastMoverColor);
    if (rep?.type === 'perpetual_check') {
      const offender = rep.offender;
      const winner = opponent(offender);
      return {
        winner,
        winType: 'perpetual_check',
        winReason: `${sideName(offender)}长将判负，${sideName(winner)}获胜！`,
      };
    }
    if (rep?.type === 'draw_repetition') {
      return {
        winner: 'draw',
        winType: 'draw_repetition',
        winReason: '三次重复局面，双方不变作和！',
      };
    }

    if ((room.halfMoveClock || 0) >= MAX_HALF_MOVES_NO_CAPTURE) {
      return {
        winner: 'draw',
        winType: 'draw_60',
        winReason: '连续 60 回合无吃子，判为和棋！',
      };
    }

    if (isInsufficientMaterial(room.board)) {
      return {
        winner: 'draw',
        winType: 'draw_insufficient',
        winReason: '双方均无进攻子力，判为和棋！',
      };
    }

    return null;
  }

  // =========================================================================
  // Xiangqi AI Engine (Iterative Deepening Alpha-Beta + Quiescence + Opening Book)
  // =========================================================================

  // Piece IDs for fast Int8Array representation:
  // 0 empty; >0 RED, <0 BLACK: 1=K, 2=A, 3=B, 4=N, 5=R, 6=C, 7=P
  const CHAR_TO_ID = {
    K: 1, A: 2, B: 3, N: 4, R: 5, C: 6, P: 7,
    k: -1, a: -2, b: -3, n: -4, r: -5, c: -6, p: -7,
  };

  const ID_VALUE = [0, 10000, 200, 210, 410, 900, 460, 100];

  // Piece-square tables oriented from RED perspective (row 0 = top enemy side, row 9 = bottom Red side)
  const PST_K = [
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 1, 1, 1, 0, 0, 0],
    [0, 0, 0, 2, 8, 2, 0, 0, 0],
    [0, 0, 0, 11, 15, 11, 0, 0, 0],
  ];

  const PST_A = [
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 14, 0, 14, 0, 0, 0],
    [0, 0, 0, 0, 22, 0, 0, 0, 0],
    [0, 0, 0, 18, 0, 18, 0, 0, 0],
  ];

  const PST_B = [
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 12, 0, 0, 0, 12, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [12, 0, 0, 0, 24, 0, 0, 0, 12],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 18, 0, 0, 0, 18, 0, 0],
  ];

  const PST_N = [
    [4, 8, 16, 12, 4, 12, 16, 8, 4],
    [4, 10, 28, 16, 8, 16, 28, 10, 4],
    [12, 14, 16, 20, 18, 20, 16, 14, 12],
    [8, 24, 18, 24, 20, 24, 18, 24, 8],
    [6, 16, 14, 18, 16, 18, 14, 16, 6],
    [4, 12, 16, 14, 12, 14, 16, 12, 4],
    [2, 6, 8, 6, 10, 6, 8, 6, 2],
    [4, 2, 8, 8, 4, 8, 8, 2, 4],
    [0, 2, 4, 4, -2, 4, 4, 2, 0],
    [0, -4, 0, 0, 0, 0, 0, -4, 0],
  ];

  const PST_R = [
    [14, 14, 12, 18, 16, 18, 12, 14, 14],
    [16, 20, 18, 24, 26, 24, 18, 20, 16],
    [12, 12, 12, 18, 18, 18, 12, 12, 12],
    [12, 18, 16, 22, 22, 22, 16, 18, 12],
    [12, 14, 12, 18, 18, 18, 12, 14, 12],
    [12, 16, 14, 20, 20, 20, 14, 16, 12],
    [6, 10, 8, 14, 14, 14, 8, 10, 6],
    [4, 8, 6, 14, 12, 14, 6, 8, 4],
    [8, 4, 8, 16, 8, 16, 8, 4, 8],
    [-2, 10, 6, 14, 12, 14, 6, 10, -2],
  ];

  const PST_C = [
    [6, 4, 0, -10, -12, -10, 0, 4, 6],
    [2, 2, 0, -4, -14, -4, 0, 2, 2],
    [2, 2, 0, -10, -8, -10, 0, 2, 2],
    [0, 0, -2, 4, 10, 4, -2, 0, 0],
    [0, 0, 0, 2, 8, 2, 0, 0, 0],
    [-2, 0, 4, 2, 6, 2, 4, 0, -2],
    [0, 0, 0, 2, 4, 2, 0, 0, 0],
    [4, 0, 8, 6, 16, 6, 8, 0, 4],
    [0, 2, 4, 6, 6, 6, 4, 2, 0],
    [0, 0, 2, 6, 6, 6, 2, 0, 0],
  ];

  const PST_P = [
    [0, 3, 6, 9, 12, 9, 6, 3, 0],
    [18, 36, 56, 80, 110, 80, 56, 36, 18],
    [14, 26, 42, 60, 80, 60, 42, 26, 14],
    [10, 20, 30, 38, 44, 38, 30, 20, 10],
    [6, 12, 18, 20, 22, 20, 18, 12, 6],
    [2, 0, 8, 0, 8, 0, 8, 0, 2],
    [0, 0, -2, 0, 4, 0, -2, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
  ];

  const PST = [null, PST_K, PST_A, PST_B, PST_N, PST_R, PST_C, PST_P];

  // Classic opening book keyed by FEN (placement + side to move)
  const INITIAL_KEY = boardToKey(createInitialBoard(), RED);
  const OPENING_BOOK = {
    [INITIAL_KEY]: [
      { from: { row: 7, col: 7 }, to: { row: 7, col: 4 } }, // 炮二平五
      { from: { row: 7, col: 1 }, to: { row: 7, col: 4 } }, // 炮八平五
      { from: { row: 9, col: 7 }, to: { row: 7, col: 6 } }, // 马二进三
      { from: { row: 9, col: 6 }, to: { row: 7, col: 4 } }, // 相三进五
      { from: { row: 6, col: 2 }, to: { row: 5, col: 2 } }, // 兵七进一
    ],
    // Black responses after 炮二平五
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR b': [
      { from: { row: 0, col: 7 }, to: { row: 2, col: 6 } }, // 马8进7 (屏风马)
      { from: { row: 2, col: 7 }, to: { row: 2, col: 4 } }, // 炮8平5 (顺炮)
      { from: { row: 2, col: 1 }, to: { row: 2, col: 4 } }, // 炮2平5 (列炮)
      { from: { row: 0, col: 1 }, to: { row: 2, col: 2 } }, // 马2进3
    ],
    // Black responses after 炮八平五
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/4C2C1/9/RNBAKABNR b': [
      { from: { row: 0, col: 1 }, to: { row: 2, col: 2 } },
      { from: { row: 2, col: 1 }, to: { row: 2, col: 4 } },
      { from: { row: 2, col: 7 }, to: { row: 2, col: 4 } },
      { from: { row: 0, col: 7 }, to: { row: 2, col: 6 } },
    ],
    // Black responses after 马二进三
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C4NC1/9/RNBAKAB1R b': [
      { from: { row: 3, col: 2 }, to: { row: 4, col: 2 } }, // 卒3进1
      { from: { row: 2, col: 7 }, to: { row: 2, col: 4 } }, // 炮8平5
      { from: { row: 0, col: 1 }, to: { row: 2, col: 2 } }, // 马2进3
    ],
    // Red responses after 相三进五
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2B2C1/9/RNBAKA1NR b': [
      { from: { row: 2, col: 1 }, to: { row: 2, col: 4 } },
      { from: { row: 2, col: 7 }, to: { row: 2, col: 4 } },
      { from: { row: 3, col: 2 }, to: { row: 4, col: 2 } },
    ],
    // Black responses after 兵七进一
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/2P6/P3P1P1P/1C5C1/9/RNBAKABNR b': [
      { from: { row: 3, col: 2 }, to: { row: 4, col: 2 } },
      { from: { row: 2, col: 1 }, to: { row: 2, col: 4 } },
      { from: { row: 0, col: 7 }, to: { row: 2, col: 6 } },
    ],
    // Red reply to 炮二平五 马8进7
    'rnbakab1r/9/1c4nc1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w': [
      { from: { row: 9, col: 7 }, to: { row: 7, col: 6 } }, // 马二进三
    ],
    // Black reply to 炮二平五 马8进7 马二进三
    'rnbakab1r/9/1c4nc1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C1N2/9/RNBAKAB1R b': [
      { from: { row: 0, col: 8 }, to: { row: 0, col: 7 } }, // 车9平8
      { from: { row: 3, col: 6 }, to: { row: 4, col: 6 } }, // 卒7进1
    ],
    // Red reply to 炮二平五 炮8平5
    'rnbakabnr/9/1c2c4/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w': [
      { from: { row: 9, col: 7 }, to: { row: 7, col: 6 } },
    ],
    // Red reply to 炮二平五 马2进3
    'r1bakabnr/9/1cn4c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w': [
      { from: { row: 9, col: 7 }, to: { row: 7, col: 6 } },
      { from: { row: 9, col: 1 }, to: { row: 7, col: 2 } },
    ],
  };

  // Deterministic Zobrist hashing (BigInt 64-bit)
  let seed = 0x9e3779b97f4a7c15n;
  function nextRand64() {
    seed ^= seed >> 12n;
    seed ^= (seed << 25n) & 0xffffffffffffffffn;
    seed ^= seed >> 27n;
    return (seed * 0x2545f4914f6cdd1dn) & 0xffffffffffffffffn;
  }
  const ZOBRIST_PIECES = Array.from({ length: 15 }, () =>
    Array.from({ length: 90 }, () => nextRand64())
  );
  const ZOBRIST_SIDE = nextRand64();

  function boardToFlat(board) {
    const arr = new Int8Array(90);
    let redKing = -1;
    let blackKing = -1;
    let hash = 0n;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const ch = board[r][c];
        if (!ch) continue;
        const id = CHAR_TO_ID[ch];
        const idx = r * 9 + c;
        arr[idx] = id;
        hash ^= ZOBRIST_PIECES[id + 7][idx];
        if (id === 1) redKing = idx;
        else if (id === -1) blackKing = idx;
      }
    }
    return { arr, redKing, blackKing, hash };
  }

  function isSquareAttackedFast(arr, tr, tc, bySign) {
    const rook = 5 * bySign;
    const cannon = 6 * bySign;
    const horse = 4 * bySign;
    const king = bySign;
    const pawn = 7 * bySign;

    for (let d = 0; d < 4; d++) {
      const dr = ORTHO_DIRS[d][0];
      const dc = ORTHO_DIRS[d][1];
      let r = tr + dr;
      let c = tc + dc;
      let jumped = false;
      while (r >= 0 && r < 10 && c >= 0 && c < 9) {
        const p = arr[r * 9 + c];
        if (p !== 0) {
          if (!jumped) {
            if (p === rook) return true;
            if (p === king && (dc === 0 || r - tr === 1 || r - tr === -1 || c - tc === 1 || c - tc === -1)) {
              if (dc === 0 || Math.abs(c - tc) === 1) return true;
            }
            jumped = true;
          } else {
            if (p === cannon) return true;
            break;
          }
        }
        r += dr;
        c += dc;
      }
    }

    for (let i = 0; i < 8; i++) {
      const h = HORSE_ATTACKERS[i];
      const hr = tr + h[0];
      const hc = tc + h[1];
      if (hr >= 0 && hr < 10 && hc >= 0 && hc < 9 && arr[hr * 9 + hc] === horse) {
        if (arr[(tr + h[2]) * 9 + (tc + h[3])] === 0) return true;
      }
    }

    const pr = bySign > 0 ? tr + 1 : tr - 1;
    if (pr >= 0 && pr < 10 && arr[pr * 9 + tc] === pawn) return true;
    const inTargetHalf = bySign > 0 ? tr <= 4 : tr >= 5;
    if (inTargetHalf) {
      if (tc > 0 && arr[tr * 9 + tc - 1] === pawn) return true;
      if (tc < 8 && arr[tr * 9 + tc + 1] === pawn) return true;
    }

    return false;
  }

  function isKingInCheckFast(state, sign) {
    const kIdx = sign > 0 ? state.redKing : state.blackKing;
    if (kIdx < 0) return true;
    const kr = (kIdx / 9) | 0;
    const kc = kIdx - kr * 9;
    return isSquareAttackedFast(state.arr, kr, kc, -sign);
  }

  function evaluateFast(state, sign) {
    const arr = state.arr;
    let score = 0;
    for (let idx = 0; idx < 90; idx++) {
      const p = arr[idx];
      if (p === 0) continue;
      const r = (idx / 9) | 0;
      const c = idx - r * 9;
      if (p > 0) {
        score += ID_VALUE[p] + PST[p][r][c];
      } else {
        const t = -p;
        score -= ID_VALUE[t] + PST[t][9 - r][c];
      }
    }
    return sign > 0 ? score : -score;
  }

  // Pack move as integer: fromIdx | (toIdx << 7) | ((captured + 7) << 14)
  function packMove(from, to, captured) {
    return from | (to << 7) | ((captured + 7) << 14);
  }

  function genPseudoMovesFast(state, sign, capturesOnly) {
    const arr = state.arr;
    const moves = [];
    const rPalMin = sign > 0 ? 7 : 0;
    const rPalMax = sign > 0 ? 9 : 2;

    for (let idx = 0; idx < 90; idx++) {
      const p = arr[idx];
      if (p === 0 || (sign > 0 ? p < 0 : p > 0)) continue;
      const type = p > 0 ? p : -p;
      const r = (idx / 9) | 0;
      const c = idx - r * 9;

      const tryAdd = (nr, nc) => {
        const to = nr * 9 + nc;
        const cap = arr[to];
        if (cap !== 0 && (sign > 0 ? cap > 0 : cap < 0)) return;
        if (capturesOnly && cap === 0) return;
        moves.push(packMove(idx, to, cap));
      };

      switch (type) {
        case 1: {
          if (r > rPalMin) tryAdd(r - 1, c);
          if (r < rPalMax) tryAdd(r + 1, c);
          if (c > 3) tryAdd(r, c - 1);
          if (c < 5) tryAdd(r, c + 1);
          break;
        }
        case 2: {
          if (r > rPalMin && c > 3) tryAdd(r - 1, c - 1);
          if (r > rPalMin && c < 5) tryAdd(r - 1, c + 1);
          if (r < rPalMax && c > 3) tryAdd(r + 1, c - 1);
          if (r < rPalMax && c < 5) tryAdd(r + 1, c + 1);
          break;
        }
        case 3: {
          for (let d = 0; d < 4; d++) {
            const dr = DIAG_DIRS[d][0];
            const dc = DIAG_DIRS[d][1];
            const nr = r + dr * 2;
            const nc = c + dc * 2;
            if (nr < 0 || nr > 9 || nc < 0 || nc > 8) continue;
            if (sign > 0 ? nr < 5 : nr > 4) continue;
            if (arr[(r + dr) * 9 + (c + dc)] === 0) tryAdd(nr, nc);
          }
          break;
        }
        case 4: {
          for (let i = 0; i < 8; i++) {
            const h = HORSE_MOVES[i];
            const nr = r + h[0];
            const nc = c + h[1];
            if (nr < 0 || nr > 9 || nc < 0 || nc > 8) continue;
            if (arr[(r + h[2]) * 9 + (c + h[3])] === 0) tryAdd(nr, nc);
          }
          break;
        }
        case 5: {
          for (let d = 0; d < 4; d++) {
            const dr = ORTHO_DIRS[d][0];
            const dc = ORTHO_DIRS[d][1];
            let nr = r + dr;
            let nc = c + dc;
            while (nr >= 0 && nr < 10 && nc >= 0 && nc < 9) {
              const to = nr * 9 + nc;
              const cap = arr[to];
              if (cap === 0) {
                if (!capturesOnly) moves.push(packMove(idx, to, 0));
              } else {
                if (sign > 0 ? cap < 0 : cap > 0) moves.push(packMove(idx, to, cap));
                break;
              }
              nr += dr;
              nc += dc;
            }
          }
          break;
        }
        case 6: {
          for (let d = 0; d < 4; d++) {
            const dr = ORTHO_DIRS[d][0];
            const dc = ORTHO_DIRS[d][1];
            let nr = r + dr;
            let nc = c + dc;
            let jumped = false;
            while (nr >= 0 && nr < 10 && nc >= 0 && nc < 9) {
              const to = nr * 9 + nc;
              const cap = arr[to];
              if (!jumped) {
                if (cap === 0) {
                  if (!capturesOnly) moves.push(packMove(idx, to, 0));
                } else {
                  jumped = true;
                }
              } else if (cap !== 0) {
                if (sign > 0 ? cap < 0 : cap > 0) moves.push(packMove(idx, to, cap));
                break;
              }
              nr += dr;
              nc += dc;
            }
          }
          break;
        }
        case 7: {
          const fr = r + (sign > 0 ? -1 : 1);
          if (fr >= 0 && fr < 10) tryAdd(fr, c);
          if (sign > 0 ? r <= 4 : r >= 5) {
            if (c > 0) tryAdd(r, c - 1);
            if (c < 8) tryAdd(r, c + 1);
          }
          break;
        }
      }
    }
    return moves;
  }

  function makeMoveFast(state, move) {
    const from = move & 127;
    const to = (move >> 7) & 127;
    const arr = state.arr;
    const piece = arr[from];
    const cap = arr[to];

    state.hash ^= ZOBRIST_PIECES[piece + 7][from];
    if (cap !== 0) state.hash ^= ZOBRIST_PIECES[cap + 7][to];
    state.hash ^= ZOBRIST_PIECES[piece + 7][to];
    state.hash ^= ZOBRIST_SIDE;

    arr[to] = piece;
    arr[from] = 0;

    if (piece === 1) state.redKing = to;
    else if (piece === -1) state.blackKing = to;
    if (cap === 1) state.redKing = -1;
    else if (cap === -1) state.blackKing = -1;
    return piece;
  }

  function unmakeMoveFast(state, move, piece) {
    const from = move & 127;
    const to = (move >> 7) & 127;
    const cap = ((move >> 14) & 31) - 7;
    const arr = state.arr;

    arr[from] = piece;
    arr[to] = cap;

    state.hash ^= ZOBRIST_SIDE;
    state.hash ^= ZOBRIST_PIECES[piece + 7][to];
    if (cap !== 0) state.hash ^= ZOBRIST_PIECES[cap + 7][to];
    state.hash ^= ZOBRIST_PIECES[piece + 7][from];

    if (piece === 1) state.redKing = from;
    else if (piece === -1) state.blackKing = from;
    if (cap === 1) state.redKing = to;
    else if (cap === -1) state.blackKing = to;
  }

  function scoreMoveOrder(state, move, ttMove, killer1, killer2) {
    if (move === ttMove) return 1000000;
    const cap = ((move >> 14) & 31) - 7;
    if (cap !== 0) {
      const from = move & 127;
      const attacker = state.arr[from];
      const vVal = ID_VALUE[cap > 0 ? cap : -cap];
      const aVal = ID_VALUE[attacker > 0 ? attacker : -attacker];
      return 100000 + vVal * 10 - aVal;
    }
    if (move === killer1) return 9000;
    if (move === killer2) return 8000;
    return 0;
  }

  function chooseComputerMove(board, color, options = {}) {
    const difficulty = options.difficulty || 'normal';
    const key = boardToKey(board, color);

    // Try classic opening book first (skip occasionally on easy)
    const bookMoves = OPENING_BOOK[key];
    if (bookMoves && bookMoves.length > 0 && !(difficulty === 'easy' && Math.random() < 0.35)) {
      const legalBook = bookMoves.filter((m) => isMoveLegal(board, m.from, m.to, color));
      if (legalBook.length > 0) {
        const chosen = legalBook[Math.floor(Math.random() * legalBook.length)];
        return { from: { ...chosen.from }, to: { ...chosen.to } };
      }
    }

    const rootLegal = getAllLegalMoves(board, color);
    if (rootLegal.length === 0) return null;
    if (rootLegal.length === 1) return { from: { ...rootLegal[0].from }, to: { ...rootLegal[0].to } };

    const cfg =
      difficulty === 'easy'
        ? { maxDepth: 2, qDepth: 1, timeMs: 220, jitter: 55 }
        : difficulty === 'hard'
        ? { maxDepth: 5, qDepth: 4, timeMs: 900, jitter: 0 }
        : { maxDepth: 3, qDepth: 3, timeMs: 500, jitter: 8 };

    const timeLimit = typeof options.timeLimitMs === 'number' ? options.timeLimitMs : cfg.timeMs;
    const deadline = Date.now() + timeLimit;
    let aborted = false;
    let nodes = 0;

    const state = boardToFlat(board);
    const rootSign = color === RED ? 1 : -1;
    if (rootSign < 0) state.hash ^= ZOBRIST_SIDE;

    const tt = new Map();
    const killers = Array.from({ length: 16 }, () => [0, 0]);
    const TT_EXACT = 0;
    const TT_LOWER = 1;
    const TT_UPPER = 2;
    const MATE = 50000;

    const seenKeys = new Map();
    if (options.historyKeys) {
      for (const k of options.historyKeys) {
        seenKeys.set(k, (seenKeys.get(k) || 0) + 1);
      }
    }

    function quiesce(sign, alpha, beta, qPly) {
      nodes++;
      if ((nodes & 2047) === 0 && Date.now() >= deadline) {
        aborted = true;
        return 0;
      }
      const inCheck = isKingInCheckFast(state, sign);
      if (!inCheck) {
        const standPat = evaluateFast(state, sign);
        if (standPat >= beta) return beta;
        if (standPat > alpha) alpha = standPat;
        if (qPly >= cfg.qDepth) return alpha;
      } else if (qPly >= cfg.qDepth + 2) {
        return evaluateFast(state, sign);
      }

      const moves = genPseudoMovesFast(state, sign, !inCheck);
      moves.sort((a, b) => scoreMoveOrder(state, b, 0, 0, 0) - scoreMoveOrder(state, a, 0, 0, 0));

      let legalCount = 0;
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        const piece = makeMoveFast(state, m);
        if (isKingInCheckFast(state, sign)) {
          unmakeMoveFast(state, m, piece);
          continue;
        }
        legalCount++;
        const score = -quiesce(-sign, -beta, -alpha, qPly + 1);
        unmakeMoveFast(state, m, piece);
        if (aborted) return 0;
        if (score >= beta) return beta;
        if (score > alpha) alpha = score;
      }

      if (inCheck && legalCount === 0) {
        return -MATE + qPly + 10;
      }
      return alpha;
    }

    function search(sign, depth, ply, alpha, beta) {
      nodes++;
      if ((nodes & 1023) === 0 && Date.now() >= deadline) {
        aborted = true;
        return 0;
      }

      const origAlpha = alpha;
      const hash = state.hash;
      const ttEntry = tt.get(hash);
      let ttMove = 0;
      if (ttEntry) {
        ttMove = ttEntry.bestMove;
        if (ttEntry.depth >= depth) {
          let ttScore = ttEntry.score;
          if (ttScore > MATE - 100) ttScore -= ply;
          else if (ttScore < -MATE + 100) ttScore += ply;
          if (ttEntry.flag === TT_EXACT) return ttScore;
          if (ttEntry.flag === TT_LOWER && ttScore > alpha) alpha = ttScore;
          else if (ttEntry.flag === TT_UPPER && ttScore < beta) beta = ttScore;
          if (alpha >= beta) return ttScore;
        }
      }

      const inCheck = isKingInCheckFast(state, sign);
      // Small check extension
      if (inCheck && ply < 10) depth++;

      if (depth <= 0) {
        return quiesce(sign, alpha, beta, 0);
      }

      const moves = genPseudoMovesFast(state, sign, false);
      const k1 = killers[ply]?.[0] || 0;
      const k2 = killers[ply]?.[1] || 0;
      moves.sort((a, b) => scoreMoveOrder(state, b, ttMove, k1, k2) - scoreMoveOrder(state, a, ttMove, k1, k2));

      let bestScore = -Infinity;
      let bestMove = 0;
      let legalCount = 0;

      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        const piece = makeMoveFast(state, m);
        if (isKingInCheckFast(state, sign)) {
          unmakeMoveFast(state, m, piece);
          continue;
        }
        legalCount++;
        const score = -search(-sign, depth - 1, ply + 1, -beta, -alpha);
        unmakeMoveFast(state, m, piece);
        if (aborted) return 0;

        if (score > bestScore) {
          bestScore = score;
          bestMove = m;
        }
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) {
            const cap = ((m >> 14) & 31) - 7;
            if (cap === 0 && ply < killers.length && killers[ply][0] !== m) {
              killers[ply][1] = killers[ply][0];
              killers[ply][0] = m;
            }
            break;
          }
        }
      }

      if (legalCount === 0) {
        return -MATE + ply;
      }

      let storedScore = bestScore;
      if (storedScore > MATE - 100) storedScore += ply;
      else if (storedScore < -MATE + 100) storedScore -= ply;
      const flag = bestScore <= origAlpha ? TT_UPPER : bestScore >= beta ? TT_LOWER : TT_EXACT;
      if (tt.size < 120000) {
        tt.set(hash, { depth, score: storedScore, flag, bestMove });
      }
      return bestScore;
    }

    // Build root move list in packed form
    const packedRoot = rootLegal.map((m) => {
      const from = m.from.row * 9 + m.from.col;
      const to = m.to.row * 9 + m.to.col;
      const cap = m.captured ? CHAR_TO_ID[m.captured] : 0;
      return { raw: m, packed: packMove(from, to, cap), score: 0 };
    });

    let bestMoveObj = packedRoot[0].raw;
    let bestScores = packedRoot.slice();

    for (let depth = 1; depth <= cfg.maxDepth; depth++) {
      const currentScores = [];
      let alpha = -Infinity;
      const beta = Infinity;
      let iterBest = null;
      let iterBestScore = -Infinity;

      for (let i = 0; i < packedRoot.length; i++) {
        const entry = packedRoot[i];
        const piece = makeMoveFast(state, entry.packed);
        let score = -search(-rootSign, depth - 1, 1, -beta, -alpha);

        // Mild penalty to avoid pointless repetitions (and avoid perpetual check traps)
        if (!aborted && seenKeys.size > 0) {
          const tempBoard = cloneBoard(board);
          tempBoard[entry.raw.to.row][entry.raw.to.col] = tempBoard[entry.raw.from.row][entry.raw.from.col];
          tempBoard[entry.raw.from.row][entry.raw.from.col] = null;
          const nextKey = boardToKey(tempBoard, opponent(color));
          const cnt = seenKeys.get(nextKey) || 0;
          if (cnt >= 2) {
            score -= isKingInCheckFast(state, -rootSign) ? 450 : 60;
          } else if (cnt === 1) {
            score -= 15;
          }
        }

        unmakeMoveFast(state, entry.packed, piece);
        if (aborted) break;

        entry.score = score;
        currentScores.push({ raw: entry.raw, score });
        if (score > iterBestScore) {
          iterBestScore = score;
          iterBest = entry.raw;
        }
        if (score > alpha) alpha = score;
      }

      if (aborted) break;

      packedRoot.sort((a, b) => b.score - a.score);
      bestMoveObj = iterBest;
      bestScores = currentScores.sort((a, b) => b.score - a.score);

      // Immediate forced mate found
      if (iterBestScore >= MATE - 20) break;
      if (Date.now() >= deadline - 40 && depth >= 2) break;
    }

    if (cfg.jitter > 0 && bestScores.length > 1) {
      const topScore = bestScores[0].score;
      const pool = bestScores.filter((e) => topScore - e.score <= cfg.jitter);
      if (pool.length > 1 && topScore < MATE - 50) {
        const picked = pool[Math.floor(Math.random() * pool.length)];
        return { from: { ...picked.raw.from }, to: { ...picked.raw.to } };
      }
    }

    return { from: { ...bestMoveObj.from }, to: { ...bestMoveObj.to } };
  }

  return {
    ROWS,
    COLS,
    RED,
    BLACK,
    MAX_HALF_MOVES_NO_CAPTURE,
    PIECE_LABELS,
    PIECE_NAMES,
    PIECE_MATERIAL,
    createInitialBoard,
    cloneBoard,
    boardFromFen,
    boardToKey,
    inBounds,
    pieceSide,
    pieceType,
    opponent,
    sideName,
    inPalace,
    inOwnHalf,
    hasCrossedRiver,
    findKing,
    areKingsFacing,
    isSquareAttacked,
    isInCheck,
    getPseudoLegalMovesForPiece,
    isMoveLegal,
    getLegalMovesForPiece,
    getAllLegalMoves,
    hasAnyLegalMove,
    formatMoveNotation,
    isInsufficientMaterial,
    checkRepetition,
    getCapturedPieces,
    playMove,
    undoMoves,
    evaluateOutcome,
    chooseComputerMove,
  };
})();

if (typeof module !== 'undefined') module.exports = xiangqi;
