# AVA-04-CLOUD · 雪屋第一章离线媒体替身

基线 `0133d31884b39f1115fa2e9e24fc371ea9c6c1e4`，分支 `feat/ava-04-cloud-media-mock`。依据 [AVA-01](ava-01-cabin-media.md) 和[两条样例](ava-01-cabin-media.json)，只写 services/media/mock/、tests/media_mock/ 和本单。仅使用标准库、已有测试依赖和合成事件。Mac 负责 Runtime 和播放器，本实验不改协议、Studio 或锁文件。

目标是验证首章遇到插问时旧片不抢播。用假时钟区分排队、生成、可播与播放回执，覆盖重发、冲突、乱序、错误、取消、断线和会话释放。两条时间线按角色核验，旧 ready 由测试端扣留后再注入。先运行失败用例，再跑专项、make check 和差异审查。

## 2026-12-29 验收 · PASS

**在途旧片未抢占新回复。** 在第二条时间线中，测试驱动扣留服务实际产出的 t1 ready，立即使 t1 失效并发出取消，启动 t2 后再投递取消确认和旧 ready。只有 t2 完成。另测把旧 ready 放在取消确认之前、t2 已播 900 毫秒之后。无论首次送达还是重复送达，当前音源仍为 clip-t2，进度仍为 900 毫秒，旧进度与结束回执都不能增加完成次数。

第一条时间线中 t1 在 450 毫秒暂停，再从同一点恢复，收到 1800 毫秒的结束回执后释放。服务不读取样例文件。测试分别发送 Runtime 命令和播放器回执，把服务输出与 JSON 逐字段比较。完成计数、模拟音源和本地回退策略只存在于测试驱动中。

## 从仓库根目录复验

以下示例用标准库与进程内替身完成一次播放。假时钟只管理生成。排队 10 毫秒，累计 30 毫秒时生成 ready，均为测试参数。取出 ready 后，播放器仍须用回执报告实际进度。

```python
from services.media.mock import MediaMock

media = MediaMock()
ids = dict(version="0.1", session_id="demo", turn_id="t1")
request = dict(
    **ids,
    type="turn.start",
    seq=1,
    avatar_id="fixture",
    speech={"mode": "asset", "audio_id": "fixture-01"},
)
assert media.submit(request) == "accept"
media.advance(10)
assert media.state("demo", "t1") == "generating"
media.advance(20)
[clip] = media.drain()
assert clip["audio_owner"] == "media" and clip["duration_ms"] == 1800
assert media.active == {("demo", "t1")}
assert media.submit(dict(**ids, type="playback.progress", seq=1, played_ms=450)) == "accept"
assert media.submit(dict(**ids, type="playback.ended", seq=2, played_ms=1800)) == "accept"
assert not media.active and not media.drain()
media.release("demo")
assert not media.sessions
```

- `submit` 接收 JSON 对象对应的字典。`accept`、`ignore`、`conflict` 是本地处理结果。AVA-01 未定义冲突事件，故异载荷返回本地冲突，保留原任务。未新增协议字段。无效资源产生不可重试的 missing_asset，不回显输入。
- `drain()` 取走全部待发事件。取消清除尚未取出的 ready，已在途事件由接收端过滤。重复取消复用原确认序号。服务按会话和轮次保留终态与请求摘要至释放。测试采用首个 progress 表示开始播放，暂停后恢复需匹配原位置。
- `fail("demo", "t1", "timeout")` 注入失败。首声前先移除旧音源，仅触发一次回退。已播 1 或 900 毫秒时停止并提示，不补读、不记完成。timeout 和 internal 只能换轮次重试。
- `disconnect("demo")` 取消本会话未结束任务并拒绝后续输入。确认旧传输已隔离后再 `release("demo")`，清除该会话的任务、待发事件和去重记录。重连应分配新会话 ID。

## 检查与失败复现

Python 3.11.13，uv 0.9.3，Ruff 0.17.8，pytest 9.2.0。无新增依赖。

| 命令 | 结果 |
| --- | --- |
| `make setup`、`make check` | 锁定环境、静态与格式检查通过，55 项通过 |
| `uv run --locked pytest -q tests/media_mock` | 新增 36 项通过，含两条样例 |
| `uv run --locked pytest -q tests/test_chat_message.py tests/test_webide.py` | 原有 19 项通过 |
| `git diff --check`、`git diff --cached --check` | 通过 |

上述分组无失败或跳过。任务覆盖五阶段取消、取消先到、重发与乱序、跨会话、资源白名单、断线、会话释放和播放故障。每例检查活动任务和待发事件归零，使用模拟播放器时另查音源已移除。

先写时间线用例，确认缺少替身时无法运行。开发中复现并修正了无效资源重发误报冲突、ready 未取出时提前接受回执的问题。独立只读审查发现测试播放器会误收其他会话的同名轮次。补测先投递其他会话 t1 的 ready，再投递当前 t1，修正为先校验会话再校验序号。独立复审通过全部 36 项。

复现这些边界可运行 `uv run --locked pytest -q tests/media_mock -k 'failed_start or before_ready_leaves or another_session or in_flight'`。建议 Mac 端后续保留首次迟到且取消确认未到的顺序测试。结论仅覆盖进程内合成事件，未验证真实浏览器、音视频、网络延迟、模型或硬件性能。
