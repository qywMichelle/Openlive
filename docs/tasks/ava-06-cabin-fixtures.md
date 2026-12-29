# AVA-06-CLOUD · 雪屋首章的两份可区分媒体

从 `test/ava-05-cabin-playback` 的 `6df4890ab1795742aa2dab7b82b07730b3ed2ed8` 建立独立分支 `feat/ava-06-cabin-fixtures`。只写 `tests/media_mock/fixtures/`、`tests/media_mock/test_cabin_fixtures.py` 和本单。只读 [AVA-01 约定](ava-01-cabin-media.md)与[样例](ava-01-cabin-media.json)、[AVA-04 替身](ava-04-cloud-media-mock.md)和 [AVA-05 浏览器实验](ava-05-cabin-playback.md)。不改协议、Studio、播放器、依赖或锁文件。

AVA-05 的两轮共用同一短片，取错内容时仍可能通过时钟检查。本轮为 demo 的 t1 和 t2 分别生成红色 440 Hz、蓝色 880 Hz 短片。两次都提交已登记的 fixture-01，仅按返回的媒体 ID 查固定表。测试标记不表达业务语义。只在私有临时目录用 CPU、Python 标准库、已有 pytest、FFmpeg 和 ffprobe 完成验证，媒体不入库。

先写失败测试，再实现生成器。验收时独立解码两轮画面和音轨，核验时长、流数量及清单，注入内容互换、错音、无声、截断和非法路径。执行根检查、媒体专项、差异检查与独立审查。Mac 负责后续浏览器迟到与打断复验。

## Linux 验收

两轮可按实际内容区分。生成器向同一 MediaMock 提交两次 `turn.start`，领取各轮的 `turn.ready` 后释放 demo 会话。只接受对应轮次的固定 ID 和文件名。假时钟只用于取得回复，未模拟播放结束。每次都在输出目录内临时编码，重算两份 SHA-256，最后替换清单。

两段均为 1800 毫秒，视频为 H.264 yuv420p、320×180、25 fps，另有且仅有一条 48 kHz AAC 音轨。ffprobe 检查容器和两条流，FFmpeg 解码全部画面和 PCM。以下预期独立写在测试中，未从清单或生成器读取。

| 轮次 | 媒体 ID | 各帧平均 RGB | 帧数 | 测试音预期 | 四个窗口实测范围 |
| --- | --- | --- | ---: | ---: | ---: |
| t1 | clip-t1 | (254, 0, 0) | 45 | 440 Hz | 439.97–440.02 Hz |
| t2 | clip-t2 | (0, 0, 255) | 45 | 880 Hz | 880.00–880.02 Hz |

容器及流时长容差为 1 毫秒。每段解出 87040 个单声道采样，包含 AAC 尾部填充，测试允许在 86400 个采样的基础上多出不足一个 1024 采样块。剔除首尾各 100 毫秒后，每 400 毫秒按正向过零间隔估算频率，容差 1 Hz。

## 失败观察

- 先执行新增测试，确认生成脚本缺失时首例失败。实现后，覆盖旧清单和损坏的第二份短片可重新通过解码和哈希检查。
- 互换两个 MP4 并同步更新两条 SHA-256 后，清单与字节一致，主色检查仍拒绝蓝色的 t1。保留红色视频、改配 t2 音轨并更新哈希后，频率检查拒绝 880 Hz。
- 换为静音 AAC 时振幅检查失败，移除音轨时流数量检查失败。将 t1 截去后半段时 FFmpeg 报告文件不完整。
- 清单中的上级目录、绝对路径和 URL 均在打开媒体前被拒绝。将 t2 回复的媒体 ID 改为越界路径或 t1 的已登记 ID，生成器在编码前拒绝，不写清单。

## 从仓库根目录复现

使用 Python 3.11.13、uv 0.9.3、Ruff 0.17.8、pytest 9.2.0、FFmpeg 与 ffprobe 6.1.1-3ubuntu5。需要本地 libx264、AAC 和 lavfi。未新增依赖。缺工具时用 `-rs` 查看跳过原因，跳过的解码检查不能计为通过。

```sh
set -eu
umask 077
export CUDA_VISIBLE_DEVICES="" UV_PYTHON=3.11
qa="$(mktemp -d)"
make setup
python tests/media_mock/fixtures/build.py --out "$qa/media"
uv run --locked pytest -q -rs tests/media_mock/test_cabin_fixtures.py
```

专项测试另建临时目录，负例只改副本。Mac 可使用上面生成的 `$qa/media`。请本机复建并核对清单，编码器版本不同可能导致哈希不同。

### 本机清单示例

```json
{
  "version": "0.1",
  "clips": {
    "clip-t1": {
      "file": "clip-t1.mp4",
      "duration_ms": 1800,
      "audio_owner": "media",
      "tone_hz": 440,
      "dominant_color": "red",
      "sha256": "c2675b7164ae90e8d758f07906662db5159c210e6675909ce8e8452dc62f7b5e"
    },
    "clip-t2": {
      "file": "clip-t2.mp4",
      "duration_ms": 1800,
      "audio_owner": "media",
      "tone_hz": 880,
      "dominant_color": "blue",
      "sha256": "5c1444963a87fad3d92e0f2e37812fdcff481b18bd89c3df5aedfe71195a5d5e"
    }
  }
}
```

### 检查结果

| 命令 | Linux 结果 |
| --- | --- |
| `make setup` | 锁定环境建立成功 |
| `uv run --locked pytest -q`（新增前） | 原有 55 项通过，含 AVA-04 的 36 项 |
| `uv run --locked pytest -q tests/media_mock/test_cabin_fixtures.py` | 新增 12 项通过 |
| `uv run --locked pytest -q tests/media_mock` | 媒体专项 48 项通过 |
| `make check` | Ruff 静态、格式检查通过，根测试 67 项通过 |
| `git diff --check`、`git diff --cached --check` | 通过 |

以上测试无跳过，专项已包含在根测试中。仅交付生成脚本、测试和本单。尚未在浏览器中使用这两份短片。建议 Mac 在 t2 播放期间投递迟到的 t1 和重复的旧回复，核对视频保持蓝色、音频保持 880 Hz、时钟持续前进且仅 t2 结束。另测 t1 已播放时打断并切到 t2。本轮未验证真实素材、模型或线上播放。
