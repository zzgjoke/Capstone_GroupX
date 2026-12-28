# Output_Data（输出目录 · 按角色归档）

本目录只存运行结果与数据快照，并按角色分子目录，随角色脚本一起独立可复核。R1 的几何校验记录按交付物性质归档在 `Documentation/R1_CAD_Process/`，不在本目录重复存放。

| 角色子目录 | 主要输出（相对本目录） |
| --- | --- |
| `R2_DataExtract_PathPlanning/` | `workstations.csv`（20）、`agv_nodes.csv`（38）、`agv_edges.csv`（37）、`factory_data.extracted.json`（原始提取快照）、`factory_data.json`（富化样例）、`road_route_demo.json`、`road_route_conv_to_whb.json` |
| `R3_DataOrg_Dispatch/` | `map.json`、`tasks.json`（12 任务）、`dispatch_plan.csv`（12 行）、`dispatch_trajectory.csv`（179 行）、`dispatch_summary.json`（冲突 0）、`schedule.csv`（32 行）、`warehouse_sequence.csv`（12 行）、`process_plan.csv`、`factory_data.json`、`workstations.csv` / `agv_nodes.csv` / `agv_edges.csv`；`runtime/`：`optimization_summary.json`、`schedule_result.json`、`warehouse_result.json` |
| `R4_MQTT/` | `factory_data.json`、`sensor_log.csv`（312 行）、`replan_log.csv`、`process_plan_replanned.csv`、`schedule_replanned.csv`；`runtime/`：`mqtt_agv_demo_result.json`（4 任务/30 状态/40 位置）、`optimization_summary.json`、`state.json`、`replan_result.json` |
| `R5_Pipeline_Dashboard/` | [README.md](R5_Pipeline_Dashboard/README.md)（指针：R5 交付物随完整工程位于 `Python_Scripts/R5_Pipeline_Dashboard/` 下的 `Capstone3/Output_Data/`、`Capstone3/Deliverables/` 与 `exports/`） |

说明：数据文件应附简要说明并随角色测试校验字段契约；不提交本机缓存与临时日志。新增输出一律使用仓库相对路径（如 `Output_Data/R2_DataExtract_PathPlanning/...`、`Output_Data/R4_MQTT/runtime/...`）；历史 `factory_data.json` 中可能保留原始课程环境 `source_dxf` 元数据记录。完整映射见 [`Documentation/角色内容映射总表.md`](../Documentation/角色内容映射总表.md)。
