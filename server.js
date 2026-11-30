const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const BOARD_SIZE = 15;
const PUBLIC_DIR = path.join(__dirname, 'public');
const isLocalServer = require.main === module;
let publicUrl = process.env.PUBLIC_URL || '';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function getLanIps() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(interfaces)) {
    const isVirtual = /vEthernet|WSL|Hyper-V|VMware|VirtualBox|Loopback|Clash|Meta|Mihomo|TAP|TUN/i.test(name);
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        const ip = iface.address;
        if (ip.startsWith('198.18.') || ip.startsWith('169.254.')) continue;
        let score = isVirtual ? 0 : 100;
        if (ip.startsWith('192.168.')) score += 30;
        else if (ip.startsWith('10.')) score += 20;
        else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) score += 10;
        candidates.push({ ip, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.map((c) => c.ip);
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (isLocalServer && pathname === '/api/public-url' && req.method === 'POST') {
    const remoteAddr = req.socket?.remoteAddress || '';
    const isLocal = remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';
    if (!isLocal) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk.toString(); });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        publicUrl = typeof parsed.publicUrl === 'string' ? parsed.publicUrl.trim() : '';
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, publicUrl }));
      } catch {
        res.writeHead(400);
        res.end('Bad Request');
      }
    });
    return;
  }

  if (pathname === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        port: PORT,
        lanIps: isLocalServer ? getLanIps() : [],
        publicUrl,
      })
    );
    return;
  }

  let filePath = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      } else {
        res.writeHead(500);
        res.end('Server Error');
      }
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    });
    res.end(content);
  });
});

const wss = new WebSocketServer({ server });

// State
const rooms = new Map(); // roomCode -> Room
const clients = new Map(); // ws -> { playerId, nickname, roomCode }

function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(0));
}

function generateRoomCode() {
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function checkWin(board, row, col, color) {
  const directions = [
    [0, 1],  // horizontal
    [1, 0],  // vertical
    [1, 1],  // diagonal \
    [1, -1], // diagonal /
  ];

  for (const [dr, dc] of directions) {
    const line = [{ row, col }];

    for (let step = 1; step < BOARD_SIZE; step++) {
      const r = row + dr * step;
      const c = col + dc * step;
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE || board[r][c] !== color) break;
      line.push({ row: r, col: c });
    }

    for (let step = 1; step < BOARD_SIZE; step++) {
      const r = row - dr * step;
      const c = col - dc * step;
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE || board[r][c] !== color) break;
      line.unshift({ row: r, col: c });
    }

    if (line.length >= 5) {
      return line;
    }
  }
  return null;
}

function send(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function getLobbyRooms() {
  const list = [];
  for (const room of rooms.values()) {
    const playerCount = (room.players.black ? 1 : 0) + (room.players.white ? 1 : 0);
    if (playerCount > 0) {
      const host = room.players.black || room.players.white;
      list.push({
        code: room.code,
        hostName: host ? host.nickname : '未知玩家',
        playerCount,
        spectatorCount: room.spectators.length,
        status: room.status,
        round: room.round,
      });
    }
  }
  return list;
}

function broadcastLobby() {
  const list = getLobbyRooms();
  for (const [ws, info] of clients.entries()) {
    if (!info.roomCode) {
      send(ws, { type: 'rooms_list', rooms: list });
    }
  }
}

function serializeRoomForClient(room, playerId) {
  let myRole = 'spectator';
  if (room.players.black && room.players.black.playerId === playerId) {
    myRole = 'black';
  } else if (room.players.white && room.players.white.playerId === playerId) {
    myRole = 'white';
  }

  return {
    code: room.code,
    status: room.status, // 'waiting' | 'playing' | 'finished'
    board: room.board,
    history: room.history,
    turn: room.turn, // 1 (black) | 2 (white)
    winner: room.winner, // 0 | 1 | 2 | 'draw'
    winReason: room.winReason,
    winningLine: room.winningLine,
    round: room.round,
    myRole,
    players: {
      black: room.players.black
        ? {
            playerId: room.players.black.playerId,
            nickname: room.players.black.nickname,
            connected: room.players.black.connected,
            score: room.scores[room.players.black.playerId] || 0,
          }
        : null,
      white: room.players.white
        ? {
            playerId: room.players.white.playerId,
            nickname: room.players.white.nickname,
            connected: room.players.white.connected,
            score: room.scores[room.players.white.playerId] || 0,
          }
        : null,
    },
    spectatorCount: room.spectators.length,
    undoPending: room.undoPending
      ? {
          requesterRole: room.undoPending.requesterRole,
          requesterName: room.undoPending.requesterName,
          steps: room.undoPending.steps,
        }
      : null,
    rematchRequests: Array.from(room.rematchRequests),
  };
}

function broadcastRoomState(room, extraEvent = null) {
  const sendToParticipant = (participant) => {
    if (!participant || !participant.ws) return;
    send(participant.ws, {
      type: 'room_state',
      room: serializeRoomForClient(room, participant.playerId),
      event: extraEvent,
    });
  };

  sendToParticipant(room.players.black);
  sendToParticipant(room.players.white);
  for (const spec of room.spectators) {
    sendToParticipant(spec);
  }
}

function broadcastRoomSystemMessage(room, text) {
  const msg = {
    type: 'chat_message',
    message: {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      system: true,
      text,
      time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    },
  };
  if (room.players.black?.ws) send(room.players.black.ws, msg);
  if (room.players.white?.ws) send(room.players.white.ws, msg);
  for (const spec of room.spectators) {
    if (spec.ws) send(spec.ws, msg);
  }
}

function clearDisconnectTimer(player) {
  if (player && player.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }
}

function cleanupRoomIfEmpty(room) {
  const hasBlack = Boolean(room.players.black);
  const hasWhite = Boolean(room.players.white);
  if (!hasBlack && !hasWhite && room.spectators.length === 0) {
    rooms.delete(room.code);
  }
}

function removeClientFromRoom(ws, permanent = true) {
  const clientInfo = clients.get(ws);
  if (!clientInfo || !clientInfo.roomCode) return;

  const room = rooms.get(clientInfo.roomCode);
  clientInfo.roomCode = null;
  if (!room) return;

  const { playerId } = clientInfo;

  // Check spectators
  const specIdx = room.spectators.findIndex((s) => s.playerId === playerId);
  if (specIdx !== -1) {
    room.spectators.splice(specIdx, 1);
    broadcastRoomState(room);
    cleanupRoomIfEmpty(room);
    broadcastLobby();
    return;
  }

  for (const color of ['black', 'white']) {
    const player = room.players[color];
    if (player && player.playerId === playerId) {
      if (permanent) {
        clearDisconnectTimer(player);
        room.players[color] = null;
        room.undoPending = null;
        room.rematchRequests.clear();

        if (room.status === 'playing') {
          const oppColor = color === 'black' ? 'white' : 'black';
          if (room.players[oppColor]) {
            room.status = 'finished';
            room.winner = oppColor === 'black' ? 1 : 2;
            room.winReason = `${player.nickname} 离开了房间`;
            const oppId = room.players[oppColor].playerId;
            room.scores[oppId] = (room.scores[oppId] || 0) + 1;
          } else {
            room.status = 'waiting';
          }
        } else if (room.status === 'finished') {
          room.status = 'waiting';
        }

        broadcastRoomSystemMessage(room, `${player.nickname} 离开了房间`);
        broadcastRoomState(room);
        cleanupRoomIfEmpty(room);
      } else {
        player.connected = false;
        player.ws = null;
        clearDisconnectTimer(player);
        player.disconnectTimer = setTimeout(() => {
          if (!player.connected && room.players[color]?.playerId === playerId) {
            room.players[color] = null;
            if (room.status === 'playing') {
              const oppColor = color === 'black' ? 'white' : 'black';
              if (room.players[oppColor]) {
                room.status = 'finished';
                room.winner = oppColor === 'black' ? 1 : 2;
                room.winReason = `${player.nickname} 断线超时`;
                const oppId = room.players[oppColor].playerId;
                room.scores[oppId] = (room.scores[oppId] || 0) + 1;
              }
            }
            broadcastRoomSystemMessage(room, `${player.nickname} 断线超时已离开`);
            broadcastRoomState(room);
            cleanupRoomIfEmpty(room);
            broadcastLobby();
          }
        }, 60000);
        broadcastRoomState(room);
      }
      break;
    }
  }

  broadcastLobby();
}

function resetGameForNewRound(room, swapColors = false) {
  if (swapColors) {
    const oldBlack = room.players.black;
    const oldWhite = room.players.white;
    room.players.black = oldWhite;
    room.players.white = oldBlack;
  }
  room.board = createEmptyBoard();
  room.history = [];
  room.turn = 1;
  room.winner = 0;
  room.winReason = '';
  room.winningLine = null;
  room.undoPending = null;
  room.rematchRequests.clear();
  room.round += 1;
  room.status = room.players.black && room.players.white ? 'playing' : 'waiting';
}

wss.on('connection', (ws) => {
  clients.set(ws, { playerId: null, nickname: '玩家', roomCode: null });

  ws.on('message', (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const clientInfo = clients.get(ws);
    if (!clientInfo) return;

    switch (data.type) {
      case 'auth': {
        clientInfo.playerId = String(data.playerId || '').slice(0, 64) || `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        clientInfo.nickname = String(data.nickname || '棋友').trim().slice(0, 16) || '棋友';
        send(ws, {
          type: 'auth_ok',
          playerId: clientInfo.playerId,
          nickname: clientInfo.nickname,
        });
        send(ws, { type: 'rooms_list', rooms: getLobbyRooms() });
        break;
      }

      case 'update_nickname': {
        const nick = String(data.nickname || '').trim().slice(0, 16);
        if (!nick) break;
        clientInfo.nickname = nick;
        if (clientInfo.roomCode) {
          const room = rooms.get(clientInfo.roomCode);
          if (room) {
            for (const c of ['black', 'white']) {
              if (room.players[c]?.playerId === clientInfo.playerId) {
                room.players[c].nickname = nick;
              }
            }
            for (const s of room.spectators) {
              if (s.playerId === clientInfo.playerId) s.nickname = nick;
            }
            broadcastRoomState(room);
            broadcastLobby();
          }
        }
        break;
      }

      case 'get_rooms': {
        send(ws, { type: 'rooms_list', rooms: getLobbyRooms() });
        break;
      }

      case 'create_room': {
        if (!clientInfo.playerId) break;
        if (clientInfo.roomCode) removeClientFromRoom(ws, true);

        const code = generateRoomCode();
        const preferred = data.preferredColor === 'white' ? 'white' : data.preferredColor === 'random' ? (Math.random() < 0.5 ? 'black' : 'white') : 'black';

        const room = {
          code,
          status: 'waiting',
          board: createEmptyBoard(),
          history: [],
          turn: 1,
          winner: 0,
          winReason: '',
          winningLine: null,
          round: 1,
          scores: { [clientInfo.playerId]: 0 },
          players: {
            black: null,
            white: null,
          },
          spectators: [],
          undoPending: null,
          rematchRequests: new Set(),
        };

        room.players[preferred] = {
          playerId: clientInfo.playerId,
          nickname: clientInfo.nickname,
          ws,
          connected: true,
          disconnectTimer: null,
        };

        rooms.set(code, room);
        clientInfo.roomCode = code;

        broadcastRoomState(room);
        broadcastRoomSystemMessage(room, `${clientInfo.nickname} 创建了房间 ${code}，等待室友加入...`);
        broadcastLobby();
        break;
      }

      case 'join_room': {
        if (!clientInfo.playerId) break;
        const code = String(data.roomCode || '').trim();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 'error', message: `房间 ${code} 不存在或已关闭` });
          break;
        }

        if (clientInfo.roomCode && clientInfo.roomCode !== code) {
          removeClientFromRoom(ws, true);
        }

        clientInfo.roomCode = code;

        // Reconnect check
        let reconnected = false;
        for (const color of ['black', 'white']) {
          const p = room.players[color];
          if (p && p.playerId === clientInfo.playerId) {
            clearDisconnectTimer(p);
            p.ws = ws;
            p.connected = true;
            p.nickname = clientInfo.nickname;
            reconnected = true;
            broadcastRoomSystemMessage(room, `${clientInfo.nickname} 重新连接了房间`);
            break;
          }
        }

        if (!reconnected) {
          if (!room.players.black) {
            room.players.black = {
              playerId: clientInfo.playerId,
              nickname: clientInfo.nickname,
              ws,
              connected: true,
              disconnectTimer: null,
            };
          } else if (!room.players.white) {
            room.players.white = {
              playerId: clientInfo.playerId,
              nickname: clientInfo.nickname,
              ws,
              connected: true,
              disconnectTimer: null,
            };
          } else {
            // Join as spectator
            if (!room.spectators.some((s) => s.playerId === clientInfo.playerId)) {
              room.spectators.push({
                playerId: clientInfo.playerId,
                nickname: clientInfo.nickname,
                ws,
              });
            }
            broadcastRoomSystemMessage(room, `${clientInfo.nickname} 进入房间观战`);
            broadcastRoomState(room);
            broadcastLobby();
            break;
          }

          if (room.scores[clientInfo.playerId] === undefined) {
            room.scores[clientInfo.playerId] = 0;
          }

          // Start game if both seats filled
          if (room.players.black && room.players.white && room.status === 'waiting') {
            room.board = createEmptyBoard();
            room.history = [];
            room.turn = 1;
            room.winner = 0;
            room.winReason = '';
            room.winningLine = null;
            room.status = 'playing';
            broadcastRoomSystemMessage(room, `${clientInfo.nickname} 加入对局！黑棋先手，对局开始！`);
          } else {
            broadcastRoomSystemMessage(room, `${clientInfo.nickname} 加入了房间`);
          }
        }

        broadcastRoomState(room);
        broadcastLobby();
        break;
      }

      case 'leave_room': {
        removeClientFromRoom(ws, true);
        send(ws, { type: 'left_room' });
        send(ws, { type: 'rooms_list', rooms: getLobbyRooms() });
        break;
      }

      case 'swap_waiting_color': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'waiting') break;
        const isBlack = room.players.black?.playerId === clientInfo.playerId;
        const isWhite = room.players.white?.playerId === clientInfo.playerId;
        if (isBlack && !room.players.white) {
          room.players.white = room.players.black;
          room.players.black = null;
          broadcastRoomState(room);
        } else if (isWhite && !room.players.black) {
          room.players.black = room.players.white;
          room.players.white = null;
          broadcastRoomState(room);
        }
        break;
      }

      case 'move': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'playing') break;

        let myColor = 0;
        if (room.players.black?.playerId === clientInfo.playerId) myColor = 1;
        else if (room.players.white?.playerId === clientInfo.playerId) myColor = 2;
        if (!myColor || room.turn !== myColor) break;

        const row = Number(data.row);
        const col = Number(data.col);
        if (
          !Number.isInteger(row) ||
          !Number.isInteger(col) ||
          row < 0 ||
          row >= BOARD_SIZE ||
          col < 0 ||
          col >= BOARD_SIZE
        ) {
          break;
        }
        if (room.board[row][col] !== 0) break;

        // Clear any pending undo if opponent makes a move
        room.undoPending = null;

        room.board[row][col] = myColor;
        room.history.push({ row, col, color: myColor });

        const winningLine = checkWin(room.board, row, col, myColor);
        if (winningLine) {
          room.status = 'finished';
          room.winner = myColor;
          room.winningLine = winningLine;
          const winnerPlayer = myColor === 1 ? room.players.black : room.players.white;
          room.winReason = `${winnerPlayer.nickname} 五连胜出！`;
          room.scores[winnerPlayer.playerId] = (room.scores[winnerPlayer.playerId] || 0) + 1;
          broadcastRoomSystemMessage(room, `🎉 ${myColor === 1 ? '黑棋' : '白棋'} (${winnerPlayer.nickname}) 获胜！`);
          broadcastRoomState(room, { kind: 'win', row, col, color: myColor });
        } else if (room.history.length >= BOARD_SIZE * BOARD_SIZE) {
          room.status = 'finished';
          room.winner = 'draw';
          room.winReason = '棋盘已满，双方平局！';
          broadcastRoomSystemMessage(room, '🤝 棋盘已满，双方平局！');
          broadcastRoomState(room, { kind: 'draw', row, col, color: myColor });
        } else {
          room.turn = myColor === 1 ? 2 : 1;
          broadcastRoomState(room, { kind: 'move', row, col, color: myColor });
        }
        break;
      }

      case 'request_undo': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'playing' || room.undoPending) break;

        let myRole = null;
        let myColor = 0;
        if (room.players.black?.playerId === clientInfo.playerId) {
          myRole = 'black';
          myColor = 1;
        } else if (room.players.white?.playerId === clientInfo.playerId) {
          myRole = 'white';
          myColor = 2;
        }
        if (!myRole || room.history.length === 0) break;

        // Check if requester has at least one move in history
        const hasMoved = room.history.some((m) => m.color === myColor);
        if (!hasMoved) {
          send(ws, { type: 'error', message: '你还没有落子，无法悔棋' });
          break;
        }

        const lastMove = room.history[room.history.length - 1];
        const steps = lastMove.color === myColor ? 1 : 2;
        if (room.history.length < steps) break;

        room.undoPending = {
          requesterRole: myRole,
          requesterId: clientInfo.playerId,
          requesterName: clientInfo.nickname,
          steps,
        };

        broadcastRoomSystemMessage(room, `↩️ ${clientInfo.nickname} 请求悔棋`);
        broadcastRoomState(room);
        break;
      }

      case 'respond_undo': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'playing' || !room.undoPending) break;

        const isBlack = room.players.black?.playerId === clientInfo.playerId;
        const isWhite = room.players.white?.playerId === clientInfo.playerId;
        if (!isBlack && !isWhite) break;

        const responderRole = isBlack ? 'black' : 'white';
        if (responderRole === room.undoPending.requesterRole) break;

        const { steps, requesterName, requesterRole } = room.undoPending;
        room.undoPending = null;

        if (data.accept) {
          for (let i = 0; i < steps && room.history.length > 0; i++) {
            const popped = room.history.pop();
            room.board[popped.row][popped.col] = 0;
          }
          room.turn = requesterRole === 'black' ? 1 : 2;
          broadcastRoomSystemMessage(room, `✅ 同意了 ${requesterName} 的悔棋请求`);
          broadcastRoomState(room, { kind: 'undo' });
        } else {
          broadcastRoomSystemMessage(room, `❌ 拒绝了 ${requesterName} 的悔棋请求`);
          broadcastRoomState(room);
        }
        break;
      }

      case 'resign': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'playing') break;

        let loserRole = null;
        if (room.players.black?.playerId === clientInfo.playerId) loserRole = 'black';
        else if (room.players.white?.playerId === clientInfo.playerId) loserRole = 'white';
        if (!loserRole) break;

        const winnerRole = loserRole === 'black' ? 'white' : 'black';
        const winnerPlayer = room.players[winnerRole];
        const loserPlayer = room.players[loserRole];

        room.status = 'finished';
        room.winner = winnerRole === 'black' ? 1 : 2;
        room.winReason = `${loserPlayer.nickname} 认输，${winnerPlayer.nickname} 获胜！`;
        room.undoPending = null;
        if (winnerPlayer) {
          room.scores[winnerPlayer.playerId] = (room.scores[winnerPlayer.playerId] || 0) + 1;
        }

        broadcastRoomSystemMessage(room, `🏳️ ${loserPlayer.nickname} 认输！${winnerPlayer.nickname} 获胜！`);
        broadcastRoomState(room, { kind: 'resign' });
        break;
      }

      case 'request_rematch': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'finished') break;

        let myRole = null;
        if (room.players.black?.playerId === clientInfo.playerId) myRole = 'black';
        else if (room.players.white?.playerId === clientInfo.playerId) myRole = 'white';
        if (!myRole) break;

        if (!room.players.black || !room.players.white) {
          send(ws, { type: 'error', message: '对方已离开，等待新玩家加入' });
          break;
        }

        room.rematchRequests.add(myRole);

        if (room.rematchRequests.has('black') && room.rematchRequests.has('white')) {
          resetGameForNewRound(room, true);
          broadcastRoomSystemMessage(room, `🔄 第 ${room.round} 局开始！双方互换黑白先手`);
          broadcastRoomState(room, { kind: 'rematch_start' });
        } else {
          broadcastRoomSystemMessage(room, `🔄 ${clientInfo.nickname} 邀请再来一局（互换先手）`);
          broadcastRoomState(room);
        }
        break;
      }

      case 'chat': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room) break;
        const text = String(data.text || '').trim().slice(0, 200);
        if (!text) break;

        let role = 'spectator';
        if (room.players.black?.playerId === clientInfo.playerId) role = 'black';
        else if (room.players.white?.playerId === clientInfo.playerId) role = 'white';

        const payload = {
          type: 'chat_message',
          message: {
            id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            system: false,
            sender: clientInfo.nickname,
            role,
            text,
            time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
          },
        };

        if (room.players.black?.ws) send(room.players.black.ws, payload);
        if (room.players.white?.ws) send(room.players.white.ws, payload);
        for (const spec of room.spectators) {
          if (spec.ws) send(spec.ws, payload);
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    removeClientFromRoom(ws, false);
    clients.delete(ws);
  });
});

module.exports = server;

if (isLocalServer) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`五子棋在线对战服务已启动: http://localhost:${PORT}`);
    getLanIps().forEach((ip) => {
      console.log(`室友联机 (同一Wi-Fi/局域网): http://${ip}:${PORT}`);
    });
  });
}
