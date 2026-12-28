# MQTT 主题规范（R4 · 朱文峰）

本规范约定数字孪生车间 **AGV 运输任务下发、状态上报、位置上报** 的 MQTT 主题、QoS、载荷字段与状态机。规范与仓库现有传感器主题（`twin/shop/sensors/<SENSOR_ID>`、`twin/shop/sim/status`）共用 `twin/shop/` 根命名空间，不改变 R4 原有 `mqtt_broker.py` / `mqtt_simulator.py` / `mqtt_processor.py` 的通信契约。

实现模块：`Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py`（纯载荷构造/校验函数 + `AgvDispatcher` / `AgvAgent` 两个 paho-mqtt 客户端 + 可独立运行的 `--demo` 演示）。

---

## 1. 主题一览

| 方向 | 主题 | QoS | Retain | 发布者 | 订阅者 | 用途 |
| --- | --- | --- | --- | --- | --- | --- |
| 调度 → AGV | `twin/shop/agv/<AGV_ID>/task` | 1 | 否 | `AgvDispatcher`（R4 桥接，可对接 R3 调度结果） | 对应 AGV 的 `AgvAgent` | 下发一条运输任务（取货点、卸货点、服务时间、优先级） |
| AGV → 调度/看板 | `twin/shop/agv/<AGV_ID>/status` | 1 | 否 | `AgvAgent` | `AgvDispatcher`、看板集成方 | 状态迁移（IDLE / TO_PICKUP / LOADING / …） |
| AGV → 调度/看板 | `twin/shop/agv/<AGV_ID>/position` | 0 | 否 | `AgvAgent` | `AgvDispatcher`、看板集成方 | 位置与行程进度（米制坐标、航向、速度） |

约定：

- `<AGV_ID>` 为不含 `/`、`+`、`#` 的设备编号，建议 `AGV-01`、`AGV-02` 这样的 ASCII 大写加连字符格式。
- 通配订阅：`twin/shop/agv/+/status`、`twin/shop/agv/+/position`。单层通配 `+` 可以匹配一个 AGV 编号，不跨层级；`#` 只能放在末尾（原有 `mqtt_broker.topic_matches` 规则）。
- `task` 与 `status` 使用 QoS 1（至少一次）；`position` 为高频遥测，使用 QoS 0（至多一次）。所有消息均不保留（retain=false），离线重连后由调度方重发未完成任务。
- 载荷统一为 UTF-8 JSON 对象，字段名 ASCII snake_case，坐标单位为米（m），时间为带时区的 ISO-8601 字符串，角度单位为度（0° 指向 +X 轴，逆时针为正）。

---

## 2. 载荷 Schema

### 2.1 运输任务下发 `twin/shop/agv/<AGV_ID>/task`（QoS 1）

`Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py` 的 `build_task_payload(task, agv_id, dispatch_seq=..., assigned_at=...)` 生成。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `schema` | string | 是 | 固定 `twin.agv.task.v1` |
| `message_type` | string | 是 | 固定 `task_dispatch` |
| `agv_id` | string | 是 | 目标 AGV，必须与主题中的 `<AGV_ID>` 一致 |
| `dispatch_seq` | integer | 是 | 调度序号，从 1 递增，用于追踪/去重 |
| `assigned_at` | string | 是 | 派发时间（ISO-8601） |
| `task_id` | string | 是 | 任务编号，如 `WH-T01` |
| `type` | string | 否 | `INBOUND` / `OUTBOUND` |
| `order_id` | string | 否 | 工单号 |
| `item` / `qty` | string / integer | 否 | 物料与数量 |
| `priority` / `urgent` | string / boolean | 否 | `HIGH`/`NORMAL`，`HIGH` 对应 `urgent=true` |
| `deadline_slot` | integer | 否 | 调度时隙期限，默认 99 |
| `pickup` | object | 是 | `{ "id": "WH-A", "x_m": 31.5, "y_m": 4.2 }` |
| `dropoff` | object | 是 | `{ "id": "CONV-OUT", "x_m": 27.5, "y_m": 3.4 }` |
| `service_s` | number | 是 | 取货/装货与卸货服务时间（秒，由 R3 `tasks.json` 的 `service_s` 透传） |

示例：

```json
{
  "schema": "twin.agv.task.v1",
  "message_type": "task_dispatch",
  "agv_id": "AGV-01",
  "dispatch_seq": 1,
  "assigned_at": "2026-12-28T10:00:00.000+08:00",
  "task_id": "WH-T01",
  "type": "OUTBOUND",
  "order_id": "WO-1001",
  "item": "GBX-220 成品",
  "qty": 6,
  "priority": "HIGH",
  "urgent": true,
  "deadline_slot": 2,
  "pickup": {"id": "WH-A", "x_m": 31.5, "y_m": 4.2},
  "dropoff": {"id": "CONV-OUT", "x_m": 27.5, "y_m": 3.4},
  "service_s": 100.8
}
```

### 2.2 状态上报 `twin/shop/agv/<AGV_ID>/status`（QoS 1）

`build_status_payload(agv_id, state, current_node=..., task_id=..., progress=..., battery_pct=..., detail=..., timestamp=...)` 生成。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `schema` | string | 是 | 固定 `twin.agv.status.v1` |
| `message_type` | string | 是 | 固定 `agv_status` |
| `agv_id` | string | 是 | 上报 AGV，必须与主题一致 |
| `state` | string | 是 | 见下表状态枚举 |
| `task_id` | string \| null | 否 | 当前/刚完成任务号；在线 IDLE 可为 `null` |
| `current_node` | string \| null | 否 | 当前所在路网节点/工位编号 |
| `progress` | number | 是 | 当前阶段进度 0.0–1.0 |
| `battery_pct` | number \| null | 否 | 电量百分比 0–100 |
| `detail` | string | 否 | 人类可读说明（便于看板/排障） |
| `timestamp` | string | 是 | 状态时间（ISO-8601） |

状态枚举：

| 状态 | 含义 | 典型迁移 |
| --- | --- | --- |
| `IDLE` | 在线待命 / 任务完成 | 启动后；`UNLOADING` 完成后（`task_id` 为刚完成任务） |
| `TO_PICKUP` | 空载前往取货点 | 收到任务后由 `IDLE` 进入 |
| `LOADING` | 在取货点装货/取货 | 到达 `pickup.id` 后 |
| `TO_DROPOFF` | 载货前往卸货点 | 装货完成（`progress=1.0`）后 |
| `UNLOADING` | 在卸货点卸货 | 到达 `dropoff.id` 后 |
| `RETURNING` | 返回待命点（预留） | 按调度策略扩展 |
| `CHARGING` | 充电（预留） | 低电量策略扩展 |
| `ERROR` | 任务执行异常 | 执行器异常时上报 `detail` |

状态机（每次任务）：

```
IDLE(online, task_id=null)
  └─ task received ─> TO_PICKUP(progress=0)
        └─ arrive pickup ─> LOADING(progress=0) -> LOADING(progress=1)
              └─ load done ─> TO_DROPOFF(progress=0)
                    └─ arrive dropoff ─> UNLOADING(progress=0) -> UNLOADING(progress=1)
                          └─ unload done ─> IDLE(progress=1, task_id=<completed>)
```

### 2.3 位置上报 `twin/shop/agv/<AGV_ID>/position`（QoS 0）

`build_position_payload(agv_id, x_m, y_m, node_id=..., task_id=..., leg=..., seq=..., heading_deg=..., speed_mps=..., timestamp=...)` 生成。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `schema` | string | 是 | 固定 `twin.agv.position.v1` |
| `message_type` | string | 是 | 固定 `agv_position` |
| `agv_id` | string | 是 | 上报 AGV，必须与主题一致 |
| `x_m` / `y_m` | number | 是 | 车间坐标系下的位置（米），与 `map.json` / `factory_data.json` 一致 |
| `node_id` | string \| null | 否 | 到达端节点时填写取货点或卸货点编号，中间插值点为 `null` |
| `task_id` | string \| null | 否 | 所属任务 |
| `leg` | string \| null | 否 | `to_pickup` / `to_dropoff` |
| `seq` | integer | 是 | 该段行程内的上报序号，从 0 开始，`steps` 为到达 |
| `heading_deg` | number \| null | 否 | 航向角 [0, 360) |
| `speed_mps` | number \| null | 否 | 速度（米/秒，非负） |
| `timestamp` | string | 是 | 位置时间（ISO-8601） |

演示程序在每段行程发送 `steps + 1` 条位置报文：`seq=0` 为起点，`seq=steps` 为到达点并带 `node_id`。

---

## 3. 通信时序

```
调度方 AgvDispatcher                     MQTT Broker                     AGV AgvAgent
        │                                     │                               │
        │  SUB twin/shop/agv/+/status (QoS1)  │                               │
        │  SUB twin/shop/agv/+/position(QoS0) │                               │
        │                                     │<── SUB .../AGV-01/task (QoS1) ─┤
        │                                     │<── PUB .../AGV-01/status IDLE ─┤ (online)
        │── PUB .../AGV-01/task (QoS1) ──────>│                               │
        │                                     │─── deliver task (QoS1) ──────>│
        │                                     │<── PUB status TO_PICKUP ──────┤
        │<── status TO_PICKUP ────────────────│                               │
        │                                     │<── PUB position ... (QoS0) ───┤ × steps+1
        │<── positions ───────────────────────│                               │
        │                                     │<── PUB status LOADING(0/1) ───┤
        │                                     │<── PUB status TO_DROPOFF ─────┤
        │                                     │<── PUB position ... ──────────┤ × steps+1
        │                                     │<── PUB status UNLOADING(0/1) ─┤
        │<── status IDLE(task_id) ────────────│<── PUB status IDLE(done) ─────┤
```

`AgvDispatcher` 以收到 `state=IDLE` 且 `task_id` 属于已派发任务集合作为完成依据；演示结果写入 `Output_Data/R4_MQTT/runtime/mqtt_agv_demo_result.json`。

---

## 4. 与 R3 调度结果、R5 看板的对接

- **R3 → R4（任务输入）**：`Output_Data/R3_DataOrg_Dispatch/tasks.json` 的任务记录（`task_id`、`type`、`order_id`、`item`、`qty`、`priority`、`urgent`、`deadline_slot`、`pickup`/`dropoff` + `*_xy_m`、`service_s`）可直接传给 `build_task_payload`；`Output_Data/R3_DataOrg_Dispatch/dispatch_plan.csv` 的 `agv_id`/`task_id` 决定目标主题。R4 演示为保持独立运行，直接从本角色 `Output_Data/R4_MQTT/factory_data.json` 的 `warehouse_tasks` 和 `transport.locations` 生成同样的任务结构，按“加急优先、期限次之、任务号”排序后轮询分给 AGV。
- **R4 → R5（看板输入）**：看板/管道可订阅 `twin/shop/agv/+/status` 与 `twin/shop/agv/+/position`，按 `agv_id` 合并最新位置和状态；`status` 的 `task_id`/`current_node`/`battery_pct` 可直接用于 2D 车辆标签，`position` 的 `x_m,y_m` 与 `map.json` 的坐标一致。
- **与既有传感器链路并行**：原有 `twin/shop/sensors/+` 用于 13 个传感器、`twin/shop/sim/status` 用于仿真器生命周期；AGV 主题位于 `twin/shop/agv/...`，二者互不覆盖。需要“报警触发重调度”时，可在 `mqtt_processor` 产生 `replan` 事件后重新调用 R3 调度，再把新任务发布到 `task` 主题。

---

## 5. 校验与容错规则

`validate_message(topic, payload)` 与各 `build_*` 函数实现下列校验（构造时抛 `ValueError`，校验函数返回 `{"valid": bool, "errors": [...]}`，不抛异常）：

- 主题必须精确匹配 `twin/shop/agv/<AGV_ID>/(task|status|position)`，载荷 `agv_id` 必须与主题一致；
- `schema` / `message_type` 与主题类型一致；
- 坐标、速度、电量、进度必须为有限数值并满足范围（进度/电量 0–1、0–100，速度非负，角度归一化到 [0, 360)）；
- `state` 必须属于状态枚举；`pickup`/`dropoff` 必须含 `id` 和数值坐标；`task_id` 必填；
- `AgvDispatcher` 与 `AgvAgent` 收到非法 JSON 或非法载荷会丢弃/计入 `invalid_messages`，不会中断事件循环；AGV 执行异常会上报 `state=ERROR` 并继续处理后续任务。

---

## 6. 本地运行与结果

```powershell
# 在仓库根目录下，使用已安装 requirements.txt 的 Python
python Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py --demo
# 或连接已有 broker
python Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py --host 127.0.0.1 --port 1883 --max-tasks 4
```

`--demo` 在进程内启动 `mqtt_broker.MQTTBroker("127.0.0.1", 0)`，由操作系统分配临时端口，不占用 1883，不访问外网；运行结束自动停止 broker 与全部客户端。

本次交付验证结果（2026-12-28，venv：`paho-mqtt 2.x`）：

- `python Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py --demo`：`4 tasks published, 4 completed, 30 status / 40 position reports`，`AGV-01`/`AGV-02` 均 `final=IDLE`、`battery=88.0%`；
- `python -m unittest discover -s Python_Scripts/R4_MQTT/tests -p "test_*.py"`：**24 tests OK**（含既有 broker/simulator、processor、alarm_replan 测试与新增 `test_mqtt_agv_bridge.py` 的 8 项测试；新增测试覆盖 3 个主题构造/解析、任务/状态/位置载荷往返、非法输入拒绝、嵌入式 broker 端到端演示）。

结果 JSON 字段：`mode`、`broker`、`tasks_published`、`tasks_completed`、`all_completed`、`statuses_received`、`positions_received`、`invalid_messages`、`agvs.<AGV_ID>.{tasks_processed,status_count,position_count,states_seen,final_state,battery_pct,last_position,error}`。
