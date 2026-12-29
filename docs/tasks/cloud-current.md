# SYNC-03-LINUX · 雪屋试播候选复验

2026-12-29 · 只做 Linux 独立复验和脱敏回报。无需传输压缩包，直接从 GitHub 读取。

| 项目 | 约定 |
| --- | --- |
| 仓库 | https://github.com/qywMichelle/Openlive.git |
| 调度分支 | ops/cloud-tasks |
| 候选分支 | feat/sync-03-studio-integration |
| 唯一验收提交 | 46abbcc44cd26e60dd74942fcef6a824f5358bbb |
| 共同基线 | d578d5d865e7cfa7d50726acdef0f0a98a526237 |
| 回传分支 | review/sync-03-linux |
| 唯一回传文件 | docs/reviews/sync-03-linux.md |

## 1. 接单与隔离

先用 git ls-remote 查询回传分支。如果已有对应提交的验收报告，避免重复执行。若分支存在但内容不一致，报告冲突，禁止覆盖。仅在私有临时目录操作，不改变原仓库、备份、正在运行的服务或作业。使用不含业务凭据的终端环境，保持 GPU 不可见。只允许访问仓库和安装常规测试依赖，不访问付费模型，不下载模型权重。

```sh
set -eu
umask 077
export CUDA_VISIBLE_DEVICES="" UV_PYTHON=3.11
repo=https://github.com/qywMichelle/Openlive.git
git ls-remote --heads "$repo" refs/heads/review/sync-03-linux
qa="$(mktemp -d)"
git clone --single-branch --branch feat/sync-03-studio-integration "$repo" "$qa/openlive"
cd "$qa/openlive"
test "$(git rev-parse HEAD)" = 46abbcc44cd26e60dd74942fcef6a824f5358bbb
git switch --detach HEAD
git fsck --full
base=d578d5d865e7cfa7d50726acdef0f0a98a526237
git diff --check "$base" HEAD
git diff --stat "$base" HEAD
for sha in f7f27d23fd05c103bd06b38e9eb519b10fe40e98 c384675bc37819a4d731adb79a8cb4f7b0f6ea7a 3abe42d53394fdfa95d54b1cff39d49997474b2a 7bb2d8bb40758100c3f71f2433cd8fab8d7e9073
do
  git merge-base --is-ancestor "$sha" HEAD
  test "$(git rev-parse "$sha^")" = "$base"
done
git status -sb
```

如提交不符或缺少对象，停止验收并报告。阅读候选的 AGENTS.md、STATUS.md、docs/tasks/sync-03-studio-integration.md 和 prototypes/studio/README.md。不要自行组合原分支。

## 2. 验证范围

只在新克隆生成忽略的构建产物和依赖。模拟数据、截图和原始日志留在临时私有目录。出现失败时保留脱敏摘要，继续独立检查，禁止修改候选代码。

```sh
make setup
make check
node --test prototypes/cabin/cabin.test.mjs
(
  cd prototypes/studio
  uv venv --python 3.11 .venv
  uv pip install --python .venv/bin/python -r voice/local.txt httpx
  uv pip check --python .venv/bin/python
  npm ci
  npm run build
  node --test *.test.js
  .venv/bin/python -B -m unittest discover -q
)
git status -sb
```

- Mac 对照结果为根 pytest 19、Cabin Node 15、Studio Node 142、Studio Python 50。报告实际版本、数量、跳过项和差异。
- 只用自产测试图、模拟语音和合成短片复验雪屋五章、问答、标签、三维围法、暂停、接管、打断后原位续播。无声视频应拒绝绑定，起播失败回退一次，半途失败不能记为播完或整章重播。
- 普通键盘、咖啡和云雀只做回归。检查显式端口、旧服务字段、缺少私有包或商品模型、手选后素材迟到、切场不串价、WebIDE 票据重放与撤销。键盘应有 6 个网格和独立的 DemoCap、DemoSwitch、Spacebar，围巾应有 5 个网格。
- 无浏览器或缺少依赖时明确记录未验证项。无需私有素材，不做真人效果验收、GPU 实验、服务部署或框架开发。

## 3. 回传

由云端 Agent 在候选上创建 review/sync-03-linux，仅新增 docs/reviews/sync-03-linux.md。写清任务号、候选完整 SHA、PASS / FAIL / BLOCKED、测试计数、版本、最小复现、未验证项及建议。报告不得包含任何凭据、私有路径、设备或账号标识、原始日志、媒体和内部服务信息。只提交人工检查过的脱敏报告。

```sh
git switch -c review/sync-03-linux 46abbcc44cd26e60dd74942fcef6a824f5358bbb
mkdir -p docs/reviews
# 在此编写并审阅 docs/reviews/sync-03-linux.md 后继续
git add -- docs/reviews/sync-03-linux.md
git diff --cached --check
test "$(git diff --cached --name-only)" = docs/reviews/sync-03-linux.md
git diff --cached
git commit -m "Report SYNC-03 Linux verification"
git push origin HEAD:refs/heads/review/sync-03-linux
git ls-remote --heads origin refs/heads/review/sync-03-linux
```

只推送上述独立报告分支。若云端无 GitHub 写权限，保留本地提交并报告权限缺口，勿发送凭据或改用其他公开渠道。不得修改候选分支、调度分支、main 或强推。Mac 主 Agent 从回传分支读取报告后再安排下一项任务。
