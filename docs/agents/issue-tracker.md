# Issue tracker

使用 gh 管理 tutar/atoms 的 GitHub Issues，需求规格和实施任务分别建单。
用 gh issue create、view、list、comment、edit、close 创建、查看、列出、评论、更新和关闭任务。
关闭前记录处理结果。优先使用 GitHub 子任务和依赖关系，无法使用时在正文标记 Part of #编号 和 Blocked by: #编号。
所有阻塞任务关闭后才能认领。

## Pull requests as a triage surface
**PRs as a request surface: no.**

## Wayfinding
使用 wayfinder:map 标记主任务，子任务按类型标记 wayfinder:<type>。
按顺序认领首个未分配、未关闭且无阻塞的子任务，先分配给自己。
完成后评论结论、关闭子任务，并将摘要和链接写回主任务的 Decisions so far。
