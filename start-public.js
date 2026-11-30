const { spawn, execSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const CLOUDFLARED_PATH = path.join(__dirname, 'bin', 'cloudflared.exe');

function checkServerReady() {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${PORT}/api/info`, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

function postPublicUrl(publicUrl) {
  return new Promise((resolve) => {
    const data = JSON.stringify({ publicUrl });
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path: '/api/public-url',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.write(data);
    req.end();
  });
}

function copyToClipboard(text) {
  try {
    execSync(`powershell -NoProfile -Command "Set-Clipboard -Value '${text.replace(/'/g, "''")}'"`, {
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function openBrowser(url) {
  try {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

async function main() {
  if (!fs.existsSync(CLOUDFLARED_PATH)) {
    console.error('未找到 bin\\cloudflared.exe，请先检查文件是否存在。');
    process.exit(1);
  }

  console.log('====================================================');
  console.log('   正在启动 五子棋在线对战 + 公网穿透联机服务...');
  console.log('====================================================\n');

  let serverProc = null;
  const alreadyRunning = await checkServerReady();

  if (!alreadyRunning) {
    serverProc = spawn('node', ['server.js'], {
      cwd: __dirname,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    serverProc.stderr.on('data', (d) => process.stderr.write(d));
  } else {
    console.log(`检测到本地 ${PORT} 端口服务已在运行，直接为其开启公网穿透...\n`);
  }

  // Wait for server to be ready
  for (let i = 0; i < 30; i++) {
    if (await checkServerReady()) break;
    await new Promise((r) => setTimeout(r, 250));
  }

  console.log('正在连接 Cloudflare 免费公网隧道（通常需要 3~8 秒）...');

  const cfProc = spawn(
    CLOUDFLARED_PATH,
    ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate'],
    { cwd: __dirname, stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let publicUrlFound = false;

  const handleOutput = async (chunk) => {
    const text = chunk.toString();
    const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (match && !publicUrlFound) {
      publicUrlFound = true;
      const publicUrl = match[0];

      await postPublicUrl(publicUrl);
      const copied = copyToClipboard(publicUrl);

      console.log('\n====================================================');
      console.log('   🎉 公网联机已就绪！');
      console.log('====================================================');
      console.log(`🌐 公网联机地址: ${publicUrl}`);
      if (copied) {
        console.log('📋 已自动复制到剪贴板，直接粘贴发给室友即可！');
      }
      console.log(`💻 你本机可访问: http://localhost:${PORT}`);
      console.log('   （在网页中点击「复制邀请链接」也会自动使用公网地址）');
      console.log('----------------------------------------------------');
      console.log('⚠️  游戏期间请不要关闭本窗口；按 Ctrl+C 可停止服务。');
      console.log('====================================================\n');

      if (!process.env.NO_OPEN) openBrowser(`http://localhost:${PORT}`);
    }
  };

  cfProc.stdout.on('data', handleOutput);
  cfProc.stderr.on('data', handleOutput);

  cfProc.on('exit', (code) => {
    if (!publicUrlFound) {
      console.error(`\n公网隧道启动失败或提前退出 (code=${code})。请检查网络连接后重试。`);
    } else {
      console.log(`\n公网隧道已退出 (code=${code})。`);
    }
    if (serverProc) serverProc.kill();
    process.exit(code || 0);
  });

  const cleanup = () => {
    console.log('\n正在关闭五子棋公网服务...');
    try { cfProc.kill(); } catch {}
    if (serverProc) {
      try { serverProc.kill(); } catch {}
    }
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

main();
