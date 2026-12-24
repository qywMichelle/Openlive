# SIM-05 — OpenLive Agent v0.3

基线 main 7d1ca74fc4da8b9907e98928d98d746c38a1771b。读 ../openlive/AGENTS.md 和 docs/tasks/agent-v02.md。
只读输入为未提交的 ../openlive-agent-v02/prototypes/studio 镜像，子任务各自独立分支，按独占文件交接。
禁止推送、发布、真实付费模型测试、修改 v0.2 与既有服务。风险中等，联网和额外推理须默认关闭。
目标：没有新问题时不反复答旧弹幕，丰富可讲的选品与知识，额外 Tool Agent 观察并提前检索资料。
所有工作区先 git status -sb。

## 范围
- Main ../openlive-agent-v03 feat/agent-v03 集成、agent.js、调度、worker.py 主播提示词、relay/app.py、测试、文档、私人预览。
- Tools ../openlive-agent-v03-tools feat/agent-v03-tools 仅写 prototypes/studio/{library.js,library.test.js}。
- UI ../openlive-agent-v03-ui feat/agent-v03-ui 仅写 prototypes/studio/{app.js,index.html,studio.css}。
- Provider ../openlive-agent-v03-provider feat/agent-v03-provider 仅写 prototypes/studio/{local.py,research.py,test_research.py}。

## 协议
1. library.js 同时提供浏览器全局和 CommonJS 导出的 StudioLibrary 对象，纯同步 API：
StudioLibrary.products(topic) 返回 {A:'原描述',B:'原描述',C:'名称，模拟价 199 元，...', ...}，保留原 A/B 完整字符串，
每个场景补齐至 6 个差异化商品，关注配列、便携、办公、游戏或不同萃取方式等，价格明确。每条最多 85 字。
StudioLibrary.search(topic, query) 返回至多 3 条 {title,text,product?} 命中，商品 product 为 'A' 等，其他是选购、场景、示范与知识卡，
title 最长 30，text 最长 140。匹配中文自由文本，可处理预算/需求、比较、术语，无关查询返回 []。本地模拟资料。
2. Main 新增 Tool Agent。独立于主播的本地预检索默认开启，并允许额外的在线助理与百科，按下列协议。
UI 调用 new AgentSimulation(scene,auto,goal,decide,assist)，第五参为 null 或 async (payload,signal)=>response。
仅在 DeepSeek 模式且至少一个额外选项开启时传 assist。前端实现 POST ./api/research ，复用 headers 和 signal，超时不超过 27 秒。
body 为 {...payload,smart,web}。payload 恒为 {topic,messages:[{id,text}]}，最近 1–8 条新弹幕，id 正整数，text 最长120。
smart=true 表示用一次独立的 DeepSeek 分析，无 smart 则由规则判断；web=true 才允许用预设的公开关键词检索中文维基百科。
GET ./api/brain 额外返回 research:true 表示可选附加功能可用，旧服务隐藏开关。关闭时不调用附加服务。
3. Provider 在 local.py 的 127.0.0.1:8107 上加上述接口，host/origin 保护与 decide 一致。research.py 实现独立于主播的检索决策。
同批至多一次 LLM，使用 worker.complete，降级或非 smart 用阈值/关键词。只选有提前查资料价值的评论，合并相似话题。
最多一次固定中文维基百科请求，禁止发送弹幕/观众身份，固定话题白名单与来源、短超时、小缓存、无重定向、无凭据与原始日志。
不信任模型、百科或消息返回的内容。禁止触发其他动作。接口返回 {suggestions:[{query, ids, hits}],notice}，
最多 3 个建议，query <=60 字供浏览器用 library.js 搜，ids 对应被选消息ID，hits 为最多 2 个百科 {title,text,url}，text<=160，
URL 必须为 https://zh.wikipedia.org/wiki/ 下的文章。notice 是可空的简短降级提示。仅用本地替身自动测试。
4. UI 在 simulation.js 后、agent.js 前加载 library.js，不改变 const headers 定义（OPS 依赖），支持离线页。
sim.research 数组按时间由旧到新，每项 {query,ids,source,hits:[{title,text,url?,product?}]}，source 是短中文来源，
sim.researchStatus 为中文状态字符串。sim.products 为 {A:描述,...}。实现清晰的资料页签查看来源、关联弹幕 ID、内容和商品库。
两种新选项须在开播前显式选择，默认关闭，说明费用和网络范围。保留原交互与窄屏，测试可用独立 mock。
5. Main：observation 增加 research（近期待答资料）、catalog、covered 等，兼容旧版；主播可主动 search({query})。
先升级校验和提示词，再启用页面。私人 WebIDE 独立 8108，经配对仅开放原有白名单与 /api/research，Cowork 不变。
## 验收
主工作区执行 node --test *.test.js、python3 -B -m unittest discover、UV_OFFLINE=1 make check 和浏览器模拟联调；
子任务执行相关测试和 make check。覆盖多用户、取消、无新弹幕、预检索失败降级和稳定边界。

## 集成与人工验收

- 集成目录 ../openlive-agent-v03/prototypes/studio。已复制三方交接文件，后续修正以集成目录为准。
  上下文新增字段只在新版页面发送。worker 通过 catalog 判断是否启用 search，旧版继续用原协议。
  已处理独立审查发现的旧弹幕、预备发言重复、检索归属与重复调用风险。文本相似度仍可能误判。
- OPS-02 个人预览在 ~/.local/share/openlive-studio/webide-v03/。从 ../openlive-webide/scripts/ 复制
  webide.py 和 pair.html。将上游端口和 Origin 改为 8107，预览端口改为 8108，保留配对、Host、Origin 校验，
  POST 路径白名单限 /api/decide 和 /api/research。页面版本 v0.3，配对程序为指向新脚本的 openlive-pair-v03。
  studio.html 内嵌样式和 SVG，脚本顺序为 simulation、library、desk、agent、app。服务只监听回环。
- 关闭自动弹幕，按 README 体验预查，答完后观察新环节和待场，继续发新问题验证唤醒。
  测试使用本地模型替身，真实推理体验由 Owner 自行启用。百科实测遇到 HTTP 403，已验证降级与冷却。
