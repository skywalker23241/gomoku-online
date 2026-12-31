(() => {
  let playerId = sessionStorage.getItem('chess_player_id');
  if (!playerId) {
    playerId = 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    sessionStorage.setItem('chess_player_id', playerId);
  }

  let nickname =
    localStorage.getItem('chess_nickname') ||
    localStorage.getItem('gomoku_nickname') ||
    localStorage.getItem('xiangqi_nickname') ||
    `棋友${Math.floor(100 + Math.random() * 900)}`;

  function syncNicknameStorage(name) {
    localStorage.setItem('chess_nickname', name);
    localStorage.setItem('gomoku_nickname', name);
    localStorage.setItem('xiangqi_nickname', name);
  }

  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  let theme = localStorage.getItem('chess_theme') || 'system';
  if (!['system', 'light', 'dark'].includes(theme)) theme = 'system';

  const connBadge = document.getElementById('connBadge');
  const connText = document.getElementById('connText');
  const roomCodeInput = document.getElementById('roomCodeInput');
  const joinRoomBtn = document.getElementById('joinRoomBtn');
  const nicknameInput = document.getElementById('nicknameInput');
  const saveNicknameBtn = document.getElementById('saveNicknameBtn');
  const refreshRoomsBtn = document.getElementById('refreshRoomsBtn');
  const roomsList = document.getElementById('roomsList');
  const lanInfoBox = document.getElementById('lanInfoBox');
  const lanUrlText = document.getElementById('lanUrlText');
  const copyLanUrlBtn = document.getElementById('copyLanUrlBtn');
  const settingsDialog = document.getElementById('settingsDialog');
  const settingsForm = document.getElementById('settingsForm');
  const workView = document.getElementById('workView');
  const favicon = document.querySelector('link[rel="icon"]');
  const toastContainer = document.getElementById('toastContainer');
  const pageTitle = document.title;
  const pageIcon = favicon.href;

  nicknameInput.value = nickname;
  settingsForm.elements.namedItem('theme').value = theme;

  let ws = null;
  let reconnectTimer = null;
  let pendingLookupRoom = new URLSearchParams(location.search).get('room');
  let manualJoinPending = false;

  function applyTheme() {
    const dark = theme === 'dark' || (theme === 'system' && systemTheme.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#171717' : '#ededed';
  }
  applyTheme();
  systemTheme.addEventListener('change', applyTheme);

  document.getElementById('openSettingsBtn').addEventListener('click', () => settingsDialog.showModal());
  settingsForm.addEventListener('submit', (e) => e.preventDefault());
  settingsForm.addEventListener('change', ({ target }) => {
    if (target.name !== 'theme') return;
    theme = target.value;
    localStorage.setItem('chess_theme', theme);
    for (const key of ['gomoku_settings', 'xiangqi_settings']) {
      try {
        const s = JSON.parse(localStorage.getItem(key)) || {};
        s.theme = theme;
        localStorage.setItem(key, JSON.stringify(s));
      } catch {}
    }
    applyTheme();
  });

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
  }
  document.getElementById('openWorkViewBtn').addEventListener('click', toggleWorkView);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'F8' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (!e.repeat) toggleWorkView();
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 2) return;
    if (e.timeStamp - lastRightPress <= 500) toggleWorkView();
    else lastRightPress = e.timeStamp;
  });
  document.addEventListener('contextmenu', (e) => {
    if (e.button === 2 && (!e.pointerType || e.pointerType === 'mouse')) e.preventDefault();
  });
  workView.addEventListener('close', () => {
    if (workView.open) return;
    lastRightPress = -Infinity;
    document.title = pageTitle;
    favicon.href = pageIcon;
  });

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
      try { ok = document.execCommand('copy'); } catch {}
      ta.remove();
      return ok;
    }
  }

  function refreshServerInfo(retryIfNoPublic = false) {
    fetch('/api/info')
      .then((r) => r.json())
      .then((info) => {
        const lanIps = info.lanIps || [];
        const port = info.port || location.port || (location.protocol === 'https:' ? 443 : 80);
        const publicUrl = info.publicUrl || '';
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
          lanUrlText.textContent = `http://${lanIps[0]}:${port}`;
          lanInfoBox.classList.remove('hidden');
          if (retryIfNoPublic) setTimeout(() => refreshServerInfo(false), 3500);
        }
      })
      .catch(() => {});
  }
  refreshServerInfo(true);

  copyLanUrlBtn.addEventListener('click', async () => {
    if (lanUrlText.textContent && (await copyText(lanUrlText.textContent))) {
      showToast('已复制联机地址！快发给好友吧');
    }
  });

  function sendWS(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
  }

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
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'auth_ok' && pendingLookupRoom) {
        const code = pendingLookupRoom;
        pendingLookupRoom = null;
        sendWS({ type: 'lookup_room', roomCode: code });
      } else if (data.type === 'rooms_list') {
        renderRoomsList(data.rooms || []);
      } else if (data.type === 'room_lookup') {
        if (data.found && data.gameType) {
          location.href = `/${data.gameType}/?room=${encodeURIComponent(data.roomCode)}`;
        } else if (manualJoinPending) {
          manualJoinPending = false;
          showToast(`房间 ${data.roomCode} 不存在或已关闭`);
        }
      }
    });

    ws.addEventListener('close', () => {
      connBadge.className = 'conn-badge disconnected';
      connText.textContent = '重连中…';
      roomsList.innerHTML = '<div class="empty-state">联机暂时不可用，仍可点击上方卡片直接玩人机对战。</div>';
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connectWS, 2000);
    });
  }

  function renderRoomsList(rooms) {
    if (!rooms.length) {
      roomsList.innerHTML = '<div class="empty-state">暂无在线房间，选择五子棋或中国象棋即可创建房间。</div>';
      return;
    }
    roomsList.innerHTML = '';
    for (const r of rooms) {
      const isXq = r.gameType === 'xiangqi';
      const statusText =
        r.status === 'waiting'
          ? '等待加入'
          : r.status === 'playing'
          ? `对局中 · 第 ${r.round} 局`
          : '已结束';
      const extra = isXq ? `${r.moveCount || 0} 手` : `${r.boardSize || 15} × ${r.boardSize || 15}`;
      const btnText = r.playerCount < 2 ? '加入对战' : '进入观战';

      const item = document.createElement('div');
      item.className = 'room-item';
      item.innerHTML = `
        <div>
          <div class="room-item-title">
            <span class="room-game-pill ${isXq ? 'xiangqi' : 'gomoku'}">${isXq ? '象棋' : '五子棋'}</span>
            <span>房间 ${escapeHtml(r.code)}</span>
          </div>
          <div class="room-item-meta">${escapeHtml(r.hostName)} · ${r.playerCount}/2 人 · ${statusText} · ${extra}</div>
        </div>
        <a class="btn ${r.playerCount < 2 ? 'btn-primary' : 'btn-secondary'}" href="/${isXq ? 'xiangqi' : 'gomoku'}/?room=${encodeURIComponent(r.code)}">${btnText}</a>
      `;
      roomsList.appendChild(item);
    }
  }

  saveNicknameBtn.addEventListener('click', () => {
    const val = nicknameInput.value.trim().slice(0, 16);
    if (!val) {
      showToast('昵称不能为空');
      return;
    }
    nickname = val;
    syncNicknameStorage(nickname);
    sendWS({ type: 'update_nickname', nickname });
    showToast('昵称已更新，五子棋与象棋已同步');
  });

  joinRoomBtn.addEventListener('click', () => {
    const input = roomCodeInput.value.trim();
    if (!input) {
      showToast('请输入房间号或粘贴邀请链接');
      return;
    }
    if (/^https?:\/\//i.test(input)) {
      try {
        const invite = new URL(input);
        if (invite.origin !== location.origin) {
          showToast('这是其他站点的邀请，请在浏览器中直接打开原链接');
          return;
        }
        const code = invite.searchParams.get('room');
        if (!code || !/^\d{4,8}$/.test(code)) {
          showToast('邀请链接中缺少有效的房间号');
          return;
        }
        if (invite.pathname.startsWith('/xiangqi')) {
          location.href = `/xiangqi/?room=${encodeURIComponent(code)}`;
          return;
        }
        if (invite.pathname.startsWith('/gomoku')) {
          location.href = `/gomoku/?room=${encodeURIComponent(code)}`;
          return;
        }
        manualJoinPending = true;
        sendWS({ type: 'lookup_room', roomCode: code });
        return;
      } catch {
        showToast('请输入有效的房间号或邀请链接');
        return;
      }
    }
    if (!/^\d{4,8}$/.test(input)) {
      showToast('请输入有效的房间号或邀请链接');
      return;
    }
    manualJoinPending = true;
    sendWS({ type: 'lookup_room', roomCode: input });
  });

  roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) joinRoomBtn.click();
  });

  refreshRoomsBtn.addEventListener('click', () => sendWS({ type: 'get_rooms' }));

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  connectWS();
})();
