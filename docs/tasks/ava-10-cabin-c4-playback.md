# AVA-10 · 雪屋 C4 单段试播

基线 73e6dc23df33014822b1e62cba52b7f28cea9dcc，分支 feat/ava-10-cabin-c4-playback。Mac 负责本单、STATUS.md、prototypes/cabin 下的构建与播放、相关测试和 prototypes/studio/app.js 的场景与字幕绑定，以及 agent.js 离线单章故障恢复。依据 AVA-09 提交 8596ee1 的归档指纹、八句讲稿与母带时序，保留默认五章。只为本机可选独立 HTML 打包已核验视频，禁止提交私人媒体与构建产物。无服务、模型或协议变更。

验收范围包括错片拒绝、逐句字幕、原声互斥、插问、接管、续播、结束与重开、旧五章和跨场景。仅媒体 ended 记完成。

## 使用与复建

用 Chrome 打开专用独立 HTML，默认选中「雪屋 · C4 数字人」。开启「视频原声与问答」，保留「自动运镜」，点击「开始试播」。发送「标签在哪里？」再点「打断」，商品原图与本地预录答复结束后继续 C4。切换到其他场景前先结束试播。默认五章入口仍为「圣诞雪屋 · 格纹围巾」。

参照 prototypes/studio/README.md 准备雪屋素材、scarf.glb、语音环境和构建工具。C4 是可选参数，必须匹配 AVA-09 的完整 SHA-256。使用新的、仓库外的私有输出路径。普通构建不设置 OPENLIVE_C4。只使用已有缓存时，须预先包含八句合成的整段回退旁白，不能只用旧五章缓存。

```sh
umask 077
OPENLIVE_C4="$MOVIE" OPENLIVE_MODELS="$MODELS" node prototypes/cabin/build-studio.mjs \
  "$WEAR" "$HOLD" "$PHOTO" "$PRIVATE_OUT" "$MODELS/avatar.vrm"
```

成片嵌入私人离线文件，普通 HTTP 构建不携带 C4。禁止分发整份 HTML。问答仍走雪屋现有离线规则与预录答复，未实现实时生成。八句字幕仅控制展示，整片完成以实际 ended 为准。首声前视频播放失败可回退旁白，部分播放后失败只提示并跳过，保留回答能力，不重读、不计完成。独立审查后为单章失败补充测试，同时将 C4 限定于可恢复的离线 Agent，保留其他场景的固定讲稿选项。

## Mac 验收

- 原件哈希与 AVA-09 归档相同，FFmpeg 带错误停止完整解码通过。1280×720、25 fps、810 帧、32.4 秒，单声道 48 kHz AAC。七处句间静音覆盖预定停顿。错误文件被构建器拒绝，嵌入视频与输入一致，未进入 HTTP 页面。
- make setup、make check 通过，含根测试 67 项。node --test prototypes/cabin/cabin.test.mjs 通过 18 项，含新增 3 项。Studio 目录 node --test *.test.js 通过 142 项，使用 Studio 环境 python -B -m unittest discover -q 通过 50 项。合计 277 项。git diff --check 通过。
- Chrome 离线实播通过。八句字幕按媒体时钟依次显示。暂停 320 毫秒位置不动，手动切换 3D 后可恢复自动。约 9.038 秒打断，标签镜头与一次旁白后约 9.039 秒恢复。人工接管再交还，最终仅一次完成，原声与答复无并播，32.4 秒结束后无视频节点。重开从头播放，原五章可播，普通键盘和咖啡切换正常。
- 仅做分句时序及播放行为验收。人物相似度、口型自然度与最终主观效果仍由 Owner 评估。
