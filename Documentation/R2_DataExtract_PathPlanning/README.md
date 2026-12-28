# R2_DataExtract_PathPlanning · 数据提取 + 兼岗 B 路径规划（负责人：汤圣峰 `yexi68`）

本角色是五人分工中的 **R2 主岗（数据提取）** 与 **兼岗 B（路径规划）** 的独立可运行工作区。仓库顶层只保留 `CAD_Models/`、`Python_Scripts/`、`Output_Data/`、`Documentation/` 四个分类目录，R2 的图纸、脚本、输出与文档分别归档在对应分类下的 `R2_DataExtract_PathPlanning/` 子目录。脚本通过 `ROLE = Path(__file__).resolve().parents[1]` 定位角色脚本目录、再通过 `REPO_ROOT = ROLE.parents[1]` 定位仓库根，只读写分类目录中的 R2 子目录，不导入其他角色目录的代码。

## 1. 职责与交付物

| 交付要求 | 落点（仓库根目录相对路径） |
| --- | --- |
| 从 DXF 提取车间数据 | `Python_Scripts/R2_DataExtract_PathPlanning/scripts/extract_factory.py` → `Output_Data/R2_DataExtract_PathPlanning/factory_data.extracted.json`（ezdxf + shapely：设备、传感器、功能区、重叠/包含校验） |
| 工位坐标 CSV | `Python_Scripts/R2_DataExtract_PathPlanning/scripts/dxf_to_csv.py` → `Output_Data/R2_DataExtract_PathPlanning/workstations.csv`（20 个工位/功能区，含 14 个运输位置；`x_m/y_m` + 毫米 `x_mm/y_mm`） |
| AGV 路网表 | 同脚本 → `Output_Data/R2_DataExtract_PathPlanning/agv_nodes.csv`（38 节点：14 工位 + ROUTE 顶点 + 投影接入点）、`Output_Data/R2_DataExtract_PathPlanning/agv_edges.csv`（37 无向边：21 主路 + 16 支路，含长度/限速/通行时间） |
| A* 模块（含路径平滑） | `Python_Scripts/R2_DataExtract_PathPlanning/scripts/road_astar.py`（复用 `astar_core.astar_search`，以通行时间为代价、欧氏距离/最大速度为可采纳启发式）+ `Python_Scripts/R2_DataExtract_PathPlanning/scripts/astar_core.py` |
| 路线演示结果 | `Output_Data/R2_DataExtract_PathPlanning/road_route_demo.json`（AGV-DEPOT → WH-D）、`Output_Data/R2_DataExtract_PathPlanning/road_route_conv_to_whb.json`（CONV-IN → WH-B） |
| 工艺路径优化（复用能力） | `Python_Scripts/R2_DataExtract_PathPlanning/scripts/process_optimizer.py`（可独立运行，输出 `process_plan.csv`；默认不并入本角色主流程，结果通常由 R3 消费） |
| 测试 | `Python_Scripts/R2_DataExtract_PathPlanning/tests/test_astar_core.py`、`Python_Scripts/R2_DataExtract_PathPlanning/tests/test_r2_pipeline.py`（13 项） |

> 新增适配模块：`dxf_to_csv.py`、`road_astar.py`、`tests/test_r2_pipeline.py`、`tests/support.py`、`run_r2.py`。`extract_factory.py` 的默认输出由 `factory_data.json` 改为 `factory_data.extracted.json`，避免 R2 独立运行时用原始提取结果覆盖已富化的样例模型；`--out` 参数行为不变。`extract_factory.py` 生成的 `source_dxf` 元数据为仓库相对路径 `CAD_Models/R2_DataExtract_PathPlanning/factory_layout.dxf`。

## 2. 目录结构（分类优先，角色独立）

```text
仓库根目录/
├─ CAD_Models/R2_DataExtract_PathPlanning/
│  └─ factory_layout.dxf
├─ Python_Scripts/R2_DataExtract_PathPlanning/
│  ├─ run_r2.py
│  ├─ scripts/
│  │  ├─ extract_factory.py
│  │  ├─ dxf_to_csv.py                # 新增：DXF -> 工位 CSV + AGV 路网 CSV
│  │  ├─ astar_core.py
│  │  ├─ road_astar.py                # 新增：CSV 路网 A* + 路径平滑
│  │  └─ process_optimizer.py
│  └─ tests/
│     ├─ support.py
│     ├─ test_astar_core.py
│     └─ test_r2_pipeline.py
├─ Output_Data/R2_DataExtract_PathPlanning/
│  ├─ factory_data.json               # 已富化样例（capstone3.factory.v2，供 process_optimizer 使用）
│  ├─ factory_data.extracted.json     # 原始提取快照（capstone3.factory.v1）
│  ├─ workstations.csv
│  ├─ agv_nodes.csv
│  ├─ agv_edges.csv
│  ├─ road_route_demo.json
│  └─ road_route_conv_to_whb.json
└─ Documentation/R2_DataExtract_PathPlanning/
   └─ README.md                        # 本文件
```

## 3. 独立运行

依赖：`ezdxf`、`shapely`、`numpy`（见 `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/requirements.txt`），Python 3.12+。

以下命令均在**仓库根目录**执行；也可进入 `Python_Scripts/R2_DataExtract_PathPlanning/` 后执行 `python run_r2.py`（入口会自行定位仓库根与输出目录）。

```powershell
# 一键：提取 -> CSV -> A* 演示 -> 测试
python Python_Scripts/R2_DataExtract_PathPlanning/run_r2.py

# 分步执行
python Python_Scripts/R2_DataExtract_PathPlanning/scripts/extract_factory.py --dxf CAD_Models/R2_DataExtract_PathPlanning/factory_layout.dxf --out Output_Data/R2_DataExtract_PathPlanning/factory_data.extracted.json
python Python_Scripts/R2_DataExtract_PathPlanning/scripts/dxf_to_csv.py --dxf CAD_Models/R2_DataExtract_PathPlanning/factory_layout.dxf --out-dir Output_Data/R2_DataExtract_PathPlanning
python Python_Scripts/R2_DataExtract_PathPlanning/scripts/road_astar.py --start AGV-DEPOT --goal WH-D --out Output_Data/R2_DataExtract_PathPlanning/road_route_demo.json
python Python_Scripts/R2_DataExtract_PathPlanning/scripts/road_astar.py --start CONV-IN --goal WH-B --out Output_Data/R2_DataExtract_PathPlanning/road_route_conv_to_whb.json

# 测试
python -m unittest discover -s Python_Scripts/R2_DataExtract_PathPlanning/tests -p "test_*.py" -v

# 可选：工艺路径优化（读已富化模型，写 process_plan.csv）
python Python_Scripts/R2_DataExtract_PathPlanning/scripts/process_optimizer.py --factory Output_Data/R2_DataExtract_PathPlanning/factory_data.json --out Output_Data/R2_DataExtract_PathPlanning/process_plan.csv --result-json Output_Data/R2_DataExtract_PathPlanning/runtime/process_result.json
```

### 路网构建规则（`dxf_to_csv.py`）

1. 工位：块参照 `CNC_MACHINE ×4`、`CMM_STATION`、`HEAT_TREAT_FURNACE ×2`、`AGV_CHARGER ×2` 取插入点；`BUFFER/CONVEYOR/AGV/HEAT_TREAT/CHARGER` 闭合多段线取面积质心；`WAREHOUSE_ZONE` 4 个库区由 `WH-A..WH-D` 文本点与多段线包含关系匹配后取质心。
2. 输送带交接点（无独立图元，按 DXF 几何推导，不写死绝对坐标）：`CONV-IN` = `CONVEYOR` 西边界 +2.0 m 的带中心线点 `(16.0, 4.3)`；`CONV-OUT` = `AGV` 待命区东边界 −0.4 m、南边界 −0.2 m `(27.5, 3.4)`。
3. 主路：`ROUTE` 图层 11 顶点折线；与工位重合的顶点复用同一节点编号（如 `WH-B`）。其余每个工位投影到最近主路折线段：投影落在段内则生成接入点 `Jxx`（相同投影去重），落在端点则直接连端点。主路按采样点切分为连续边；工位到接入点/端点生成支路边。
4. 边权：`travel_s = length_m / speed_mps`，主路 0.75 m/s、支路 0.50 m/s；路网为无向图，A* 邻居按 `(节点号, 边号)` 排序保证确定性。

### A* 与路径平滑（`road_astar.py`）

- **搜索**：`astar_core.astar_search`；代价为 `travel_s`；启发式 `h(n) = 到目标欧氏距离 / 全图最大速度`（一致且可采纳，最优）。
- **平滑阶段 1（冗余点合并）**：从当前锚点出发，选择最远的 `path[j]`，使得所有被跳过的中间点都在锚点到 `path[j]` 的线段 0.02 m 以内（限制切角误差，避免逐点判断造成的累计偏移）。
- **平滑阶段 2（安全图捷径）**：若 `path[i] → path[j]` 存在真实路网边且其通行时间不大于被替换子路径，则直接跳转，保证不增加行驶时间。
- 输出 JSON（`capstone3.road_astar.v1`）：`raw_path`/`raw_length_m`/`cost_s`、`smoothed_path`/`smoothed_points_m`/`smoothed_length_m`、`smoothing.{method,collinear_removed,shortcuts_applied,corner_tol_m,raw_waypoints,smoothed_waypoints}`、A* `stats`。

### 本次验证结果（2026-12-28，分类优先结构下重跑）

```text
dxf_to_csv: 20 workstations, 38 nodes, 37 edges (21 route + 16 spur); 全图连通（从 AGV-DEPOT 可达 38/38）
road_astar AGV-DEPOT -> WH-D: 11.274 m, 16.548 s, expanded=15, waypoints 8 -> 5
  raw:      AGV-DEPOT -> J05 -> J08 -> J04 -> R10 -> WH-A -> WH-B -> WH-D
  smoothed: AGV-DEPOT -> J05 -> R10 -> WH-B -> WH-D
road_astar CONV-IN -> WH-B: 20.001 m, 26.667 s, expanded=14, waypoints 11 -> 4
  raw:      CONV-IN -> CONV-01 -> R09 -> J07 -> J06 -> J05 -> J08 -> J04 -> R10 -> WH-A -> WH-B
  smoothed: CONV-IN -> J07 -> R10 -> WH-B
tests: Ran 13 tests ... OK
```

## 4. 与 R1 / R3 的接口

- **R1 → R2**：输入 `CAD_Models/R2_DataExtract_PathPlanning/factory_layout.dxf`（与 `CAD_Models/R1_CAD_Process/factory_layout.dxf` 为同一文件副本，SHA-256 一致）。
- **R2 → R3**：`Output_Data/R2_DataExtract_PathPlanning/workstations.csv`、`agv_nodes.csv`、`agv_edges.csv` 是 R3 `csv_to_mes_json.py` 的直接输入（R3 的 `Output_Data/R3_DataOrg_Dispatch/` 内已放入同内容快照以保持独立运行）。`road_astar.py` 也可作为库被调度模块复用，但 R3 当前实现自带时间扩展 A*，不产生跨目录导入。

## 5. 已知边界

- 路网只使用 `ROUTE` 单条主路与工位支路，未建模避障/单向通行/多楼层；工位投影点仅用于接入，不能作为路口的转向约束。
- `warehouse_zones` 的质心坐标由几何计算得到，与 `factory_data.json` 中 R3 使用的运输坐标在毫米级一致；`CONV-IN`/`CONV-OUT` 为推导点，若 DXF 中 `CONVEYOR`/`AGV` 几何变更，会随公式自动更新。
- `extract_factory.py` 原始提取结果不含 `work_orders`/`warehouse_tasks` 等富化字段；需要这些字段时使用随目录提供的 `Output_Data/R2_DataExtract_PathPlanning/factory_data.json` 或由 R3 `data_model.py` 重新富化。
