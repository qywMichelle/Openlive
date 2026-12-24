# SIM-06 直播间文字小助手

基线 main 7d1ca74fc4da8b9907e98928d98d746c38a1771b，分支 feat/agent-v04，../openlive-agent-v04。
只读输入为 SIM-05 未提交工作区副本、OPS-03 适配器。Main 写入本工作区 prototypes/studio、本单、
个人 WebIDE v0.3 入口的试播页面和上游地址，更新 main 的 STATUS.md。保持其他工作区、保活和 Cowork 不变。
不调用真实付费 API。功能只在模拟直播间发文字，默认开启，可关闭。风险是重复回应或错误归因。

## 协议与迁移

浏览器排队与文字发布由 AgentSimulation 统一执行。每条回复关联 1–20 个同一问题仍待答的编号，
排除当前、预备及同批主播口播和人工接管的编号。小助手不占字幕，不作为观众产生新弹幕。
ChatHelper 本地匹配公开商品参数和知识卡，重复问题优先，待答达到 10 秒后尝试补答。
AgentSimulation.observation 可选 chat_helper，含 eligible（可委派的待答编号）及 recent（最近文字回执）。
relay/app.py 校验，worker.py 仅在该字段存在时向 DeepSeek 提供 reply_in_chat(text,reply_to)。
旧网页和关闭小助手的页面不带此字段。先启动兼容旧协议的 8109 服务，验证后更新 8108 个人预览；
旧网页可继续使用原协议。额外模型调用为零。OPS-03 授权文件与启动命令不变。
验收含多观众、重复与遗漏、抢答、频率、迟到结果、人工接管、关闭、模型替身、打包和浏览器。

## 个人预览与验证

- 8108 保持原入口，沿用 OPS-03 的 webide-v03 私有目录、授权和 openlive 命令。适配器的上游端口及
  Origin 从 8107 改为 8109，单文件在 desk.js 后加入 helper.js。新会话为 webide-v04、direct-v04。
  原适配器和页面备份后缀 .sim05，direct-v03 保留 8107。旧页面刷新会重置模拟场次。
- 独立审查复现的非问句阻塞、复合问题只答一半、主播漏标编号与文字冲突已补回归。
  Node 80 项、Python 24 项、UV_OFFLINE=1 make check（含 pytest 10 项）通过。
  Chromium 验证了 320–1440 布局、开关、模拟服务联调、远程入口和离线单文件的重复与超时补答。
  未使用真实模型或外部发弹幕接口。短文本识别有局限，不保证每个问题都能识别。
