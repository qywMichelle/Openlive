# SIM-15 · Product stage

基线 d578d5d865e7cfa7d50726acdef0f0a98a526237。分支 feat/sim-15-product-stage，工作区 .worktrees/sim-15。
Owner 授权本机引入 Blender，验证键盘直播展示、旋转、特写和随口播运镜。只用虚构云雀 75，不生成或上传真人照片。
主检出和 OPS-05、SIM-14 另存。禁止推送、外部付费调用、停用原服务。依赖已合并 Studio v0.7.2。
- 资产子任务写 scripts/build_keyboard.py 和 scripts/keyboard_glb.py，独立制作可复现、可编辑的 Blender 资产。产物放 dist/，不提交。
- Main 负责其余代码和集成，限 Studio 渲染、页面、离线试讲、测试、文档、场景导出与启动。通过本地 GLB 加载，不开放任意地址。
- 约定 GLB 的长度单位为米，中心原点，长边 X、向上 Y、朝观众 +Z，宽约 0.33、高约 0.03、深约 0.14。
  空格键独立节点 Spacebar。演示轴体的字母键独立节点 DemoCap 和下方的轴芯 DemoSwitch。
- 覆盖商品预览、自动与手动镜头、暂停、打断、换场、异常回退。运行 Studio 测试、构建、make check 和浏览器实测。

## 复现与接口

在任务根目录执行以下命令。Studio 依赖、语音和形象安装方法见 prototypes/studio/README.md。
常规机器上只需运行第一行即可生成网页用资产，Blender 是可选的制作工具。

```sh
python3.11 scripts/build_keyboard.py -- prototypes/studio/dist
cd prototypes/studio
npm run build
.venv/bin/python local.py --voice kokoro
```

如需单独生成带相机、三盏灯和桌面的 Cycles 工程，在任务根目录执行
`blender -b --factory-startup --python-exit-code 1 -P scripts/build_keyboard.py -- dist`。
两种方式复用几何。脚本用 Blender 字体或备用路径自绘线条生成键位标志，字形有差别。
本机后台进程无法初始化 Metal，实际交付工程是通过 Blender 桌面界面从标准库 GLB 导入、调好材质视口并保存的版本。
它用于编辑六个部件。没有验证离线 Cycles 出图。网页运行时不依赖 Blender。

local.py 仅在语音模式、前端包与 GLB 同时就绪时向 /api/brain 增加可选 product 字段 cloud75，
且只挂载固定的 /cloud75.glb。无资产时保留原场景。app.js 成功加载后才注册专场；
首次进入未操作的默认离线界面时选中专场并关闭自动弹幕。旧客户端可忽略此字段。
product-cues.mjs 按已播字幕识别镜头；语音进度按各分句的播放时长估计，非逐字时间戳。
仅预定的四段和可核实的同章续讲自动展示商品，其他发言默认切回主播，手动镜头优先。
独立审查中发现的其他商品价格错配、打断丢失镜头、普通场景样式污染和外链限制均已处理。

## 本机验收

- Chrome 打开工作区外层 OpenLive-3D.html，保留自动运镜，点击开始试播，约 37 秒走完四段。
  可暂停、继续、手动切回主播或 360° 旋转，拖动后点击自动运镜恢复跟随。
  单文件含本地小麦 B 与预合成 Kokoro 四段语音，仅用于本机预览，其他话术显示字幕。
  本机打包辅助文件位于任务 dist/preview.py、dist/clips.json，不提交权重和内嵌预览。
- 工作区外层 启动OpenLive-商品.command 用本机 models 加载 Kokoro 和可选形象，离线决策，监听 127.0.0.1:8115。
  与原版 8113 分开。按 Ctrl+C 停服务。沙箱内 TestClient 已验证真实资源与语音，实际端口待桌面启动。
- 本地 OpenLive-3D.html、Cloud75.glb、Cloud75.blend 和 Blender.app 均在仓库外层。
  未上传或公开分发素材。真实人物、场景重建和手部抓取不含在本次验证内。
