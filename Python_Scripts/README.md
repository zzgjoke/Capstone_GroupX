# Python_Scripts（模板目录 · 角色脚本索引）

本目录保留课程模板说明；按分工方案，R1 不写复杂业务代码，其余脚本随各角色目录独立存放并可单独运行（不跨角色导入）：

| 角色目录 | 脚本与入口 | 说明 |
| --- | --- | --- |
| [`R1_CAD_Process/tools/`](../R1_CAD_Process/tools/) | `generate_factory_dxf.py`、`verify_layout_geometry.py`；入口 `run_r1.py` | CAD 生成与几何校验，不写复杂业务代码 |
| [`R2_DataExtract_PathPlanning/scripts/`](../R2_DataExtract_PathPlanning/scripts/) | `extract_factory.py`、`dxf_to_csv.py`、`astar_core.py`、`road_astar.py`、`process_optimizer.py`；入口 `run_r2.py` | DXF→CSV 数据提取 + 兼岗 B：路网 A* 与路径平滑 |
| [`R3_DataOrg_Dispatch/scripts/`](../R3_DataOrg_Dispatch/scripts/) | `data_model.py`、`csv_to_mes_json.py`、`multi_agv_dispatch.py`、`astar_core.py`、`schedule_optimizer.py`、`warehouse_optimizer.py`；入口 `run_r3.py` | CSV→MES JSON + 兼岗 C：多车调度（路口冲突/等待）与优化器 |
| [`R4_MQTT/scripts/`](../R4_MQTT/scripts/) | `mqtt_agv_bridge.py`、`mqtt_broker.py`、`mqtt_simulator.py`、`mqtt_processor.py`、`alarm_replan.py` 等；入口 `run_r4.py` | MQTT 主题规范落地、任务/状态/位置发布订阅、告警重排 |
| [`R5_Pipeline_Dashboard/`](../R5_Pipeline_Dashboard/) | 入口 `run_all.py`；`Capstone3/scripts/` 14 个核心脚本；站点 JS 模块 `app.js`、`twin-bridge.js`、`core/`、`modules/` | 端到端管道、MQTT 集成、2D/3D 看板与 AI 自动验收 |

依赖：统一写在 `R5_Pipeline_Dashboard/Capstone3/requirements.txt`；各角色 README 列明自身所需库与测试命令。新增脚本请放在所属角色目录内并同步补充该角色测试。
