# 五子棋在线对弈

支持实时双人联机和本地人机对战。每局从 15 × 15 开始，在棋盘外围虚线点位落子时，四边各扩一格，最大为 25 × 25。联机双方实时同步棋盘。悔棋保留已扩张的范围，再战从 15 × 15 开始。

从大厅输入房间号或粘贴本站邀请链接即可加入。右上角的「设置」可切换主题和音效，设置默认执棋颜色，以及控制棋盘坐标、最新一手标记和触屏落子确认。偏好自动保存在当前浏览器。

选择执棋颜色后点击「人机对战」即可开始。页面加载完成后，人机对局无需连接联机服务器。悔棋会撤回到你上次落子前，再战保留所选颜色和本次对战的比分。

## 本地运行

```sh
npm ci
npm start
```

打开 `http://localhost:3000`。同一局域网的玩家可以访问终端显示的局域网地址。Windows 公网联机脚本需要在 `bin/cloudflared.exe` 放置 [Cloudflare 官方 Windows 客户端](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/)。

## 部署到 Netlify

1. 在支持 Netlify Server Early Access 的团队中，从 GitHub 导入此仓库。[Netlify Server 文档](https://docs.netlify.com/build/server/)
2. 使用仓库内的 `netlify.toml` 部署。它指定了前端目录 `public`，并用 Node.js 24 提供同域 `/ws` WebSocket 和 `/api/info`。无需额外的构建命令。
3. 部署后，用两个浏览器窗口打开站点。一个窗口创建房间，另一个通过邀请链接加入，双方各落一手确认联机。

房间及对局保存在单个实例的内存中。部署配置将实例上限设为 1。实例重启或替换时，现有房间和棋局会清空。
