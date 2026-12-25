# SIM-11 — Local voice and avatar

基线 SIM-09 208ce8163147ad8b062aa73c3d500ed5c20dbb66，分支 feat/sim-11-local-studio，
工作区 .worktrees/sim-11。对照主目录 AGENTS.md、STATUS.md 与 docs/v07-avatar-speech 分支的
ADR 0009 和 SIM-10。Owner 允许下载模型和本地开发。保留 v0.6 和 SIM-09，暂不改 WebIDE，不部署、不调用付费 API。

- Main 独占 prototypes/studio/ 下的 local.py、speech.py、模型下载脚本、Python 依赖与锁文件、
  simulation.js、agent.js、app.js、voice.mjs、index.html、room.svg、studio.css、README.md、新增语音测试和本单。Main 还负责根目录 .gitignore，排除前端依赖。
- 独立头像任务在 .worktrees/sim-11-avatar，feat/sim-11-avatar，同基线。独占 prototypes/studio/
  的 avatar.js、可选 avatar.test.js、package.json 和 package-lock.json。esbuild 本地构建 dist/avatar.js。
  浏览器调用 mountAvatar(canvas, url, getLevel)，音量取 0–1，返回释放函数。核实通用样例来源与条款。
- 外部资源放在 ~/.cache/openlive/models，仓库不含权重和角色资产。工具提议和模型请求字段不变。
  新版本地服务提供可选能力，已有字幕版与单页导出应能独立运行。语音只消费已获准的台词。
- 验收要覆盖本地开播、口型、暂停续播、撤销、人工接管、故障回退、旧回执隔离和完答统计。
  原型目录运行 node --test *.test.js、python3 -B -m unittest discover -q，根目录运行 make check。
  使用独立回环端口 8113 及浏览器验证，独立只读复核候选差异。

## 实现和接口

- local.py 在 --voice 模式下只监听 127.0.0.1:8113，默认关闭远程服务。沿用 Host、Origin 及 X-OpenLive 检查。
  GET /api/brain 可增加 voice（当前引擎或音色），构建了浏览器组件才有 avatar（是否有默认模型）。
  未提供 voice 时 app.js 不导入媒体组件，旧直连与离线单页继续按字幕计时，无历史数据迁移。
- 浏览器每段发言独立请求 POST /api/speech，JSON 只有 text，最长 180 字。逐句返回 NDJSON。
  例子为 {"start":0,"end":2,"rate":24000,"pcm":"AQACAA=="}。区间按 Unicode 码点左闭右开，
  pcm 为 Base64 单声道有符号小端 16 位采样。成功尾行为 {"done":true}，异常为 {"failed":true}
  或中断。首版是分句流式，句内需要整句合成。当前句可能在打断后继续计算，后台串行使用同一引擎。
- voice.mjs 校验连续区间并排程音频，AudioContext 暂停时冻结播放。最后一帧播放完成、成功尾行和有效发言
  三者齐备才允许 simulation.js 完成发言。停止或切换时撤销请求和排队音源，迟到事件局限在旧对象。
  agent.js 沿用按编号完答和待答规则。口播中断仅保留已经完整播放的分句，口型不做音素对齐。
  语音下原复盘的候播含合成等待，起播按模拟时钟首次采样到音频开始计，未测扬声器实际首声。
- 浏览器原型此前没有骨骼和表情渲染器。引入 three、@pixiv/three-vrm 以及打包用的 esbuild，
  版本见 package-lock.json。基础 Python 环境没有 TTS，另为本地服务锁定 sherpa-onnx、NumPy 等依赖，
  CUDA 选项再包含 qwen-tts 和 PyTorch。用 uv pip compile --python-version 3.11 --universal 分别把
  voice/local.in 和 voice/qwen.in 编译到同名 .txt。主工程和 relay 无新增依赖。

## 验证与交接（2026-12-25）

- 在原型目录执行 npm ci、npm run build、python3 -B download_models.py avatar kokoro qwen，
  核对三个资源的摘要。Node 22.16.0 运行 node --test *.test.js 131 项通过。Python 3.11.13
  运行 python3 -B -m unittest discover -q 33 项通过，隔离的 Kokoro 环境复跑通过。
  使用 httpx 的测试客户端有 Starlette 弃用提示。工作区根目录 UV_OFFLINE=1 make check 通过，
  Ruff、格式和 pytest 18 项。外部模型仅在本地手动验证，回归使用替身。
- Chromium 149 实际播放 Kokoro，覆盖 3D 开场、暂停恢复、接管、打断待答和再次完答，375 宽度未横溢。
  另用 Vivian 在开场合成期间接管，最终只播人工回复并计一次完答。重新导出字幕单页在 320–1366
  宽度验证合答、刷新复盘、下载和重开。渲染子任务验证换模、外链拒绝和释放上下文。
- 独立复核发现断流后进度仍增长、缺块可能误报完答、启动音频超时及旧帮助文案问题。
  已冻结停止时刻、增加分句起点校验、按当前播放检查音频上下文并更新帮助。断流和缺块回归先失败，修复后通过。
- 同文两句合成计时仅为单次试验，排除加载。Kokoro CPU 首句约 1.04 秒，全段约 2.14 秒，
  音频 5.02 秒。Qwen3-TTS Vivian 单卡 L20Y 首句约 4.36 秒，全段约 9.62 秒，音频 4.96 秒。
  建议先体验 Kokoro。Qwen 在已有 PyTorch 环境叠加适配器依赖验证，完整 CUDA 锁文件未在空环境重装。
  未测 macOS、Serena、连续长播、语音与真实 DeepSeek 联调。无外部发布、付费推理和推流。
- 人工验收与许可见 [运行指南](../../prototypes/studio/README.md)。重点检查口型、听感与接管时的停声。
  模型不纳入 Git。源码归档部署到另一台机器时需重新下载。WebIDE 和现有 8111、8112 入口仍保留旧版。
