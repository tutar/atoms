# 用 atoms.json 统一不同技术栈的启动方式

基础镜像提供 Node.js、Python、SQLite 和构建工具。Agent 在所属 Demo 的环境内自由组织工程、安装依赖、启动和验证服务。平台根据 /workspace/app/atoms.json 中的启动命令、端口和就绪路径恢复应用，安装和构建步骤按需声明。所有应用命令仅在对应 Demo 的隔离环境内运行。
