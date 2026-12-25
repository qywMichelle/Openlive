# SIM-13 · 成品主播试镜

基线 62472be18c807d054e9b21da467d5869af3b3caa，工作区 .worktrees/sim-13，分支 feat/sim-13-avatar-audition。
Main Agent 核对可直接导入的成品 VRM 的来源、许可、骨骼与表情，在暮色电台用同机位试拍。
可写范围为本任务单及 prototypes/studio 下的本地模型下载、角色驱动、测试和说明。
依赖 SIM-12，复用 three-vrm、现有导入入口与本地语音，不引入 Blender，不覆盖当前默认形象，不分发模型原件。

本地接口影响仅限 local.py 生产和 app.js 消费。保留 /avatar.vrm 和 /api/brain 原有 avatar 布尔值，
安装选配包时增加可选 cast 字段，键为本机白名单标识，值为显示名。/cast/{key}.vrm 仅服务明确列出的文件。
旧客户端忽略新字段，旧服务、语音关闭及离线单页沿用原流程。无共享协议、音频或模型缓存迁移。

## 交接

选配包新增 A、C、Twist，约 55 MiB。B 保留默认。模型在本机缓存中，源码包只含清单、下载工具及说明。
[启动与许可](../../prototypes/studio/README.md) 和 [固定版本与文件哈希](../../prototypes/studio/cast.py) 最值得先看。
所有候选都是可以直接导入的单文件 VRM。以下为本次读取的样例元数据与实际取景，不能代表任意同名模型。

| 形象 | VRM | 文件大小 | 三角面 | 建议 |
| --- | --- | --- | --- | --- |
| VRoid A | 0.x | 25.5 MiB | 29,221 | 短发，面部清晰，优先体验讲解和聊天 |
| VRoid B | 1.0 | 20.1 MiB | 35,696 | 现有小麦，保留形象辨识度 |
| VRoid C | 0.x | 19.1 MiB | 30,393 | 运动外套，适合数码内容 |
| Twist | 1.0 | 10.3 MiB | 36,470 | 文件较小，白衣高光细节偏少 |
| Seed-san | 1.0 | 10.4 MiB | 45,058 | 机械臂重叠麦克风，仅试拍，不进选配包 |

- A、B、C 由 VRoid Project 制作，© pixiv Inc.，遵守 [样例许可](https://vroid.pixiv.help/hc/en-us/articles/4402394424089-VRoidPreset-A-Z) 及文件内设置。
  [Twist](https://github.com/vrm-c/vrm-specification/tree/94e82dd346fa6cf0337c4421728640e5252dd38e/samples/VRM1_Constraint_Twist_Sample)
  © 2022 pixiv Inc.，[Seed-san](https://github.com/vrm-c/vrm-specification/tree/94e82dd346fa6cf0337c4421728640e5252dd38e/samples/Seed-san)
  © VirtualCast, Inc.，遵守 [VRM Public License 1.0](https://vrm.dev/en/licenses/1.0/) 及各自的文件设置。Seed-san 要求署名。
- 五款均具备眨眼及五个元音预设。avatar.js 添加眼神目标和轻微笑意，framing.mjs 兼容旧版手臂方向。
  旧版 VRoid 面光适当减弱。嘴型仍用单一开口预设跟随音量，没有音素识别或语义情绪检测。
- app.js 在新模型就绪后替换旧画布，失败保留原选择。index.html、studio.css 提供下拉选项。
  当前更换的是外观，声音和人设保持不变。切换时新旧模型短暂同时占用显存，未量测实体手机或低端 GPU 性能。
  试镜册是同机位渲染的两组静帧，口型输入统一。未用 Blender、外部付费服务或部署。

## 验证与复验

- 读取并核对源文件、元数据、外部引用和 SHA-256。运行 `python3 -B download_models.py avatar cast` 验证本机缓存。
  未在空缓存下重复下载。新机器需要网络、前端构建和语音模型。
- 在 prototypes/studio 执行 `npm ci --offline`、`npm run build`、`node --test *.test.js` 通过 135 项，
  `.venv/bin/python -B -m unittest discover -q` 通过 36 项。根目录 `UV_OFFLINE=1 make check` 通过 Ruff 和 18 项 pytest。
  导出的独立字幕单页在 Chromium 验证问答、复盘和 320 至 1366 像素布局。
- Chromium + SwiftShader 实跑本机 Kokoro，覆盖四个可选形象、缺文件保留原形象、本地 VRM、布景、手机尺寸、
  口播中 B 切 A 保留播放器、暂停继续、打断重答及结束。独立复核发现没有 B 且只有一个候选时默认选中但未加载，
  已显式选中占位项并以仅一项 A 的响应验证首次选择。未重测 Qwen、实体手机或其他自有模型。
- 人工验收时按 README 安装并启动，选 A，开始试播，切回 B 再更换布景。检查双臂、眼神和语音连续性。
  点击结束并用 Ctrl+C 退出。Owner 可根据试镜册决定是否调整默认形象。
