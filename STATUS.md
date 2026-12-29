# OpenLive v0.9 · SYNC-03 本地候选

2026-12-29。工作区 .worktrees/sync-03，分支 feat/sync-03-studio-integration。
起点 d578d5d865e7cfa7d50726acdef0f0a98a526237。未合入 main，未推送或部署。
本地候选 SHA 以 git rev-parse HEAD 为准。请先看 [集成任务](docs/tasks/sync-03-studio-integration.md) 和 [运行与复建](prototypes/studio/README.md)。

## 集成结果

- 按 OPS-05 f7f27d2、SIM-14 c384675、SIM-15 3abe42d、SIM-16 7bb2d8b 顺序保留原始提交。
- 优先打通雪屋围巾的五章试播、问答切镜、Kokoro、动态讲解员、视频替换、打断续播、接管与结束。保留普通键盘、咖啡和云雀 75 作为回归。不增加第二套业务场景或通用注册框架。
- Mac WebIDE 可执行路径已修正，键盘 RUF007 与雪屋两处 RUF100 已处理。云端保活与旧授权实现没有迁入。
- 新入口在 CLI 显式传 --cabin 和 --voice 才启用。无声或不可解码的短片拒绝绑定，原声与 TTS 互斥。雪屋仅使用本场离线内容，不接入在线模型或资料服务。
- 私人照片、VRM、模型、音频、产物和验收证据均留在 Mac 的忽略目录或仓库外。不要共享整个工作目录。旧工作区、启动器及主检出的未跟踪技术方案保留。

## 验证与下一步

1. 根目录 make check，Studio npm run build、node --test *.test.js、.venv/bin/python -B -m unittest discover -q，根目录 node --test prototypes/cabin/cabin.test.mjs。Mac 首轮完整回归分别为根 19、Studio Node 142、Studio Python 50、Cabin 15。
2. Mac Chrome 已验证真实素材、原图与三维镜头、视频暂停续播和接管、首播失败与半途失败、离线打包、单独录制、迟到的键盘资源和旧服务字段。自动化检查音轨与时钟。主观听感、真人口型、商品效果须由 Owner 体验。
3. 待授权共享完整候选后，云端先按同一 SHA 复验 Linux。仅使用替身素材，不动已保全的 33 个工作区。下一阶段媒体接口与 GPU 实验另行调度。尚未执行真实付费模型、GPU 推理、云端媒体联调或直播推流。
