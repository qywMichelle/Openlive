# SIM-12 · 暮色直播间

基线为 SIM-11 的 b6bb3b0141118435746ff2bb5c8b716899540e68，分支 feat/sim-12-studio-lighting，工作区 .worktrees/sim-12。
Main Agent 负责 prototypes/studio 内 VRM 渲染、舞台样式、本机静态资源及测试和本任务单。复用本地 Three.js、VRM 插件与 Kokoro。
只读取既有语音、导出、试播逻辑。保持原有音频时钟、播放管理和独立单页。无需修改共享协议或新增依赖。

验收时使用同一个样例 VRM 对照画面，检查前景遮挡、轮廓光、字幕、宽窄屏和放大模式。
本机浏览器试播覆盖换模、播放、暂停、打断及资源回退。另跑 Studio 测试和 make check。

## 交接与验收

- 最值得对照的是 prototypes/studio/avatar.js 的灯光和取景逻辑，以及 studio.css 末尾的字幕和前景。
  暖主光、冷侧逆光和天光负责分离头发和夜景，未自带轮廓反光的 MToon 材质增加淡蓝反光。
  线性采样贴图改用多级纹理，减少发丝与衣服在缩小显示时的闪烁。新增轻微侧身和随音量包络变化的点头。
- framing.mjs 按舞台纵横比拉远竖屏机位，小画布提高采样率，绘图缓冲限制在约 220 万像素。
  包含 3D 的旧版前端需要重跑 `npm run build`。直接打开单页仍是原有插画和字幕版。
- index.html、app.js 和 studio.css 增加布景选择与分层，独立的 microphone.svg 随舞台比例调整位置。
  仅在启用语音且已构建 VRM 前端时，local.py 增加两个本机 GET 路径 /dusk.webp、/microphone.svg。
  缺失背景会切回经典星空，缺失麦克风时保留其余图层。经典星空保留新版角色渲染。
- 按 [启动说明](../../prototypes/studio/README.md) 启动，等 3D 就绪后点开始试播。
  说话时切换布景，声音应连续。放大后切到竖屏再按 Esc，确认脸和字幕可见。
  加载无效 VRM 应报告错误并保留当前形象。结束试播后 Ctrl+C 关闭服务。
- 静态背景与矢量麦克风仅作布景，角色由 Three.js 实时渲染。保持音量驱动口型。
  预览采用本机 Kokoro 预合成台词，按音量逐帧驱动同一渲染器，字幕按句展示。24 fps 是导出规格。
  未测实体手机、不同身材的自有模型、独显帧率和新版 Qwen 路径。未调用付费服务。

## 验证结果

- prototypes/studio 下 `npm ci --offline`、`npm run build` 成功。新增 framing.test.js 和 test_speech.py 用例。
  `node --test *.test.js` 通过 134 项，`.venv/bin/python -B -m unittest discover -q` 通过 34 项。
- 工作区根目录 `UV_OFFLINE=1 make check` 通过 Ruff 检查、格式检查及 18 项 pytest。
  `python3 scripts/export_studio.py` 的单页在 Chromium 离线跑通两条问答、复盘、下载和重开，覆盖 320 至 1366 像素宽。
- Chromium + SwiftShader 实际连接 `.venv/bin/python -B local.py --voice kokoro`，验证切换布景期间复用原音频上下文、
  换模和坏文件、横竖屏放大、暂停续播、人工接管、打断后重答、结束与缺图回退。独立复核指出的字幕样式优先级
  和缺图返回 500 均已修复并复测。竖屏麦克风位置再单独以 390×844 检查。

## 原创背景

使用内置 imagegen 生成，原始提示如下。以 WebP 存入 prototypes/studio/dusk.webp。

Use case: stylized-concept
Asset type: actual environment background plate for a real time 3D virtual host, widescreen 16:9, edge to edge, no character, no text.
Draw an exceptionally beautiful original atmospheric anime film background, a cozy high-rise radio studio at blue hour. Eye-level straight-on view from the webcam behind the desk facing a wide picture window. Huge open quiet area in the middle 48% reserved for a separately rendered bust, only soft out of focus sky there. Through the glass, a luminous late sunset city skyline recedes into mist, the last apricot pink streak above the rooftops melting into periwinkle, indigo sky above, long thin wisps of sunset clouds, a tiny crescent moon off to upper right, and delicate pinpricks of stars. City lights below dissolve into elegant colorful round bokeh and depth of field. Window mullions close to the sides only. On the very left a dark walnut shelf with small books, a lush trailing plant and a softly glowing sculptural warm ivory and amber mushroom table lamp. On the far right edge a midnight studio monitor speaker, a trailing vine, and a small beautiful neon tube sign shaped like a tilted ringed planet outlined in ice blue and pink. Light from both edges casts warm peach light from left, cool blue rim light from right. A few soft out of focus hanging filament lights frame the top corners. Lived-in, rich subtle painterly detail at the sides, visible depth of field and controlled bloom like a high budget animated feature still. Clear silhouettes, calm, not cluttered or oversaturated. No central window bar. No person, no face, no animals, no chair, no microphone, no foreground desk in the middle, no monitors in center, no text, no lettering, no logo, no border, no UI.
