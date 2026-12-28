# OpenLive 当前状态

2026-12-28 · 窗口交接完成 · SIM-16 圣诞雪屋，分支 feat/sim-16-snow-cabin，工作区 .worktrees/sim-16。基线 d578d5d。
本次未提交或推送。主检出、OPS-05、SIM-14、SIM-15 未变动，分支间未合并。

本机外层 [HANDOFF.md](../../../HANDOFF.md) 汇总入口、工作区和验收步骤。按 Owner 意见暂缓新增人物驱动模型部署。

## 本地试播

- [SIM-16 复现与限制](docs/tasks/sim-16-snow-cabin.md)。现已在此任务的 Studio 接入圣诞雪屋，原独立演示保留。
  先读 show.json 和 display.js 核对脚本、画面与原图，再看 cabin.js 的时钟与录制逻辑。
- 本机仓库外层 OpenLive-SnowCabin.html 为离线演示，OpenLive-SnowCabin.mp4 为成片。
  OpenLive-Scarf.glb 由 scripts/cabin_scarf.py 生成，服饰围法为示意。试戴与手持为 AI 场景图，照片本身未做人物骨骼或实时口型。
- 外层 OpenLive-Studio.html 默认雪屋，预录常见问答，默认右侧 VRM 1 主播随声音张口与抬手，左侧照片保持静态。
  Chrome 已验证弹幕选镜与讲解恢复。启动OpenLive-雪屋.command 可单独启动 8116 实时语音版。
  本次启动受端口监听权限限制。通过 TestClient 核验首页、脚本和真实 Kokoro 音频响应。
- 新增雪屋分章本地口播视频，Chrome 用成片首段验证绑定、暂停、切镜、打断与清除。外层雪屋口播素材含五段 WAV 与拍摄单。已暂缓照片驱动模型部署，未提供真人视频。
- 雪屋 Node 13 项、Studio Node 137 项和 Python 37 项通过，Ruff 检查及格式、git diff --check 通过。Chrome 核验本地加载、录制、交互、暂停与恢复。
  已抽查成片画面和媒体轨。make check 下载 Ruff 时 DNS 受限；本机另跑根测试，11 通过，7 项 WebIDE 初始化监听器权限错误。
- 下一步若要实时照片主播，需另行确定表情与动作驱动方案。私有照片、成片、预览和权重保留在仓库外或忽略目录。

## 以下为主线基线说明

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
