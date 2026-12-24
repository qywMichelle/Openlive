# SIM-04 — OpenLive Agent v0.2

基线 main 7d1ca74fc4da8b9907e98928d98d746c38a1771b。读取 ../openlive/AGENTS.md、
../openlive/docs/decisions/0002 到 0008。SIM-03 工作区的未提交原型作为只读输入快照复制，
沿用 docs/tasks/agent-v01.md 协议，模拟替身验证。单房间，非持久化，风险中等。禁用真实模型测试、
发布、推送、修改 8103/8104。每份工作区任务单一致。按各自分支限制可写范围，先 git status -sb。

- Main 在 ../openlive-agent-v02 feat/agent-v02 负责浏览器 Runtime、离线 Brain、集成、测试、文档、
  独立预览及审查协调。子任务在独立分支、工作区，仅写各自独占文件，按文件复制集成。
- UI 在 ../openlive-agent-v02-ui feat/agent-v02-ui 仅改 prototypes/studio/{index.html,app.js,studio.css}。
- Provider 在 ../openlive-agent-v02-provider feat/agent-v02-provider 仅改 prototypes/studio/{worker.py,relay/app.py,test_brain.py}。

## 共享协议与迁移

生产者 agent.js，消费者 local.py 复用 relay/app.py 的 Observation、worker.py、离线 demoDecision。
先部署兼容旧版的校验与提示词，再切换新版网页。Cowork 旧版不动。保留全部旧字段。
新 observation 顶层：
- viewers 数组，最多 10 项，{author,count,last_text,memory}，按本场最近发言排序。author 是唯一的模拟观众名，最长 24，
  count 为本场消息数，last_text 最长 120，memory 最长 200；同名模拟观众视为同一人。仅本场。
- room 对象 {recent,participants,quiet_seconds} 最近 30 模拟秒的消息数、独立人数、距离上一条消息或开播的秒数。
- speaking 非空时新增 text (当前完整计划台词，spoken 才表示实际播出)，reply_to 指向正在回答的弹幕。
  reason 为「准备下一段」时表示边说边想，可提出下一条 speak，或主动等待、取资料等。
- messages 每组新增 authors 数组，与 ids 一一对应。history 每项新增 authors 回复的观众。
- 新工具 update_viewer_memory {author,text} 按名字覆盖单人记忆，可清空，同批可写不同人一次；
  get_viewer_history {author,limit} 查询本场最近 1–6 条此人互动，含已回答内容；
  dismiss_messages {ids} 1–20 个当前待答消息，标记无需回应，不得与发言中的或同一批要回复的 ID 重叠。
  新工具名、参数沿用平铺结构。批量工具上限仍 6。speak 可同批携带记忆写入。查询与 speak 同批仍视为过渡语。
  模型自主决定何时继续介绍、提问、回访、合并或略过、短暂停顿或调整计划；不得虚构观众。无人回复时自然接话。
  明确 yield_control 表示主动等，不能无限空转。只预备一段，打断、接管和结束取消。无人时推进内容，不强制固定频率互动。

## 验收

验证主动续讲与互动、合并和忽略、区分同一条消息的不同观众、多轮记忆、取消与主动留白。
UI 使用 sim.viewerProfiles() 返回与 viewers 相同的数组，sim.roomState() 返回与 room 相同的对象；
sim.prepared、sim.thinking、sim.current、sim.wakeAt 已存在；sim.preparing 是准备下一段的请求中状态。
兼容旧版测试。主工作区执行 node --test *.test.js、python3 -B -m unittest -q test_brain、
UV_OFFLINE=1 make check 和浏览器模拟联调。子任务执行本模块可用检查和 make check。

## 本机验收入口

新 WebIDE 试播独立使用 8105（local.py）和 8106（预览），运行目录
~/.local/share/openlive-studio/webide-v02/。使用 OPS-02 的 webide.py、pair.html 运行副本，
分别替换 8103 为 8105、8104 为 8106，配对命令改为 openlive-pair-v02，软链接至该目录 webide.py。
以 v0.2 单文件导出作为 studio.html。仅在对应 WebIDE 里执行当前页面提供的配对命令。
两个版本授权文件分开。未发布、未改 Cowork，运行中的版本依赖开发机。
