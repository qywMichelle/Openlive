# AVA-04-CLOUD · 雪屋第一章离线媒体替身

2026-12-29 · 当前仅执行本任务。前一项 SYNC-03-LINUX 已通过，[报告已核收](https://github.com/qywMichelle/Openlive/blob/70b0f243590151777248dbc875308a074437e10c/docs/reviews/sync-03-linux.md)，不要重跑旧任务。

## 目标与边界

模拟第一章带声短片从提交、等待、可播到结束或取消的过程。重点验证插问发生时，旧视频迟到也不能抢占新回复。只做进程内实验，使用标准库、假时钟和合成事件。禁止使用真实素材、GPU、模型权重、业务凭据、外部 API 或监听服务。不改旧工作区、旧服务、Studio、共享协议、锁文件或 main。不扩展成通用框架。

- 唯一开发基线为 docs/ava-01-cabin-media 的 0133d31884b39f1115fa2e9e24fc371ea9c6c1e4。它在双端通过的 46abbcc44cd26e60dd74942fcef6a824f5358bbb 上只更新文档与合成样例。
- 权威约定为该提交中的 docs/tasks/ava-01-cabin-media.md 和相邻 JSON。Mac 负责 Runtime 和播放器，云端只模拟媒体服务及测试驱动。若约定有冲突请记录，不擅自改动接口。
- 云端独立分支 feat/ava-04-cloud-media-mock。只可写 services/media/mock/、tests/media_mock/、docs/tasks/ava-04-cloud-media-mock.md。最后一项兼作脱敏验收报告。禁止提交生成媒体、二进制、个人路径、主机信息、凭据或原始日志。

## 开始

先检查回传分支。如已有该基线的交付，报告提交号并等待新任务。若分支存在但来源不符，停止并报告冲突。使用全新私有临时目录，不修改任何现存项目。以下命令在未交付时使用。

```sh
set -eu
umask 077
export CUDA_VISIBLE_DEVICES="" UV_PYTHON=3.11
repo=https://github.com/qywMichelle/Openlive.git
branch=feat/ava-04-cloud-media-mock
base=0133d31884b39f1115fa2e9e24fc371ea9c6c1e4
git ls-remote --heads "$repo" "refs/heads/$branch"
qa="$(mktemp -d)"
git clone --single-branch --branch docs/ava-01-cabin-media "$repo" "$qa/openlive"
cd "$qa/openlive"
test "$(git rev-parse HEAD)" = "$base"
test "$(git rev-parse HEAD^)" = 46abbcc44cd26e60dd74942fcef6a824f5358bbb
git switch -c "$branch" "$base"
git status -sb
git log -5 --oneline
```

阅读 AGENTS.md、STATUS.md、AVA-01 约定和样例。先写任务单和失败用例，使用已有依赖，不在运行代码中引入 pytest。

## 接口与验收

1. 在 services/media/mock/ 提供可导入的进程内替身。说明如何投递消息、推进假时钟、取得输出、查询活动任务及释放会话。时间无需真实等待。服务不控制实际播放器。播放回执和晚到消息由测试驱动模拟。
2. 将两条 JSON 时间线作为输入和预期，按消息角色分别投递和断言。不得直接回放预期结果冒充实现。服务的输出由输入和时钟产生。第二条的旧 ready 是网络延迟注入，取消后不得重新创建任务。
3. 增补确定性用例，覆盖相同 start 重放、同 ID 异载荷、跨会话同名轮次、乱序、取消先于启动、排队和生成中取消、暂停中取消、重复取消、正常结束、无效资源、断连和资源释放。不得接受任意路径或外部 URL。
4. 模拟首声前错误和部分播放后错误。测试端应能区分只回退一次和停止提示两种处理。禁止把 ready 计为播完。新轮次开始后，迟到事件不抢播，不污染进度。每个用例结束时无活跃任务、待播输出或模拟音源，清理会话后无残留状态。
5. 运行 make setup、make check、uv run --locked pytest -q tests/media_mock、git diff --check。说明新增用例与原有 19 项根测试的结果。独立审查实际差异。未能验证的内容明确标注，禁止降低断言。报告包含基线 SHA、接口示例、结果、失败复现和建议，区分替身结论与真实浏览器或硬件结果。

## 回传

只在指定独立分支交付已审查的离线测试代码和脱敏结果。提交前检查暂存区，确认范围与内容。若受阻，保留原状并只回报脱敏阻塞信息。禁止强推，不创建 PR 或自动合并。成功后报告 GitHub 完整提交号并等待下一次调度。

```sh
git add -- services/media/mock tests/media_mock docs/tasks/ava-04-cloud-media-mock.md
git diff --cached --check
git diff --cached --stat
git diff --cached
# 仅在检查通过后继续
git commit -m "Exercise offline cabin media playback and cancellation"
git diff --name-status "$base" HEAD
git push origin HEAD:refs/heads/feat/ava-04-cloud-media-mock
git ls-remote --heads origin refs/heads/feat/ava-04-cloud-media-mock
```
