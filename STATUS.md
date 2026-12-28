# OpenLive 当前状态

2026-12-27 · Studio v0.8 商品专场本地原型，基线 d578d5d。分支 feat/sim-15-product-stage，工作区 .worktrees/sim-15。
未提交，主检出、OPS-05 和 SIM-14 未合并此变更。未推送。

## 本机交接

- [SIM-15 任务与复现](docs/tasks/sim-15-product-stage.md) 记录商品导出、服务与验收。先看
  prototypes/studio/product-cues.mjs 的字幕取景规则，再看 product-stage.js 的渲染和局部动画。
- 虚构云雀 75 专场复用键盘商品库。三维模型的六个部件来自 scripts/build_keyboard.py 和
  scripts/keyboard_glb.py。Blender 4.5.18 LTS 已正常打开，桌面版导入 GLB 并保存了可编辑工程。
- 本机 Chrome 验证 OpenLive-3D.html 四段讲解、俯视、轴体、空格键、回到全景，手动切换和暂停恢复。
  实时语音版 启动OpenLive-商品.command 用 8115。受当前进程权限限制，无法绑定本机端口。
  TestClient 使用真实模型验证商品、形象、语音和前端资源。下一步在桌面验收实时弹幕语音。
- Studio 构建通过，Node 139 项、Python 37 项通过，Ruff 与 git diff --check 通过。
  make check 在下载 iniconfig 时 DNS 失败。已有 Python 环境运行根测试 11 通过，
  7 项 WebIDE 测试因创建本地监听器权限不足在准备阶段报错。未验证后台 Blender 渲染。
- 下面为原 v0.7.2 交接，本工作区带商品的用法以 SIM-15 为准。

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
