# OpenLive v0.9 · 雪屋十分钟自主试播与受限接收

2026-12-30。本地 .worktrees/ava-15，分支 test/ava-15-cabin-receive，基于 9954275。见 [AVA-15 接收与试播复验](docs/tasks/ava-15-cabin-receive.md)、[AVA-14 运行与保活](docs/tasks/ava-14-cabin-turns.md)。功能仅本机，未合 main 或部署。

- 真实文本服务、本地语音、C4 录播开场加商品镜头完成 610.05 秒试播。六问自动让出并答完，平均 3.233 秒见首字，47 次模型请求均有效。回归 328 项通过。下一轮优先解决红线卖点反复出现和讲解细节切镜。
- AVA-12 新句只验证语音和 CPU 封装。五卡窗口未确认。AVA-14 云端回环已读原片并关闭。Mac SSH 回环演练通过，真实跨机未验。调度分支 ops/cloud-tasks 已发布 de5fc25，等 review/ava-15-window 回执。私有确认后再安排单次 GET。
- Mac 互动版运行端口 8120。已授权的模型空闲保活限本次进程八小时，可在页面关闭。平台实际回收策略尚未验证。私人素材、凭据、启动器与复盘留在本机。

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
