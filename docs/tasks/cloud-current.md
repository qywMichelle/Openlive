# AVA-08-CLOUD · 雪屋第一章单条短片的推理前检查

[AVA-06](https://github.com/qywMichelle/Openlive/blob/c766503d25e43863062e19ae97ed4e6548ee456d/docs/tasks/ava-06-cabin-fixtures.md) 已核收。[AVA-07](https://github.com/qywMichelle/Openlive/blob/73e6dc23df33014822b1e62cba52b7f28cea9dcc/docs/tasks/ava-07-cabin-routing.md) 在 Mac 通过 274 项自动化测试、四组 Chrome 播放实验和三种错配检查。接下来只回答一个问题，如何用一张获准使用的虚拟形象图和一句雪屋围巾讲解，生成一段能直接进入现有播放路径的带声视频。

## 接单与边界

从 test/ava-07-cabin-routing 的 73e6dc23df33014822b1e62cba52b7f28cea9dcc 建立独立分支 review/ava-08-liveavatar-preflight。仅可提交 docs/reviews/ava-08-liveavatar-preflight.md，作为任务单与脱敏报告。若已回传，核对后等待，不覆盖。若基线不同则停止报告。

```sh
set -eu
umask 077
export CUDA_VISIBLE_DEVICES="" UV_PYTHON=3.11
repo=https://github.com/qywMichelle/Openlive.git
branch=review/ava-08-liveavatar-preflight
base=73e6dc23df33014822b1e62cba52b7f28cea9dcc
existing="$(git ls-remote --heads "$repo" "refs/heads/$branch")"
test -z "$existing"
qa="$(mktemp -d)"
git clone --single-branch --branch test/ava-07-cabin-routing "$repo" "$qa/openlive"
cd "$qa/openlive"
test "$(git rev-parse HEAD)" = "$base"
git switch -c "$branch" "$base"
git status -sb
git log -5 --oneline
mkdir -p docs/reviews
```

阅读 AGENTS.md、STATUS.md、AVA-01、AVA-07 和 prototypes/cabin/takes.mjs。允许查阅官方公开文档、代码和模型文件清单，只读检查已有相关缓存的文件元数据及存储条件。使用 CPU 和临时目录验证媒体格式。不得执行上游模型代码、加载模型、下载权重、安装推理环境、占卡、停作业、开服务、扫描共享盘或调用付费 API。不读取私人素材或运行配置。不要提交机器标识、内部路径、账号、凭据、原始日志和媒体。

## 交付与验收

1. 仅研究 [LiveAvatar](https://github.com/Alibaba-Quark/LiveAvatar) 的首条短片。固定上游提交，给出脚本、参数解析和输出实现的永久链接。沿调用链核实五卡入口可否接收单张图和一段本地 WAV，最少需要哪些帧、分段、补齐与终止参数。确认如何限制在一条短片并退出。若上游没有相应参数，明确缺口，禁止虚构命令或直接套用长任务。
2. 用公开清单和已有缓存元数据列出缺失的模型和依赖、预估下载量、磁盘余量与授权条件。只列本次必要增量。将已核实、预估、需 Owner 确认分开。无需重复设备盘点，不能引用上游成绩作为本机实测。
3. 在私有临时目录用 CPU 和 FFmpeg 生成约 3 秒的合成色块与独立测试音 WAV，按拟议输出流程封装。给出可复现命令和 ffprobe、实际解码结果。目标为 MP4、单条 H.264 yuv420p 视频、单条有声 AAC，检查首尾时间戳、音视频时长差和实际播放时长。另测音频短于视频时的处理。说明生成器如输出无声视频或已有音轨时，如何避免双声、截断讲解或误报结束。不得把色块实验写成模型推理通过。不要把 AVA-06 的 1800 毫秒常量推广到真实短片。
4. 给出批准后的一次性实验计划，说明合法非私人输入来源、独立环境、资源与时限、异常退出和清理范围。分别定义首帧、成片时间、峰值显存、音画偏差和人工口型验收。明确哪些指标需实际运行才能取得。提供可做或受阻的结论及最少的决策项。暂不实现传输服务或通用框架。

## 回传

在独立克隆运行 make setup、make check 和 git diff --check。仅在审查范围与脱敏通过后推送本报告。若有阻塞，分开报告已验证和未验证内容。不要更新 main、调度分支或其他工作区。

```sh
file=docs/reviews/ava-08-liveavatar-preflight.md
git add -- "$file"
test "$(git diff --cached --name-only)" = "$file"
git diff --cached --check
git diff --cached
# 审查通过后再提交
git commit -m "Check single-clip LiveAvatar inputs and cabin media packaging"
test "$(git diff --name-only "$base" HEAD)" = "$file"
git push origin HEAD:refs/heads/review/ava-08-liveavatar-preflight
git ls-remote --heads origin refs/heads/review/ava-08-liveavatar-preflight
```

回报分支、完整 SHA、报告链接、结论与阻塞项后等待。实际下载、推理以及资源释放需要另行授权。
