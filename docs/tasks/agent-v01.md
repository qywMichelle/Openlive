# SIM-03 — OpenLive Agent v0.1

基线为本地 main 7d1ca74fc4da8b9907e98928d98d746c38a1771b，已离线 make check。
原型以只读的 ../openlive-studio-brain/prototypes/studio 的 SIM-02 文件快照为输入，独立交付完整原型。
读取 main 的 AGENTS.md、STATUS.md、docs/decisions/0002 到 0008。未合并功能用模拟对象隔离。
风险中等，禁止部署、真实模型调用、改动原试播、密钥或既有服务。

## 范围与验收

Main 在 feat/agent-v01 负责协议、浏览器 Runtime、离线 Brain、集成、测试和说明。
UI 子任务在 feat/agent-ui 只改 prototypes/studio/{index.html,app.js,studio.css}。
Provider 子任务在 feat/agent-provider 只改 prototypes/studio/{worker.py,relay/app.py,test_brain.py}。
三份工作区分别为 ../openlive-agent-{v01,ui,provider}。子任务仅交付独占文件，Main 对照快照复制集成。
先保留固定模式与旧 line 接口，先接收新版协议再启用新版客户端。旧版本未升级时只能离线使用新功能。

- 给出直播目标后自主安排和调整计划，观察并选择回应、管理场次记忆，批量调用与等待。
- 模拟键盘比较，含追问、打断、暂停、人工接管与交还。显示目标、计划、场次记忆、公开决策摘要和工具回执。
- 人工优先，过期提议丢弃，模型失败需有可见提示。离线可直接使用，在线显式选择，凭据留在开发机。
- 使用 node --test *.test.js、python3 -B -m unittest -q test_brain、UV_OFFLINE=1 make check、
  本地浏览器验证与独立审查。无 TTS、推流、跨场记忆。

## SIM-03 协议

浏览器 POST ./api/decide，沿用 X-OpenLive 与 SSO，JSON 请求直接是 observation。
{topic,goal,time,plan,done,memory,history,pending,messages,changes,speaking,results,products,reason}。
time 为模拟秒，plan 为全部环节标题数组，done 为已讲完标题数组，memory 为自由文本，
history 最近实播，pending 待答数量，messages 为弹幕样本 [{id,author,text,...}]，changes 为变化摘要，
speaking 为正在播的内容或 null，results 是工具回执，products 是可查商品 ID 数组，reason 为唤醒原因。
响应 {summary:简短公开行动摘要,calls:[...]}，1–6 个调用，平铺参数，按数组位置关联结果。
{name:"update_plan",steps:["开场","..."]} 1–8 个不重复标题各最多 32 字，包含保留的已完成项。
{name:"update_memory",text:"..."} 替换整份场次记忆，最多 800 字。
{name:"speak",text:"...",reply_to:[1,2],step:"..."} 最多 180 字，一次最多一条发言。
reply_to 可省，数字弹幕 ID 数组。step 可省，只有要完成计划环节才填对应标题，播完自动标记。
{name:"get_product",id:"A"} 或 {name:"get_chat_messages",limit:10} 1–20，取结果后再决策。
{name:"yield_control",wake_after:5} 单位秒，1–30。{name:"request_human",reason:"..."} 暂停并提示。

## 集成与验收记录

- 另提供 prototypes/studio/local.py，受信单人开发机可在 127.0.0.1:8103 直连，不依赖 Cowork。
  沿用现有 FastAPI 和 Uvicorn 依赖。来源、主机、静态资源按白名单检查。打断后的替代请求等旧请求释放。
- messages 对相同问题给出 count 与 ids，最多合并 20 条。request_human 可用 reply_to 指定移交消息，
  从待答队列移出，聊天记录仍保留。get_chat_messages 每批最多一次，get_product 可按 ID 分别调用。
- 已解决独立审查发现的重复答题、重复转人工、续讲进度、查询覆盖等待、旧推理占用本地入口问题。
- Node 27 项、Python 原型 12 项、make check 的 10 项 pytest 和 Ruff 均通过。
  Chromium 在 320–1440 像素宽度试播，验证离线场景、固定讲稿、接管与交还。
  本机 HTTP 联调用模拟模型应答验证两步查询、讲解和转人工。另以真实 DeepSeek 验证目标、记忆、批量查询和对比。
  Cowork 已更新至 1.0.5，仅自己可见。尚未验证长期稳定性。
- 线上复测发现过渡语与对比台词可能重叠。现允许单独提交一条待播台词，切断时同时取消。
  同批查询存在时，发言视为过渡语，不消费问题或完成计划。新增四条回归测试。
- 验收见 prototypes/studio/README.md。优先看 agent.js 中的 receive、execute 和 finish。
