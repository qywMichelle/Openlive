# AVA-06-CLOUD · 雪屋首章的两份可区分媒体

前一任务 [AVA-04](https://github.com/qywMichelle/Openlive/blob/14f6ab4a60b15aa9fcd2be9cc1642b7f5262b2c4/docs/tasks/ava-04-cloud-media-mock.md) 已核收。Mac 上 55 项根测试通过，其中包含新增媒体测试 36 项。[AVA-05](https://github.com/qywMichelle/Openlive/blob/6df4890ab1795742aa2dab7b82b07730b3ed2ed8/docs/tasks/ava-05-cabin-playback.md) 已完成四组独立 Chromium 实验。当前播放器测试两轮使用同一份短片，无法发现选对轮次却取错视频内容的问题。只为雪屋首章解决这个缺口。

## 接单

- 从 test/ava-05-cabin-playback 完整提交 6df4890ab1795742aa2dab7b82b07730b3ed2ed8 建立独立分支 feat/ava-06-cabin-fixtures。不要基于调度分支、旧 main 或原云端工作区。若远端已有回传，先检查对应基线和报告，已交付则等待，存在冲突则停止报告。
- 仅可写 tests/media_mock/fixtures/、tests/media_mock/test_cabin_fixtures.py 和 docs/tasks/ava-06-cabin-fixtures.md。任务单兼作回传报告。不改 AVA-01、MediaMock、AVA-05 的浏览器脚本、Studio、依赖或锁文件。
- 仅用 CPU、Python 标准库、已有测试依赖、本机 FFmpeg 和 ffprobe。不得安装服务、使用 GPU、下载模型、调用真实 API、读取私人素材或改变已有作业。媒体全部生成在私有临时目录，禁止提交二进制。

```sh
set -eu
umask 077
export CUDA_VISIBLE_DEVICES="" UV_PYTHON=3.11
repo=https://github.com/qywMichelle/Openlive.git
branch=feat/ava-06-cabin-fixtures
base=6df4890ab1795742aa2dab7b82b07730b3ed2ed8
git ls-remote --heads "$repo" "refs/heads/$branch"
qa="$(mktemp -d)"
git clone --single-branch --branch test/ava-05-cabin-playback "$repo" "$qa/openlive"
cd "$qa/openlive"
test "$(git rev-parse HEAD)" = "$base"
git switch -c "$branch" "$base"
git status -sb
git log -5 --oneline
```

阅读 AGENTS.md、STATUS.md、AVA-01 约定与样例、AVA-04 和 AVA-05 任务单。先写任务单和失败测试。独立审查后仅回传指定范围内容。

## 输入与产物

1. 在仓库根目录可执行 python tests/media_mock/fixtures/build.py --out "$qa/media"。只为 demo 会话生成 clip-t1.mp4、clip-t2.mp4 和 manifest.json。用两个固定轮次向 MediaMock 实际提交已登记的 fixture 请求，使用服务返回的 media_id 进行受限查表。不能把外部输入直接拼成路径。
2. 每段均为 1800 毫秒、320×180、25 fps、H.264 yuv420p、单条 AAC 48 kHz 音轨。用可区分的合成色块和测试音标记两种输出，t1 为红色主画面和 440 Hz，t2 为蓝色主画面和 880 Hz。仅用于核对路由，不改变 AVA-01 请求和业务语义。
3. 清单使用 version 为字符串 0.1，clips 为按 media_id 索引的对象。每条含 file（仅文件名）、duration_ms、audio_owner（media）、sha256、tone_hz、dominant_color（red 或 blue）。不得写入绝对路径。每次在本机复建、重算校验值，无需跨 FFmpeg 版本逐字节相同。
4. 测试必须实际解码画面与音轨，用独立预期校验主色、频率、时长和流数量。负例需覆盖对调两份内容后同时重算校验值、音轨错配、无声、截断和非法路径。确保测试确实能识别哈希匹配但内容错误。缺少工具时明确报告未验证项。Mac 随后在浏览器中按实际解码结果核对迟到与打断。

## 验收与交付

运行 make setup、make check、uv run --locked pytest -q tests/media_mock、git diff --check。单独记录新增数量、原有测试、工具版本和最短复现命令。附脱敏清单示例与失败观察，不上传媒体或原始日志。仅在复核范围和脱敏后提交推送。

```sh
git add -- tests/media_mock/fixtures tests/media_mock/test_cabin_fixtures.py docs/tasks/ava-06-cabin-fixtures.md
git diff --cached --check
git diff --cached --stat
git diff --cached
# 审查通过后继续
git commit -m "Build and verify distinguishable cabin playback fixtures"
git diff --name-status "$base" HEAD
git push origin HEAD:refs/heads/feat/ava-06-cabin-fixtures
git ls-remote --heads origin refs/heads/feat/ava-06-cabin-fixtures
```

仅回报独立分支、完整提交号、结果与缺口。禁止强推、更新 main、修改调度分支或部署。完成后等待调度。
