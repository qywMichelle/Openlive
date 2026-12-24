# 并行开发流程

需求 → Spec → Task → 独立分支 → 实现 → 自动化验证 → AI Review → Human Review → Merge

Owner 确定需求、关键方案与验收标准。开发 Agent 把 Spec 拆成可验证的任务，
Reviewer 独立核查，集成负责人在 Owner 确认后合并。小改动可直接在任务单中写 Spec。
不同对话以仓库、任务单和验证记录为准，不能依赖聊天历史。

## 选择基线与分支

- `main` 保持稳定。功能用 `feat/<task-id>-<description>`，修复用 `fix/<task-id>-<description>`。
- 文档用 `docs/<description>`，重构用 `refactor/<description>`。描述和提交信息用英文。
- 一个任务一个分支。先在仓库根目录确认 `git status -sb` 和 `git rev-parse --show-toplevel`。
  工作区有其他修改时保留原状，使用独立工作区。
- 有远端时可用 `git fetch origin` 后选择已通过检查的 `origin/main`。
  无远端时使用本地已验证的 `main`。把具体 SHA 填入每份任务单。

## 本地 Worktree

从主工作区根目录执行。临时工作区集中在本仓库忽略的 `.worktrees/`，每个目录都包含完整检出。
使用 `git worktree list` 查分支和实际位置。已有工作区若需归拢，先检查未提交内容和服务引用，
使用 `git worktree move` 移动并重新核对。移动后留意虚拟环境中的绝对路径。
以下示例假设本地 main 已包含 002。两个任务共享对象库和分支引用，文件和虚拟环境独立。

```sh
base=$(git rev-parse main)
git worktree add -b feat/003-runtime .worktrees/003 "$base"
git worktree add -b feat/004-agent .worktrees/004 "$base"
git worktree list
(cd .worktrees/003 && make setup && make check)
(cd .worktrees/004 && make setup && make check)
```

在各自目录启动 Codex，附上填好的 [任务单](templates/task.md)。不要在两个工作区检出同一分支。
提交前在任务目录检查 `git status --short` 和 `git diff`，只暂存任务文件，查看
`git diff --cached`，执行 `make check` 后再提交，例如 `git commit -m "Add runtime cancellation tests"`。

每个工作区独立安装依赖，不复制其他目录的 `.venv`、`.env` 或构建产物。
当前无端口需求。未来并行运行服务时，在任务单分配不同的后端与前端端口
（如 8103/5103、8104/5104），同步配置前端目标地址。临时数据、音频和日志使用各自目录。
端口被占用时调整本任务配置，勿结束未知进程。

## 云端独立环境

每个任务提供相同仓库来源、可访问的基线 SHA、分支名、任务全文、可写路径、接口样例与测试命令。
在各自干净的检出目录核对 `git rev-parse HEAD`，如需建分支可用
`git switch -c feat/003-runtime <base-sha>`，再运行 `make setup`。
没有共享远端时，可从本地导出 `git bundle create ../openlive-main.bundle main`，
通过已授权渠道提供给独立环境，再用 `git clone -b main openlive-main.bundle openlive` 检出。
返回提交 SHA 和可获取的分支，或提供 `git format-patch --stdout <base-sha>..HEAD` 生成的补丁，
附上 [交接记录](templates/handoff.md)。独立环境中的本地 SHA 本身不能传递代码。

## 依赖与冲突

- 派发前列出任务依赖图和独占写入路径，参见 [Phase 1 示例](PHASE1_TASKS.md)。
  依赖未合入时用已有契约和 Mock。没有协议就先拆出协议任务。
- 协议变更说明字段差异、兼容策略、生产者和消费者、测试样例及迁移顺序，先协调再合并。
  下游更新基线后复验。共享配置、CI 和锁文件由单一负责人维护。
- 发现范围重叠时先分配所有权。合并冲突逐处核对双方意图，不能整文件覆盖。
  Python 依赖冲突先解决 pyproject.toml，再由负责人执行 `uv lock`，审查锁文件差异并重跑检查。

## 独立审查、集成与回滚

1. 将原始任务、基线和候选提交交给独立 Reviewer。用下列命令审查已提交的候选版本，
   按 [审查模板](templates/review.md) 输出发现，开发者修复后重新核查最新 SHA。
   示例从主工作区执行，沿用上面的 base。

   ```sh
   candidate=$(git rev-parse feat/003-runtime)
   git diff "$base...$candidate"
   git worktree add --detach .worktrees/review "$candidate"
   (cd .worktrees/review && make setup && make check)
   ```

2. 在干净的临时集成分支按依赖顺序合并通过审查的提交。每次合入后执行 `make check`，
   并按任务单跑跨模块用例和人工场景。发生未解决冲突时可用 `git merge --abort`。
   以下为本地示例，假设主工作区干净且 main 已同步。

   ```sh
   git switch -c feat/003-integration main
   git merge --no-ff "$candidate" -m "Integrate runtime changes"
   make check
   ```

3. Owner 查看变更、风险及验收结果。确认 main 未漂移且审批通过后，可通过 PR 合入，
   或在本地执行 `git switch main`、`git merge --ff-only feat/003-integration`。
   若 main 已推进，基于新基线重新集成并复验。外部推送或开 PR 需明确授权。
4. 共享历史用修复分支执行 `git revert <commit>` 回滚普通提交。对合并提交先检查父节点，
   确认第一父节点为目标主线后使用 `git revert -m 1 <merge-sha>`，重跑检查并走审查流程。
   不强推改写共享历史。
5. 验收后检查各目录无未保存工作，再从主工作区执行 `git worktree remove .worktrees/review`
   和 `git worktree remove .worktrees/003`。其他任务各自清理，已合并分支可用
   `git branch -d feat/003-runtime` 删除。
