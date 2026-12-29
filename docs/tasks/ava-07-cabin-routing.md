# AVA-07 · 雪屋首章的画面与音轨核验

从云端 [AVA-06](ava-06-cabin-fixtures.md) 提交 c766503d25e43863062e19ae97ed4e6548ee456d 建立 test/ava-07-cabin-routing。
Mac 只写本单、STATUS.md 和 tests/media_mock/browser/。沿用 [AVA-05](ava-05-cabin-playback.md) 的四组实验、MediaMock、RecordedTrack 和原有工具，不改 Studio、协议或依赖。

验收时按返回的媒体 ID 查找本机复建的短片。按轮次独立检查 Chrome 解码后的画面与音轨，覆盖暂停续播、等待时收到旧消息、播放中迟到和打断。加入整片串轮、画面对但音轨错误两种负例。仅使用合成素材，不连接真实服务。

## Mac 验收

2026-12-29。先让新增断言测旧的共用视频，第一轮取样 RGB 为 (128,128,128)，按预期失败。随后使用 AVA-06 临时生成器。校验两份固定文件名、时长、音源归属和 SHA-256 后，仅按 ready 中的 media_id 查表。

Chrome 在帧回调后从画布取样，在静音输出前读取 Web Audio 的 4096 个采样点，按正向过零间隔估算频率。预期值独立于清单和返回的 ID。第一轮预期红色与 440 Hz，第二轮预期蓝色与 880 Hz。每个颜色通道偏差须小于 20，频率偏差须小于 5 Hz。

| 实验 | 播放时钟的一次实测 | 末次采样与结束回执 |
| --- | --- | --- |
| 暂停后续播 | 暂停 150 毫秒，前后都是 457 毫秒 | 红色 (254,0,0)，440 Hz，只有 t1 完成 |
| 等待时收到旧回复 | 旧轮次及其他会话均未挂载视频 | 蓝色 (0,0,255)，880 Hz，只有 t2 完成 |
| 新视频播放时收到旧回复 | 同一视频从 907 走到 1075 毫秒 | 蓝色 (0,0,255)，880 Hz，只有 t2 完成 |
| 播放中打断 | 红色与 440 Hz 已播放，先停止并移除再取消。第二轮从 906 走到 1072 毫秒 | 蓝色 (0,0,255)，880 Hz，只有 t2 完成 |

四例均由浏览器在 1800 毫秒结束，清理后无挂载视频、活动任务或残留会话。独立审查后将打断场景中迟到的旧轮结束序号递增，排除因重复序号被忽略的情况。

另测三种错误，均由解码断言识别。固定 t1 却返回 clip-t2，防止按轮次自行猜文件名。保留 clip-t1 名称却放入第二轮视频，验证可识别内容串轮。保留红色画面却配上第二轮音轨，单独触发频率断言。未知 ID 在创建视频前被忽略。

## 复验

工具沿用 [AVA-05 环境](ava-05-cabin-playback.md)。从本分支仓库根目录执行以下命令。可选浏览器实验需要可用的 Chrome、playwright-core 和 FFmpeg。Studio Python 测试使用原有 Studio 测试环境，将 STUDIO_PYTHON 设为其解释器路径。

```sh
make setup
make check
uv run --locked pytest -q -rs tests/media_mock
node --test prototypes/cabin/cabin.test.mjs
(cd prototypes/studio && node --test *.test.js)
(cd prototypes/studio && "$STUDIO_PYTHON" -B -m unittest discover -q)
node --check tests/media_mock/browser/probe.cjs
PYTHON="$PWD/.venv/bin/python" node tests/media_mock/browser/probe.cjs
git diff --check
```

根测试 67 项含媒体 48 项，雪屋 Node 15 项，Studio Node 142 项，Studio Python 50 项，共 274 项通过。Ruff 与格式检查通过。浏览器四组实验与三种错误单列。这里核验的是测试接收器和实际 RecordedTrack 播放的采样点，未接入远端服务。未验证全程音画同步、真人效果、网络时延或模型性能。
