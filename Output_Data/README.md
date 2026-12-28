# Output_Data（模板目录 · 角色输出索引）

本目录保留课程模板说明；各角色的运行结果与数据快照按角色归档，随角色目录一起独立可复核：

| 角色目录 | 主要输出 |
| --- | --- |
| [`R1_CAD_Process/Documentation/`](../R1_CAD_Process/Documentation/) | `几何校验记录.md`、`几何校验记录.json`（10 项 PASS、SHA-256、时间戳、复现命令） |
| [`R2_DataExtract_PathPlanning/Output_Data/`](../R2_DataExtract_PathPlanning/Output_Data/) | `workstations.csv`（20）、`agv_nodes.csv`（38）、`agv_edges.csv`（37）、`factory_data.extracted.json`（原始提取快照）、`factory_data.json`（富化样例）、`road_route_demo.json`、`road_route_conv_to_whb.json` |
| [`R3_DataOrg_Dispatch/Output_Data/`](../R3_DataOrg_Dispatch/Output_Data/) | `map.json`、`tasks.json`（12 任务）、`dispatch_plan.csv`（12 行）、`dispatch_trajectory.csv`（179 行）、`dispatch_summary.json`（冲突 0）、`schedule.csv`（32 行）、`warehouse_sequence.csv`（12 行）、数据模型与工艺路线快照 |
| [`R3_DataOrg_Dispatch/runtime/`](../R3_DataOrg_Dispatch/runtime/) | `optimization_summary.json`、`schedule_result.json`、`warehouse_result.json` |
| [`R4_MQTT/runtime/`](../R4_MQTT/runtime/) | `mqtt_agv_demo_result.json`（4 任务/30 状态/40 位置）、`optimization_summary.json`、`state.json`、`replan_result.json` |
| [`R4_MQTT/Output_Data/`](../R4_MQTT/Output_Data/) | `sensor_log.csv`（312 行）、`replan_log.csv`、重排后的工艺/排程 CSV、`factory_data.json` |
| [`R5_Pipeline_Dashboard/Capstone3/Output_Data/`](../R5_Pipeline_Dashboard/Capstone3/Output_Data/) | 全链路 `factory_data.json`、`process_plan.csv`、`schedule.csv`、`warehouse_sequence.csv`、`sensor_log.csv`、`replan_log.csv`、`validation_report.txt`（PASS=54 WARN=0 FAIL=0）、`Capstone3_Report.pdf`、`digital_twin_demo.mp4`、`Peer_Review_Form.md` 等 |
| [`R5_Pipeline_Dashboard/Capstone3/Deliverables/`](../R5_Pipeline_Dashboard/Capstone3/Deliverables/) | 交付物副本与 `cad_live_preview.png` |
| [`R5_Pipeline_Dashboard/exports/`](../R5_Pipeline_Dashboard/exports/) | 站点导出的齿轮箱/紧固件 DXF 与渲染 PNG 样例 |

说明：数据文件应附简要说明并随角色测试校验字段契约；不提交本机缓存与临时日志；JSON 中历史字段（如原始采集来源）可能保留课程环境路径，新增输出一律使用相对路径或角色内路径。完整映射见 [`Documentation/角色内容映射总表.md`](../Documentation/角色内容映射总表.md)。
