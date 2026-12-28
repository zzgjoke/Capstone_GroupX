# R3_DataOrg_Dispatch · 数据组织 + 兼岗 C 多车调度（负责人：张智高 `zzgjack`）

本角色是五人分工中的 **R3 主岗（数据组织）** 与 **兼岗 C（多车调度）** 的独立可运行工作区。仓库顶层只保留 `CAD_Models/`、`Python_Scripts/`、`Output_Data/`、`Documentation/` 四个分类目录，R3 的图纸、脚本、输出与文档分别归档在对应分类下的 `R3_DataOrg_Dispatch/` 子目录。脚本通过 `ROLE = Path(__file__).resolve().parents[1]` 定位角色脚本目录、再通过 `REPO_ROOT = ROLE.parents[1]` 定位仓库根，只读写分类目录中的 R3 子目录，不导入其他角色目录。

## 1. 职责与交付物

| 交付要求 | 落点（仓库根目录相对路径） |
| --- | --- |
| 数据组织交付 `map.json` | `Python_Scripts/R3_DataOrg_Dispatch/scripts/csv_to_mes_json.py` → `Output_Data/R3_DataOrg_Dispatch/map.json`（`mes.map.v1`：20 个工位 + 14 个运输位置 + 38 节点/37 边路网 + 车间 40 m × 24 m 布局） |
| 数据组织交付 `tasks.json` | 同脚本 → `Output_Data/R3_DataOrg_Dispatch/tasks.json`（`mes.transport_tasks.v1`：12 条真实仓储运输任务，6 INBOUND / 6 OUTBOUND / 3 加急，含取卸货坐标与 `service_s`） |
| 多车调度模块（含路口冲突/等待） | `Python_Scripts/R3_DataOrg_Dispatch/scripts/multi_agv_dispatch.py`：`Reservations` + 时间扩展 A* `plan_leg` + `assign_tasks`；输出 `dispatch_plan.csv`、`dispatch_trajectory.csv`、`dispatch_summary.json` |
| 数据模型 / 优化器 | `Python_Scripts/R3_DataOrg_Dispatch/scripts/data_model.py`（幂等富化 `factory_data.json`）、`schedule_optimizer.py`（8 工单 / 32 工序排程）、`warehouse_optimizer.py`（12 任务 AGV 排序）、`astar_core.py` |
| 调度结果 | `Output_Data/R3_DataOrg_Dispatch/dispatch_plan.csv`（12 行任务指派）、`dispatch_trajectory.csv`（179 行逐边行程）、`dispatch_summary.json`（验证与甘特数据）、`schedule.csv`、`warehouse_sequence.csv`、`runtime/schedule_result.json`、`runtime/warehouse_result.json`、`runtime/optimization_summary.json` |
| 测试 | `Python_Scripts/R3_DataOrg_Dispatch/tests/test_r3_mes_dispatch.py`（10 项） |

> 新增适配模块：`csv_to_mes_json.py`、`multi_agv_dispatch.py`、`tests/support.py`、`tests/test_r3_mes_dispatch.py`、`run_r3.py`。原 Capstone 3 的 `data_model.py`、`schedule_optimizer.py`、`warehouse_optimizer.py` 仅将默认路径常量改为分类目录下的 R3 子目录（`Output_Data/R3_DataOrg_Dispatch/` 与 `Output_Data/R3_DataOrg_Dispatch/runtime/`），算法与输出契约保持不变。

## 2. 目录结构（分类优先，角色独立）

```text
仓库根目录/
├─ CAD_Models/R3_DataOrg_Dispatch/
│  └─ factory_layout.dxf                      # 元数据引用用（不作为本角色运行时输入）
├─ Python_Scripts/R3_DataOrg_Dispatch/
│  ├─ run_r3.py
│  ├─ scripts/
│  │  ├─ data_model.py
│  │  ├─ astar_core.py
│  │  ├─ schedule_optimizer.py
│  │  ├─ warehouse_optimizer.py
│  │  ├─ csv_to_mes_json.py                   # 新增
│  │  └─ multi_agv_dispatch.py                # 新增
│  └─ tests/
│     ├─ support.py
│     └─ test_r3_mes_dispatch.py
├─ Output_Data/R3_DataOrg_Dispatch/
│  ├─ factory_data.json                       # 已富化数据模型（capstone3.factory.v2，8 工单 / 12 任务）
│  ├─ process_plan.csv                        # 32 行 OP10/OP20/OP30/OP40 工艺路线（R2 process_optimizer 输出快照）
│  ├─ schedule.csv                            # 32 行排程结果
│  ├─ warehouse_sequence.csv                  # 12 行 AGV 仓储任务排序
│  ├─ workstations.csv / agv_nodes.csv / agv_edges.csv   # R2 CSV 快照（本角色独立运行输入）
│  ├─ map.json                                # 新增：MES 地图
│  ├─ tasks.json                              # 新增：MES 运输任务
│  ├─ dispatch_plan.csv                       # 新增：任务指派与逐任务路线
│  ├─ dispatch_trajectory.csv                 # 新增：逐边时间线（动画/审计）
│  ├─ dispatch_summary.json                   # 新增：AGV 汇总 + 冲突验证
│  └─ runtime/
│     ├─ optimization_summary.json            # 原全链路汇总快照
│     ├─ schedule_result.json                 # schedule_optimizer --result-json 契约输出
│     └─ warehouse_result.json                # warehouse_optimizer --result-json 契约输出
└─ Documentation/R3_DataOrg_Dispatch/
   └─ README.md                               # 本文件
```

## 3. 独立运行

依赖：Python 3.12+（标准库即可运行本角色适配脚本与优化器；完整仓库安装 `requirements.txt` 后可一并跑 DXF 相关工具）。

以下命令均在**仓库根目录**执行；也可进入 `Python_Scripts/R3_DataOrg_Dispatch/` 后执行 `python run_r3.py`。

```powershell
# 一键：map/tasks -> 多车调度 -> 排程 -> 仓储排序 -> 测试
python Python_Scripts/R3_DataOrg_Dispatch/run_r3.py

# 只做数据组织 + 多车调度
python Python_Scripts/R3_DataOrg_Dispatch/run_r3.py --skip-optimizers

# 分步命令
python Python_Scripts/R3_DataOrg_Dispatch/scripts/csv_to_mes_json.py
python Python_Scripts/R3_DataOrg_Dispatch/scripts/multi_agv_dispatch.py --agvs 2 --starts AGV-DEPOT,CHG-02
python Python_Scripts/R3_DataOrg_Dispatch/scripts/schedule_optimizer.py --factory Output_Data/R3_DataOrg_Dispatch/factory_data.json --process-plan Output_Data/R3_DataOrg_Dispatch/process_plan.csv --out Output_Data/R3_DataOrg_Dispatch/schedule.csv --no-summary --result-json Output_Data/R3_DataOrg_Dispatch/runtime/schedule_result.json
python Python_Scripts/R3_DataOrg_Dispatch/scripts/warehouse_optimizer.py --factory Output_Data/R3_DataOrg_Dispatch/factory_data.json --out Output_Data/R3_DataOrg_Dispatch/warehouse_sequence.csv --no-summary --result-json Output_Data/R3_DataOrg_Dispatch/runtime/warehouse_result.json
python -m unittest discover -s Python_Scripts/R3_DataOrg_Dispatch/tests -p "test_*.py" -v

# 可选：重建数据模型（对已富化样例幂等）
python Python_Scripts/R3_DataOrg_Dispatch/scripts/data_model.py --factory Output_Data/R3_DataOrg_Dispatch/factory_data.json
```

### 3.1 `csv_to_mes_json.py`：数据组织

- 读取 `Output_Data/R3_DataOrg_Dispatch/workstations.csv`（20 工位）、`agv_nodes.csv`、`agv_edges.csv` 与 `factory_data.json`。
- `map.json`：`stations` 保留工位类型/坐标/来源；`transport_locations` 取数据模型 14 个运输位置并与 CSV 交叉校验（缺失即报错）；`road_network` 输出节点/边（长度、限速、通行时间、类型）；`layout` 统一为米制 40 × 24 m。
- `tasks.json`：来自 `factory_data.json#warehouse_tasks`，补齐 `priority`（`HIGH`/`NORMAL`）、`service_s = service_min × 60`、取卸货坐标 `pickup_xy_m/dropoff_xy_m`；输出 `task_count=12`、`counts={INBOUND:6, OUTBOUND:6, urgent:3}`。

### 3.2 `multi_agv_dispatch.py`：多车调度算法

1. **任务排序**：加急优先 → `deadline_slot` 小者优先 → `task_id` 字典序。
2. **贪心指派**：按排序遍历任务，对每台 AGV 用 Dijkstra 估计“空驶到取货点 + 服务时间 + 载货到卸货点”的完成时刻，选最早完成者（并列取空驶短、任务少、编号小）。默认 2 台：`AGV-01` 起点 `AGV-DEPOT`，`AGV-02` 起点 `CHG-02`。
3. **时间扩展 A* 路径规划与预约表**（逐 AGV 按优先级规划，离散 1 s 时间步）：
   - 每条边 `ticks = ceil(travel_s)`，状态为 `(节点, tick)`；动作 `wait`（原地等待 1 s）或 `move`（沿边经过 `ticks` 个时间步）。
   - 节点预约：每个节点每 tick 默认容量 1；`AGV-DEPOT`/`CHG-02` 容量按同点起步的 AGV 数量设置（本数据各 1）。
   - 边预约：无向边每个 tick 只允许 1 台 AGV 占用（排除同向追尾与对向冲突）；AGV 规划下一段时，之前 AGV 的预约全部生效，若下一节点/边被占用则只能 `wait`。
   - 取货点装货服务窗口：到达取货点后连续预约 `service_ticks` 个 tick，其他 AGV 必须等待或绕行；启发式为反向 Dijkstra 的精确剩余时间（可采纳且一致），保证在时间扩展图上找到最早可行到达。
4. **独立冲突验证**：预约表统计 `node_conflicts`、`edge_conflicts`，并统计任务唯一指派数、`all_tasks_assigned_once`；测试再从 `dispatch_trajectory.csv` 独立逐 tick 检查无同边双车占用。

### 本次验证结果（2026-12-28，分类优先结构下重跑）

```text
csv_to_mes_json: map.json (20 stations, 14 transport locations, 38 road nodes, 37 edges), tasks.json (12 tasks)
multi_agv_dispatch: 12 tasks / 2 AGVs, makespan=18.767 min, distance=316.919 m, wait=218 s, conflict_free=True
  AGV-01: start=AGV-DEPOT  end=CONV-OUT  finish=12.833 min  tasks=6  [WH-T01, WH-T07, WH-T03, WH-T08, WH-T09, WH-T11]
  AGV-02: start=CHG-02     end=WH-B      finish=18.767 min  tasks=6  [WH-T05, WH-T02, WH-T04, WH-T06, WH-T10, WH-T12]
  verification: node_conflicts=0, edge_conflicts=0, reserved_edge_ticks=536, all_tasks_assigned_once=true
schedule_optimizer: A* makespan=71.04 min vs greedy EDD 76.79 min, saving 5.75 min (7.49%), 32 rows
warehouse_optimizer: A* cost=240.8 m vs nearest-greedy 405.2 m, saving 164.4 m (40.57%), 12 rows
tests: Ran 10 tests ... OK
```

## 4. 与 R2 / R4 的接口

- **R2 → R3**：`Output_Data/R2_DataExtract_PathPlanning/{workstations,agv_nodes,agv_edges}.csv` 是 `csv_to_mes_json.py` 的直接输入，`Output_Data/R3_DataOrg_Dispatch/` 内保留同内容快照；`Output_Data/R3_DataOrg_Dispatch/process_plan.csv` 为 R2 `process_optimizer.py` 的输出快照，供 `schedule_optimizer.py` 读取。没有跨目录导入。
- **R3 → R4**：`Output_Data/R3_DataOrg_Dispatch/tasks.json` 的任务记录字段与 R4 `build_task_payload()` 的入参兼容；`Output_Data/R3_DataOrg_Dispatch/dispatch_plan.csv` 的 `agv_id/task_id/pickup_tick/finish_tick` 可用于在 MQTT `task` 主题上按时间重放指派。R4 自带 `Output_Data/R4_MQTT/factory_data.json` 独立演示输入，不依赖本目录路径存在。
- **R3 内部**：`schedule_optimizer.py` 与 `warehouse_optimizer.py` 通过命令行/JSON/CSV 契约组合，`--no-summary` 避免改写 `Output_Data/R3_DataOrg_Dispatch/runtime/optimization_summary.json`；`run_r3.py` 不重写该汇总文件，只写各自的 `*_result.json`。

## 5. 已知边界

- 多车调度按 AGV 优先级顺序规划（非联合最优），`AGV-01` 先规划会优先占据关键路段，因此 `AGV-02` 出现 218 s 等待；可通过调整指派顺序或引入 CBS 进一步优化 makespan。
- 离散时间以 1 s 向上取整，未建模加减速、转弯耗时与电量约束；`RETURNING/CHARGING` 未接入调度策略。
- `map.json` 的 `transport_locations` 要求全部 14 个运输位置都在 CSV 工位表中，否则明确报错；若 R2 新增/改名工位，需同步更新数据模型或重建 `data_model.py`。
