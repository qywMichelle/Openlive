# OpenLive 当前状态

2026-12-25 · Studio v0.7.2 · 本地试播交接。最近的功能提交为 2499536，交接只更新文档和协作约定。

## M3 Pro 本机检查点

- GitHub main 已核对到 d578d5d，主检出干净。独立分支 feat/ops-05-mac-studio 在 .worktrees/ops-05，
  [OPS-05](docs/tasks/ops-05-mac-studio.md) 新增 benchmark_voice.py、两项测试和说明，均未提交。
- macOS 26.6.2，M3 Pro 11 核 CPU / 14 核 GPU，18 GB。Python 3.11.16、Node 26.7。
  主检出和任务工作区的 Studio 虚拟环境使用 sherpa-onnx 2.0.4 和缓存中的兼容依赖，未完整复现锁定环境。
  主检出用锁文件校验过的三个 npm 包构建。模型在主检出上级的 models/，不在默认缓存。
- 主检出上级的 启动OpenLive.command 仅本机使用，用主检出启动离线决策与 Kokoro。已由用户在本机启动，
  Chrome 在 <http://127.0.0.1:8113/> 验证了自定义预算弹幕、动态口播和完整回复。当前沙箱仍不能自行绑定端口。
  主检出的 dist/Studio3D.html 为独立的预合成预览。
  Chrome 已验证预合成语音播放、暂停续播、B/A 切换与自动弹幕。新台词转字幕。
  这些运行产物均未纳入 Git。缺少产物的新电脑仍按下方安装。
- 在任务工作区 Studio 运行 `.venv/bin/python benchmark_voice.py --models ../../../../../models`。
  单轮样本 9.11 秒，首次首段 1472 ms、RTF 0.509，第二次 952 ms、RTF 0.545。未计浏览器或扬声器延迟。
- 主检出 npm run build、135 项 Node 测试、36 项 Python 测试通过，任务工作区 135 + 38 项通过。
  本机 Ruff 0.12 检查与格式通过。make check 受网络限制，改用现有 pytest 实跑 11 项通过，
  另 7 项 WebIDE 测试的回环端口被沙箱拒绝。仍需在可监听端口的环境完成全量复验、实时音画及换模显存评估。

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
