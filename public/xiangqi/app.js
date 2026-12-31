(() => {
  const {
    ROWS,
    COLS,
    RED,
    BLACK,
    PIECE_LABELS,
    createInitialBoard,
    boardToKey,
    pieceSide,
    pieceType,
    opponent,
    findKing,
    isInCheck,
    getLegalMovesForPiece,
    getCapturedPieces,
    playMove,
    undoMoves,
    evaluateOutcome,
    chooseComputerMove,
  } = xiangqi;

  // Persistent identity per tab (survives refresh, isolates different tabs)
  let playerId = sessionStorage.getItem('chess_player_id') || sessionStorage.getItem('xiangqi_player_id');
  if (!playerId) {
    playerId = 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }
  sessionStorage.setItem('chess_player_id', playerId);
  sessionStorage.setItem('xiangqi_player_id', playerId);

  let nickname = localStorage.getItem('chess_nickname') || localStorage.getItem('xiangqi_nickname') || `棋友${Math.floor(100 + Math.random() * 900)}`;
  const defaultSettings = {
    theme: 'system',
    preferredColor: 'red',
    difficulty: 'normal',
    sound: true,
    coordinates: true,
    lastMove: true,
    legalMoves: true,
    confirmTouch: false,
  };
  const settings = { ...defaultSettings };
  try {
    const saved = JSON.parse(localStorage.getItem('xiangqi_settings')) || {};
    for (const [name, initial] of Object.entries(defaultSettings)) {
      if (typeof initial === 'boolean' && typeof saved[name] === 'boolean') settings[name] = saved[name];
    }
    if (['system', 'light', 'dark'].includes(saved.theme)) settings.theme = saved.theme;
    else if (['system', 'light', 'dark'].includes(localStorage.getItem('chess_theme'))) settings.theme = localStorage.getItem('chess_theme');
    if (['red', 'black', 'random'].includes(saved.preferredColor)) settings.preferredColor = saved.preferredColor;
    if (['easy', 'normal', 'hard'].includes(saved.difficulty)) settings.difficulty = saved.difficulty;
  } catch {
    // Keep defaults if preferences cannot be read.
  }
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');

  // App state
  let ws = null;
  let reconnectTimer = null;
  let currentRoom = null;
  let shownResult = null;
  let computerTimer = null;
  let selectedCell = null; // { row, col }
  let legalTargets = []; // [{ row, col }]
  let hoverCell = null;
  let touchPreview = null; // { row, col } target cell awaiting second tap
  let boardPointerType = '';
  let boardFlipped = false;
  let manualFlipKey = null;
  let keyboardCell = { row: 7, col: 4 };
  let showKeyboardCell = false;
  let activeMoveAnim = null; // { piece, from, to, startTime, duration }
  let animFrameId = null;
  let checkBadgeTimer = null;
  let lanIps = [];
  let publicUrl = '';
  let serverPort = location.port || (location.protocol === 'https:' ? 443 : 80);
  let pendingAutoJoinRoom = new URLSearchParams(location.search).get('room') || sessionStorage.getItem('xiangqi_active_room');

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

  const roomTitle = document.getElementById('roomTitle');
  const roomTitleLabel = document.getElementById('roomTitleLabel');
  const displayRoomCode = document.getElementById('displayRoomCode');
  const displayRound = document.getElementById('displayRound');
  const displayMoveCount = document.getElementById('displayMoveCount');
  const displaySpecs = document.getElementById('displaySpecs');
  const flipBoardBtn = document.getElementById('flipBoardBtn');
  const copyInviteBtn = document.getElementById('copyInviteBtn');
  const leaveRoomBtn = document.getElementById('leaveRoomBtn');

  const redCard = document.getElementById('redCard');
  const blackCard = document.getElementById('blackCard');
  const redName = document.getElementById('redName');
  const blackName = document.getElementById('blackName');
  const redScore = document.getElementById('redScore');
  const blackScore = document.getElementById('blackScore');
  const redTurnTag = document.getElementById('redTurnTag');
  const blackTurnTag = document.getElementById('blackTurnTag');
  const redCaptured = document.getElementById('redCaptured');
  const blackCaptured = document.getElementById('blackCaptured');

  const statusBox = document.getElementById('statusBox');
  const statusMainText = document.getElementById('statusMainText');
  const statusSubText = document.getElementById('statusSubText');

  const undoPromptBox = document.getElementById('undoPromptBox');
  const undoPromptText = document.getElementById('undoPromptText');
  const acceptUndoBtn = document.getElementById('acceptUndoBtn');
  const rejectUndoBtn = document.getElementById('rejectUndoBtn');

  const drawPromptBox = document.getElementById('drawPromptBox');
  const drawPromptText = document.getElementById('drawPromptText');
  const acceptDrawBtn = document.getElementById('acceptDrawBtn');
  const rejectDrawBtn = document.getElementById('rejectDrawBtn');

  const swapColorBtn = document.getElementById('swapColorBtn');
  const undoBtn = document.getElementById('undoBtn');
  const offerDrawBtn = document.getElementById('offerDrawBtn');
  const resignBtn = document.getElementById('resignBtn');
  const rematchBtn = document.getElementById('rematchBtn');
  const gameControls = rematchBtn.parentElement;

  const boardCanvas = document.getElementById('boardCanvas');
  const moveRipple = document.getElementById('moveRipple');
  const checkBadge = document.getElementById('checkBadge');
  const gameResult = document.getElementById('gameResult');
  const resultTitle = document.getElementById('resultTitle');
  const resultReason = document.getElementById('resultReason');
  const viewBoardBtn = document.getElementById('viewBoardBtn');
  const boardPosition = document.getElementById('boardPosition');
  const ctx = boardCanvas.getContext('2d');

  const practiceMoveList = document.getElementById('practiceMoveList');
  const onlineMoveList = document.getElementById('onlineMoveList');
  const tabChatBtn = document.getElementById('tabChatBtn');
  const tabMovesBtn = document.getElementById('tabMovesBtn');
  const chatTabContent = document.getElementById('chatTabContent');
  const movesTabContent = document.getElementById('movesTabContent');

  const chatMessages = document.getElementById('chatMessages');
  const chatForm = document.getElementById('chatForm');
  const chatInput = document.getElementById('chatInput');
  const toastContainer = document.getElementById('toastContainer');

  nicknameInput.value = nickname;

  // Web Audio API Synthesizer (crisp wooden chess acoustics)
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

  function playMoveSound(captured = false) {
    if (!settings.sound || workView.open) return;
    const ac = getAudioCtx();
    if (!ac) return;
    const now = ac.currentTime;

    // Resonant wood clack
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(captured ? 430 : 300, now);
    osc.frequency.exponentialRampToValueAtTime(captured ? 85 : 92, now + (captured ? 0.095 : 0.07));
    gain.gain.setValueAtTime(captured ? 0.42 : 0.30, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (captured ? 0.11 : 0.075));
    osc.connect(gain);
    gain.connect(audioOutput);
    osc.start(now);
    osc.stop(now + (captured ? 0.12 : 0.08));

    if (captured) {
      const osc2 = ac.createOscillator();
      const gain2 = ac.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(760, now + 0.012);
      osc2.frequency.exponentialRampToValueAtTime(240, now + 0.065);
      gain2.gain.setValueAtTime(0.18, now + 0.012);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc2.connect(gain2);
      gain2.connect(audioOutput);
      osc2.start(now + 0.012);
      osc2.stop(now + 0.075);
    }
  }

  function playCheckSound() {
    if (!settings.sound || workView.open) return;
    const ac = getAudioCtx();
    if (!ac) return;
    const now = ac.currentTime + 0.06;
    [660, 880].forEach((freq, idx) => {
      const t = now + idx * 0.07;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(audioOutput);
      osc.start(t);
      osc.stop(t + 0.23);
    });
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
      gain.gain.setValueAtTime(0.17, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain);
      gain.connect(audioOutput);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  // Boss key (F8 / double right-click)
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

  // Theme & Settings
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
      if (!field) continue;
      if (typeof value === 'boolean') field.checked = value;
      else field.value = value;
    }
  }

  function saveSettings() {
    localStorage.setItem('xiangqi_settings', JSON.stringify(settings));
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
    if (target.name === 'sound' && settings.sound) playMoveSound(false);
    saveSettings();
  });
  document.getElementById('resetSettingsBtn').addEventListener('click', () => {
    Object.assign(settings, defaultSettings);
    syncSettingsForm();
    selectDefaultColor();
    saveSettings();
  });
  systemTheme.addEventListener('change', applyTheme);

  // Side tabs (online mode)
  function switchSideTab(tab) {
    const isChat = tab === 'chat';
    tabChatBtn.classList.toggle('active', isChat);
    tabMovesBtn.classList.toggle('active', !isChat);
    tabChatBtn.setAttribute('aria-selected', String(isChat));
    tabMovesBtn.setAttribute('aria-selected', String(!isChat));
    chatTabContent.classList.toggle('hidden', !isChat);
    movesTabContent.classList.toggle('hidden', isChat);
  }
  tabChatBtn.addEventListener('click', () => switchSideTab('chat'));
  tabMovesBtn.addEventListener('click', () => switchSideTab('moves'));

  // Toast helper
  function showToast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => el.remove(), 2600);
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

  // LAN / Public URL discovery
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
    if (await copyText(url)) showToast('已复制联机地址！快发给好友吧');
  });

  function getInviteUrl(roomCode) {
    const isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isLocalhost) return `${location.origin}/xiangqi/?room=${roomCode}`;
    if (publicUrl) return `${publicUrl}/xiangqi/?room=${roomCode}`;
    if (lanIps.length > 0) return `http://${lanIps[0]}:${serverPort}/xiangqi/?room=${roomCode}`;
    return `${location.origin}/xiangqi/?room=${roomCode}`;
  }

  // WebSocket
  function connectWS() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${protocol}//${location.host}/ws`);

    connBadge.className = 'conn-badge';
    connText.textContent = '连接中…';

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
          sendWS({ type: 'join_room', roomCode: code, gameType: 'xiangqi' });
        }
        break;
      }

      case 'room_redirect': {
        sessionStorage.removeItem('xiangqi_active_room');
        location.href = `/${data.gameType}/?room=${encodeURIComponent(data.roomCode)}`;
        break;
      }

      case 'rooms_list': {
        renderRoomsList((data.rooms || []).filter((r) => r.gameType === 'xiangqi'));
        break;
      }

      case 'room_state': {
        if (currentRoom?.practice) {
          sendWS({ type: 'leave_room' });
          break;
        }
        const prevRoom = currentRoom;
        currentRoom = data.room;

        const roomKey = `${currentRoom.code}:${currentRoom.round}:${currentRoom.myRole}`;
        if (manualFlipKey !== roomKey) {
          boardFlipped = currentRoom.myRole === 'black';
          manualFlipKey = null;
        }

        if (
          !prevRoom ||
          prevRoom.code !== currentRoom.code ||
          prevRoom.round !== currentRoom.round ||
          prevRoom.turn !== currentRoom.turn ||
          prevRoom.status !== currentRoom.status ||
          prevRoom.myRole !== currentRoom.myRole ||
          prevRoom.history.length !== currentRoom.history.length
        ) {
          clearSelection();
        }
        if (!prevRoom || prevRoom.code !== currentRoom.code) {
          chatMessages.innerHTML = '';
          switchSideTab('chat');
        }

        sessionStorage.setItem('xiangqi_active_room', currentRoom.code);
        const url = new URL(location.href);
        if (url.searchParams.get('room') !== currentRoom.code) {
          url.searchParams.set('room', currentRoom.code);
          history.replaceState(null, '', url.toString());
        }

        showGameView();

        if (data.event && (data.event.kind === 'move' || data.event.kind === 'win' || data.event.kind === 'draw')) {
          startMoveAnimation(data.event.piece || currentRoom.board[data.event.to.row][data.event.to.col], data.event.from, data.event.to);
          playMoveSound(Boolean(data.event.captured));
          showLandingRipple(data.event.to.row, data.event.to.col);
          if (data.event.kind === 'move' && data.event.inCheck) {
            playCheckSound();
            flashCheckBadge();
          } else if (data.event.kind === 'win') {
            setTimeout(playWinSound, 130);
          }
        }

        renderRoomState();
        break;
      }

      case 'left_room': {
        if (currentRoom?.practice) break;
        currentRoom = null;
        clearSelection();
        manualFlipKey = null;
        sessionStorage.removeItem('xiangqi_active_room');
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
          <div class="room-item-meta">${escapeHtml(r.hostName)} · ${r.playerCount}/2 人 · ${statusText} · ${r.moveCount || 0} 手</div>
        </div>
        <button class="btn ${r.playerCount < 2 ? 'btn-primary' : 'btn-secondary'}">${btnText}</button>
      `;

      item.querySelector('button').addEventListener('click', () => {
        syncNickname();
        sendWS({ type: 'join_room', roomCode: r.code, gameType: 'xiangqi' });
      });

      roomsList.appendChild(item);
    });
  }

  function syncNickname() {
    const val = nicknameInput.value.trim().slice(0, 16);
    if (val && val !== nickname) {
      nickname = val;
      localStorage.setItem('chess_nickname', nickname);
      localStorage.setItem('xiangqi_nickname', nickname);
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
    localStorage.setItem('xiangqi_nickname', nickname);
    sendWS({ type: 'update_nickname', nickname });
    showToast('昵称已更新');
  });

  function selectedColor() {
    return document.querySelector('input[name="prefColor"]:checked')?.value || 'red';
  }

  createRoomBtn.addEventListener('click', () => {
    syncNickname();
    sendWS({ type: 'create_room', gameType: 'xiangqi', preferredColor: selectedColor() });
  });

  practiceBtn.addEventListener('click', () => {
    if (currentRoom) return;
    pendingAutoJoinRoom = null;
    getAudioCtx();
    const preference = selectedColor();
    const role = preference === 'random' ? (Math.random() < 0.5 ? 'red' : 'black') : preference;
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
    sendWS({ type: 'join_room', roomCode: code, gameType: 'xiangqi' });
  });

  roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) joinRoomBtn.click();
  });

  refreshRoomsBtn.addEventListener('click', () => sendWS({ type: 'get_rooms' }));

  // Room controls
  flipBoardBtn.addEventListener('click', () => {
    if (!currentRoom) return;
    boardFlipped = !boardFlipped;
    manualFlipKey = `${currentRoom.code ?? 'practice'}:${currentRoom.round}:${currentRoom.myRole}`;
    drawBoard();
  });

  copyInviteBtn.addEventListener('click', async () => {
    if (!currentRoom) return;
    const link = getInviteUrl(currentRoom.code);
    if (await copyText(link)) showToast(`已复制邀请链接（房间 ${currentRoom.code}）`);
  });

  leaveRoomBtn.addEventListener('click', () => {
    if (currentRoom?.practice) {
      clearTimeout(computerTimer);
      cancelMoveAnimation();
      currentRoom = null;
      clearSelection();
      manualFlipKey = null;
      showLobbyView();
      practiceBtn.focus();
      return;
    }
    if (currentRoom?.status === 'playing' && currentRoom.myRole !== 'spectator') {
      if (!confirm('对局正在进行中，离开房间将判负，确定离开吗？')) return;
    }
    sendWS({ type: 'leave_room' });
  });

  swapColorBtn.addEventListener('click', () => sendWS({ type: 'swap_waiting_color' }));

  undoBtn.addEventListener('click', () => {
    if (currentRoom?.practice) undoPracticeMove();
    else sendWS({ type: 'request_undo' });
  });

  acceptUndoBtn.addEventListener('click', () => sendWS({ type: 'respond_undo', accept: true }));
  rejectUndoBtn.addEventListener('click', () => sendWS({ type: 'respond_undo', accept: false }));

  offerDrawBtn.addEventListener('click', () => {
    if (!currentRoom || currentRoom.practice) return;
    sendWS({ type: 'request_draw' });
  });
  acceptDrawBtn.addEventListener('click', () => sendWS({ type: 'respond_draw', accept: true }));
  rejectDrawBtn.addEventListener('click', () => sendWS({ type: 'respond_draw', accept: false }));

  resignBtn.addEventListener('click', () => {
    if (!confirm('确定要认输吗？')) return;
    if (currentRoom?.practice && currentRoom.status === 'playing') {
      finishPractice(opponent(playerColor()), 'resign', '你已认输，电脑获胜');
      renderRoomState();
    } else if (!currentRoom?.practice) {
      sendWS({ type: 'resign' });
    }
  });

  rematchBtn.addEventListener('click', () => {
    if (currentRoom?.practice) startPracticeRound(currentRoom.myRole, currentRoom);
    else sendWS({ type: 'request_rematch' });
  });

  function playerColor() {
    if (!currentRoom) return 0;
    return currentRoom.myRole === 'red' ? RED : currentRoom.myRole === 'black' ? BLACK : 0;
  }

  function clearSelection() {
    selectedCell = null;
    legalTargets = [];
    touchPreview = null;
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
    const { status, winner, winReason, round, code } = currentRoom;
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
    resultTitle.textContent =
      winner === 'draw'
        ? '和棋'
        : color === 0
        ? winner === RED
          ? '红方获胜'
          : '黑方获胜'
        : lost
        ? '惜败'
        : '胜利';
    resultReason.textContent = winReason || '';

    const boardHadFocus = document.activeElement === boardCanvas;
    viewBoardBtn.before(rematchBtn);
    gameResult.classList.remove('hidden');
    boardCanvas.inert = true;
    if (boardHadFocus) {
      const firstAction = rematchBtn.matches(':enabled:not(.hidden)') ? rematchBtn : viewBoardBtn;
      firstAction.focus({ preventScroll: true });
    }
  }

  // Practice vs AI
  function startPracticeRound(role, previousRound) {
    clearTimeout(computerTimer);
    cancelMoveAnimation();
    clearSelection();
    const name = nicknameInput.value.trim() || nickname;
    const board = createInitialBoard();
    const diffName = settings.difficulty === 'easy' ? '入门' : settings.difficulty === 'hard' ? '大师' : '进阶';
    const players = previousRound?.players
      ? previousRound.players
      : {
          red: { nickname: role === 'red' ? name : `电脑 (${diffName})`, connected: true, score: 0 },
          black: { nickname: role === 'black' ? name : `电脑 (${diffName})`, connected: true, score: 0 },
        };
    if (role === 'red') players.black.nickname = `电脑 (${diffName})`;
    else players.red.nickname = `电脑 (${diffName})`;

    boardFlipped = role === 'black';
    manualFlipKey = null;
    keyboardCell = role === 'red' ? { row: 7, col: 4 } : { row: 2, col: 4 };
    showKeyboardCell = false;

    currentRoom = {
      practice: true,
      myRole: role,
      status: 'playing',
      board,
      initialPosKey: boardToKey(board, RED),
      history: [],
      turn: RED,
      inCheck: false,
      halfMoveClock: 0,
      round: (previousRound?.round || 0) + 1,
      winner: 0,
      winType: '',
      winReason: '',
      players,
    };
    showGameView();
    renderRoomState();
    scheduleComputerMove();
  }

  function scheduleComputerMove() {
    const room = currentRoom;
    if (!room?.practice || room.status !== 'playing' || room.turn === playerColor()) return;
    computerTimer = setTimeout(() => {
      if (currentRoom !== room || room.status !== 'playing' || room.turn === playerColor()) return;
      const historyKeys = [room.initialPosKey, ...room.history.map((m) => m.posKey)];
      const move = chooseComputerMove(room.board, room.turn, {
        difficulty: settings.difficulty,
        historyKeys,
      });
      if (move) executePracticeMove(move.from, move.to);
    }, 280);
  }

  function finishPractice(winner, winType, reason) {
    clearTimeout(computerTimer);
    currentRoom.status = 'finished';
    currentRoom.winner = winner;
    currentRoom.winType = winType;
    currentRoom.winReason = reason;
    if (winner === RED || winner === BLACK) {
      currentRoom.players[winner === RED ? 'red' : 'black'].score++;
    }
  }

  function executePracticeMove(from, to) {
    const room = currentRoom;
    const color = room.turn;
    const move = playMove(room, from, to, color);
    if (!move) return;

    clearSelection();
    startMoveAnimation(move.piece, move.from, move.to);
    playMoveSound(Boolean(move.captured));
    showLandingRipple(move.to.row, move.to.col);

    const outcome = evaluateOutcome(room, color);
    if (outcome) {
      finishPractice(outcome.winner, outcome.winType, outcome.winReason);
      if (outcome.winner === playerColor()) setTimeout(playWinSound, 130);
    } else {
      room.turn = opponent(color);
      if (move.inCheck) {
        playCheckSound();
        flashCheckBadge();
      }
    }

    renderRoomState();
    scheduleComputerMove();
  }

  function undoPracticeMove() {
    const room = currentRoom;
    const color = playerColor();
    const lastIdx = room.history.findLastIndex((m) => m.color === color);
    if (room.status !== 'playing' || lastIdx === -1) return;
    clearTimeout(computerTimer);
    cancelMoveAnimation();
    undoMoves(room, room.history.length - lastIdx);
    room.turn = color;
    clearSelection();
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
    btn.addEventListener('click', () => sendWS({ type: 'chat', text: btn.dataset.text }));
  });

  function appendChatMessage(msg) {
    const el = document.createElement('div');
    if (msg.system) {
      el.className = 'chat-msg system';
      el.textContent = msg.text;
    } else {
      el.className = 'chat-msg';
      const roleTag = msg.role === 'red' ? '红' : msg.role === 'black' ? '黑' : '观';
      el.innerHTML = `
        <div class="chat-msg-header">
          <span class="chat-sender">[${roleTag}] ${escapeHtml(msg.sender)}</span>
          <span class="chat-time">${escapeHtml(msg.time || '')}</span>
        </div>
        <div class="chat-bubble">${escapeHtml(msg.text)}</div>
      `;
    }
    chatMessages.appendChild(el);
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  // Render Move List
  function renderMoveList(container) {
    const history = currentRoom?.history || [];
    if (!history.length) {
      container.innerHTML = '<div class="empty-inline">尚无着法记录</div>';
      return;
    }
    container.innerHTML = '';
    for (let i = 0; i < history.length; i += 2) {
      const roundNum = Math.floor(i / 2) + 1;
      const redMove = history[i];
      const blackMove = history[i + 1];
      const row = document.createElement('div');
      row.className = 'move-row';

      const numSpan = document.createElement('span');
      numSpan.className = 'move-num';
      numSpan.textContent = `${roundNum}.`;
      row.appendChild(numSpan);

      const makeCell = (m, idx, sideClass) => {
        const cell = document.createElement('span');
        cell.className = `move-cell ${sideClass}`;
        if (m) {
          if (idx === history.length - 1) cell.classList.add('latest');
          const txt = document.createElement('span');
          txt.textContent = m.notation;
          cell.appendChild(txt);
          if (m.inCheck) {
            const tag = document.createElement('span');
            tag.className = 'move-check-dot';
            tag.textContent = '将';
            cell.appendChild(tag);
          }
        }
        return cell;
      };

      row.appendChild(makeCell(redMove, i, 'red'));
      row.appendChild(makeCell(blackMove, i + 1, 'black'));
      container.appendChild(row);
    }
    container.scrollTop = container.scrollHeight;
  }

  function renderCaptured(el, pieces, lead) {
    if (!pieces.length && lead <= 0) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    const text = pieces.map((p) => PIECE_LABELS[p]).join(' ');
    const leadHtml = lead > 0 ? `<span class="cap-lead">+${lead % 1 === 0 ? lead : lead.toFixed(1)}</span>` : '';
    el.innerHTML = `${pieces.length ? `吃: ${escapeHtml(text)}` : '子力领先'}${leadHtml}`;
    el.classList.remove('hidden');
  }

  // Render Room State
  function renderRoomState() {
    if (!currentRoom) return;

    const practice = Boolean(currentRoom.practice);
    roomTitleLabel.textContent = practice ? '人机对战' : '房间 ';
    displayRoomCode.textContent = practice ? '' : currentRoom.code;
    leaveRoomBtn.textContent = practice ? '返回大厅' : '离开';
    displayRound.textContent = `第 ${currentRoom.round} 局`;
    displayMoveCount.textContent = `${currentRoom.history.length} 手`;

    if (currentRoom.spectatorCount > 0) {
      displaySpecs.textContent = `${currentRoom.spectatorCount} 人观战`;
      displaySpecs.classList.remove('hidden');
    } else {
      displaySpecs.classList.add('hidden');
    }

    const { red, black } = currentRoom.players;

    redName.textContent = red
      ? `${red.nickname}${currentRoom.myRole === 'red' ? ' (我)' : ''}${!red.connected ? ' [掉线]' : ''}`
      : '等待加入';
    redScore.textContent = red ? red.score : 0;

    blackName.textContent = black
      ? `${black.nickname}${currentRoom.myRole === 'black' ? ' (我)' : ''}${!black.connected ? ' [掉线]' : ''}`
      : '等待加入';
    blackScore.textContent = black ? black.score : 0;

    const cap = getCapturedPieces(currentRoom.history);
    renderCaptured(redCaptured, cap.red, cap.redLead > 0 ? cap.redLead : 0);
    renderCaptured(blackCaptured, cap.black, cap.redLead < 0 ? -cap.redLead : 0);

    const isPlaying = currentRoom.status === 'playing';
    redCard.classList.toggle('active-turn', isPlaying && currentRoom.turn === RED);
    blackCard.classList.toggle('active-turn', isPlaying && currentRoom.turn === BLACK);
    redTurnTag.classList.toggle('hidden', !(isPlaying && currentRoom.turn === RED));
    blackTurnTag.classList.toggle('hidden', !(isPlaying && currentRoom.turn === BLACK));

    const lastMove = currentRoom.history[currentRoom.history.length - 1];
    const lastMoveText = lastMove ? `上一步：${lastMove.notation}` : '';
    const checkNow = isPlaying && Boolean(currentRoom.inCheck);
    statusBox.classList.toggle('in-check', checkNow);

    if (currentRoom.status === 'waiting') {
      statusMainText.textContent = '等待对手加入';
      statusSubText.textContent = '分享房间号或邀请链接，邀请好友对弈';
    } else if (isPlaying) {
      const turnRole = currentRoom.turn === RED ? 'red' : 'black';
      const turnLabel = currentRoom.turn === RED ? '红方' : '黑方';
      if (currentRoom.myRole === turnRole) {
        statusMainText.textContent = checkNow ? `将军！轮到你应将（${turnLabel}）` : `轮到你走棋（${turnLabel}）`;
        statusSubText.textContent = touchPreview
          ? '再轻点一次目标位置确认走棋'
          : lastMoveText || '点击己方棋子查看可走位置';
      } else if (currentRoom.myRole === 'spectator') {
        statusMainText.textContent = checkNow ? `观战中 · ${turnLabel}被将军` : `观战中 · ${turnLabel}思考中`;
        statusSubText.textContent = lastMoveText || `已走 ${currentRoom.history.length} 手`;
      } else {
        statusMainText.textContent = practice
          ? '电脑思考中…'
          : checkNow
          ? `将军！等待${turnLabel}应将`
          : `等待对方走棋（${turnLabel}）`;
        statusSubText.textContent = lastMoveText || `已走 ${currentRoom.history.length} 手`;
      }
    } else if (currentRoom.status === 'finished') {
      statusMainText.textContent = currentRoom.winner === 'draw' ? '双方和棋' : currentRoom.winReason;
      statusSubText.textContent = `本局共 ${currentRoom.history.length} 手${lastMoveText ? ` · ${lastMoveText}` : ''}`;
    }

    // Undo / Draw prompts
    const undoPending = currentRoom.undoPending;
    if (undoPending && currentRoom.myRole !== 'spectator' && undoPending.requesterRole !== currentRoom.myRole) {
      undoPromptBox.classList.remove('hidden');
      undoPromptText.textContent = `${undoPending.requesterName} 请求悔棋（撤回 ${undoPending.steps} 步），是否同意？`;
    } else {
      undoPromptBox.classList.add('hidden');
    }

    const drawPending = currentRoom.drawPending;
    if (drawPending && currentRoom.myRole !== 'spectator' && drawPending.requesterRole !== currentRoom.myRole) {
      drawPromptBox.classList.remove('hidden');
      drawPromptText.textContent = `${drawPending.requesterName} 提议和棋，是否同意？`;
    } else {
      drawPromptBox.classList.add('hidden');
    }

    // Action buttons
    const isPlayer = currentRoom.myRole === 'red' || currentRoom.myRole === 'black';
    const canSwap = currentRoom.status === 'waiting' && isPlayer && (!red || !black);
    swapColorBtn.classList.toggle('hidden', !canSwap);

    const hasMyMove = currentRoom.history.some((m) => m.color === playerColor());
    undoBtn.disabled = !(isPlaying && isPlayer && hasMyMove && !undoPending);
    offerDrawBtn.disabled = !(isPlaying && isPlayer && !practice && !drawPending);
    resignBtn.disabled = !(isPlaying && isPlayer);

    if (currentRoom.status === 'finished' && isPlayer && red && black) {
      rematchBtn.classList.remove('hidden');
      const iRequested = currentRoom.rematchRequests?.includes(currentRoom.myRole);
      const oppRole = currentRoom.myRole === 'red' ? 'black' : 'red';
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

    renderMoveList(practice ? practiceMoveList : onlineMoveList);
    drawBoard();
    renderResult();
  }

  // Board Geometry & Rendering
  let boardMetrics = { width: 540, height: 600, padX: 38, padY: 42, cell: 58 };
  const RED_FILES = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];

  function boardToDisplay(r, c) {
    return boardFlipped ? { dr: ROWS - 1 - r, dc: COLS - 1 - c } : { dr: r, dc: c };
  }

  function displayToBoard(dr, dc) {
    return boardFlipped ? { row: ROWS - 1 - dr, col: COLS - 1 - dc } : { row: dr, col: dc };
  }

  function boardToXY(r, c) {
    const { dr, dc } = boardToDisplay(r, c);
    return { x: boardMetrics.padX + dc * boardMetrics.cell, y: boardMetrics.padY + dr * boardMetrics.cell };
  }

  function resizeCanvas() {
    const cssW = boardCanvas.clientWidth;
    if (cssW <= 0) return;
    const cssH = cssW * (11 / 9);
    const dpr = window.devicePixelRatio || 1;
    boardCanvas.width = Math.round(cssW * dpr);
    boardCanvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sideMargin = Math.max(22, cssW * 0.072);
    const cellByW = (cssW - sideMargin * 2) / (COLS - 1);
    const vertReserve = Math.max(36, cellByW * 1.05);
    const cellByH = (cssH - vertReserve * 2) / (ROWS - 1);
    const cell = Math.min(cellByW, cellByH);
    const padX = (cssW - cell * (COLS - 1)) / 2;
    const padY = (cssH - cell * (ROWS - 1)) / 2;
    boardMetrics = { width: cssW, height: cssH, padX, padY, cell };

    drawBoard();
  }

  window.addEventListener('resize', resizeCanvas);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeCanvas).observe(boardCanvas);
  }

  function drawCornerMarks(x, y, cell, col, color) {
    const len = cell * 0.14;
    const gap = cell * 0.085;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, cell * 0.022);

    const drawSide = (sx) => {
      for (const sy of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x + sx * gap, y + sy * (gap + len));
        ctx.lineTo(x + sx * gap, y + sy * gap);
        ctx.lineTo(x + sx * (gap + len), y + sy * gap);
        ctx.stroke();
      }
    };

    if (col > 0) drawSide(-1);
    if (col < COLS - 1) drawSide(1);
  }

  function drawBoard() {
    const { width, height, padX, padY, cell } = boardMetrics;
    if (!width) return;

    const dark = document.documentElement.dataset.theme === 'dark';
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    if (dark) {
      bgGrad.addColorStop(0, '#4c4844');
      bgGrad.addColorStop(0.55, '#3b3834');
      bgGrad.addColorStop(1, '#2c2926');
    } else {
      bgGrad.addColorStop(0, '#fbf8f3');
      bgGrad.addColorStop(0.55, '#ede6db');
      bgGrad.addColorStop(1, '#d8cec0');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const gridColor = dark ? '#9a938a' : '#655b4f';
    const borderColor = dark ? '#c2bbb1' : '#40372e';
    const spanX = (COLS - 1) * cell;
    const spanY = (ROWS - 1) * cell;

    // Coordinates along top and bottom, centered in the clear band outside back-rank pieces
    const pieceR = cell * 0.435;
    if (settings.coordinates) {
      const coordFontSize = Math.max(10, Math.round(cell * 0.25));
      const clearBand = Math.max(12, padY - pieceR);
      const topY = clearBand * 0.48;
      const botY = height - clearBand * 0.48;
      ctx.fillStyle = dark ? '#cfc9c0' : '#584f44';
      ctx.font = `600 ${coordFontSize}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let dc = 0; dc < COLS; dc++) {
        const x = padX + dc * cell;
        const boardCol = boardFlipped ? COLS - 1 - dc : dc;
        if (!boardFlipped) {
          ctx.fillText(String(boardCol + 1), x, topY);
          ctx.fillText(RED_FILES[boardCol], x, botY);
        } else {
          ctx.fillText(RED_FILES[boardCol], x, topY);
          ctx.fillText(String(boardCol + 1), x, botY);
        }
      }
    }

    // Outer double border
    const outerPad = Math.max(4, cell * 0.11);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = Math.max(1.5, cell * 0.036);
    ctx.strokeRect(padX - outerPad, padY - outerPad, spanX + outerPad * 2, spanY + outerPad * 2);

    ctx.lineWidth = Math.max(0.9, cell * 0.018);
    ctx.strokeStyle = gridColor;

    // Horizontal lines
    for (let r = 0; r < ROWS; r++) {
      const y = padY + r * cell;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + spanX, y);
      ctx.stroke();
    }

    // Vertical lines (inner files break at river)
    for (let c = 0; c < COLS; c++) {
      const x = padX + c * cell;
      if (c === 0 || c === COLS - 1) {
        ctx.beginPath();
        ctx.moveTo(x, padY);
        ctx.lineTo(x, padY + spanY);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(x, padY);
        ctx.lineTo(x, padY + 4 * cell);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, padY + 5 * cell);
        ctx.lineTo(x, padY + spanY);
        ctx.stroke();
      }
    }

    // Palace diagonals
    for (const rTop of [0, 7]) {
      ctx.beginPath();
      ctx.moveTo(padX + 3 * cell, padY + rTop * cell);
      ctx.lineTo(padX + 5 * cell, padY + (rTop + 2) * cell);
      ctx.moveTo(padX + 5 * cell, padY + rTop * cell);
      ctx.lineTo(padX + 3 * cell, padY + (rTop + 2) * cell);
      ctx.stroke();
    }

    // Cannon & Soldier intersection markers
    const marks = [
      [2, 1], [2, 7], [7, 1], [7, 7],
      [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
      [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
    ];
    for (const [r, c] of marks) {
      const pt = boardToXY(r, c);
      const { dc } = boardToDisplay(r, c);
      drawCornerMarks(pt.x, pt.y, cell, dc, gridColor);
    }

    // River calligraphy
    const riverY = padY + 4.5 * cell;
    ctx.fillStyle = dark ? '#bcb3a7' : '#6c6052';
    ctx.font = `600 ${Math.round(cell * 0.44)}px "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "STSong", "SimSun", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(boardFlipped ? '汉 界' : '楚 河', padX + 2 * cell, riverY);
    ctx.fillText(boardFlipped ? '楚 河' : '汉 界', padX + 6 * cell, riverY);

    if (!currentRoom) return;

    const board = currentRoom.board;

    // Last move origin & destination highlights
    if (settings.lastMove && currentRoom.history.length > 0) {
      const last = currentRoom.history[currentRoom.history.length - 1];
      const fromPt = boardToXY(last.from.row, last.from.col);
      const toPt = boardToXY(last.to.row, last.to.col);

      ctx.save();
      ctx.strokeStyle = dark ? '#e5c17b' : '#b82924';
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = Math.max(1.8, cell * 0.036);
      ctx.beginPath();
      ctx.arc(fromPt.x, fromPt.y, cell * 0.14, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 0.85;
      drawTargetBrackets(toPt.x, toPt.y, pieceR + 2.5, dark ? '#e5c17b' : '#b82924', Math.max(2, cell * 0.04));
      ctx.restore();
    }

    // Check halo behind checked king
    if (currentRoom.status === 'playing' && currentRoom.inCheck) {
      const checkedKing = findKing(board, currentRoom.turn);
      if (checkedKing) {
        const kp = boardToXY(checkedKing.row, checkedKing.col);
        const halo = ctx.createRadialGradient(kp.x, kp.y, pieceR * 0.4, kp.x, kp.y, pieceR * 1.48);
        halo.addColorStop(0, 'rgba(205, 42, 34, 0.72)');
        halo.addColorStop(1, 'rgba(205, 42, 34, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(kp.x, kp.y, pieceR * 1.48, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Hover ring on movable piece
    if (hoverCell && canInteract() && !selectedCell) {
      const hp = board[hoverCell.row]?.[hoverCell.col];
      if (hp && pieceSide(hp) === playerColor()) {
        const pt = boardToXY(hoverCell.row, hoverCell.col);
        ctx.save();
        ctx.strokeStyle = dark ? '#ffffff66' : '#17171744';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pieceR + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Compute active animation progress
    let animPiecePos = null;
    if (activeMoveAnim) {
      const elapsed = performance.now() - activeMoveAnim.startTime;
      const t = Math.min(1, elapsed / activeMoveAnim.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const fp = boardToXY(activeMoveAnim.from.row, activeMoveAnim.from.col);
      const tp = boardToXY(activeMoveAnim.to.row, activeMoveAnim.to.col);
      animPiecePos = {
        row: activeMoveAnim.to.row,
        col: activeMoveAnim.to.col,
        piece: activeMoveAnim.piece,
        x: fp.x + (tp.x - fp.x) * eased,
        y: fp.y + (tp.y - fp.y) * eased,
        lifted: t < 1,
      };
    }

    // Draw stationary pieces
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const piece = board[r][c];
        if (!piece) continue;
        if (animPiecePos && r === animPiecePos.row && c === animPiecePos.col) continue;
        const pt = boardToXY(r, c);
        const isSelected = selectedCell && selectedCell.row === r && selectedCell.col === c;
        drawPiece(pt.x, pt.y - (isSelected ? cell * 0.05 : 0), pieceR, piece, dark, isSelected);
      }
    }

    // Legal move hints
    if (settings.legalMoves && selectedCell && legalTargets.length > 0) {
      for (const m of legalTargets) {
        const pt = boardToXY(m.row, m.col);
        const isCapture = Boolean(board[m.row][m.col]);
        const isPreview = touchPreview && touchPreview.row === m.row && touchPreview.col === m.col;
        ctx.save();
        if (isCapture) {
          ctx.strokeStyle = isPreview ? '#ff574d' : dark ? '#ff8b83' : '#b82924';
          ctx.lineWidth = isPreview ? 3.2 : 2.4;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pieceR + (isPreview ? 3.5 : 2), 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = isPreview
            ? '#b82924'
            : dark
            ? 'rgba(245, 240, 232, 0.78)'
            : 'rgba(23, 23, 23, 0.56)';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, cell * (isPreview ? 0.19 : 0.14), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Draw moving animated piece on top
    if (animPiecePos) {
      drawPiece(animPiecePos.x, animPiecePos.y - (animPiecePos.lifted ? cell * 0.06 : 0), pieceR * 1.03, animPiecePos.piece, dark, false);
    }

    // Keyboard cursor
    if (showKeyboardCell) {
      const pt = boardToXY(keyboardCell.row, keyboardCell.col);
      ctx.save();
      ctx.strokeStyle = dark ? '#111' : '#fff';
      ctx.lineWidth = 4;
      ctx.strokeRect(pt.x - pieceR - 1, pt.y - pieceR - 1, (pieceR + 1) * 2, (pieceR + 1) * 2);
      ctx.strokeStyle = dark ? '#f5f5f5' : '#171717';
      ctx.lineWidth = 2;
      ctx.strokeRect(pt.x - pieceR - 1, pt.y - pieceR - 1, (pieceR + 1) * 2, (pieceR + 1) * 2);
      ctx.restore();
    }
  }

  function drawTargetBrackets(x, y, r, color, lineWidth) {
    const corner = r * 0.42;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x + sx * r, y + sy * (r - corner));
        ctx.lineTo(x + sx * r, y + sy * r);
        ctx.lineTo(x + sx * (r - corner), y + sy * r);
        ctx.stroke();
      }
    }
  }

  function drawPiece(x, y, radius, piece, dark, selected) {
    const isRed = pieceSide(piece) === RED;
    const label = PIECE_LABELS[piece];

    ctx.save();
    // Contact / lifted shadow
    ctx.shadowColor = dark ? 'rgba(0, 0, 0, 0.56)' : 'rgba(0, 0, 0, 0.30)';
    ctx.shadowBlur = selected ? radius * 0.58 : radius * 0.30;
    ctx.shadowOffsetX = radius * 0.06;
    ctx.shadowOffsetY = selected ? radius * 0.28 : radius * 0.14;

    // 3D Disc body
    const grad = ctx.createRadialGradient(
      x - radius * 0.3,
      y - radius * 0.32,
      radius * 0.1,
      x,
      y,
      radius
    );

    if (isRed) {
      grad.addColorStop(0, '#fffdf9');
      grad.addColorStop(0.56, '#f4ebe2');
      grad.addColorStop(0.88, '#dacbbf');
      grad.addColorStop(1, '#c4b3a6');
    } else if (dark) {
      grad.addColorStop(0, '#5a5a5c');
      grad.addColorStop(0.45, '#343537');
      grad.addColorStop(0.86, '#1a1b1d');
      grad.addColorStop(1, '#444548');
    } else {
      grad.addColorStop(0, '#fbfbfc');
      grad.addColorStop(0.56, '#eaedf0');
      grad.addColorStop(0.88, '#cfd3d8');
      grad.addColorStop(1, '#b6bbc2');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();

    // Outer colored bevel rim
    ctx.shadowColor = 'transparent';
    const rimColor = isRed ? (dark ? '#b62d28' : '#b82924') : dark ? '#9a9a9e' : '#26282a';
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = Math.max(1.25, radius * 0.075);
    ctx.beginPath();
    ctx.arc(x, y, radius - ctx.lineWidth * 0.45, 0, Math.PI * 2);
    ctx.stroke();

    // Engraved inner circle groove
    ctx.strokeStyle = isRed
      ? 'rgba(184, 41, 36, 0.78)'
      : dark
      ? 'rgba(236, 234, 230, 0.65)'
      : 'rgba(34, 36, 38, 0.72)';
    ctx.lineWidth = Math.max(0.85, radius * 0.045);
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.80, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle top-left specular arc
    ctx.strokeStyle = isRed || !dark ? 'rgba(255,255,255,0.68)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = Math.max(0.7, radius * 0.045);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.89, Math.PI * 1.15, Math.PI * 1.52);
    ctx.stroke();

    // Selected focus ring
    if (selected) {
      ctx.strokeStyle = isRed ? '#d43a33' : dark ? '#f3f3f3' : '#171717';
      ctx.lineWidth = Math.max(2, radius * 0.09);
      ctx.beginPath();
      ctx.arc(x, y, radius + 3.2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Calligraphy character
    const textColor = isRed ? '#ad211c' : dark ? '#efede8' : '#191b1d';
    ctx.fillStyle = textColor;
    ctx.font = `700 ${Math.round(radius * 1.16)}px "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "STSong", "SimSun", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + radius * 0.04);

    ctx.restore();
  }

  function startMoveAnimation(piece, from, to) {
    if (!piece || !from || !to) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    cancelMoveAnimation();
    activeMoveAnim = {
      piece,
      from,
      to,
      startTime: performance.now(),
      duration: 185,
    };
    const tick = () => {
      if (!activeMoveAnim) return;
      const elapsed = performance.now() - activeMoveAnim.startTime;
      if (elapsed >= activeMoveAnim.duration) {
        activeMoveAnim = null;
        animFrameId = null;
        drawBoard();
        return;
      }
      drawBoard();
      animFrameId = requestAnimationFrame(tick);
    };
    animFrameId = requestAnimationFrame(tick);
  }

  function cancelMoveAnimation() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    activeMoveAnim = null;
  }

  function showLandingRipple(row, col) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const pt = boardToXY(row, col);
    moveRipple.style.left = `${boardCanvas.offsetLeft + pt.x}px`;
    moveRipple.style.top = `${boardCanvas.offsetTop + pt.y}px`;
    moveRipple.style.width = moveRipple.style.height = `${boardMetrics.cell}px`;
    for (const animation of moveRipple.getAnimations()) animation.cancel();
    moveRipple.animate(
      [
        { opacity: 0.8, transform: 'translate(-50%, -50%) scale(.78)' },
        { opacity: 0, transform: 'translate(-50%, -50%) scale(1.32)' },
      ],
      { duration: 300, easing: 'ease-out' }
    );
  }

  function flashCheckBadge() {
    clearTimeout(checkBadgeTimer);
    checkBadge.classList.add('hidden');
    // Force reflow so re-adding class restarts keyframe animation
    void checkBadge.offsetWidth;
    checkBadge.classList.remove('hidden');
    checkBadgeTimer = setTimeout(() => {
      checkBadge.classList.add('hidden');
    }, 960);
  }

  // Input Handling
  function canInteract() {
    return currentRoom?.status === 'playing' && currentRoom.turn === playerColor();
  }

  function getCellFromEvent(e) {
    const rect = boardCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { padX, padY, cell } = boardMetrics;

    const dc = Math.round((x - padX) / cell);
    const dr = Math.round((y - padY) / cell);
    if (dr < 0 || dr >= ROWS || dc < 0 || dc >= COLS) return null;

    const dx = x - (padX + dc * cell);
    const dy = y - (padY + dr * cell);
    if (Math.hypot(dx, dy) > cell * 0.49) return null;

    return displayToBoard(dr, dc);
  }

  function sendMove(from, to) {
    if (!canInteract()) return;
    getAudioCtx();
    clearSelection();
    if (currentRoom.practice) executePracticeMove(from, to);
    else sendWS({ type: 'move', from, to });
  }

  function handleCellInteraction(cell, isTouch) {
    if (!cell || !canInteract()) return;

    const piece = currentRoom.board[cell.row][cell.col];
    const myColor = playerColor();

    // Selecting or switching to another own piece
    if (piece && pieceSide(piece) === myColor) {
      if (selectedCell && selectedCell.row === cell.row && selectedCell.col === cell.col) {
        clearSelection();
      } else {
        selectedCell = cell;
        legalTargets = getLegalMovesForPiece(currentRoom.board, cell.row, cell.col);
        touchPreview = null;
      }
      drawBoard();
      renderRoomState();
      return;
    }

    // Attempting to move selected piece to target
    if (selectedCell && legalTargets.some((m) => m.row === cell.row && m.col === cell.col)) {
      if (isTouch && settings.confirmTouch) {
        if (touchPreview && touchPreview.row === cell.row && touchPreview.col === cell.col) {
          sendMove(selectedCell, cell);
        } else {
          touchPreview = cell;
          renderRoomState();
        }
      } else {
        sendMove(selectedCell, cell);
      }
      return;
    }

    // Otherwise clear selection
    if (selectedCell) {
      clearSelection();
      drawBoard();
      renderRoomState();
    }
  }

  boardCanvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const cell = getCellFromEvent(e);
    if (cell?.row !== hoverCell?.row || cell?.col !== hoverCell?.col) {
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
    handleCellInteraction(cell, pointerType === 'touch');
  });

  boardCanvas.addEventListener('blur', () => {
    showKeyboardCell = false;
    drawBoard();
  });

  function formatCellDesc(cell) {
    const piece = currentRoom.board[cell.row]?.[cell.col];
    const sideStr = piece ? (pieceSide(piece) === RED ? '红' : '黑') + PIECE_LABELS[piece] : '空位';
    return `第 ${cell.row + 1} 行第 ${cell.col + 1} 列，${sideStr}`;
  }

  boardCanvas.addEventListener('keydown', (e) => {
    const directions = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const step = directions[e.key];
    if (!currentRoom || (!Array.isArray(step) && e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (Array.isArray(step)) {
      const disp = boardToDisplay(keyboardCell.row, keyboardCell.col);
      const ndr = Math.max(0, Math.min(ROWS - 1, disp.dr + step[0]));
      const ndc = Math.max(0, Math.min(COLS - 1, disp.dc + step[1]));
      keyboardCell = displayToBoard(ndr, ndc);
    } else if (showKeyboardCell) {
      handleCellInteraction(keyboardCell, false);
    }
    showKeyboardCell = true;
    hoverCell = null;
    boardPosition.textContent = formatCellDesc(keyboardCell);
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
    const role = settings.preferredColor === 'random' ? (Math.random() < 0.5 ? 'red' : 'black') : settings.preferredColor;
    startPracticeRound(role);
  }
  connectWS();
})();
