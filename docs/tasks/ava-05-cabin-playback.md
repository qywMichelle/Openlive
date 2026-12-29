# AVA-05 · 雪屋第一章浏览器播放复验

基线 14f6ab4a60b15aa9fcd2be9cc1642b7f5262b2c4，独立分支 test/ava-05-cabin-playback。
Mac 负责本任务单、STATUS.md 和 tests/media_mock/browser/ 下的离线测试。只读 AVA-01 样例、AVA-04 的 MediaMock 和原有 RecordedTrack。不改服务、播放器、入口、锁文件或私有资源。

目标是验证真实浏览器在暂停和恢复时的媒体时钟、音轨和结束回执，并在新轮次播放期间第一次投递已取消的旧 ready，再重放一次。旧响应不能创建第二个视频或改变新视频时钟。只用合成片段，不启动监听端口，不使用真实模型。

## 复验方法

由 Node 驱动本机 Chromium，Python 子进程通过标准输入输出接收测试命令，不监听端口。使用 FFmpeg 临时生成 1.8 秒测试图和单音轨 MP4，测试结束不提交媒体。Chrome 在离线上下文加载候选的 RecordedTrack，使用 Web Audio 在静音输出之前采样信号。服务的假时钟只用来生成 ready，进度和结束来自 HTMLVideoElement。

本脚本是可选外部 QA 工具，使用现有的 Node、playwright-core、Chrome、Python 3.11 和支持 libx264、AAC 的 FFmpeg。复验机要能解码该格式。普通 Node 单测不具备真实视频解码和帧回调，因此单列此实验。未向 Studio 引入依赖，不改浏览器打包和锁文件。若工具装在独立目录，NODE_PATH 指向含 playwright-core 的 node_modules，CHROME 指向浏览器可执行文件。

```sh
make setup
make check
uv run --locked pytest -q tests/media_mock
PYTHON="$PWD/.venv/bin/python" node tests/media_mock/browser/probe.cjs
```

## Mac 结果

2026-12-29，Node 26.7.0、playwright-core 1.66.1、Chrome 138、FFmpeg 6.0。根检查 55 项通过，其中含媒体专项 36 项。下列浏览器实验单独计数，毫秒值为一次实测，不作为性能门槛。

| 场景 | 关键断言 | 实测 |
| --- | --- | --- |
| resume | 暂停 150 毫秒，恢复位置相同，原声继续 | 463 → 463 毫秒，仅 t1 完成 |
| pending | 在新视频就绪前投递旧 ready 和其他会话同名 ready | 未挂载旧视频，仅 t2 完成 |
| replace | 新回复播到约 900 毫秒才首次收到旧 ready，此时尚未收到取消确认 | 同一节点从 901 走到 1011 毫秒，帧和音频信号持续 |
| interrupt | t1 已出画有声，本地先暂停移除，再发取消，收到旧消息也不复活 | t2 从 905 走到 1013 毫秒，仅 t2 完成 |

四例均在真实结束回执后核对 1800 毫秒、无视频节点、无活动任务和会话释放。独立审查后补充新视频未就绪时的身份检查、媒体 ID、帧回调与真实播放中断。接收策略在测试驱动内，未接入 Studio 的正式远端入口。两轮使用同一合成短片，无法证明不同资产内容的路由正确。未验证真实推理、跨机网络、真人口型或主观听感。
