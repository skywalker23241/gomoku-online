(() => {
  const {
    defaultBoardSize, canExpand, isOutside, isOpenCell, createEmptyBoard, playMove, isDraw, checkWin, chooseComputerMove,
  } = gomoku;

  // Persistent identity per tab (survives refresh, isolates different tabs)
  let playerId = sessionStorage.getItem('chess_player_id') || sessionStorage.getItem('gomoku_player_id');
  if (!playerId) {
    playerId = 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }
  sessionStorage.setItem('chess_player_id', playerId);
  sessionStorage.setItem('gomoku_player_id', playerId);

  let nickname = localStorage.getItem('chess_nickname') || localStorage.getItem('gomoku_nickname') || `棋友${Math.floor(100 + Math.random() * 900)}`;
  const defaultSettings = {
    theme: 'system',
    preferredColor: 'black',
    sound: true,
    coordinates: true,
    lastMove: true,
    confirmTouch: false,
  };
  const settings = { ...defaultSettings, sound: localStorage.getItem('gomoku_sound') !== 'off' };
  try {
    const saved = JSON.parse(localStorage.getItem('gomoku_settings')) || {};
    for (const [name, initial] of Object.entries(defaultSettings)) {
      if (typeof initial === 'boolean' && typeof saved[name] === 'boolean') settings[name] = saved[name];
    }
    if (['system', 'light', 'dark'].includes(saved.theme)) settings.theme = saved.theme;
    else if (['system', 'light', 'dark'].includes(localStorage.getItem('chess_theme'))) settings.theme = localStorage.getItem('chess_theme');
    if (['black', 'white', 'random'].includes(saved.preferredColor)) settings.preferredColor = saved.preferredColor;
  } catch {
    // Keep defaults if the stored preferences cannot be read.
  }
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');

  // App state
  let ws = null;
  let reconnectTimer = null;
  let currentRoom = null;
  let shownResult = null;
  let computerTimer;
  let hoverCell = null; // { row, col }
  let touchPreview = null;
  let boardPointerType = '';
  let keyboardCell;
  let showKeyboardCell = false;
  let lanIps = [];
  let publicUrl = '';
  let serverPort = location.port || (location.protocol === 'https:' ? 443 : 80);
  let pendingAutoJoinRoom = new URLSearchParams(location.search).get('room') || sessionStorage.getItem('gomoku_active_room');

  // DOM Elements
  const connBadge = document.getElementById('connBadge');
  const connText = document.getElementById('connText');
  const settingsDialog = document.getElementById('settingsDialog');
  const settingsForm = document.getElementById('settingsForm');
  const workView = document.getElementById('workView');
  const favicon = document.querySelector('link[rel="icon"]');
  const gameTitle = document.title;
  const gameIcon = favicon.href;

  const lobbyView = document.getElementById('lobbyView');
  const gameView = document.getElementById('gameView');

  const nicknameInput = document.getElementById('nicknameInput');
  const saveNicknameBtn = document.getElementById('saveNicknameBtn');
  const createRoomBtn = document.getElementById('createRoomBtn');
  const practiceBtn = document.getElementById('practiceBtn');
  const roomCodeInput = document.getElementById('roomCodeInput');
  const joinRoomBtn = document.getElementById('joinRoomBtn');
  const refreshRoomsBtn = document.getElementById('refreshRoomsBtn');
  const roomsList = document.getElementById('roomsList');
  const lanInfoBox = document.getElementById('lanInfoBox');
  const lanUrlText = document.getElementById('lanUrlText');
  const copyLanUrlBtn = document.getElementById('copyLanUrlBtn');

  const displayRoomCode = document.getElementById('displayRoomCode');
  const roomTitle = document.getElementById('roomTitle');
  const roomTitleLabel = document.getElementById('roomTitleLabel');
  const displayRound = document.getElementById('displayRound');
  const displayBoardSize = document.getElementById('displayBoardSize');
  const displaySpecs = document.getElementById('displaySpecs');
  const copyInviteBtn = document.getElementById('copyInviteBtn');
  const leaveRoomBtn = document.getElementById('leaveRoomBtn');

  const blackCard = document.getElementById('blackCard');
  const whiteCard = document.getElementById('whiteCard');
  const blackName = document.getElementById('blackName');
  const whiteName = document.getElementById('whiteName');
  const blackScore = document.getElementById('blackScore');
  const whiteScore = document.getElementById('whiteScore');
  const blackTurnTag = document.getElementById('blackTurnTag');
  const whiteTurnTag = document.getElementById('whiteTurnTag');

  const statusMainText = document.getElementById('statusMainText');
  const statusSubText = document.getElementById('statusSubText');
  const undoPromptBox = document.getElementById('undoPromptBox');
  const undoPromptText = document.getElementById('undoPromptText');
  const acceptUndoBtn = document.getElementById('acceptUndoBtn');
  const rejectUndoBtn = document.getElementById('rejectUndoBtn');

  const swapColorBtn = document.getElementById('swapColorBtn');
  const undoBtn = document.getElementById('undoBtn');
  const resignBtn = document.getElementById('resignBtn');
  const rematchBtn = document.getElementById('rematchBtn');
  const gameControls = rematchBtn.parentElement;

  const boardCanvas = document.getElementById('boardCanvas');
  const moveRipple = document.getElementById('moveRipple');
  const gameResult = document.getElementById('gameResult');
  const resultTitle = document.getElementById('resultTitle');
  const viewBoardBtn = document.getElementById('viewBoardBtn');
  const boardExpansionHint = document.getElementById('boardExpansionHint');
  const boardPosition = document.getElementById('boardPosition');
  const ctx = boardCanvas.getContext('2d');

  const chatMessages = document.getElementById('chatMessages');
  const chatForm = document.getElementById('chatForm');
  const chatInput = document.getElementById('chatInput');
  const toastContainer = document.getElementById('toastContainer');

  // Init UI
  nicknameInput.value = nickname;

  // Audio Synthesizer (Web Audio API)
  let audioCtx = null;
  let audioOutput = null;
  function getAudioCtx() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
      audioOutput = audioCtx.createGain();
      audioOutput.connect(audioCtx.destination);
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playStoneSound() {
    if (!settings.sound || workView.open) return;
    const ac = getAudioCtx();
    if (!ac) return;
    const now = ac.currentTime;

    // Crisp wooden tap
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.065);

    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

    osc.connect(gain);
    gain.connect(audioOutput);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  function playWinSound() {
    if (!settings.sound || workView.open) return;
    const ac = getAudioCtx();
    if (!ac) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const t = ac.currentTime + idx * 0.09;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(audioOutput);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  let lastRightPress = -Infinity;

  function toggleWorkView() {
    lastRightPress = -Infinity;
    if (workView.open) {
      workView.close();
      return;
    }
    workView.showModal();
    document.title = document.getElementById('workViewTitle').textContent;
    favicon.href = workView.dataset.icon;
    if (audioOutput) audioOutput.gain.value = 0;
  }

  document.getElementById('openWorkViewBtn').addEventListener('click', toggleWorkView);
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'F8' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (!event.repeat) toggleWorkView();
  });
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 2) return;
    if (event.timeStamp - lastRightPress <= 500) toggleWorkView();
    else lastRightPress = event.timeStamp;
  });
  document.addEventListener('contextmenu', (event) => {
    if (event.button === 2 && (!event.pointerType || event.pointerType === 'mouse')) event.preventDefault();
  });
  workView.addEventListener('close', () => {
    if (workView.open) return;
    lastRightPress = -Infinity;
    document.title = gameTitle;
    favicon.href = gameIcon;
    if (audioOutput) audioOutput.gain.value = 1;
  });

  function applyTheme() {
    const dark = settings.theme === 'dark' || (settings.theme === 'system' && systemTheme.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#171717' : '#ededed';
    drawBoard();
  }

  function selectDefaultColor() {
    const radios = document.querySelectorAll('input[name="prefColor"]');
    for (const radio of radios) radio.checked = radio.value === settings.preferredColor;
  }

  function syncSettingsForm() {
    for (const [name, value] of Object.entries(settings)) {
      const field = settingsForm.elements.namedItem(name);
      if (typeof value === 'boolean') field.checked = value;
      else field.value = value;
    }
  }

  function saveSettings() {
    localStorage.setItem('gomoku_settings', JSON.stringify(settings));
    localStorage.setItem('chess_theme', settings.theme);
    touchPreview = null;
    applyTheme();
    if (currentRoom) renderRoomState();
  }

  document.getElementById('openSettingsBtn').addEventListener('click', () => settingsDialog.showModal());
  settingsForm.addEventListener('submit', (event) => event.preventDefault());
  settingsForm.addEventListener('change', ({ target }) => {
    if (!Object.hasOwn(defaultSettings, target.name)) return;
    settings[target.name] = target.type === 'checkbox' ? target.checked : target.value;
    if (target.name === 'preferredColor') selectDefaultColor();
    if (target.name === 'sound' && settings.sound) playStoneSound();
    saveSettings();
  });
  document.getElementById('resetSettingsBtn').addEventListener('click', () => {
    Object.assign(settings, defaultSettings);
    syncSettingsForm();
    selectDefaultColor();
    saveSettings();
  });
  systemTheme.addEventListener('change', applyTheme);

  // Toast helper
  function showToast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 2600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {}
      ta.remove();
      return ok;
    }
  }

  // Fetch LAN / Public tunnel info for easy roommate pairing
  function refreshServerInfo(retryIfNoPublic = false) {
    fetch('/api/info')
      .then((r) => r.json())
      .then((info) => {
        lanIps = info.lanIps || [];
        serverPort = info.port || serverPort;
        publicUrl = info.publicUrl || '';

        const labelEl = lanInfoBox.querySelector('strong');
        if (publicUrl) {
          labelEl.textContent = '公网联机地址';
          lanUrlText.textContent = publicUrl;
          lanInfoBox.classList.remove('hidden');
        } else if (location.hostname !== 'localhost' && location.hostname !== '127.0.0.1' && location.protocol === 'https:') {
          labelEl.textContent = '公网联机地址';
          lanUrlText.textContent = location.origin;
          lanInfoBox.classList.remove('hidden');
        } else if (lanIps.length > 0) {
          labelEl.textContent = '局域网联机地址';
          lanUrlText.textContent = `http://${lanIps[0]}:${serverPort}`;
          lanInfoBox.classList.remove('hidden');
          if (retryIfNoPublic) {
            setTimeout(() => refreshServerInfo(false), 3500);
          }
        }
      })
      .catch(() => {});
  }

  refreshServerInfo(true);

  copyLanUrlBtn.addEventListener('click', async () => {
    const url = lanUrlText.textContent;
    if (!url) return;
    if (await copyText(url)) {
      showToast('已复制联机地址！快发给室友吧');
    }
  });

  function getInviteUrl(roomCode) {
    const isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isLocalhost) {
      return `${location.origin}/gomoku/?room=${roomCode}`;
    }
    if (publicUrl) {
      return `${publicUrl}/gomoku/?room=${roomCode}`;
    }
    if (lanIps.length > 0) {
      return `http://${lanIps[0]}:${serverPort}/gomoku/?room=${roomCode}`;
    }
    return `${location.origin}/gomoku/?room=${roomCode}`;
  }

  // WebSocket Connection
  function connectWS() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${location.host}/ws`);

    connBadge.className = 'conn-badge';
    connText.textContent = '连接中...';

    ws.addEventListener('open', () => {
      connBadge.className = 'conn-badge connected';
      connText.textContent = '已联机';
      sendWS({ type: 'auth', playerId, nickname });
    });

    ws.addEventListener('message', (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      handleServerMessage(data);
    });

    ws.addEventListener('close', () => {
      connBadge.className = 'conn-badge disconnected';
      connText.textContent = '重连中…';
      if (!currentRoom || currentRoom.practice) {
        roomsList.innerHTML = '<div class="empty-state">联机暂时不可用，可以先玩人机对战。</div>';
      }
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWS, 2000);
    });
  }

  function sendWS(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function handleServerMessage(data) {
    switch (data.type) {
      case 'auth_ok': {
        if (pendingAutoJoinRoom) {
          const code = pendingAutoJoinRoom;
          pendingAutoJoinRoom = null;
          sendWS({ type: 'join_room', roomCode: code, gameType: 'gomoku' });
        }
        break;
      }

      case 'room_redirect': {
        sessionStorage.removeItem('gomoku_active_room');
        location.href = `/${data.gameType}/?room=${encodeURIComponent(data.roomCode)}`;
        break;
      }

      case 'rooms_list': {
        renderRoomsList((data.rooms || []).filter((r) => !r.gameType || r.gameType === 'gomoku'));
        break;
      }

      case 'room_state': {
        if (currentRoom?.practice) {
          sendWS({ type: 'leave_room' });
          break;
        }
        const prevRoom = currentRoom;
        currentRoom = data.room;
        if (prevRoom?.code !== currentRoom.code || prevRoom?.round !== currentRoom.round ||
            prevRoom.board.length > currentRoom.board.length) {
          resetBoardCursor(currentRoom.board.length);
        } else if (prevRoom.board.length < currentRoom.board.length) {
          shiftBoardCursor((currentRoom.board.length - prevRoom.board.length) / 2);
        }
        if (!prevRoom || prevRoom.code !== currentRoom.code || prevRoom.round !== currentRoom.round ||
            prevRoom.turn !== currentRoom.turn || prevRoom.status !== currentRoom.status ||
            prevRoom.myRole !== currentRoom.myRole || prevRoom.history.length !== currentRoom.history.length) {
          touchPreview = null;
        }
        sessionStorage.setItem('gomoku_active_room', currentRoom.code);

        // Update URL quietly so refresh keeps room
        const url = new URL(location.href);
        if (url.searchParams.get('room') !== currentRoom.code) {
          url.searchParams.set('room', currentRoom.code);
          history.replaceState(null, '', url.toString());
        }

        if (!prevRoom) {
          chatMessages.innerHTML = '';
        }

        showGameView();
        renderRoomState();

        if (data.event) {
          if (data.event.kind === 'move') {
            playStoneSound();
            showLandingRipple(data.event.row, data.event.col);
          }
          if (data.event.kind === 'win') {
            playStoneSound();
            setTimeout(playWinSound, 120);
          }
        }
        break;
      }

      case 'left_room': {
        if (currentRoom?.practice) break;
        currentRoom = null;
        touchPreview = null;
        sessionStorage.removeItem('gomoku_active_room');
        const url = new URL(location.href);
        url.searchParams.delete('room');
        history.replaceState(null, '', url.toString());
        showLobbyView();
        break;
      }

      case 'chat_message': {
        if (!currentRoom?.practice) appendChatMessage(data.message);
        break;
      }

      case 'error': {
        if (!currentRoom?.practice) showToast(data.message || '操作失败');
        break;
      }
    }
  }

  function showLobbyView() {
    lobbyView.classList.remove('hidden');
    gameView.classList.add('hidden');
    connBadge.hidden = false;
    shownResult = null;
    hideResult();
  }

  function showGameView() {
    lobbyView.classList.add('hidden');
    gameView.classList.remove('hidden');
    gameView.classList.toggle('practice-mode', Boolean(currentRoom?.practice));
    connBadge.hidden = Boolean(currentRoom?.practice);
    resizeCanvas();
  }

  // Lobby rendering & events
  function renderRoomsList(rooms) {
    if (!rooms.length) {
      roomsList.innerHTML = '<div class="empty-state">暂无在线房间，创建房间即可邀请好友。</div>';
      return;
    }

    roomsList.innerHTML = '';
    rooms.forEach((r) => {
      const item = document.createElement('div');
      item.className = 'room-item';

      const statusText =
        r.status === 'waiting'
          ? '等待加入'
          : r.status === 'playing'
          ? `对局中 · 第 ${r.round} 局`
          : '已结束';
      const btnText = r.playerCount < 2 ? '加入对战' : '进入观战';

      item.innerHTML = `
        <div>
          <div class="room-item-code">房间 ${escapeHtml(r.code)}</div>
          <div class="room-item-meta">${escapeHtml(r.hostName)} · ${r.playerCount}/2 人 · ${statusText} · ${formatBoardSize(Number(r.boardSize) || defaultBoardSize)}</div>
        </div>
        <button class="btn ${r.playerCount < 2 ? 'btn-primary' : 'btn-secondary'}">${btnText}</button>
      `;

      item.querySelector('button').addEventListener('click', () => {
        syncNickname();
        sendWS({ type: 'join_room', roomCode: r.code, gameType: 'gomoku' });
      });

      roomsList.appendChild(item);
    });
  }

  function syncNickname() {
    const val = nicknameInput.value.trim().slice(0, 16);
    if (val && val !== nickname) {
      nickname = val;
      localStorage.setItem('chess_nickname', nickname);
      localStorage.setItem('gomoku_nickname', nickname);
      sendWS({ type: 'update_nickname', nickname });
    }
  }

  saveNicknameBtn.addEventListener('click', () => {
    const val = nicknameInput.value.trim().slice(0, 16);
    if (!val) {
      showToast('昵称不能为空');
      return;
    }
    nickname = val;
    localStorage.setItem('chess_nickname', nickname);
    localStorage.setItem('gomoku_nickname', nickname);
    sendWS({ type: 'update_nickname', nickname });
    showToast('昵称已更新');
  });

  function selectedColor() {
    return document.querySelector('input[name="prefColor"]:checked')?.value || 'black';
  }

  createRoomBtn.addEventListener('click', () => {
    syncNickname();
    sendWS({ type: 'create_room', gameType: 'gomoku', preferredColor: selectedColor() });
  });

  practiceBtn.addEventListener('click', () => {
    if (currentRoom) return;
    pendingAutoJoinRoom = null;
    getAudioCtx();
    const preference = selectedColor();
    const role = preference === 'random' ? (Math.random() < 0.5 ? 'black' : 'white') : preference;
    startPracticeRound(role);
    roomTitle.focus();
  });

  joinRoomBtn.addEventListener('click', () => {
    const input = roomCodeInput.value.trim();
    if (!input) {
      showToast('请输入房间号或粘贴邀请链接');
      return;
    }
    let code = input;
    if (/^https?:\/\//i.test(input)) {
      try {
        const invite = new URL(input);
        if (invite.origin !== location.origin && invite.searchParams.has('room')) {
          showToast('这是其他站点的邀请，请在浏览器中直接打开原链接');
          return;
        }
        code = invite.searchParams.get('room');
      } catch {
        code = null;
      }
    }
    if (!code || !/^\d{4,8}$/.test(code)) {
      showToast('请输入有效的房间号或邀请链接');
      return;
    }
    syncNickname();
    sendWS({ type: 'join_room', roomCode: code, gameType: 'gomoku' });
  });

  roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) joinRoomBtn.click();
  });

  refreshRoomsBtn.addEventListener('click', () => {
    sendWS({ type: 'get_rooms' });
  });

  // Room controls
  copyInviteBtn.addEventListener('click', async () => {
    if (!currentRoom) return;
    const link = getInviteUrl(currentRoom.code);
    if (await copyText(link)) {
      showToast(`已复制邀请链接（房间 ${currentRoom.code}）`);
    }
  });

  leaveRoomBtn.addEventListener('click', () => {
    if (currentRoom?.practice) {
      clearTimeout(computerTimer);
      currentRoom = null;
      touchPreview = null;
      hoverCell = null;
      showLobbyView();
      practiceBtn.focus();
      return;
    }
    if (currentRoom?.status === 'playing' && currentRoom.myRole !== 'spectator') {
      if (!confirm('对局正在进行中，离开房间将判负，确定离开吗？')) return;
    }
    sendWS({ type: 'leave_room' });
  });

  swapColorBtn.addEventListener('click', () => {
    sendWS({ type: 'swap_waiting_color' });
  });

  undoBtn.addEventListener('click', () => {
    if (currentRoom?.practice) undoPracticeMove();
    else sendWS({ type: 'request_undo' });
  });

  acceptUndoBtn.addEventListener('click', () => {
    sendWS({ type: 'respond_undo', accept: true });
  });

  rejectUndoBtn.addEventListener('click', () => {
    sendWS({ type: 'respond_undo', accept: false });
  });

  resignBtn.addEventListener('click', () => {
    if (confirm('确定要认输吗？')) {
      if (currentRoom?.practice && currentRoom.status === 'playing') {
        finishPractice(3 - playerColor(), '你已认输，电脑获胜');
        renderRoomState();
      } else if (!currentRoom?.practice) {
        sendWS({ type: 'resign' });
      }
    }
  });

  rematchBtn.addEventListener('click', () => {
    if (currentRoom?.practice) startPracticeRound(currentRoom.myRole, currentRoom);
    else sendWS({ type: 'request_rematch' });
  });

  function playerColor() {
    return currentRoom.myRole === 'black' ? 1 : currentRoom.myRole === 'white' ? 2 : 0;
  }

  function hideResult() {
    gameResult.classList.add('hidden');
    boardCanvas.inert = false;
    if (rematchBtn.parentElement !== gameControls) gameControls.append(rematchBtn);
  }

  viewBoardBtn.addEventListener('click', () => {
    hideResult();
    boardCanvas.focus({ preventScroll: true });
  });

  function renderResult() {
    const { status, winner, round, code } = currentRoom;
    if (status !== 'finished' || !winner) {
      shownResult = null;
      hideResult();
      return;
    }

    const key = `${code ?? 'practice'}:${round}`;
    if (key === shownResult) return;
    shownResult = key;

    const color = playerColor();
    const lost = color !== 0 && winner !== 'draw' && winner !== color;
    gameResult.dataset.outcome = winner === 'draw' ? 'draw' : lost ? 'loss' : 'win';
    resultTitle.textContent = winner === 'draw' ? '平局'
      : color === 0 ? (winner === 1 ? '黑棋获胜' : '白棋获胜')
        : lost ? '惜败' : '胜利';

    const boardHadFocus = document.activeElement === boardCanvas;
    viewBoardBtn.before(rematchBtn);
    gameResult.classList.remove('hidden');
    boardCanvas.inert = true;
    if (boardHadFocus) {
      const firstAction = rematchBtn.matches(':enabled:not(.hidden)') ? rematchBtn : viewBoardBtn;
      firstAction.focus({ preventScroll: true });
    }
  }

  function startPracticeRound(role, previousRound) {
    clearTimeout(computerTimer);
    const name = nicknameInput.value.trim() || nickname;
    const board = createEmptyBoard();
    resetBoardCursor(board.length);
    currentRoom = {
      practice: true,
      myRole: role,
      status: 'playing',
      board,
      history: [],
      turn: 1,
      round: (previousRound?.round || 0) + 1,
      players: previousRound?.players || {
        black: { nickname: role === 'black' ? name : '电脑', connected: true, score: 0 },
        white: { nickname: role === 'white' ? name : '电脑', connected: true, score: 0 },
      },
    };
    showGameView();
    renderRoomState();
    scheduleComputerMove();
  }

  function scheduleComputerMove() {
    const room = currentRoom;
    if (room.status !== 'playing' || room.turn === playerColor()) return;
    computerTimer = setTimeout(() => {
      if (currentRoom !== room || room.status !== 'playing' || room.turn === playerColor()) return;
      const move = chooseComputerMove(room.board, room.turn);
      if (move) playPracticeMove(move);
    }, 320);
  }

  function finishPractice(winner, reason) {
    clearTimeout(computerTimer);
    currentRoom.status = 'finished';
    currentRoom.winner = winner;
    currentRoom.winReason = reason;
    if (winner !== 'draw') currentRoom.players[winner === 1 ? 'black' : 'white'].score++;
  }

  function playPracticeMove(cell) {
    const room = currentRoom;
    const color = room.turn;
    const previousSize = room.board.length;
    const move = playMove(room, cell.row, cell.col, color);
    if (!move) return;
    const { row, col } = move;
    if (room.board.length !== previousSize) {
      shiftBoardCursor(1);
      resizeCanvas();
    }
    room.winningLine = checkWin(room.board, row, col, color);
    playStoneSound();
    if (room.winningLine) {
      finishPractice(color, color === playerColor() ? '你获胜了' : '电脑获胜');
      if (color === playerColor()) playWinSound();
    } else if (isDraw(room)) {
      finishPractice('draw', '双方平局');
    } else {
      room.turn = 3 - color;
    }
    renderRoomState();
    if (room.status === 'playing') showLandingRipple(row, col);
    scheduleComputerMove();
  }

  function undoPracticeMove() {
    const room = currentRoom;
    const color = playerColor();
    const lastPlayerMove = room.history.findLastIndex((move) => move.color === color);
    if (room.status !== 'playing' || lastPlayerMove === -1) return;
    clearTimeout(computerTimer);
    for (const { row, col } of room.history.splice(lastPlayerMove)) room.board[row][col] = 0;
    room.turn = color;
    touchPreview = null;
    renderRoomState();
  }

  // Chat
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    sendWS({ type: 'chat', text });
    chatInput.value = '';
  });

  document.querySelectorAll('.phrase-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendWS({ type: 'chat', text: btn.dataset.text });
    });
  });

  function appendChatMessage(msg) {
    const el = document.createElement('div');
    if (msg.system) {
      el.className = 'chat-msg system';
      el.textContent = msg.text;
    } else {
      el.className = 'chat-msg';
      const roleTag = msg.role === 'black' ? '⚫' : msg.role === 'white' ? '⚪' : '👁';
      el.innerHTML = `
        <div class="chat-msg-header">
          <span class="chat-sender">${roleTag} ${escapeHtml(msg.sender)}</span>
          <span class="chat-time">${escapeHtml(msg.time || '')}</span>
        </div>
        <div class="chat-bubble">${escapeHtml(msg.text)}</div>
      `;
    }
    chatMessages.appendChild(el);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  // Render Room State
  function renderRoomState() {
    if (!currentRoom) return;

    const practice = currentRoom.practice;
    roomTitleLabel.textContent = practice ? '人机对战' : '房间 ';
    displayRoomCode.textContent = practice ? '' : currentRoom.code;
    leaveRoomBtn.textContent = practice ? '返回大厅' : '离开';
    displayRound.textContent = `第 ${currentRoom.round} 局`;
    const sizeLabel = formatBoardSize(currentRoom.board.length);
    displayBoardSize.textContent = sizeLabel;
    boardCanvas.setAttribute('aria-label', `${sizeLabel} 五子棋棋盘，使用方向键选择位置，按回车或空格落子`);

    if (currentRoom.spectatorCount > 0) {
      displaySpecs.textContent = `${currentRoom.spectatorCount} 人观战`;
      displaySpecs.classList.remove('hidden');
    } else {
      displaySpecs.classList.add('hidden');
    }

    const { black, white } = currentRoom.players;

    // Black Card
    blackName.textContent = black
      ? `${black.nickname}${currentRoom.myRole === 'black' ? ' (我)' : ''}${!black.connected ? ' [掉线]' : ''}`
      : '等待加入';
    blackScore.textContent = black ? black.score : 0;

    // White Card
    whiteName.textContent = white
      ? `${white.nickname}${currentRoom.myRole === 'white' ? ' (我)' : ''}${!white.connected ? ' [掉线]' : ''}`
      : '等待加入';
    whiteScore.textContent = white ? white.score : 0;

    const isPlaying = currentRoom.status === 'playing';
    boardExpansionHint.classList.toggle('hidden', !isPlaying || !canExpand(currentRoom.board.length));
    blackCard.classList.toggle('active-turn', isPlaying && currentRoom.turn === 1);
    whiteCard.classList.toggle('active-turn', isPlaying && currentRoom.turn === 2);
    blackTurnTag.classList.toggle('hidden', !(isPlaying && currentRoom.turn === 1));
    whiteTurnTag.classList.toggle('hidden', !(isPlaying && currentRoom.turn === 2));

    // Status Banner
    if (currentRoom.status === 'waiting') {
      statusMainText.textContent = '等待对手加入';
      statusSubText.textContent = '分享房间号或邀请链接，邀请好友对弈';
    } else if (currentRoom.status === 'playing') {
      const turnColor = currentRoom.turn === 1 ? 'black' : 'white';
      const turnLabel = currentRoom.turn === 1 ? '黑棋' : '白棋';
      if (currentRoom.myRole === turnColor) {
        statusMainText.textContent = `轮到你落子（${turnLabel}）`;
        showTurnHint();
      } else if (currentRoom.myRole === 'spectator') {
        statusMainText.textContent = `观战中 · ${turnLabel}思考中`;
        statusSubText.textContent = `已落子 ${currentRoom.history.length} 手`;
      } else {
        statusMainText.textContent = practice ? '电脑思考中…' : `等待对方落子（${turnLabel}）`;
        statusSubText.textContent = `已落子 ${currentRoom.history.length} 手`;
      }
    } else if (currentRoom.status === 'finished') {
      statusMainText.textContent = currentRoom.winner === 'draw' ? '双方平局' : currentRoom.winReason;
      statusSubText.textContent = `本局共 ${currentRoom.history.length} 手`;
    }

    // Undo prompt
    const pending = currentRoom.undoPending;
    if (pending && currentRoom.myRole !== 'spectator' && pending.requesterRole !== currentRoom.myRole) {
      undoPromptBox.classList.remove('hidden');
      undoPromptText.textContent = `${pending.requesterName} 请求悔棋（撤回 ${pending.steps} 步），是否同意？`;
    } else {
      undoPromptBox.classList.add('hidden');
    }

    // Action Buttons
    const isPlayer = currentRoom.myRole === 'black' || currentRoom.myRole === 'white';
    const canSwap = currentRoom.status === 'waiting' && isPlayer && (!black || !white);
    swapColorBtn.classList.toggle('hidden', !canSwap);

    const hasMyMove = currentRoom.history.some((m) => m.color === playerColor());
    undoBtn.disabled = !(isPlaying && isPlayer && hasMyMove && !pending);
    resignBtn.disabled = !(isPlaying && isPlayer);

    if (currentRoom.status === 'finished' && isPlayer && black && white) {
      rematchBtn.classList.remove('hidden');
      const iRequested = currentRoom.rematchRequests?.includes(currentRoom.myRole);
      const oppRole = currentRoom.myRole === 'black' ? 'white' : 'black';
      const oppRequested = currentRoom.rematchRequests?.includes(oppRole);
      if (iRequested) {
        rematchBtn.disabled = true;
        rematchBtn.textContent = '等待对方确认';
      } else if (oppRequested) {
        rematchBtn.disabled = false;
        rematchBtn.textContent = '接受再战邀请';
      } else {
        rematchBtn.disabled = false;
        rematchBtn.textContent = practice ? '再来一局' : '再来一局（互换先手）';
      }
    } else {
      rematchBtn.classList.add('hidden');
    }

    drawBoard();
    renderResult();
  }

  // Board Geometry & Drawing
  let boardMetrics = { size: 600, pad: 34, cell: 38, boardSize: defaultBoardSize };
  const boardLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

  function formatBoardSize(size) {
    return `${size} × ${size}`;
  }

  function resetBoardCursor(boardSize) {
    const center = (boardSize - 1) / 2;
    keyboardCell = { row: center, col: center };
    showKeyboardCell = false;
    hoverCell = null;
    touchPreview = null;
  }

  function shiftBoardCursor(offset) {
    keyboardCell.row += offset;
    keyboardCell.col += offset;
    hoverCell = null;
    touchPreview = null;
  }

  function formatCell({ row, col }) {
    const { boardSize } = boardMetrics;
    if (isOutside(boardSize, row, col)) return `${boardLetters[col + 1]}${boardSize + 1 - row}（外围）`;
    return `${boardLetters[col]}${boardSize - row}`;
  }

  function showTurnHint() {
    const hint = touchPreview
      ? `已选 ${formatCell(touchPreview)}，再点一次确认`
      : settings.confirmTouch && matchMedia('(any-pointer: coarse)').matches
        ? '轻点选位，再点一次确认'
        : '点击棋盘交叉点落子';
    statusSubText.textContent = `第 ${currentRoom.history.length + 1} 手 · ${hint}`;
  }

  function resizeCanvas() {
    const wrapper = boardCanvas.parentElement;
    if (!wrapper) return;
    const cssSize = boardCanvas.clientWidth;
    if (cssSize <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    boardCanvas.width = Math.round(cssSize * dpr);
    boardCanvas.height = Math.round(cssSize * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const margin = Math.max(19, cssSize * 0.057);
    const boardSize = currentRoom?.board.length ?? defaultBoardSize;
    const border = Number(canExpand(boardSize));
    const cell = (cssSize - margin * 2) / (boardSize - 1 + border * 2);
    boardMetrics = { size: cssSize, pad: margin + border * cell, cell, boardSize, margin };

    drawBoard();
  }

  window.addEventListener('resize', resizeCanvas);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeCanvas).observe(boardCanvas);
  }

  function drawBoard() {
    const { size, pad, cell, boardSize, margin = pad } = boardMetrics;
    const gridSpan = (boardSize - 1) * cell;
    if (!size) return;

    const dark = document.documentElement.dataset.theme === 'dark';
    const bgGrad = ctx.createLinearGradient(0, 0, size, size);
    bgGrad.addColorStop(0, dark ? '#575757' : '#fafafa');
    bgGrad.addColorStop(0.55, dark ? '#454545' : '#e6e6e6');
    bgGrad.addColorStop(1, dark ? '#353535' : '#cbcbcb');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // Coordinates
    if (settings.coordinates) {
      ctx.fillStyle = dark ? '#eee' : '#505050';
      ctx.font = `${Math.max(9, Math.round(cell * 0.28))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < boardSize; i++) {
        const pos = pad + i * cell;
        ctx.fillText(boardLetters[i], pos, margin * 0.44);
        ctx.fillText(String(boardSize - i), margin * 0.44, pos);
      }
    }

    // Grid lines
    ctx.strokeStyle = dark ? '#a4a4a4' : '#747474';
    ctx.lineWidth = 0.85;
    for (let i = 0; i < boardSize; i++) {
      const p = pad + i * cell;

      ctx.beginPath();
      ctx.moveTo(pad, p);
      ctx.lineTo(pad + gridSpan, p);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(p, pad);
      ctx.lineTo(p, pad + gridSpan);
      ctx.stroke();
    }

    // Outer frame slightly thicker
    ctx.lineWidth = 1.25;
    ctx.strokeRect(pad, pad, gridSpan, gridSpan);

    if (isExpansionActive()) {
      const start = pad - cell;
      const span = gridSpan + 2 * cell;
      ctx.save();
      ctx.strokeStyle = dark ? '#c2c2c2' : '#767676';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.strokeRect(start, start, span, span);
      ctx.restore();
      ctx.fillStyle = dark ? '#eee' : '#525252';
      for (let i = 0; i < boardSize + 2; i++) {
        const point = start + i * cell;
        for (const edge of [start, start + span]) {
          ctx.fillRect(point - 1, edge - 1, 2, 2);
          ctx.fillRect(edge - 1, point - 1, 2, 2);
        }
      }
    }

    // Star points (天元 & 四星位)
    const center = (boardSize - 1) / 2;
    const far = boardSize - 4;
    const stars = [
      [3, 3],
      [3, far],
      [center, center],
      [far, 3],
      [far, far],
    ];
    ctx.fillStyle = dark ? '#eee' : '#333';
    for (const [r, c] of stars) {
      ctx.beginPath();
      ctx.arc(pad + c * cell, pad + r * cell, Math.max(2, cell * 0.085), 0, Math.PI * 2);
      ctx.fill();
    }

    if (!currentRoom) return;

    const board = currentRoom.board;
    const stoneRadius = cell * 0.43;

    // Draw stones
    for (let r = 0; r < boardSize; r++) {
      for (let c = 0; c < boardSize; c++) {
        const val = board[r][c];
        if (val === 1 || val === 2) {
          drawStone(pad + c * cell, pad + r * cell, stoneRadius, val, 1);
        }
      }
    }

    const preview = touchPreview || hoverCell;
    if (canPlaceStone(preview)) {
      const hx = pad + preview.col * cell;
      const hy = pad + preview.row * cell;
      drawStone(hx, hy, stoneRadius, currentRoom.turn, touchPreview ? 0.65 : 0.42);
    }

    // Last move marker
    if (settings.lastMove && currentRoom.history.length > 0) {
      const last = currentRoom.history[currentRoom.history.length - 1];
      const lx = pad + last.col * cell;
      const ly = pad + last.row * cell;
      ctx.strokeStyle = last.color === 1 ? '#fff' : '#222';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(lx, ly, Math.max(2.3, stoneRadius * 0.27), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Winning line highlight
    if (currentRoom.winningLine && currentRoom.winningLine.length >= 5) {
      const line = currentRoom.winningLine;
      const first = line[0];
      const last = line[line.length - 1];

      ctx.save();
      ctx.strokeStyle = currentRoom.winner === 1 ? '#fff' : '#171717';
      ctx.lineWidth = Math.max(4, cell * 0.14);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pad + first.col * cell, pad + first.row * cell);
      ctx.lineTo(pad + last.col * cell, pad + last.row * cell);
      ctx.stroke();

      ctx.strokeStyle = '#444';
      ctx.lineWidth = 1.5;
      for (const pt of line) {
        ctx.beginPath();
        ctx.arc(pad + pt.col * cell, pad + pt.row * cell, stoneRadius + 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (showKeyboardCell) {
      const x = pad + keyboardCell.col * cell;
      const y = pad + keyboardCell.row * cell;
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(x - stoneRadius, y - stoneRadius, stoneRadius * 2, stoneRadius * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#171717';
      ctx.strokeRect(x - stoneRadius, y - stoneRadius, stoneRadius * 2, stoneRadius * 2);
    }
  }

  function showLandingRipple(row, col) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { pad, cell } = boardMetrics;
    moveRipple.style.left = `${boardCanvas.offsetLeft + pad + col * cell}px`;
    moveRipple.style.top = `${boardCanvas.offsetTop + pad + row * cell}px`;
    moveRipple.style.width = moveRipple.style.height = `${cell}px`;
    for (const animation of moveRipple.getAnimations()) animation.cancel();
    moveRipple.animate([
      { opacity: .85, transform: 'translate(-50%, -50%) scale(.8)' },
      { opacity: 0, transform: 'translate(-50%, -50%) scale(1.38)' },
    ], { duration: 290, easing: 'ease-out' });
  }

  function drawStone(x, y, radius, color, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;

    if (alpha === 1) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
      ctx.shadowBlur = radius * 0.38;
      ctx.shadowOffsetX = radius * 0.12;
      ctx.shadowOffsetY = radius * 0.18;
    }

    const grad = ctx.createRadialGradient(
      x - radius * 0.32,
      y - radius * 0.32,
      radius * 0.08,
      x,
      y,
      radius
    );

    if (color === 1) {
      grad.addColorStop(0, '#646464');
      grad.addColorStop(0.32, '#393939');
      grad.addColorStop(0.84, '#101010');
      grad.addColorStop(1, '#363636');
    } else {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.45, '#f6f6f6');
      grad.addColorStop(0.89, '#c4c4c4');
      grad.addColorStop(1, '#ababab');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = color === 1 ? '#ffffff45' : '#ffffffe0';
    ctx.lineWidth = Math.max(.65, radius * .075);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, radius * .79, Math.PI * 1.17, Math.PI * 1.49);
    ctx.stroke();
    ctx.restore();
  }

  function getCellFromEvent(e) {
    const rect = boardCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { pad, cell, boardSize } = boardMetrics;

    const col = Math.round((x - pad) / cell);
    const row = Math.round((y - pad) / cell);

    const border = Number(isExpansionActive());
    if (row < -border || row >= boardSize + border || col < -border || col >= boardSize + border) {
      return null;
    }

    const dx = x - (pad + col * cell);
    const dy = y - (pad + row * cell);
    if (Math.hypot(dx, dy) > cell * 0.48) {
      return null;
    }

    return { row, col };
  }

  boardCanvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const cell = getCellFromEvent(e);
    const changed =
      cell?.row !== hoverCell?.row ||
      cell?.col !== hoverCell?.col;
    if (changed) {
      hoverCell = cell;
      drawBoard();
    }
  });

  boardCanvas.addEventListener('mouseleave', () => {
    if (hoverCell) {
      hoverCell = null;
      drawBoard();
    }
  });

  function isExpansionActive() {
    return currentRoom?.status === 'playing' && canExpand(currentRoom.board.length);
  }

  function canPlaceStone(cell) {
    if (!cell || currentRoom?.status !== 'playing') return false;
    return currentRoom.turn === playerColor() && isOpenCell(currentRoom.board, cell.row, cell.col);
  }

  function placeStone(cell) {
    if (!canPlaceStone(cell)) return;
    touchPreview = null;
    getAudioCtx(); // Unlock audio on user gesture
    if (currentRoom.practice) playPracticeMove(cell);
    else sendWS({ type: 'move', row: cell.row, col: cell.col, boardSize: currentRoom.board.length });
  }

  boardCanvas.addEventListener('pointerdown', (e) => {
    boardPointerType = e.pointerType;
  });
  boardCanvas.addEventListener('pointercancel', () => {
    boardPointerType = '';
  });
  boardCanvas.addEventListener('click', (e) => {
    const pointerType = e.pointerType || boardPointerType;
    boardPointerType = '';
    const cell = getCellFromEvent(e);
    if (pointerType !== 'touch' || !settings.confirmTouch) {
      placeStone(cell);
      return;
    }
    if (canPlaceStone(cell) && touchPreview?.row === cell.row && touchPreview.col === cell.col) {
      placeStone(cell);
      return;
    }
    const hadPreview = Boolean(touchPreview);
    touchPreview = canPlaceStone(cell) ? cell : null;
    hoverCell = null;
    if (hadPreview || touchPreview) showTurnHint();
    drawBoard();
  });
  boardCanvas.addEventListener('blur', () => {
    showKeyboardCell = false;
    drawBoard();
  });
  boardCanvas.addEventListener('keydown', (e) => {
    const directions = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const step = directions[e.key];
    if (!currentRoom || (!Array.isArray(step) && e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (Array.isArray(step)) {
      const border = Number(isExpansionActive());
      const last = boardMetrics.boardSize - 1 + border;
      keyboardCell.row = Math.max(-border, Math.min(last, keyboardCell.row + step[0]));
      keyboardCell.col = Math.max(-border, Math.min(last, keyboardCell.col + step[1]));
    } else if (showKeyboardCell) {
      placeStone(keyboardCell);
    }
    showKeyboardCell = true;
    hoverCell = null;
    const coordinate = formatCell(keyboardCell);
    const stone = currentRoom.board[keyboardCell.row]?.[keyboardCell.col];
    const occupancy = stone === 1 ? '黑棋' : stone === 2 ? '白棋' : '空位';
    boardPosition.textContent = `${coordinate}，${occupancy}`;
    drawBoard();
  });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  syncSettingsForm();
  selectDefaultColor();
  applyTheme();
  if (new URLSearchParams(location.search).get('mode') === 'practice') {
    const role = settings.preferredColor === 'random' ? (Math.random() < 0.5 ? 'black' : 'white') : settings.preferredColor;
    startPracticeRound(role);
  }
  connectWS();
})();
