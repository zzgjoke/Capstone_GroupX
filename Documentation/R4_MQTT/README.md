# R4_MQTT · MQTT 通信（负责人：朱文峰 `zzgjoke`）

本角色是五人分工中的 **R4 主岗（MQTT 通信）** 独立可运行工作区。仓库顶层只保留 `CAD_Models/`、`Python_Scripts/`、`Output_Data/`、`Documentation/` 四个分类目录，R4 的脚本、输出与文档分别归档在对应分类下的 `R4_MQTT/` 子目录（R4 无需 CAD 图纸）。它把原有 Capstone 3 的 MQTT 传感器链路（broker / simulator / processor / 报警重排）与新增的 **AGV 任务下发、状态上报、位置上报桥接** 放在同一套 R4 文件集合里，不依赖 R1/R2/R3/R5 的文件或导入。脚本通过 `ROLE = Path(__file__).resolve().parents[1]` 定位角色脚本目录、再通过 `REPO_ROOT = ROLE.parents[1]` 定位仓库根。

## 1. 职责与交付物

| 交付要求 | 落点（仓库根目录相对路径） |
| --- | --- |
| MQTT 主题规范 | `Documentation/R4_MQTT/MQTT主题规范.md`（`twin/shop/agv/<AGV_ID>/{task,status,position}` 的 QoS、字段、状态机、示例、对接方式） |
| 任务下发通信模块 | `Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py`：`build_task_payload` + `AgvDispatcher.publish_task`，QoS 1 发布到 `twin/shop/agv/<AGV_ID>/task` |
| 状态/位置上报联调 | 同模块 `AgvAgent` 订阅本车任务主题，发布 `status`（QoS 1）与 `position`（QoS 0）；`AgvDispatcher` 订阅 `twin/shop/agv/+/status`、`.../+/position` 聚合并校验 |
| 既有 MQTT 通信能力 | `Python_Scripts/R4_MQTT/scripts/mqtt_broker.py`（内嵌 MQTT 3.1.1 broker）、`mqtt_simulator.py`（13 个传感器 + CNC-02 故障注入）、`mqtt_processor.py`（阈值告警 + 状态机 + 触发重排）、`alarm_replan.py`（禁用告警设备并调用优化器） |
| 可复现演示与测试 | `Python_Scripts/R4_MQTT/run_r4.py`、`tests/test_mqtt_agv_bridge.py` 及既有 `tests/test_mqtt_broker_sim.py`、`test_mqtt_processor.py`、`test_alarm_replan_cli.py` |
| 交付记录 | `Output_Data/R4_MQTT/runtime/mqtt_agv_demo_result.json`（本次嵌入式 broker 联调结果）、`Output_Data/R4_MQTT/sensor_log.csv`、`replan_log.csv`、`process_plan_replanned.csv`、`schedule_replanned.csv`、`runtime/state.json`、`runtime/replan_result.json` |

> 说明：`mqtt_agv_bridge.py`、`MQTT主题规范.md`、`run_r4.py`、`tests/test_mqtt_agv_bridge.py` 是为落点方案新增的 R4 适配模块。原 Capstone 3 的 broker/simulator/processor/alarm_replan/optimizer 仅调整默认路径常量到 `Output_Data/R4_MQTT/` 及其 `runtime/` 子目录，通信契约与重排逻辑不变。

## 2. 目录结构（分类优先，角色独立）

```text
仓库根目录/
├─ Python_Scripts/R4_MQTT/
│  ├─ run_r4.py                        # 一键演示 + 单元测试入口
│  ├─ scripts/
│  │  ├─ mqtt_broker.py                # 内嵌 MQTT 3.1.1 broker
│  │  ├─ mqtt_simulator.py             # 传感器仿真器（paho-mqtt）
│  │  ├─ mqtt_processor.py             # 遥测处理、阈值告警、状态快照
│  │  ├─ alarm_replan.py               # 告警 -> 禁用设备 -> 重排
│  │  ├─ mqtt_agv_bridge.py            # 新增：AGV 任务/状态/位置 MQTT 桥接
│  │  ├─ process_optimizer.py          # 被 alarm_replan 以子进程调用
│  │  ├─ schedule_optimizer.py         # 被 alarm_replan 以子进程调用
│  │  └─ astar_core.py                 # 优化器共享 A* 引擎
│  └─ tests/
│     ├─ support.py
│     ├─ test_mqtt_broker_sim.py
│     ├─ test_mqtt_processor.py
│     ├─ test_alarm_replan_cli.py
│     └─ test_mqtt_agv_bridge.py       # 新增：主题/载荷/端到端演示
├─ Output_Data/R4_MQTT/
│  ├─ factory_data.json                # 数据模型快照（独立演示输入）
│  ├─ sensor_log.csv                   # 遥测日志快照
│  ├─ replan_log.csv                   # 告警重排审计
│  ├─ process_plan_replanned.csv       # 重排后工艺路线
│  ├─ schedule_replanned.csv           # 重排后排程
│  └─ runtime/
│     ├─ mqtt_agv_demo_result.json     # 新增：AGV 联调结果
│     ├─ optimization_summary.json     # 优化汇总历史快照
│     ├─ state.json                    # 实时状态快照
│     └─ replan_result.json            # 重排契约结果
└─ Documentation/R4_MQTT/
   ├─ README.md                        # 本文件
   └─ MQTT主题规范.md
```

## 3. 独立运行

环境：Python 3.12+，安装 `requirements.txt` 中的 `paho-mqtt>=2.2`（以及运行重排所需的 `ezdxf/numpy/shapely` 等，完整清单见 `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/requirements.txt`）。本角色只使用仓库相对路径，不依赖其他角色目录。

以下命令均在**仓库根目录**执行；也可进入 `Python_Scripts/R4_MQTT/` 后执行 `python run_r4.py`。

```powershell
# 一键：AGV MQTT 嵌入式 broker 联调 + R4 全部单元测试
python Python_Scripts/R4_MQTT/run_r4.py

# 只跑 AGV 联调演示（不占用 1883，进程内 broker 绑定 127.0.0.1:0）
python Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py --demo

# 连接已有 MQTT broker（1883）
python Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py --host 127.0.0.1 --port 1883 --max-tasks 4

# 只跑测试
python -m unittest discover -s Python_Scripts/R4_MQTT/tests -p "test_*.py" -v
```

`--demo` 流程：启动 `MQTTBroker("127.0.0.1", 0)` → 启动 1 个 dispatcher 和 2 个 AGV 客户端 → 从 `Output_Data/R4_MQTT/factory_data.json` 的 `warehouse_tasks` 取加急优先的任务（默认 4 条）按序 QoS 1 下发 → AGV 依次上报 `TO_PICKUP → LOADING → TO_DROPOFF → UNLOADING → IDLE` 与位置轨迹 → 全部完成后停止客户端和 broker。不访问外网、不需要管理员权限。

### 本次验证结果（2026-12-28，分类优先结构下重跑）

```text
[OK] mqtt_agv_bridge (embedded-in-process) 127.0.0.1:<ephemeral> - 4 tasks published, 4 completed, 30 status / 40 position reports
     AGV-01: tasks=['WH-T01', 'WH-T07'] final=IDLE battery=88.0% status=15 position=20
     AGV-02: tasks=['WH-T05', 'WH-T02'] final=IDLE battery=88.0% status=15 position=20
tests: Ran 24 tests ... OK
```

（端口每次由操作系统分配，示例中省略具体数值；完整结果见 `Output_Data/R4_MQTT/runtime/mqtt_agv_demo_result.json`。）

## 4. 主题规范摘要

| 主题 | QoS | 说明 |
| --- | --- | --- |
| `twin/shop/agv/<AGV_ID>/task` | 1 | 调度方下发运输任务（`schema=twin.agv.task.v1`，含 `pickup`/`dropoff`/`service_s`/`priority`） |
| `twin/shop/agv/<AGV_ID>/status` | 1 | AGV 上报状态（`schema=twin.agv.status.v1`，`state` 枚举与 `progress`/`battery_pct`/`current_node`） |
| `twin/shop/agv/<AGV_ID>/position` | 0 | AGV 上报位置（`schema=twin.agv.position.v1`，米制 `x_m/y_m`、`leg`、`seq`、`heading_deg`、`speed_mps`） |

完整字段表、状态机、时序图和容错规则见 [`MQTT主题规范.md`](MQTT主题规范.md)。

## 5. 与 R3 / R5 的衔接

- **R3 → R4**：R3 的 `Output_Data/R3_DataOrg_Dispatch/tasks.json` 记录可直接传入 `build_task_payload()`；`dispatch_plan.csv` 的 `agv_id`/`task_id` 决定目标主题。为保持 R4 可独立运行，演示从本角色自带的 `Output_Data/R4_MQTT/factory_data.json` 生成等价任务，不读取 R3 目录。
- **R4 → R5**：看板/管道订阅 `twin/shop/agv/+/status` 与 `twin/shop/agv/+/position` 即可获得每车最新状态与坐标，坐标系与 `map.json`/`factory_data.json` 一致。原始传感器链路 `twin/shop/sensors/+` 保持不变。
- 告警联动：`mqtt_processor.py` 收到超阈值遥测后调用 `alarm_replan.py` 禁用故障 CNC 并重排工艺/排程，结果落在 `Output_Data/R4_MQTT/*_replanned.csv`、`Output_Data/R4_MQTT/replan_log.csv`、`Output_Data/R4_MQTT/runtime/replan_result.json`；如需联动 AGV，可在重排后由 R3 重新生成任务并经本模块下发。

## 6. 已知边界

- 嵌入式 broker 只监听回环地址，未实现 TLS/用户名密码与保留消息；用于本地联调和测试，生产部署应换成带认证的 MQTT broker，并保持本规范的主题与载荷不变。
- `position` 采用 QoS 0，丢包由下一帧位置覆盖；关键状态迁移和任务下发均使用 QoS 1。
- `mqtt_processor.py` 与 `alarm_replan.py` 的默认路径为 `Output_Data/R4_MQTT/` 及其 `runtime/` 子目录；重排子进程调用同目录 `process_optimizer.py`、`schedule_optimizer.py`（已随本分类提供）。建议从仓库根目录或 `Python_Scripts/R4_MQTT/` 运行。
