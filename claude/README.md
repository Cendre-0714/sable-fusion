# claude — Sable 手机界面审计

零依赖 Node 小程序，检查 DeepSeek 手机融合层关键元素与截图尺寸。

    node claude/audit.mjs          # 默认查 shots/ 下截图（须 390 宽）
    node claude/audit.mjs claude   # 指定截图目录

全部通过退出码 0，有失败退出码 1，可挂 CI。
