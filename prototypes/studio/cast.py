"""Optional, version-pinned VRMs for the local Studio. See README for the terms."""

AVATARS = "https://raw.githubusercontent.com/hirokazuniimoto/virtual-avatar-sdk/114d4336e0ac36bf9c2297b0a93ad7604b13704b/assets/avatars"
SAMPLES = "https://raw.githubusercontent.com/vrm-c/vrm-specification/94e82dd346fa6cf0337c4421728640e5252dd38e/samples"

# Key, display label, source and SHA-256. The default avatar stays in avatar.vrm.
CAST = {
    "sample-a": (
        "短发 · A",
        f"{AVATARS}/AvatarSample_A.vrm",
        "2a0ccd84880b03d7b65503d8b6287f7a97f3bb4fab70a5fd0a47b433c97827f5",
    ),
    "sample-c": (
        "运动 · C",
        f"{AVATARS}/AvatarSample_C.vrm",
        "6ad4acb74c2ea91b46a2c6755243efd9da4e0857635b659acd55d0de5832330a",
    ),
    "twist": (
        "长发 · Twist",
        f"{SAMPLES}/VRM1_Constraint_Twist_Sample/vrm/VRM1_Constraint_Twist_Sample.vrm",
        "12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2",
    ),
}
