# Python_Scripts（脚本目录 · 按角色归档）

本目录只存脚本、工具与测试，并按角色分子目录；每个角色均可独立运行，不跨角色导入。R1 不写复杂业务代码，其余角色脚本随各自子目录独立存放：

| 角色子目录 | 入口与脚本（相对本目录） | 说明 | 角色文档 |
| --- | --- | --- | --- |
| `R1_CAD_Process/` | `run_r1.py`；`tools/generate_factory_dxf.py`、`tools/verify_layout_geometry.py`；`tests/test_r1_layout.py` | CAD 生成与几何校验，不写复杂业务代码 | `Documentation/R1_CAD_Process/README.md` |
| `R2_DataExtract_PathPlanning/` | `run_r2.py`；`scripts/{extract_factory,dxf_to_csv,astar_core,road_astar,process_optimizer}.py`；`tests/` | DXF→CSV 数据提取 + 兼岗 B：路网 A* 与路径平滑 | `Documentation/R2_DataExtract_PathPlanning/README.md` |
| `R3_DataOrg_Dispatch/` | `run_r3.py`；`scripts/{data_model,csv_to_mes_json,multi_agv_dispatch,astar_core,schedule_optimizer,warehouse_optimizer}.py`；`tests/` | CSV→MES JSON + 兼岗 C：多车调度（路口冲突/等待）与优化器 | `Documentation/R3_DataOrg_Dispatch/README.md` |
| `R4_MQTT/` | `run_r4.py`；`scripts/{mqtt_agv_bridge,mqtt_broker,mqtt_simulator,mqtt_processor,alarm_replan,process_optimizer,schedule_optimizer,astar_core}.py`；`tests/` | MQTT 主题规范落地、任务/状态/位置发布订阅、告警重排 | `Documentation/R4_MQTT/README.md` |
| `R5_Pipeline_Dashboard/` | `run_all.py`；`Capstone3/scripts/`（14 个核心脚本）；站点模块 `app.js`、`twin-bridge.js`、`core/`、`modules/`；`tests/` | 端到端管道、MQTT 集成、2D/3D 看板与 AI 自动验收 | `Python_Scripts/R5_Pipeline_Dashboard/README.md` |

依赖：统一写在 `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/requirements.txt`；各角色 README 列明自身所需库与测试命令。新增脚本请放在所属角色的对应子目录内并同步补充该角色测试。
