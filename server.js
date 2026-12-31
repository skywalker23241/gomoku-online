const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const gomoku = require('./public/gomoku/gomoku');
const xiangqi = require('./public/xiangqi/xiangqi');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const isLocalServer = require.main === module;
let publicUrl = process.env.PUBLIC_URL || '';

const MIME_TYPES = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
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

  if (pathname === '/gomoku' || pathname === '/xiangqi') {
    res.writeHead(301, { Location: `${pathname}/${urlObj.search}` });
    res.end();
    return;
  }

  let filePath = pathname;
  if (filePath.endsWith('/')) filePath += 'index.html';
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
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    };
    if (['.html', '.js', '.css'].includes(ext)) headers['Cache-Control'] = 'no-store';
    res.writeHead(200, headers);
    res.end(content);
  });
});

const wss = new WebSocketServer({ server });

// State
const rooms = new Map(); // roomCode -> Room
const clients = new Map(); // ws -> { playerId, nickname, roomCode }

function getGameMeta(gameType) {
  if (gameType === 'xiangqi') {
    return {
      first: 'red',
      second: 'black',
      firstLabel: '红方',
      secondLabel: '黑方',
      gameLabel: '中国象棋',
    };
  }
  return {
    first: 'black',
    second: 'white',
    firstLabel: '黑棋',
    secondLabel: '白棋',
    gameLabel: '五子棋',
  };
}

function getRoles(room) {
  const meta = getGameMeta(room.gameType);
  return [meta.first, meta.second];
}

function generateRoomCode() {
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function send(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function initRoundState(room) {
  if (room.gameType === 'xiangqi') {
    room.board = xiangqi.createInitialBoard();
    room.initialPosKey = xiangqi.boardToKey(room.board, xiangqi.RED);
    room.history = [];
    room.turn = xiangqi.RED;
    room.inCheck = false;
    room.halfMoveClock = 0;
    room.winner = 0;
    room.winType = '';
    room.winReason = '';
    room.winningLine = null;
  } else {
    room.board = gomoku.createEmptyBoard();
    room.history = [];
    room.turn = 1;
    room.winner = 0;
    room.winType = '';
    room.winReason = '';
    room.winningLine = null;
  }
  room.undoPending = null;
  room.drawPending = null;
  room.rematchRequests.clear();
}

function getLobbyRooms() {
  const list = [];
  for (const room of rooms.values()) {
    const { first, second } = getGameMeta(room.gameType);
    const playerCount = (room.players[first] ? 1 : 0) + (room.players[second] ? 1 : 0);
    if (playerCount > 0) {
      const host = room.players[first] || room.players[second];
      const entry = {
        code: room.code,
        gameType: room.gameType,
        hostName: host ? host.nickname : '未知玩家',
        playerCount,
        spectatorCount: room.spectators.length,
        status: room.status,
        round: room.round,
        moveCount: room.history.length,
      };
      if (room.gameType === 'gomoku') entry.boardSize = room.board.length;
      list.push(entry);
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

function serializePlayer(room, player) {
  if (!player) return null;
  return {
    playerId: player.playerId,
    nickname: player.nickname,
    connected: player.connected,
    score: room.scores[player.playerId] || 0,
  };
}

function serializeRoomForClient(room, playerId) {
  const { first, second } = getGameMeta(room.gameType);
  let myRole = 'spectator';
  if (room.players[first]?.playerId === playerId) myRole = first;
  else if (room.players[second]?.playerId === playerId) myRole = second;

  const base = {
    code: room.code,
    gameType: room.gameType,
    status: room.status,
    board: room.board,
    turn: room.turn,
    winner: room.winner,
    winReason: room.winReason,
    round: room.round,
    myRole,
    players: {
      [first]: serializePlayer(room, room.players[first]),
      [second]: serializePlayer(room, room.players[second]),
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

  if (room.gameType === 'xiangqi') {
    base.history = room.history.map((m) => ({
      from: m.from,
      to: m.to,
      piece: m.piece,
      captured: m.captured,
      color: m.color,
      notation: m.notation,
      inCheck: m.inCheck,
    }));
    base.inCheck = Boolean(room.inCheck);
    base.halfMoveClock = room.halfMoveClock || 0;
    base.winType = room.winType || '';
    base.drawPending = room.drawPending
      ? {
          requesterRole: room.drawPending.requesterRole,
          requesterName: room.drawPending.requesterName,
        }
      : null;
  } else {
    base.history = room.history;
    base.winningLine = room.winningLine;
  }

  return base;
}

function sendToAllInRoom(room, payloadBuilder) {
  const { first, second } = getGameMeta(room.gameType);
  const deliver = (participant) => {
    if (!participant?.ws) return;
    send(participant.ws, typeof payloadBuilder === 'function' ? payloadBuilder(participant) : payloadBuilder);
  };
  deliver(room.players[first]);
  deliver(room.players[second]);
  for (const spec of room.spectators) deliver(spec);
}

function broadcastRoomState(room, extraEvent = null) {
  sendToAllInRoom(room, (participant) => ({
    type: 'room_state',
    room: serializeRoomForClient(room, participant.playerId),
    event: extraEvent,
  }));
}

function broadcastRoomSystemMessage(room, text) {
  sendToAllInRoom(room, {
    type: 'chat_message',
    message: {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      system: true,
      text,
      time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    },
  });
}

function clearDisconnectTimer(player) {
  if (player && player.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }
}

function cleanupRoomIfEmpty(room) {
  const { first, second } = getGameMeta(room.gameType);
  if (!room.players[first] && !room.players[second] && room.spectators.length === 0) {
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
  const specIdx = room.spectators.findIndex((s) => s.playerId === playerId);
  if (specIdx !== -1) {
    room.spectators.splice(specIdx, 1);
    broadcastRoomState(room);
    cleanupRoomIfEmpty(room);
    broadcastLobby();
    return;
  }

  const { first, second } = getGameMeta(room.gameType);
  for (const role of [first, second]) {
    const player = room.players[role];
    if (player && player.playerId === playerId) {
      if (permanent) {
        clearDisconnectTimer(player);
        room.players[role] = null;
        room.undoPending = null;
        room.drawPending = null;
        room.rematchRequests.clear();

        if (room.status === 'playing') {
          const oppRole = role === first ? second : first;
          if (room.players[oppRole]) {
            room.status = 'finished';
            room.winner = oppRole === first ? 1 : 2;
            room.winType = 'leave';
            room.winReason = `${player.nickname} 离开了房间`;
            const oppId = room.players[oppRole].playerId;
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
          if (!player.connected && room.players[role]?.playerId === playerId) {
            room.players[role] = null;
            if (room.status === 'playing') {
              const oppRole = role === first ? second : first;
              if (room.players[oppRole]) {
                room.status = 'finished';
                room.winner = oppRole === first ? 1 : 2;
                room.winType = 'timeout';
                room.winReason = `${player.nickname} 断线超时`;
                const oppId = room.players[oppRole].playerId;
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
  const { first, second } = getGameMeta(room.gameType);
  if (swapColors) {
    const oldFirst = room.players[first];
    const oldSecond = room.players[second];
    room.players[first] = oldSecond;
    room.players[second] = oldFirst;
  }
  initRoundState(room);
  room.round += 1;
  room.status = room.players[first] && room.players[second] ? 'playing' : 'waiting';
}

wss.on('connection', (ws) => {
  clients.set(ws, { playerId: null, nickname: '棋友', roomCode: null });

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
        clientInfo.playerId =
          String(data.playerId || '').slice(0, 64) ||
          `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
            for (const role of getRoles(room)) {
              if (room.players[role]?.playerId === clientInfo.playerId) {
                room.players[role].nickname = nick;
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

      case 'lookup_room': {
        const code = String(data.roomCode || '').trim();
        const room = rooms.get(code);
        send(ws, {
          type: 'room_lookup',
          roomCode: code,
          found: Boolean(room),
          gameType: room ? room.gameType : null,
        });
        break;
      }

      case 'create_room': {
        if (!clientInfo.playerId) break;
        if (clientInfo.roomCode) removeClientFromRoom(ws, true);

        const gameType = data.gameType === 'xiangqi' ? 'xiangqi' : 'gomoku';
        const { first, second } = getGameMeta(gameType);
        const code = generateRoomCode();
        const preferred =
          data.preferredColor === second
            ? second
            : data.preferredColor === 'random'
            ? Math.random() < 0.5
              ? first
              : second
            : first;

        const room = {
          code,
          gameType,
          status: 'waiting',
          round: 1,
          scores: { [clientInfo.playerId]: 0 },
          players: { [first]: null, [second]: null },
          spectators: [],
          rematchRequests: new Set(),
        };
        initRoundState(room);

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
        broadcastRoomSystemMessage(room, `${clientInfo.nickname} 创建了房间 ${code}，等待棋友加入…`);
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

        if (data.gameType && data.gameType !== room.gameType) {
          send(ws, { type: 'room_redirect', gameType: room.gameType, roomCode: room.code });
          break;
        }

        if (clientInfo.roomCode && clientInfo.roomCode !== code) {
          removeClientFromRoom(ws, true);
        }

        clientInfo.roomCode = code;
        const { first, second, firstLabel } = getGameMeta(room.gameType);

        let reconnected = false;
        for (const role of [first, second]) {
          const p = room.players[role];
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
          if (!room.players[first]) {
            room.players[first] = {
              playerId: clientInfo.playerId,
              nickname: clientInfo.nickname,
              ws,
              connected: true,
              disconnectTimer: null,
            };
          } else if (!room.players[second]) {
            room.players[second] = {
              playerId: clientInfo.playerId,
              nickname: clientInfo.nickname,
              ws,
              connected: true,
              disconnectTimer: null,
            };
          } else {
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

          if (room.players[first] && room.players[second] && room.status === 'waiting') {
            initRoundState(room);
            room.status = 'playing';
            broadcastRoomSystemMessage(room, `${clientInfo.nickname} 加入对局！${firstLabel}先手，对局开始！`);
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
        const { first, second } = getGameMeta(room.gameType);
        const isFirst = room.players[first]?.playerId === clientInfo.playerId;
        const isSecond = room.players[second]?.playerId === clientInfo.playerId;
        if (isFirst && !room.players[second]) {
          room.players[second] = room.players[first];
          room.players[first] = null;
          broadcastRoomState(room);
        } else if (isSecond && !room.players[first]) {
          room.players[first] = room.players[second];
          room.players[second] = null;
          broadcastRoomState(room);
        }
        break;
      }

      case 'move': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'playing') break;

        const { first, second, firstLabel, secondLabel } = getGameMeta(room.gameType);
        let myColor = 0;
        if (room.players[first]?.playerId === clientInfo.playerId) myColor = 1;
        else if (room.players[second]?.playerId === clientInfo.playerId) myColor = 2;
        if (!myColor || room.turn !== myColor) break;

        if (room.gameType === 'xiangqi') {
          const move = xiangqi.playMove(room, data.from, data.to, myColor);
          if (!move) break;

          room.undoPending = null;
          room.drawPending = null;

          const outcome = xiangqi.evaluateOutcome(room, myColor);
          if (outcome) {
            room.status = 'finished';
            room.winner = outcome.winner;
            room.winType = outcome.winType;
            room.winReason = outcome.winReason;
            if (outcome.winner === 1 || outcome.winner === 2) {
              const winRole = outcome.winner === 1 ? first : second;
              const winnerPlayer = room.players[winRole];
              if (winnerPlayer) {
                room.scores[winnerPlayer.playerId] = (room.scores[winnerPlayer.playerId] || 0) + 1;
              }
              broadcastRoomSystemMessage(room, `🎉 ${outcome.winReason}`);
              broadcastRoomState(room, {
                kind: 'win',
                from: move.from,
                to: move.to,
                captured: Boolean(move.captured),
                inCheck: move.inCheck,
              });
            } else {
              broadcastRoomSystemMessage(room, `🤝 ${outcome.winReason}`);
              broadcastRoomState(room, {
                kind: 'draw',
                from: move.from,
                to: move.to,
                captured: Boolean(move.captured),
                inCheck: move.inCheck,
              });
            }
          } else {
            room.turn = myColor === 1 ? 2 : 1;
            if (move.inCheck) {
              broadcastRoomSystemMessage(room, `${xiangqi.sideName(myColor)}走出 ${move.notation}，将军！`);
            }
            broadcastRoomState(room, {
              kind: 'move',
              from: move.from,
              to: move.to,
              captured: Boolean(move.captured),
              inCheck: move.inCheck,
              piece: move.piece,
            });
          }
          broadcastLobby();
        } else {
          const boardSize = room.board.length;
          if (data.boardSize !== undefined && data.boardSize !== boardSize) break;
          const move = gomoku.playMove(room, data.row, data.col, myColor);
          if (!move) break;
          const { row, col } = move;

          room.undoPending = null;

          const winningLine = gomoku.checkWin(room.board, row, col, myColor);
          if (winningLine) {
            room.status = 'finished';
            room.winner = myColor;
            room.winningLine = winningLine;
            const winnerPlayer = myColor === 1 ? room.players[first] : room.players[second];
            room.winReason = `${winnerPlayer.nickname} 五连胜出！`;
            room.scores[winnerPlayer.playerId] = (room.scores[winnerPlayer.playerId] || 0) + 1;
            broadcastRoomSystemMessage(room, `🎉 ${myColor === 1 ? firstLabel : secondLabel} (${winnerPlayer.nickname}) 获胜！`);
            broadcastRoomState(room, { kind: 'win', row, col, color: myColor });
          } else if (gomoku.isDraw(room)) {
            room.status = 'finished';
            room.winner = 'draw';
            room.winReason = '棋盘已满，双方平局！';
            broadcastRoomSystemMessage(room, '🤝 棋盘已满，双方平局！');
            broadcastRoomState(room, { kind: 'draw', row, col, color: myColor });
          } else {
            room.turn = myColor === 1 ? 2 : 1;
            broadcastRoomState(room, { kind: 'move', row, col, color: myColor });
          }
          if (room.board.length !== boardSize) broadcastLobby();
        }
        break;
      }

      case 'request_undo': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'playing' || room.undoPending) break;

        const { first, second } = getGameMeta(room.gameType);
        let myRole = null;
        let myColor = 0;
        if (room.players[first]?.playerId === clientInfo.playerId) {
          myRole = first;
          myColor = 1;
        } else if (room.players[second]?.playerId === clientInfo.playerId) {
          myRole = second;
          myColor = 2;
        }
        if (!myRole || room.history.length === 0) break;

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

        const { first, second } = getGameMeta(room.gameType);
        const isFirst = room.players[first]?.playerId === clientInfo.playerId;
        const isSecond = room.players[second]?.playerId === clientInfo.playerId;
        if (!isFirst && !isSecond) break;

        const responderRole = isFirst ? first : second;
        if (responderRole === room.undoPending.requesterRole) break;

        const { steps, requesterName, requesterRole } = room.undoPending;
        room.undoPending = null;

        if (data.accept) {
          if (room.gameType === 'xiangqi') {
            xiangqi.undoMoves(room, steps);
          } else {
            for (let i = 0; i < steps && room.history.length > 0; i++) {
              const popped = room.history.pop();
              room.board[popped.row][popped.col] = 0;
            }
          }
          room.turn = requesterRole === first ? 1 : 2;
          broadcastRoomSystemMessage(room, `✅ 同意了 ${requesterName} 的悔棋请求`);
          broadcastRoomState(room, { kind: 'undo' });
          broadcastLobby();
        } else {
          broadcastRoomSystemMessage(room, `❌ 拒绝了 ${requesterName} 的悔棋请求`);
          broadcastRoomState(room);
        }
        break;
      }

      case 'request_draw': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.gameType !== 'xiangqi' || room.status !== 'playing' || room.drawPending) break;

        const { first, second } = getGameMeta(room.gameType);
        let myRole = null;
        if (room.players[first]?.playerId === clientInfo.playerId) myRole = first;
        else if (room.players[second]?.playerId === clientInfo.playerId) myRole = second;
        if (!myRole) break;

        room.drawPending = {
          requesterRole: myRole,
          requesterName: clientInfo.nickname,
        };
        broadcastRoomSystemMessage(room, `🤝 ${clientInfo.nickname} 提议和棋`);
        broadcastRoomState(room);
        break;
      }

      case 'respond_draw': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.gameType !== 'xiangqi' || room.status !== 'playing' || !room.drawPending) break;

        const { first, second } = getGameMeta(room.gameType);
        const isFirst = room.players[first]?.playerId === clientInfo.playerId;
        const isSecond = room.players[second]?.playerId === clientInfo.playerId;
        if (!isFirst && !isSecond) break;

        const responderRole = isFirst ? first : second;
        if (responderRole === room.drawPending.requesterRole) break;

        const { requesterName } = room.drawPending;
        room.drawPending = null;

        if (data.accept) {
          room.status = 'finished';
          room.winner = 'draw';
          room.winType = 'draw_agreed';
          room.winReason = '双方协议和棋';
          room.undoPending = null;
          broadcastRoomSystemMessage(room, '🤝 双方协议和棋！');
          broadcastRoomState(room, { kind: 'draw' });
          broadcastLobby();
        } else {
          broadcastRoomSystemMessage(room, `❌ 拒绝了 ${requesterName} 的和棋提议`);
          broadcastRoomState(room);
        }
        break;
      }

      case 'resign': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'playing') break;

        const { first, second } = getGameMeta(room.gameType);
        let loserRole = null;
        if (room.players[first]?.playerId === clientInfo.playerId) loserRole = first;
        else if (room.players[second]?.playerId === clientInfo.playerId) loserRole = second;
        if (!loserRole) break;

        const winnerRole = loserRole === first ? second : first;
        const winnerPlayer = room.players[winnerRole];
        const loserPlayer = room.players[loserRole];

        room.status = 'finished';
        room.winner = winnerRole === first ? 1 : 2;
        room.winType = 'resign';
        room.winReason = `${loserPlayer.nickname} 认输，${winnerPlayer.nickname} 获胜！`;
        room.undoPending = null;
        room.drawPending = null;
        if (winnerPlayer) {
          room.scores[winnerPlayer.playerId] = (room.scores[winnerPlayer.playerId] || 0) + 1;
        }

        broadcastRoomSystemMessage(room, `🏳️ ${loserPlayer.nickname} 认输！${winnerPlayer.nickname} 获胜！`);
        broadcastRoomState(room, { kind: 'resign' });
        broadcastLobby();
        break;
      }

      case 'request_rematch': {
        const room = rooms.get(clientInfo.roomCode);
        if (!room || room.status !== 'finished') break;

        const { first, second } = getGameMeta(room.gameType);
        let myRole = null;
        if (room.players[first]?.playerId === clientInfo.playerId) myRole = first;
        else if (room.players[second]?.playerId === clientInfo.playerId) myRole = second;
        if (!myRole) break;

        if (!room.players[first] || !room.players[second]) {
          send(ws, { type: 'error', message: '对方已离开，等待新棋友加入' });
          break;
        }

        room.rematchRequests.add(myRole);

        if (room.rematchRequests.has(first) && room.rematchRequests.has(second)) {
          resetGameForNewRound(room, true);
          broadcastRoomSystemMessage(room, `🔄 第 ${room.round} 局开始！双方互换先手`);
          broadcastRoomState(room, { kind: 'rematch_start' });
          broadcastLobby();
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

        const { first, second } = getGameMeta(room.gameType);
        let role = 'spectator';
        if (room.players[first]?.playerId === clientInfo.playerId) role = first;
        else if (room.players[second]?.playerId === clientInfo.playerId) role = second;

        sendToAllInRoom(room, {
          type: 'chat_message',
          message: {
            id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            system: false,
            sender: clientInfo.nickname,
            role,
            text,
            time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
          },
        });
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
    console.log(`在线棋室（五子棋 & 中国象棋）服务已启动: http://localhost:${PORT}`);
    getLanIps().forEach((ip) => {
      console.log(`好友联机 (同一Wi-Fi/局域网): http://${ip}:${PORT}`);
    });
  });
}
