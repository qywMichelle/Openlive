# OpenLive v0.9 · 照片数字人

2026-12-31。Mac 8136 使用 .worktrees/studio-08，分支 feat/studio-08-photo-video，基于 b44db07。仅本地，未推送或合入主线。

- [8136 快速开播](http://127.0.0.1:8136/?program=coffee&setup=1)，本机「启动OpenLive-云端开播.command」。选授权成年主播、背景和商品，按次勾选云端数字人，五卡预生成后自动试播。未勾选保持本地。临时回复走静态照片和本地语音。见[使用说明](prototypes/studio/README.md)和[验收记录](docs/tasks/studio-08-photo-video.md)。
- 依赖当前 QS 私有 SSH 配置、AVA-19 及云端私有脚本目录。实例停止或机型变更需重新核实环境。无常驻 GPU 服务。脚本、照片、媒体和模型均未公开。后续重点是缩短冷启动、减少连续片段切换感，增加不同授权素材的效果评测。

## STUDIO-07 · 快速开播

2026-12-31。Mac 8135 使用 .worktrees/studio-07，分支 feat/studio-07-quickstart，基于 a5c9f66。仅本地，未推送或合入主线。

- [8135 快速开播](http://127.0.0.1:8135/?program=coffee&setup=1)，本机「启动OpenLive-快速开播.command」。[验收记录](docs/tasks/studio-07-quickstart.md)。照片静态抠像或 VRM 主播，内置或自选背景，单品图片与卖点，支持弹幕和商品特写。只在本机试播。
- 新 QS 已在另一个限时窗口完成授权雪屋五卡验证和 Mac 实播，窗口已过期。未推广到任意人物或产品。照片预生成进度见 STUDIO-08。

## STUDIO-06 · 节目单数字人

- [8133 试播](http://127.0.0.1:8133/?program=coffee) 与本机「启动OpenLive-节目单数字人.command」。[功能及复验](docs/tasks/studio-06-presenter.md)。VRM 随播放中的声音和商品细节动作，支持人工发言，保留原节目单 v1。8132 原节目库独立保留，先开 8132 再开 8133 可选用原主持模型。

## STUDIO-05 · 新节目入口

- [8132 试播](http://127.0.0.1:8132/?program=coffee) 刷新后选「看图编排」。本机「启动OpenLive-节目单AI.command」启用 --vision 与可选的 DeepSeek 主持，密钥只在启动时隐藏输入。继续沿用原端口节目库和 Kokoro。8122 雪屋独立保留。
- [本机识别使用说明](prototypes/studio/README.md) 与 [验收记录](docs/tasks/studio-05-vision.md)。435 项测试、Mac 识别和 Chrome 编排至试播通过。视觉分类可能不准，核对草稿后再载入。已编译 helper 仅在 Mac，其他检出需按说明构建。
- 历史能力见 [STUDIO-04 商品图](docs/tasks/studio-04-product-shots.md)、[STUDIO-03 主持](docs/tasks/studio-03-program-maas.md)。本次未启动云端训练、推理或视觉服务。

## STUDIO-02 雪屋文字服务

- [8122 雪屋](http://127.0.0.1:8122/?host=1&opening=coat&qs=1) 已从停止的 QS 离线部署换到 MaaS deepseek-v4.1-flash-1214。原 8130 和 8131 的雪屋模式继续转发至 8122。使用本机「启动OpenLive-MaaS.command」重开，按提示隐藏输入密钥。无定时保活。
- [任务和验收](docs/tasks/studio-02-maas.md)记录请求边界、404 项本地回归、原入口问答和浏览器真实讲解验证。私有素材、语音与启动器留在 Mac。此端口的通用节目单仍使用本地稿件。

## STUDIO-01 本地节目单

- [8131 通用试播](http://127.0.0.1:8131/?host=1&program=coffee&opening=coat)和旧版 8130 并存。本机「启动OpenLive-节目单.command」可重开。选编辑节目单可建新场、手动保存到当前浏览器、导出或导入。刷新后需打开保存的节目再载入。新节目仅走讲稿和已配置问答，雪屋独立使用自己的素材与可选文字服务。
- [架构说明](docs/ARCHITECTURE.md)和[任务验收](docs/tasks/studio-01-programs.md)记录边界及复验方法。401 项测试、Ruff、私有构建和 Chrome 咖啡、雪屋、空白新建与本机保存通过。使用本地 Kokoro 和无声输出，未验收扬声器听感、真实 DeepSeek 和 GPU。

## AVA-28 雪屋答后过渡与文字小助手

- [8130 试播](http://127.0.0.1:8130/?host=1&opening=coat&qs=1)复用 8122 的文字服务。主播一轮答完后邀请弹幕，再接回原主题。按 Owner 选择默认开启模拟弹幕小助手，文字补答重复和久等的围巾常见问题。开播前可关闭。见 [AVA-28 说明和验收](docs/tasks/ava-28-cabin-return.md)。
- 本机私有构建、393 项测试、Chrome 双人问答及四人连发通过。实际使用 Kokoro 和本地讲解，未调用真实 DeepSeek 或 GPU。下一步长场试听需关注过渡频率和自由问题的首音。

## AVA-27 雪屋弹幕接话

- [8129 接话版](http://127.0.0.1:8129/?host=1&opening=coat&qs=1)复用 8122 的文字服务。先点名简述问题，再切商品回答，答完接回原话题。详情见 [AVA-27 使用与验收](docs/tasks/ava-27-cabin-chat.md)。
- 私有构建、387 项测试、Chrome 标签问答与连续两问通过。使用本地 Kokoro 和文字替身，未调用真实模型或 GPU。后续长场试听重点核对自由问题的等待时间、接话用词重复和续讲流畅度。

## AVA-26 雪屋主播常驻

- [试播入口](http://127.0.0.1:8127/?host=1&opening=coat&qs=1)复用 8122 的 DeepSeek 文字服务。主播常驻默认开启，普通讲解配商品细节小窗，看货和回复弹幕时主播缩至右下。开场后使用同一位主播的 C4 无声动作跟随本地合成音，动作会重复，无法逐字对口型。
- [使用说明与复验](docs/tasks/ava-26-cabin-presence.md)记录了 382 项测试、私有构建、Chrome 真实开场和本机 OLV1 替身切换。没有开启云端推理。下一步用十分钟场次核对重复动作、弹幕首音和画面覆盖，真实新口型待独立 GPU 窗口评估。

## AVA-18 文字服务与连续口播

8122 服务使用 .worktrees/ava-18，分支 feat/ava-18-cabin-flow，基于 baeb87a。见 [AVA-18 连续口播与验收](docs/tasks/ava-18-cabin-flow.md)、[AVA-17 断点续播](docs/tasks/ava-17-cabin-resume.md)、[AVA-16 讲解记忆](docs/tasks/ava-16-cabin-details.md)。未推送或合并 main。

- Mac 互动版入口已更新为 8122。旧 8120 保留但停用其保活。QS DeepSeek 请求已显式关闭思考，专用端点返回正常，未提供推理 token 计数。启动器和素材只在本机。
- 雪屋提前准备下一段文字与本地音频。两个短场各测四次衔接，Web Audio 平均段间空隙从 3.60 秒降到 0.24 秒。真实 C4 及讲解三问通过，348 项回归通过。最终版未做新一轮完整十分钟真人试听。

## AVA-25 文字模型异常恢复

- 独立修复分支 fix/ava-25-cabin-recovery 基于 f57d937。Mac 上一版入口为 8126，复用 8122 的 DeepSeek 文字服务。8125 原试播仍可继续，未替换原窗口。代码仅本地。
- [诊断与浏览器复验](docs/tasks/ava-25-cabin-recovery.md)记录了单次模型异常后的自动恢复及连续失败处理。373 项测试通过。旧会话的原始错误码未知。

## AVA-24 弹幕与看货镜头

- 上一版体验入口为 Mac 本地 8125，.worktrees/ava-24 的 feat/ava-24-cabin-replies，基于 11ffa07。保留 8124 和原互动版。仅本地修改，未推送功能或合并 main。详见 [复现与验收](docs/tasks/ava-24-cabin-replies.md)。
- 展开、旋转、标签和流苏的明确请求直接切镜，Kokoro 模式匹配固定语音。Chrome 连续三问后从 6 秒开场的中断处继续，32 秒开场也通过流苏、暂停和切镜复验。未调用实际文字模型或 GPU。后续需单独核对自由提问首音和长场表现。

## AVA-23 雪屋备片候选

- Mac 本地 .worktrees/ava-23 的 feat/ava-23-cabin-buffer 以 f083581 为基线。见 [AVA-23 操作与核验](docs/tasks/ava-23-cabin-buffer.md)。功能代码仅本地，保留 8122。独立 8124 入口可切换大衣搭配样片和原 C4。文字选项复用原互动版，未另设保活。云端备片需单独配置与启用。
- AVA-19 后已通过官方私有转发完成 CPU 和五卡短测。真实 Chrome 开场中下一句 60 帧提前约 13.54 秒备好，弹幕回复切回商品与本地语音。五卡已正常退出，转发已关闭。[调度回执](https://github.com/qywMichelle/Openlive/blob/467fbce3685ce9e50659065baeb59c994bdbf3d6/docs/tasks/cloud-current.md)已同步，云端无待执行任务。
- 本机 366 项测试通过。尚待十分钟真实画面覆盖率和口型质量评估。下一轮先量化同一场景的覆盖与打断延迟。旧 AVA-19 的请求时机和并发规则以 AVA-23 为准。

## 早期集成基线

起点 d578d5d865e7cfa7d50726acdef0f0a98a526237。候选已发布在独立分支，未合入 main 或部署。
已通过双端复验的功能提交为 46abbcc44cd26e60dd74942fcef6a824f5358bbb。请先看 [集成任务](docs/tasks/sync-03-studio-integration.md) 和 [运行与复建](prototypes/studio/README.md)。

## 集成结果

- 按 OPS-05 f7f27d2、SIM-14 c384675、SIM-15 3abe42d、SIM-16 7bb2d8b 顺序保留原始提交。
- 优先打通雪屋围巾的五章试播、问答切镜、Kokoro、动态讲解员、视频替换、打断续播、接管与结束。保留普通键盘、咖啡和云雀 75 作为回归。不增加第二套业务场景或通用注册框架。
- Mac WebIDE 可执行路径已修正，键盘 RUF007 与雪屋两处 RUF100 已处理。云端保活与旧授权实现没有迁入。
- 新入口在 CLI 显式传 --cabin 和 --voice 才启用。无声或不可解码的短片拒绝绑定，原声与 TTS 互斥。雪屋仅使用本场离线内容，不接入在线模型或资料服务。
- 私人照片、VRM、模型、音频、产物和验收证据均留在 Mac 的忽略目录或仓库外。不要共享整个工作目录。旧工作区、启动器及主检出的未跟踪技术方案保留。

## 验证与下一步

- [Linux 报告](https://github.com/qywMichelle/Openlive/blob/70b0f243590151777248dbc875308a074437e10c/docs/reviews/sync-03-linux.md) 的父提交即验收候选，只新增报告。Mac 与 Linux 各通过 226 项。Linux 以模拟素材、软件渲染和模拟语音验收，无法据此判断真实效果或 GPU 性能。
- AVA-01 只增加 [雪屋第一章媒体约定](docs/tasks/ava-01-cabin-media.md) 与测试消息。Studio 仍走原本的本地视频路径。云端按 ops/cloud-tasks 的任务单验证离线替身，禁止推理、部署或引入真实素材。

## AVA-04 与 AVA-05

test/ava-05-cabin-playback 从云端 14f6ab4a60b15aa9fcd2be9cc1642b7f5262b2c4 建立。其父提交为 AVA-01 的 0133d31884b39f1115fa2e9e24fc371ea9c6c1e4。[云端进程内替身](docs/tasks/ava-04-cloud-media-mock.md) 已在 Mac 原样复验，55 项根测试含 36 项媒体测试。另见 [四组浏览器验证](docs/tasks/ava-05-cabin-playback.md)。仅扩展测试，未修改 Studio 运行路径。

## AVA-06 与 AVA-07

- 从 [AVA-06](docs/tasks/ava-06-cabin-fixtures.md) 的 c766503d25e43863062e19ae97ed4e6548ee456d 建立当前分支。Mac 原样复验通过。云端提供两段可本地生成的短片，媒体不入库。
- [AVA-07](docs/tasks/ava-07-cabin-routing.md) 复验 274 项通过。另在 Chrome 验证四组播放时序与三种错配，逐轮核对实际画面和音轨。仅测试脚本使用替身与离线接收器。Studio 运行入口仍未连接云端。
- 下一步聚焦首章单条短片的模型输入、生成入口与输出约束。调度见 ops/cloud-tasks 的 docs/tasks/cloud-current.md。未授权下载权重、使用 GPU、修改线上服务或合入 main。

## AVA-10 · 本地 C4 试播

当前分支 feat/ava-10-cabin-c4-playback 从 AVA-07 的 73e6dc2 建立。只使用 AVA-09 归档视频与校准时序，不引入推理代码。[复建和验收](docs/tasks/ava-10-cabin-c4-playback.md) 记录 277 项通过以及 Chrome 真实成片的字幕、插问、接管、续播与跨场景复验。C4 仅在显式指定本地视频的独立 HTML 中可用，保留原五章。私人文件不随 Git 交付。下一步由 Owner 验收实际播放效果。未部署、合并或启动 GPU。

## AVA-11 · 随口播展示围巾细节

当前分支 feat/ava-11-cabin-details 从 AVA-10 的 6723e23 建立。[小窗时序与复验](docs/tasks/ava-11-cabin-details.md) 记录 Chrome 无弹幕和中断复验及 279 项自动化测试。默认随媒体时钟显示围巾、领口、底色、格纹与红线，仅适配当前 C4 与原素材。保留旧版私有 HTML。未推送、部署或合入 main。
