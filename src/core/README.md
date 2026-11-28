# 可移植的核心模块

- `completion/` 是独立的补全引擎，可单独复制使用，见[使用说明](completion/README.md)。
- `tabs/` 定义标签模型、块体语法和顺序操作，使用相邻的 `markdown/` 识别围栏；移植标签解析时一起复制这两个目录。

这些模块不依赖 DOM、CodeMirror 或 Obsidian，按 MIT 协议使用。整篇笔记的定位与回写在 `src/workspace/`，不属于块体 API。
