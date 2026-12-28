# Documentation 文档索引

仓库顶层只保留 `CAD_Models/`、`Python_Scripts/`、`Output_Data/`、`Documentation/` 四个分类目录与根目录 `README.md`；各角色内容按分类归入对应目录下的 `R*_` 子目录。

| 文档 | 说明 |
| ---- | ---- |
| [成员分工与WBS.md](成员分工与WBS.md) | 5 人角色分工表、11 项 WBS 任务与工时估算、4 个里程碑、仓库协作账号 |
| [5人分工与任务落点方案.md](5人分工与任务落点方案.md) | 主岗 R1–R5 + 兼岗分工表、四任务 × 角色落点表、约束说明 |
| [角色内容映射总表.md](角色内容映射总表.md) | 原项目内容 → 分类目录下的角色落点逐项映射、交付物与测试落点、排除项 |
| [仓库结构与独立运行说明.md](仓库结构与独立运行说明.md) | 最终仓库目录树、各角色一键/分步命令、隔离验证结果与已知边界 |
| [gitignore模板.txt](gitignore模板.txt) | 原仓库根目录 `.gitignore` 的内容留档（模板要求根目录不放 `.gitignore`；需要时复制到本地根目录并重命名为 `.gitignore`） |

各角色文档（均位于 `Documentation/R*_*/`；R5 另保留在独立工程内）：

| 角色 | 文档 |
| --- | --- |
| R1 | [`R1_CAD_Process/README.md`](R1_CAD_Process/README.md)、[`工艺流转说明_两个零件.md`](R1_CAD_Process/工艺流转说明_两个零件.md)、[`几何校验记录.md`](R1_CAD_Process/几何校验记录.md)（同目录另有 `.docx` / `.json`） |
| R2 | [`R2_DataExtract_PathPlanning/README.md`](R2_DataExtract_PathPlanning/README.md) |
| R3 | [`R3_DataOrg_Dispatch/README.md`](R3_DataOrg_Dispatch/README.md) |
| R4 | [`R4_MQTT/README.md`](R4_MQTT/README.md)、[`MQTT主题规范.md`](R4_MQTT/MQTT主题规范.md) |
| R5 | [`R5_Pipeline_Dashboard/README.md`](R5_Pipeline_Dashboard/README.md)（指针）；完整文档位于 `Python_Scripts/R5_Pipeline_Dashboard/README.md`、`Capstone3/README.md`、`NEXUS_GEARWORKS_README.md` |
