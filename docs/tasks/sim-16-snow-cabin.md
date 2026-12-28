# SIM-16 · 圣诞雪屋试戴

分支 feat/sim-16-snow-cabin，工作区 .worktrees/sim-16，基线 d578d5d865e7cfa7d50726acdef0f0a98a526237。
独立试播原型，复用主线 Studio 的 Kokoro 和 Three.js 版本。用户提供人像、单角度商品 AVIF，希望模拟圣诞雪屋、围巾讲解和展示。
- 主任务只写 prototypes/cabin、此任务单、STATUS.md 和本地忽略产物。独立于键盘版，不合并未完成分支。
- 商品建模限 scripts/cabin_scarf.py，产物 dist/scarf.glb，外形根据可见图案和流苏重建，明确示意。无真人训练、品牌背书、价格或材质保证。
- 图片、声音、网页成品及原始素材不提交。独立审查，自动测试，Chrome 核验播控、切镜、模型与原图。

## 本地复现

从此工作区根目录运行。沿用 Studio 的 Python 3.11、Kokoro、Three.js 和 esbuild，安装方法见 prototypes/studio/README.md。
如使用已有的受信任模块目录，可把 OPENLIVE_MODULES 设为绝对路径。
ASSETS 指向本机仓库外层的素材目录，PRODUCT 指向单张商品 AVIF。
两张场景图来自内置 imagegen，提示保存在本机 OpenLive-SnowCabin-prompts.md。
本次布景和原图特写坐标针对这套照片，替换素材时需在 display.js 校准窗格、视角和特写。

```sh
python3.11 -B scripts/cabin_scarf.py
prototypes/studio/.venv/bin/python -B prototypes/cabin/narrate.py "$ASSETS/models" dist
node prototypes/cabin/build.mjs "$ASSETS/OpenLive-SnowCabin.png" "$ASSETS/OpenLive-SnowCabin-Show.png" "$PRODUCT" "$ASSETS/OpenLive-SnowCabin.html"
node --test prototypes/cabin/cabin.test.mjs
```

## 验收与边界

- 打开本地 HTML，按开始试播播五个镜头，使用音频时钟驱动字幕和切换。点击章节可定位，原图区两次特写取自内嵌 AVIF。
- 查看 3D 会暂停讲解。拖动改变视角，滚轮缩放，双击恢复正面。模型含颈圈、双垂片和两组流苏共五个网格，来自示意尺寸和程序织纹，单图无法推断准确版型。Blender 可导入 GLB。
- 录制视频从第一个镜头开始，仅录画布与合成旁白，静音只影响监听。录制时保持页面可见，离开会取消录制。Chrome 本机导出 WebM。
- 录制首版后独立审查指出初始化与切页竞态。修复时把录制会话创建移到首次等待之前，增加播放请求失效处理、后台取消与失败释放。最终版实测播放、手动暂停和从头开始。切后台及快速连击未实机复测。
- 成片由录制画面与本地原始 WAV 编码，1600×900、30 fps、H.264/AAC、46.30 秒。与网页共享镜头及音频，录制和手动操作控件不入画。
- 未制作可实时驱动的人体、唇形或手部骨骼。人物为两张合成场景，手持和试戴仅作效果参考，无授权背书或实物鉴定含义。

## Owner 追加 · 接入 Studio

继续同一 SIM-16，扩展范围至 prototypes/studio 的场景注册、离线决策、语音、舞台、固定首页可选加载及测试。
复用已有 Simulation、AgentSimulation 和 VoiceOutput。雪屋加入同一个场景菜单，支持弹幕选镜、手动固定镜头、暂停、打断、人工接管与复盘。
主检出与其他工作区保持不动，不改原有端口。交付可双击 Studio HTML，另在本机服务启用按需 Kokoro。

### Studio 雪屋试播

先生成 scarf.glb 并在 Studio 安装依赖、执行 npm run build。下列命令在任务根目录执行。OPENLIVE_PYTHON 可指向共享 Studio 虚拟环境中的 Python，默认使用任务内环境。

```sh
OPENLIVE_MODELS="$ASSETS/models" node prototypes/cabin/build-studio.mjs "$ASSETS/OpenLive-SnowCabin.png" "$ASSETS/OpenLive-SnowCabin-Show.png" "$PRODUCT" "$ASSETS/OpenLive-Studio.html"
```

生成 prototypes/studio/dist/cabin.html 与独立可打开的 OpenLive-Studio.html。省略 OPENLIVE_MODELS 时重用 dist/studio-clips.json，并检查讲稿和回复是否齐全。独立文件含五段讲解和常见回复，未收录的发言显示字幕。使用本机外层启动OpenLive-雪屋.command 可从共享 models 加载 Kokoro 并按需合成。标准模型路径下也可在 Studio 目录运行 .venv/bin/python local.py --voice kokoro --cabin。服务仅监听 127.0.0.1 的 8116 端口，未启用在线模型。保留旧的启动入口。

Chrome 实测离线版弹幕“标签在哪里？”切至原图标签、完成回复后回试戴。Node 测试覆盖镜头优先级、打断后语音片段偏移、五段讲解和问答。服务端实测使用 TestClient 请求首页、脚本、能力与语音接口，Kokoro 正常返回音频和结束标记。当前执行环境禁止绑定端口，启动器未完成浏览器端到端验证。两版均为本地试播，无外部平台推流。

### 动态主播

Owner 反馈照片没有嘴部和手部动作。范围追加 Studio 的 avatar.js、gestures.mjs 与测试。生成离线包时，在 build-studio.mjs 的输出路径后再传入 "$ASSETS/models/avatar.vrm" 作为最后一个参数，才会把可信的本地 VRM 嵌入个人试播文件。不可公开分发该文件。模型说明见 prototypes/studio/README.md。实时版本仍从本机读取 VRM。

- 雪屋默认分屏，点击“动态主播”切换。左侧是试戴图、手持图、3D 围法或原图细节，右侧是独立的 VRM 1 小麦。原来的静态试戴人物没有绑定骨骼，手势不抓取商品。
- 使用当前播放的语音能量和频段估计 aa、oh、ih 表情权重，并非逐音素对齐。暂停时嘴部收合，保持当前手势。无音频时不张嘴。VRM 1 按讲解与镜头驱动上臂、前臂、手腕和手指，VRM 0 沿用原姿势。
- Chrome 离线实测加载、试播、商品镜头切换、手部抬起与暂停。只读审查未发现阻断项。缩小手臂幅度并增加旋转插值，字幕讲解也能触发手势。节点测试覆盖口型权重和肘部弯曲范围。

### 暂缓部署人物模型

本轮按 Owner 意见不安装、不启动新模型。范围为 prototypes/cabin 下的本地口播素材与浏览器播放逻辑、Studio 对应控件和播放接口。使用原声视频保留实拍的表情手势，不对静态照片伪造实时动作。只有完整匹配雪屋讲稿章节时播放，弹幕和人工发言沿用原路径。试播中禁止更换素材。

在任务根目录运行以下命令，沿用已有 dist/studio-clips.json 导出五段排练音频与拍摄单，无需启动推理服务。

```sh
python3.11 -B prototypes/cabin/recording_kit.py "$ASSETS/雪屋口播素材"
```

在 Studio 雪屋的「本地口播视频」中选章节并选择带原声的 MP4 或 WebM。每段可单独绑定、替换或移除。视频保存在当前页面内存，刷新后清除。保持语音开启，通过自动运镜播放对应原声视频。手动切镜保留视频原声，返回自动运镜可见视频。若视频本身静音则本段也静音。字幕由脚本按视频时长估算，未做转写或内容识别。中途打断按整段算，未完整播放的章节可能从头重播。
- Simulation 向 voice.play 额外传入 turn，默认语音播放器忽略该参数。仅雪屋包装器按章节名和完整台词匹配。视频未开始前播放失败时回退原讲解，已经开始后卡住则停止播放并走原语音中断流程。复核发现首字前解码卡住可能残留声音，已加清理与回归测试。
- Chrome 使用原雪屋成片的 8.8 秒测试片段验证绑定、暂停、切标签保留视频原声模式、恢复、打断切回合成旁白和清除素材。未用真人视频验证口型，没有将照片生成人物动画。
