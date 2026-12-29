"""Export the existing offline narration as separate rehearsal tracks. No inference."""

import base64
import json
import sys
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
GESTURES = [
    "看向镜头，右手轻捏领口的围巾边缘。讲到绕一圈时，沿领口向侧面轻轻理顺。",
    "双手从两侧托起围巾，在胸前展开。留出下巴到围巾之间的空隙，再用指尖沿红线移动。",
    "身体略向侧面转，扶住较短的一端。另一只手放开长端，让流苏自然垂下。",
    "先展示完整下摆，再将标签靠近镜头。手指停在标签旁，给文字留出对焦时间。",
    "将浅色格纹翻到外侧，轻搭肩头。看向镜头，问完最后一句后自然停顿。",
]


def export(folder):
    show = json.loads((HERE / "show.json").read_text())
    clips = json.loads((HERE.parents[1] / "dist/studio-clips.json").read_text())
    folder.mkdir(exist_ok=True, parents=True)
    guide = [
        "# 圣诞雪屋围巾试播 · 拍摄单",
        "",
        "五段可以分开拍。优先试拍第一段，建议横屏 16∶9，镜头与眼睛齐平，双手和围巾留在画内。",
        "先听同名 WAV 熟悉节奏。实拍时按台词自然说话，保留收音。录制时关掉参考音频，避免重声。",
        "导出带原声的 MP4 或 WebM。每段实际时长可以不同，字幕根据讲稿和视频长度估算。",
        "",
        "在 OpenLive-Studio.html 展开「本地口播视频」，选章节和文件，开启语音、自动运镜后试播。",
        "页面刷新会清除选择。没有对应视频的章节会自动沿用原讲解。",
    ]
    for i, ((name, _, lines), action) in enumerate(zip(show, GESTURES, strict=True), 1):
        title = f"{i:02d}-{name}"
        segments = [json.loads(row) for row in clips["".join(lines)].splitlines()]
        rate = segments[0]["rate"]
        with wave.open(str(folder / f"{title}.wav"), "wb") as wav:
            wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
            for segment in segments:
                if segment.get("done"):
                    break
                if rate != segment["rate"]:
                    raise ValueError("Sample rates differ")
                wav.writeframes(base64.b64decode(segment["pcm"], validate=True))
            length = wav.tell() / rate
        guide.extend(["", f"## {title} · 参考时长 {length:.1f} 秒", "", *lines, "", action])
    (folder / "拍摄单.md").write_text("\n".join(guide) + "\n", encoding="utf8")


if __name__ == "__main__":
    export(Path(sys.argv[1]))
