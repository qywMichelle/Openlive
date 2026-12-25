# OpenLive 当前状态

2026-12-25 · Studio v0.7.2 · 本地试播交接。最近的功能提交为 2499536，交接只更新文档和协作约定。

## 从新电脑开始

1. 阅读 [协作约定](AGENTS.md)，运行 `git status -sb` 和 `git log -5 --oneline` 核实检出状态。
   本分支已包含 Studio 代码、锁文件、下载工具及 [架构决策](docs/decisions/)，无需旧工作区。
2. 按 [仓库首页](README.md) 或 [Studio 指南](prototypes/studio/README.md) 构建并下载模型。
   `avatar` 是默认小麦 B，`kokoro` 支持 CPU 中文口播，`cast` 选配 A、C 和 Twist。
   模型保存在用户目录的 `.cache/openlive/models`。权重、前端构建产物、虚拟环境和凭据均需在本机准备。
3. 首选离线决策与 Kokoro。在 prototypes/studio 运行 `.venv/bin/python local.py --voice kokoro`，
   打开 <http://127.0.0.1:8113/>。此路径无需密钥，不会推流。按 Ctrl+C 退出。

## 代码入口

- [SIM-13](docs/tasks/sim-13-avatar-audition.md) 记录形象试镜与许可。可先在小麦 B 与短发 A 之间切换。
  app.js 负责换模，avatar.js 负责 VRM 骨骼、光照与表情，framing.mjs 控制横竖屏机位。
- [SIM-12](docs/tasks/sim-12-studio-lighting.md) 记录暮色电台、经典星空和字幕布局。
- [SIM-11](docs/tasks/sim-11-local-studio.md) 记录本地媒体流程。speech.py 分句合成，voice.mjs 跟踪真实播放进度。
  [ADR 0009](docs/decisions/0009-avatar-speech.md) 和 [SIM-10](docs/tasks/sim-10-avatar-speech.md) 说明选型。
- [SIM-09](docs/tasks/sim-09-reply-timing.md) 区分首次可见与完整回复。agent.js 管理发言、接管、待答和复盘。

## 验证与待办

- 交接检查共 189 项。根目录 `make check` 包含 Ruff 与 18 项 pytest。另在 prototypes/studio
  执行 `npm run build`、`node --test *.test.js`（135 项）和 `.venv/bin/python -B -m unittest discover -q`（36 项）。
  运行原型单测还需要在其虚拟环境中安装 httpx。测试使用本地替身。
- SIM-13 在 Chromium 软件渲染环境验证了切换形象、暂停续播、打断重答及缺图回退。
  下一步在目标设备实测帧率、首声延迟、换模时显存和音画同步。手机尺寸模拟无法代表真机性能。
- 当前口型跟随音量，未实现音素级对齐。Qwen 参考路径需要 CUDA，上一轮实测慢于实时。
  Blender 定制、WebIDE 适配、真实平台推流继续暂缓。启用外部模型前需单独确认成本和权限。
