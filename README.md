# 在线棋室（五子棋 & 中国象棋）

统一集成 **五子棋** 与 **中国象棋** 两款棋类应用，支持实时双人联机、观战与本地人机对战，共享同一套 WebSocket 服务、主题、昵称与老板键体验。

- **首页大厅 (`/`)**：选择进入五子棋或中国象棋，或直接开一局人机对战；统一展示两款棋种的在线房间并支持粘贴任意房间号 / 邀请链接自动跳转。
- **五子棋 (`/gomoku/`)**：每局从 15 × 15 开始，在外围虚线点位落子时四边各扩一格，最大 25 × 25。支持本地人机对战、悔棋、认输、互换先手再战、聊天与完整键盘/触屏操作。
- **中国象棋 (`/xiangqi/`)**：完整象棋规则（帅将照面、蹩马腿、塞象眼、炮架、过河兵卒、绝杀/困毙、长将三次判负、三次重复/60回合无吃子/无进攻子力判和），中文纵线棋谱、吃子统计、翻转棋盘、滑动动画、木质音效、提和与三档难度人机对战（入门 / 进阶 / 大师）。
- **老板键与主题**：右上角「设置」支持浅色 / 深色 / 跟随系统；右上角「老板键」（`F8` 或双击鼠标右键）一键切换至「项目进度表」。

## 本地运行

```sh
npm ci
npm start
```

打开 `http://localhost:3000`。同一局域网的棋友可访问终端显示的局域网地址。Windows 公网联机脚本需要在 `bin/cloudflared.exe` 放置 [Cloudflare 官方 Windows 客户端](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/)。

运行单元测试（含五子棋规则/AI、象棋规则/AI 与统一 WebSocket 联机测试）：

```sh
npm test
```

## 部署到 Netlify

1. 在支持 Netlify Server Early Access 的团队中，从 GitHub 导入此仓库。[Netlify Server 文档](https://docs.netlify.com/build/server/)
2. 使用仓库内的 `netlify.toml` 部署。它指定了前端目录 `public`，并用 Node.js 24 提供同域 `/ws` WebSocket 和 `/api/info`。无需额外的构建命令。
3. 部署后，房间及对局保存在单个实例的内存中（配置已将实例上限设为 1）。实例重启或替换时，现有房间和棋局会清空。
