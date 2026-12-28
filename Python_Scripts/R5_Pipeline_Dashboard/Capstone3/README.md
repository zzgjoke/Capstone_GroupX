# Capstone 3 · 数字孪生车间 — 工艺路径、加工优先级与出入库次序优化

> NEXUS GEARWORKS 数字孪生平台 · 设计域（DXF → 数据模型 → 三类 A* → CSV）与运行域（paho-mqtt 遥测 → 告警 → 禁用设备 → 自动重优化 → Flask/SSE 大屏 → CAD 同步）完整闭环。  
> 全部内容保存在 `E:\数字孪生车间\Capstone3`，现有 NEXUS 三维站点（`E:\数字孪生车间\index.html` 与 `desktop-app\NEXUS GEARWORKS.exe`）保持兼容并可通过 `twin-bridge.js/css` 接入实时数据。

---

## 1. 成果速览

| 维度 | 结果（读取实际运行产物） |
| --- | --- |
| 工厂布局 | 40 m × 24 m；4 CNC、1 CMM、原料缓冲区、成品输送带、仓储区 + 4 库区（WH-A~D）、AGV 待命点、13 个带阈值传感器点 |
| 空间提取 | ezdxf 图层/块属性 + Shapely 空间查询：`CNC=4, CMM=1, sensors=13`，`overlaps=[]`，`all_sensors_inside_target=True`，`sensors_inside_building=13/13` |
| 数据模型 | 4 产品族（F-A~F-D）、8 工单（WO-1001~WO-1008）、39 件、32 工序；OP10 合格 CNC-01/02/03，OP20 合格 CNC-02/03/04；CMM/CONV 固定；12 个仓储 AGV 任务（6 入 + 6 出） |
| ① 工艺路径 A* | **269.474 min** vs 贪心基线 357.22 min，降低 **24.56%**；拥堵成本 97.38 → 16.49 min；CNC 负载 96.2/108/0/0 → 49.0/58.26/48.06/55.0 min；扩展 198 状态 |
| ② 生产调度 A* | makespan **71.04 min** vs EDD 贪心 76.79 min，降低 **7.49%**；扩展 3 573 状态，最大 frontier 4 346；A* 顺序 `WO-1002 → WO-1005 → WO-1004 → WO-1001 → WO-1003 → WO-1008 → WO-1006 → WO-1007` |
| ③ 出入库/AGV 次序 A* | 总代价 **240.8 m** vs 最近邻贪心 405.2 m，降低 **40.57%**；紧急任务超期惩罚 80 → 0 m；扩展 21 985 状态；A* 顺序 `WH-T07 → T01 → T03 → T05 → T06 → T04 → T10 → T09 → T02 → T11 → T12 → T08` |
| MQTT 遥测 | 内嵌 MQTT 3.1.1 Broker（:1883）+ paho-mqtt 2.2 QoS1；13 传感器 × 24 tick × 0.5 s = **312 行** `sensor_log.csv`；CNC-02 tick 4–12 注入温升与振动故障 |
| 告警与重优化 | `ALM-001`：CNC-02 温度 80.90 ℃ > 80 ℃ → 禁用 CNC-02 → **REPLAN-001**：重排工艺 311.77 min、重排 makespan **112.16 min** vs 重排贪心 117.56 min（仍优 **4.59%**）；`ALM-002`：振动 5.06 > 4.5 mm/s → `ALREADY_DISABLED`；2 条告警后均恢复 |
| 实时大屏 | Flask 9 个 JSON API + SSE `/api/stream`（:5055，`/api/sensors` 兼容返回全量历史 `rows/total/window`）；中文深色工业控制室风大屏：SVG 交互式布局（12 条 AGV 独立贝塞尔任务路径 + 编号徽标 + 碰撞避让 + 选中任务 deadhead/活动路径）、6 个 KPI、告警时间线、重优化卡、工艺路线/CNC 负荷/工单工序矩阵、13 传感器瓦片（312 点 sparkline + 阈值线）、基线/重优化甘特图、A* 对比、12 个仓储卡片、点击/键盘联动检查栏、响应式与 reduced-motion |
| 现有站点增强 | `twin-bridge.js/css` 在线探测 `:5055`、SSE 接管 OEE/产量/良率/能耗/在制品等 HUD 与侧滑实时面板（三类 A* 对比、A* 工艺路线/排程、设备负荷条、13 传感器、告警/重规划详情、CAD 同步状态、连接中/离线/重连状态、`Esc` 关闭与焦点管理）；后端未启动或 `file://` 打开时自动回退离线演示，不破坏原 Three.js 场景、齿轮箱/紧固件设计器、搜索与 DXF 导出 |
| 一键集成 | `python scripts\run_digital_twin.py` 约 18–25 s（本次实测 18.16 s）：以独立子进程启动 Broker、Dashboard、Processor、CAD Sync、Simulator（CLI/文件契约协作）→ 等待 24 tick 完成 → `--stop-file` 标记 + `finally` 优雅关闭 → 写 `runtime/orchestration_result.json`；若桌面版或“启动实时大屏.cmd”已启动后端则自动复用该 5055 服务，不重复占用端口 |
| 模块划分三原则 | 14 个脚本单一职责；业务模块间零 import，仅通过 CLI 子进程 + JSON/CSV 文件契约传数据（`validate_system.py` S-07 静态审计）；`Capstone3/tests` 41 个 unittest 脱离 AutoCAD/网络运行（S-08）；网站 5 个模块仅经 host API 协作，`tests/modules-test.html` 19 项离线自测（F-06） |
| 自动验收 | `python scripts\validate_system.py --require-docs` → **PASS=54, WARN=0, FAIL=0**（见 `Output_Data/validation_report.txt`） |

---

## 2. 快速开始

环境：Windows 10/11 x64、Python 3.12（已安装依赖见 `requirements.txt`）。在 PowerShell 中执行：

```powershell
Set-Location 'E:\数字孪生车间\Capstone3'

# 0) 如换机器，先安装依赖（--only-binary 避免源码构建）
python -m pip install --only-binary=:all: -r requirements.txt

# 1) 运行时自动验收（不需要先启动任何服务）
python scripts\validate_system.py

# 1b) 模块单元测试（脱离 AutoCAD / 网络 / MQTT Broker，41 个用例）
python -m unittest discover -s tests -p "test_*.py" -v

# 2) 一键全链路：生成/提取 DXF → 数据模型 → 三类 A* → MQTT Broker → 大屏 → 遥测 → 告警重排 → CAD 同步 → 优雅关闭
python scripts\run_digital_twin.py

# 3) 最终交付验收（含单元测试 / 网站模块检查 / PDF / MP4 / 评审表 / 文档硬性检查）
python scripts\validate_system.py --require-docs
```

网站侧的模块内核可脱离 Python 单独验证：直接用浏览器（Edge / Chrome）打开 `E:\数字孪生车间\tests\modules-test.html`，页面会离线运行 19 项断言并显示 `PASS / FAIL` 汇总（也可打开桌面版 `site\tests\modules-test.html`）。

单独打开实时大屏（使用已有运行产物）：

```powershell
cd 'E:\数字孪生车间\Capstone3'
python scripts\dashboard_server.py --port 5055
# 浏览器访问 http://127.0.0.1:5055/
```

现有 NEXUS 三维站点接入实时孪生：

```powershell
# 保持 dashboard_server.py 运行，再任选其一：
#   A. 同源入口： http://127.0.0.1:5055/site/
#   B. 静态服务： powershell -File E:\数字孪生车间\serve.ps1 -Port 8765  →  http://localhost:8765/
# 未启动 dashboard_server 时，直接双击 E:\数字孪生车间\index.html（file://）即离线演示模式。
```

可选：启动 `python scripts\run_digital_twin.py --autocad` 时，`cad_sync.py` 会尝试用 pyautocad COM 连接已打开的 AutoCAD；连接失败自动降级为 ezdxf 生成 `CAD_Models/factory_layout_live.dxf` 与预览 PNG，不影响交付。

重新生成报告 / 视频（通常在重新运行全链路与最终验收之后执行）：

```powershell
python tools\make_report.py    # → Output_Data\Capstone3_Report.pdf（约 14 页）
python tools\record_demo.py    # → Output_Data\digital_twin_demo.mp4（30.00 s，1280×720，H.264）
```

> 端口占用：`run_digital_twin.py` 与 `dashboard_server.py` 使用 TCP **1883**（内嵌 MQTT Broker）与 **5055**（Flask/SSE）。若 5055 上已运行 Capstone 3 大屏后端（桌面版自动启动、`启动实时大屏.cmd` 或手工 `dashboard_server.py` / `run_digital_twin.py`），`run_digital_twin.py` 会识别 `/api/health` 并复用该服务、结束后保持其运行；1883 若被 Mosquitto 等其它进程占用仍需先停止对应进程。停止后端：`启动实时大屏.cmd -Stop` 或结束占用 5055 的 `dashboard_server.py` 进程。

---

## 3. 11 项交付物

交付物同时保存在 `Output_Data\`（便于自动验收与直接提交）与 `Deliverables\`（打包提交副本，结构与 `Output_Data\` 相同并附 `scripts\` 副本指针说明）。

| # | 交付物 | 位置 | 说明 |
| :---: | --- | --- | --- |
| 1 | `factory_data.json` | `Output_Data/` | 布局 + 空间校验 + 工艺/工单/仓储/运输模型（`schema=capstone3.factory.v2`） |
| 2 | `process_plan.csv` | `Output_Data/` | 32 行工艺路径计划（8 工单 × 4 工序），含 A* 与贪心路线对照 |
| 3 | `schedule.csv` | `Output_Data/` | 32 行生产调度（开始/结束 min、设备、A* 与 EDD makespan） |
| 4 | `warehouse_sequence.csv` | `Output_Data/` | 12 行 AGV 出入库次序（A* vs 最近邻，含紧急期限与惩罚） |
| 5 | `sensor_log.csv` | `Output_Data/` | 312 行 MQTT 遥测（13 传感器 × 24 tick），含阈值、越限、告警状态与故障注入标记 |
| 6 | `replan_log.csv` | `Output_Data/` | 告警→禁用→重优化审计（`REPLAN-001`）；配套 `process_plan_replanned.csv`、`schedule_replanned.csv` |
| 7 | `validation_report.txt` | `Output_Data/` | 54 项自动检查明细、关键指标、交付物清单、评分对照、复现命令 |
| 8 | `scripts/` | `Capstone3/scripts/` | **恰好 14 个核心 Python 脚本**（见第 5 节） |
| 9 | `digital_twin_demo.mp4` | `Output_Data/` | 30.00 s / 1280×720 / 30 fps / H.264+yuv420p，6 幕数据驱动演示 |
| 10 | `Capstone3_Report.pdf` | `Output_Data/` | 中文技术报告（14 页）：架构、提取、模型、A*、实验、MQTT、重优化、仪表板、验证、评分自检 |
| 11 | `Peer_Review_Form.md` | `Capstone3/`、`Output_Data/` | 同行评审表：交付物核对、A–I 评分、12 项验收用例、问题与签字 |

额外的支撑文件：

- `CAPSTONE3` 根目录：`README.md`（本文件）、`Prompt_Log.md`（AI 辅助过程日志）、`requirements.txt`、`Peer_Review_Form.md`。
- `CAD_Models/`：`factory_layout.dxf`（AutoCAD R2010 / AC1024，mm，13 图层，带属性块）、`factory_layout_live.dxf`（实时同步：`STATUS_LIVE` / `STATUS_DISABLED` 图层、禁用块与文字标注）、`factory_layout.r2010.dxf`。
- `Documentation/figures/`：`fig_architecture.png`、`fig_optimization.png`、`fig_cnc_load.png`、`fig_gantt.png`、`fig_sensor_fault.png`、`demo_poster.png` 及视频关键帧 `still_*.png`。
- `Documentation/screenshots/`：真实浏览器截图（大屏 6 张：`dashboard_top / dashboard_layout / dashboard_replan / dashboard_opt_sensors / dashboard_sensors_gantt / dashboard_warehouse`；现有站点在线按钮、在线面板与离线回退 3 张）。交付后界面升级时已按 1296×886 视口重拍大屏与站点在线截图，离线截图保留既有证据。
- `runtime/`：`state.json`、`optimization_summary.json`、`cad_sync.json`、`orchestration_result.json`、`dashboard.log` 等运行态文件。

---

## 4. 课程要求对应关系

| 课程要求 | 实现位置 | 验收要点 |
| --- | --- | --- |
| 工厂布局：4 CNC + 1 CMM + 原料缓冲区 + 成品输送带 + 仓储区 + 传感器 + AGV 待命点 | `tools/generate_factory_dxf.py` → `CAD_Models/factory_layout.dxf`；`scripts/extract_factory.py` | 图层 `WALL/MACHINE/INSPECTION/BUFFER/CONVEYOR/WAREHOUSE/WAREHOUSE_ZONE/AGV/SENSOR/ROUTE/TEXT/DIM`；块 `CNC_MACHINE/CMM_STATION/SENSOR_POINT` 带属性；ezdxf `virtual_entities()` + Shapely 提取 |
| 工艺/调度数据模型 | `scripts/data_model.py` | 产品族柔性设备集合、单件工时与换型、OP10→OP20→CMM→CONV 工序链、14 位置曼哈顿运输矩阵、12 仓储任务与紧急期限 |
| A* 优化三类任务 | `scripts/astar_core.py` + `process_optimizer.py` / `schedule_optimizer.py` / `warehouse_optimizer.py` | 三类均严格优于贪心基线；统一优先队列 A*、可采纳启发式、重开、上界剪枝、搜索统计 |
| 导出 3 个 CSV | 三个优化器 | `process_plan.csv`、`schedule.csv`、`warehouse_sequence.csv` 与运行摘要 |
| paho-mqtt 模拟温度/振动/状态 | `scripts/mqtt_broker.py`、`scripts/mqtt_simulator.py`、`scripts/mqtt_processor.py` | MQTT 3.1.1：CONNECT/CONNACK、PUBLISH QoS0/1 + PUBACK、SUBSCRIBE/SUBACK、通配符、PING、DISCONNECT；312 条遥测 |
| 实时仪表板 | `scripts/dashboard_server.py`、`dashboard/`、根站点 `twin-bridge.js/css` | Flask REST 9 端点 + SSE；大屏与三维站点 HUD 均实时更新；`file://` 离线回退 |
| 告警禁用设备并自动重优化 | `scripts/mqtt_processor.py`、`scripts/alarm_replan.py`、`scripts/cad_sync.py` | 超阈值 → 禁用 CNC-02 → 重跑工艺与排程 → 写 CSV 与日志 → 状态/布局/大屏同步红色禁用 |
| 一键启动与优雅关闭 | `scripts/run_digital_twin.py` | 启动 5 个组件，等待模拟完成，`finally` 逆序关闭 |
| 自动验收 | `scripts/validate_system.py` | 54 项检查，逐项证据写入 `validation_report.txt` |

### 4.1 三类 A* 设计摘要

- **通用框架**（`astar_core.py`）：`heapq` 优先队列按 `f = g + h` 扩展，维护 `g_score`、父指针、`closed`、重开计数；支持 `upper_bound` 剪枝；每次搜索返回最优解、路径、总代价、扩展/生成/推入数、最大 frontier、重开次数与耗时。
- **① 工艺路径**：状态为按产品族依次选择 OP10/OP20 的 CNC 组合（4 族 × 3×3）；目标 = 加工时间 + 族间换型 + 工序间转运 + 凸拥堵成本 `max(0, load−48) × 0.9`（按 min 计）；启发式为剩余族最小加工/换型/转运下界 + 当前负载对拥堵项的边际下界。贪心基线所有族选默认 CNC-01→CNC-02。
- **② 生产调度**：状态为 8 个工单的排列，list-schedule 解码器按固定 A* 工艺路线计算 OP10→OP20→CMM-01→CONV-01 的起止时间，目标为最小化 makespan；启发式结合已排机器负载下界与未排工单剩余工序链下界，以 EDD 解作初始上界剪枝。贪心基线为 EDD 交期最早优先（并列按 HIGH 优先级 / 总工时 / 订单号）。
- **③ 仓储出入库**：状态 `(served_mask, last_task)`，从 AGV 待命点出发服务 12 个任务（6 入库 + 6 出库）并返回待命点；目标 = 曼哈顿行驶米数 + 紧急任务超期惩罚 80 m/次；启发式为“到待命点及未服务任务的最小生成树下界”。贪心基线为最近邻（忽略紧急期限）。

### 4.2 告警重优化说明

1. `mqtt_simulator.py` 从 tick 4 起对 CNC-02 注入故障：温度、振动逐步放大，tick 5 温度 80.90 ℃ 首次超过 80 ℃，tick 6 振动 5.06 mm/s 首次超过 4.5 mm/s，故障窗口持续 9 个 tick 后恢复正常。
2. `mqtt_processor.py` 逐条订阅并写 `sensor_log.csv`；首次 CNC 类设备越限生成告警并置设备为 `DISABLED`，随后以子进程方式调用 `alarm_replan.py` CLI（`--device/--sensor/--metric/--value/--threshold/--out-dir/--result-json`）并读取其 JSON 结果合并进 `runtime/state.json`；同一设备的后续告警记为 `ALREADY_DISABLED`，不重复触发重优化。两者之间没有任何 Python import。
3. `alarm_replan.py` 在合格 CNC 集合中剔除被禁用设备后，分别以子进程调用 `process_optimizer.py`（`--disabled --out --no-summary --result-json`）与 `schedule_optimizer.py`（`--process-plan --disabled --out --no-summary --result-json`），只通过 CSV/JSON 文件契约交换数据；输出 `process_plan_replanned.csv`、`schedule_replanned.csv`，追加 `replan_log.csv`，并通过 `--result-json` 返回新路线与两段摘要给调用方；主优化结果 CSV 不被覆盖，便于对照。
4. 本轮重优化：F-C 由 CNC-02→CNC-02 改为 CNC-03→CNC-03，新工艺总代价 311.772 min，新排程 makespan 112.16 min（重排贪心 117.56 min，仍优 4.59%），新排程中 CNC-02 无任何工序分配。
5. `cad_sync.py` 把禁用状态写入 `factory_layout_live.dxf`（`STATUS_DISABLED` 图层、红色禁用块与 `● DISABLED / CNC-02` 标注）并渲染 `cad_live_preview.png`；仪表板与大屏实时显示红色禁用与重优化卡片。

### 4.3 实时仪表板与现有站点桥接

- **独立大屏**（`http://127.0.0.1:5055/`）：`dashboard/index.html + dashboard.css + dashboard.js`，零构建依赖、不引用外部 CDN。SSE `/api/stream` 在状态序列号变化或 15 s 心跳时推送完整 `state`；REST 接口包括 `/api/state`、`/api/factory`、`/api/optimization`、`/api/process`、`/api/schedule`、`/api/warehouse`、`/api/replan`、`/api/cad`、`/api/sensors`、`/api/health`。`/api/sensors` 保持原字段与路径，`rows` 返回全量遥测历史（默认 `limit=5000`，本轮 312 行），并附 `total`、`window`。
- **大屏内容**：顶部连接状态/阶段/时钟 + 6 个 KPI（阶段、工单/件数、makespan、在线传感器、告警与禁用设备、遥测样本）；SVG 车间布局（4 CNC + CMM + 原料缓冲区 + 输送带 + 仓储区 4 库区 + 13 传感器 + 状态色 + 3 m 比例尺）叠加 12 条 AGV 任务曲线（每任务一条二次贝塞尔曲线、编号徽标、起终点高亮；入库青色 / 出库琥珀色，徽标碰撞避让并带引线；点击徽标/曲线/卡片高亮对应任务 deadhead 与流动的活动路径）；告警时间线；告警自动重优化卡；实时事件流；三类 A* 对比卡；“工艺路线、CNC 负荷与工单工序矩阵”面板（4 产品族 A* vs 贪心路线、4 台 CNC A* vs 基线负荷与拥堵阈值线、8 工单 × 32 工序矩阵）；13 个传感器瓦片（当前值 + 312 点历史 sparkline + 阈值线 + 超限告警态）；可切换“A* 基线 / 告警重优化”的甘特图；12 个仓储出入库任务卡片；检查栏支持点击或键盘（Tab + Enter/Space）选择设备、传感器、甘特条、仓储卡片与 AGV 任务并联动详情，点击空白恢复默认提示；页脚显示 DXF 版本、`40×24 m` 比例尺与 CAD 同步时间；≤1250 px / ≤820 px 响应式重排并支持 `prefers-reduced-motion`。
- **NEXUS 站点桥接**：根目录 `twin-bridge.js`（检测 `http://127.0.0.1:5055/api/health`，加载 `/api/state`、`/api/optimization`、`/api/factory`、`/api/cad`，建立 SSE，注入右上角“实时孪生”按钮与侧滑面板，在线时设置 `window.__twinLive=true` 并暴露 `window.__Capstone3Bridge`、`window.__twinUpdateKpis`；接管 `#kpiOutput/#kpiYield/#kpiEnergy/#kpiWip/#oeeValue/#oeeRing` 等 HUD，标签改为计划产量、设备可用率、传感在线率、遥测完成度等真实指标）。面板内容：三类 A* 对比卡（工艺 / 排程 / 出入库）、A* 工艺路线（F-A~F-D）与 A* 排程顺序、带负荷条的 5 台设备、13 传感器瓦片、告警列表、重规划详情（新旧 makespan/工艺代价、受影响工单、新路线与新顺序）与 CAD 同步卡（同步时间、块数、禁用设备、DXF/PNG 路径）；连接中/在线/离线状态分色，支持 `Esc` 关闭、关闭按钮与焦点归还。`app.js` 的 `updateLiveKPIs()` 在 `__twinLive` 时跳过随机数值覆盖，离线时恢复原演示循环。
- **离线 / `file://` 回退**：不启动后端时，桥接显示“实时孪生离线演示”，侧滑面板提示“实时服务未连接，当前为离线演示模式”，HUD 恢复原演示值；不抛异常、不阻塞原 Three.js 场景与设计器加载；每 6 s 自动重试探测，后端恢复后自动切回在线，也可点击“重新连接”立即探测。

### 4.4 模块划分三原则落地（程序与网站）

**① 单一职责：每个模块只做一件事**

- Python 侧保持 `scripts/` 恰好 14 个核心脚本：`astar_core.py` 只提供通用 A* 算法；`extract_factory.py` 只做 DXF→JSON 空间提取；`data_model.py` 只做工艺/工单/仓储/运输建模；`process_optimizer.py` / `schedule_optimizer.py` / `warehouse_optimizer.py` 各自只解一类优化；`mqtt_broker.py` 只做 MQTT 3.1.1 消息转发；`mqtt_simulator.py` 只生成遥测；`mqtt_processor.py` 只负责订阅落盘、阈值告警与状态机；`alarm_replan.py` 只负责“禁用设备→重规划→审计日志”；`cad_sync.py` 只做 DXF 快照/预览；`dashboard_server.py` 只做只读 REST/SSE；`run_digital_twin.py` 只做进程编排；`validate_system.py` 只做验收。每个脚本同时把纯计算函数（如 `classify_telemetry`、`build_replan_event`、`build_component_commands`、`decode_sequence`、`sample_sensor`、`topic_matches`）与 IO/COM/网络代码分离。
- 网站侧 `modules/<id>/module.js` 每个文件只拥有一个视图面板，同时提供 `manifest.json` 声明入口/脚本/样式/依赖；`core/nexus-modules.js` 只做注册、排序、挂载与钩子分发，不含任何业务逻辑。

**② 松耦合：模块间只通过 JSON/CSV/CLI 契约传数据，不直接调用内部函数**

| 调用关系 | 协作方式 | 契约文件/参数 |
| --- | --- | --- |
| `run_digital_twin.py` → `mqtt_broker.py` / `dashboard_server.py` / `mqtt_processor.py` / `cad_sync.py` / `mqtt_simulator.py` | `subprocess.Popen` 独立子进程 | 各脚本公开 CLI（`--host/--port/--stop-file`、`cad_sync.py --watch`、`--result-json`） |
| `mqtt_processor.py` → `alarm_replan.py` | `subprocess.run`（可注入 `replan_runner` 便于测试） | `alarm_replan.py --device ... --result-json runtime/replan_result.json` → 读取事件、新路线与优化摘要 |
| `alarm_replan.py` → `process_optimizer.py` / `schedule_optimizer.py` | `subprocess.run`（可注入 `runner`） | `--factory/--disabled/--out/--no-summary/--result-json`；新工艺计划 CSV 作为排程输入 |
| 优化器之间 | 仅共享纯算法库 `astar_core.py`（无 IO、无项目状态） | 输入输出均为 JSON / CSV 文件 |
| 网站 5 个模块之间 | 不互相引用、不访问全局场景对象 | 只通过内核传入的 `host` API（`host.data`、`host.escHtml`、`host.showToast`、`host.selectStation`、`host.highlightPipe` 等）读写共享状态 |

- `run_digital_twin.py` 不再 import 任一组件内部类；关闭时先写 `runtime/.<component>.stop` 标记，让各子进程自行收尾，超时才 `terminate()`，最终由 `finally` 统一清理，避免孤儿进程与半写文件。
- 模块间只通过文件/套接字耦合：MQTT `1883`、Flask/SSE `5055`、`runtime/state.json`（原子写入）、`runtime/cad_sync.json`、`runtime/optimization_summary.json`、`Output_Data/*.csv`。`mqtt_processor.py` 的 `_handle_telemetry/_raise_alarm` 只合并 JSON 结果的公开字段，不感知优化器内部函数名。
- 网站侧 `module.js` 去掉注释后只允许出现一次 `window.NexusModules.register`，不得调用 `NexusModules.call/invoke/get/...` 或其它模块路径；`validate_system.py` 的 S-07 与 F-06 分别在构建期静态审计这两类边界（当前违规项 0）。

**③ 可测试：每个模块可脱离 AutoCAD / 网络 / 外设独立单元测试**

- Python：`Capstone3/tests/` 提供 9 个 `test_*.py` + `support.py` 小样本夹具（纯 JSON/CSV 字典），`python -m unittest discover -s tests -p "test_*.py"` 共 41 个用例全部通过，约 3 s：
  - `test_astar_core.py`：加权图最短路、不可达、上界剪枝、负代价拒绝；
  - `test_optimizers.py`：三类优化器在小夹具上 A* 优于贪心、禁用设备被排除/拒绝、`--result-json` CLI 契约；
  - `test_mqtt_processor.py`：阈值分类、日志行结构、初始状态、`build_replan_command`、注入式 `replan_runner` 验证“告警→禁用→重规划→状态合并”及失败降级，不需要 MQTT Broker；
  - `test_alarm_replan_cli.py`：命令构造与事件构造纯函数 + 真实子进程调用两个 optimizer 的端到端 CSV/JSON 契约、连续事件编号；
  - `test_extract_data_model.py`：临时生成 DXF → 提取（4 CNC/1 CMM/13 传感器/0 重叠）→ 富化为 v2 模型；
  - `test_cad_sync.py`：临时 DXF 上验证禁用机器层/标注/状态 JSON，`render_preview=False` 时不依赖 matplotlib 输出；
  - `test_dashboard_server.py`：Flask `test_client` 验证健康、`WAITING` 回退、状态/配置/CSV 端点与 SSE 首帧，不占端口；
  - `test_mqtt_broker_sim.py`：通配符匹配、采样确定性、故障窗口与阈值越限；Broker 绑定临时端口 `0` 后立即关闭；
  - `test_run_digital_twin.py`：编排命令构造（5 个子进程、端口/ticks/seed/stop-file 透传）与 `_dashboard_healthy()` 探测（临时端口 0 启动真实 Flask 后端验证“复用已运行的大屏后端”，关闭后返回 False；`DashboardServer.start()` 会把系统分配的端口回填到 `srv.port`）。
- 每个模块的纯函数都可直接单测：`astar_core.astar_search`、`process_optimizer.optimize_process`、`schedule_optimizer.list_schedule`、`warehouse_optimizer.decode_sequence`、`mqtt_broker.topic_matches`、`mqtt_simulator.sample_sensor`、`mqtt_processor.classify_telemetry`、`alarm_replan.build_replan_event`、`cad_sync.sync_once`（注入临时 DXF/JSON 路径）、`dashboard_server.create_app`、`run_digital_twin.build_component_commands`。`validate_system.py --require-docs` 的 S-08 会自动重跑全部单元测试。
- 网站：`core/nexus-modules.js` 暴露 `createRegistry()`（返回隔离内核实例）与纯函数 `validate(mod, manifest)`；`tests/modules-test.html` 离线运行 19 项断言（注册顺序、manifest 一致性、重复/缺 id 报错、`call/invoke` 隔离、钩子类型、`validate` 拒绝缺陷模块、模块脚本零跨模块引用回退检查）。F-06 另外在构建期校验 5 个 manifest、单模块页只加载自身脚本、根 `index.html` 引用与自测页存在。

---

## 5. 目录结构与 14 个核心脚本

```text
E:\数字孪生车间\Capstone3\
├─ README.md / Prompt_Log.md / Peer_Review_Form.md / requirements.txt
├─ scripts\                         # 恰好 14 个核心 Python 脚本（交付物 #8）
│  ├─ extract_factory.py            # ezdxf + Shapely 空间提取与校验 → factory_data.json
│  ├─ data_model.py                 # 工艺/工单/仓储/运输数据模型（v2）
│  ├─ astar_core.py                 # 通用优先队列 A*（启发式、重开、上界剪枝、统计）
│  ├─ process_optimizer.py          # ① A* 工艺路径 vs 贪心 → process_plan.csv
│  ├─ schedule_optimizer.py         # ② A* 生产调度（list-schedule）vs EDD → schedule.csv
│  ├─ warehouse_optimizer.py        # ③ A* 出入库/AGV 次序 vs 最近邻 → warehouse_sequence.csv
│  ├─ mqtt_broker.py                # 内嵌 MQTT 3.1.1 Broker（QoS0/1、通配符）
│  ├─ mqtt_simulator.py             # paho-mqtt 13 传感器模拟 + CNC-02 故障注入
│  ├─ mqtt_processor.py             # 订阅遥测、写 sensor_log.csv、阈值告警、触发重优化
│  ├─ alarm_replan.py               # 禁用设备 + 重跑 A* 工艺/排程 → *_replanned.csv、replan_log.csv
│  ├─ cad_sync.py                   # 实时 DXF 同步 + PNG 预览 + 可选 pyautocad COM
│  ├─ dashboard_server.py           # Flask REST + SSE（:5055）
│  ├─ run_digital_twin.py           # 一键启动全部组件（复用已运行的大屏后端）+ finally 优雅关闭
│  └─ validate_system.py            # 54 项自动验收 → validation_report.txt
├─ tests\                           # 模块单元测试（不计入 14 个核心脚本）
│  ├─ support.py                    # 纯 JSON/CSV 小样本夹具 + scripts 导入路径
│  ├─ test_astar_core.py            # A* 核心：最短路/不可达/上界剪枝/负代价
│  ├─ test_optimizers.py            # 三类优化器：A* 优于贪心、禁用约束、CLI JSON 契约
│  ├─ test_mqtt_processor.py        # 遥测分类/日志/初始状态/告警→禁用→重规划流程
│  ├─ test_alarm_replan_cli.py      # 事件构造纯函数 + optimizer 子进程端到端契约
│  ├─ test_extract_data_model.py    # 临时 DXF → 提取 → 数据模型 v2
│  ├─ test_cad_sync.py              # 临时 DXF/状态 → live DXF + cad_sync.json
│  ├─ test_dashboard_server.py      # Flask test_client REST/SSE，不占端口
│  ├─ test_mqtt_broker_sim.py       # 通配符、采样确定性、故障窗口、Broker 临时端口
│  └─ test_run_digital_twin.py      # 5 个组件子进程命令/端口/stop-file 契约
├─ tools\                           # 辅助生成器（不计入 14 个核心脚本）
│  ├─ generate_factory_dxf.py       # ezdxf 生成 40m×24m 工厂布局 DXF（13 图层、带属性块）
│  ├─ make_report.py                # matplotlib 图表 + ReportLab 中文 PDF 报告
│  └─ record_demo.py                # Pillow 逐帧绘制 + imageio-ffmpeg 编码 30 s 演示视频
├─ dashboard\                       # index.html / dashboard.css / dashboard.js
├─ CAD_Models\                      # factory_layout.dxf、factory_layout_live.dxf
├─ Output_Data\                     # 11 项交付物 + 重优化 CSV + cad_live_preview.png
├─ runtime\                         # state.json、optimization_summary.json、cad_sync.json、orchestration_result.json
├─ Documentation\
│  ├─ figures\                      # 报告图表与视频关键帧
│  └─ screenshots\                  # 真实浏览器截图
└─ Deliverables\                    # 提交用交付物副本（Output_Data 副本 + 说明）
```

各脚本行数规模：约 4 810 行核心 Python 代码（`extract_factory.py` 353、`data_model.py` 265、`astar_core.py` 168、`process_optimizer.py` 293、`schedule_optimizer.py` 333、`warehouse_optimizer.py` 304、`mqtt_broker.py` 329、`mqtt_simulator.py` 235、`mqtt_processor.py` 560、`alarm_replan.py` 328、`cad_sync.py` 409、`dashboard_server.py` 265、`run_digital_twin.py` 338、`validate_system.py` 631），另有 `tests/` 的 9 个测试文件 + `support.py`（约 968 行，41 个 unittest 用例）、`tools/` 的 3 个生成器与 `dashboard/` 前端。

---

## 6. 数据文件与关键字段

| 文件 | 行/规模 | 关键字段 |
| --- | --- | --- |
| `factory_data.json` | 约 61 KB | `schema`、`dxf`、`layout`、`layers`、`blocks`、`machines`、`inspection`、`areas`（含 `warehouse_zones`）、`agv`、`sensors`、`spatial_summary`、`process_model`、`work_orders`、`warehouse_tasks`、`transport`、`kpi_baseline` |
| `process_plan.csv` | 32 行 | `order_id,family,operation,machine_id,sequence,start_min,end_min,duration_min,qty,unit_min,setup_min,route_astar,route_baseline,astar_total_cost,baseline_total_cost,...` |
| `schedule.csv` | 32 行 | `order_id,family,operation,machine_id,start_min,end_min,duration_min,astar_makespan_min,baseline_makespan_min,astar_sequence,baseline_sequence,...` |
| `warehouse_sequence.csv` | 12 行 | `seq,task_id,type,from_location,to_location,travel_m,deadline_min,completion_min,late,penalty_m,astar_total_cost_m,baseline_total_cost_m,...` |
| `sensor_log.csv` | 312 行 | `timestamp,tick,sensor_id,target_id,metric,value,unit,alarm_high,threshold_exceeded,alarm_state,fault_injected,topic` |
| `replan_log.csv` | 1 行 | `event_id,timestamp,trigger_sensor,trigger_metric,trigger_value,threshold,target_device,action,disabled_machines,affected_orders,old_process_cost,replanned_process_cost,old_makespan_min,replanned_makespan_min,replan_baseline_greedy_makespan_min,improvement_vs_replan_greedy_pct,details` |
| `runtime/state.json` | 原子写入 | `seq, phase, updated_at, disabled_machines, alarms, machines, replan, telemetry, events` 等（大屏与桥接实时读取） |
| `runtime/optimization_summary.json` | 三类摘要 | `process_route` / `schedule` / `warehouse_sequence` 的 A* 与基线指标、序列、搜索统计 |
| `runtime/orchestration_result.json` | 1 次运行 | `duration_s`、`result.phase`、`result.telemetry_rows`、`result.alarms`、`result.disabled_machines`、`result.replan`、`url` |

> 所有 CSV 为 UTF-8（带或不带 BOM 均可被脚本 `utf-8-sig` 读取）；JSON 为 UTF-8 无 BOM；`runtime/*.json` 采用临时文件 + `os.replace`（Windows 失败重试）原子替换。

---

## 7. 验证与常见问题

### 7.1 验证报告

`Output_Data/validation_report.txt` 覆盖工程结构、工厂数据、A*、MQTT 与重优化、仪表板/网站模块化、集成与文档共 54 项检查：

- 工程结构 S-01~S-08：`scripts/` 恰好 14 个脚本、全部可编译、技术栈可导入、11 项交付物与文档类交付物齐备；S-07 静态审计松耦合（业务脚本不直接 import/调用其它模块内部函数，必须走 CLI + JSON/CSV 契约）；S-08 自动发现并运行 `Capstone3/tests` 的全部 unittest（41 个用例须全绿）。
- A 工厂数据提取：4 CNC、1 CMM、缓冲区、输送带、仓储区 4 库区、AGV、13 传感器、Shapely 包含与重叠校验。
- B/C 模型与 A*：产品族/工单/任务、统一 A* 框架、三类优化结果严格优于基线、搜索统计完整。
- D/E MQTT 与重优化：Broker/模拟器/处理器行为、312 行遥测、2 条告警、CNC-02 禁用、`REPLAN-001` 与重排 CSV。
- F 仪表板与网站集成：REST 9 接口状态码与字段、SSE 首帧 `text/event-stream` + `data:`、根站点 `twin-bridge.js/css` 引用与 `__twinLive` 覆盖、CAD 同步文件；F-05 校验桌面版 `Program.cs` 启动自动拉起 `dashboard_server.py`（`EnsureBackendRunning` / `.desktop-dashboard.stop`）、桥接 `ensure-backend` 消息与根目录 `start-live.ps1` / `启动实时大屏.cmd` 一键后端；F-06 校验 5 个模块的 manifest/注册一致性、模块脚本只经 host API 协作（无跨模块/全局泄漏）、单模块页只加载自身脚本、`tests/modules-test.html` 离线自测页存在。
- 实时连接自愈（新增）：桌面版 `NEXUS GEARWORKS.exe` 启动即自动拉起本地只读大屏后端 `dashboard_server.py`（`pythonw` 后台，无窗口；若 5055 已有健康 Capstone 3 后端则复用），退出时若由本进程启动则写 `.desktop-dashboard.stop` 优雅关闭并在超时后回收；网页版可双击 `启动实时大屏.cmd`（`start-live.ps1`：自动查找已装 flask 的 Python、后台启动、等待 `/api/health` 就绪并打开 `http://127.0.0.1:5055/`，`-Stop` 可停止）；桥接首次探测失败后按 1.2 / 2.5 / 4 / 6 秒重试，并向桌面宿主发送 `ensure-backend`；`run_digital_twin.py` 通过 `_dashboard_healthy()` 复用已运行的大屏后端（不再因 5055 已占用而报错）。
- G 集成：`orchestration_result.json` 与编排脚本子进程组件/`--stop-file`/`finally` 清理。
- H/I 文档：MP4 ≥ 100 KB、PDF ≥ 30 KB、Peer_Review_Form ≥ 500 B、README / Prompt_Log / requirements 存在。

### 7.2 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| `run_digital_twin.py` 报端口占用 / `OSError 10048` | 1883 被 Mosquitto 等其它进程占用，或 5055 被非 Capstone 3 的服务占用。若 5055 上已是健康的 Capstone 3 大屏后端（桌面版自动启动、`启动实时大屏.cmd`、手工 `dashboard_server.py`），编排器会自动复用、不再报错；其它情况先结束占用 1883/5055 的进程再运行。`validate_system.py` 使用随机/临时端口，不冲突。 |
| 浏览器打开 `http://127.0.0.1:5055/` 无样式/数据 | 需保持 `dashboard_server.py` / 桌面版后台服务 / `run_digital_twin.py` 运行；网页版请双击根目录 `启动实时大屏.cmd`（或运行 `start-live.ps1`）；刷新页面；确认不是用 `file://` 打开 `dashboard/index.html`（该页面依赖 Flask 注入的 `/api/*`）。 |
| 根站点右上角一直“实时孪生离线演示” | 后端未启动或 `5055` 不可达。桌面版启动时会自动拉起后端并在探测失败时响应 `ensure-backend` 再次确保；网页版请双击 `启动实时大屏.cmd`（需已安装 Python 3 + flask，脚本会自动查找解释器并等待 `/api/health` 就绪）。桥接首次重试 1.2 s、逐次退避到 6 s；启动后端后无需刷新（或刷新一次）即可变为“实时孪生实时在线”。 |
| 三维场景中间全白，但左右 HUD、KPI 与“实时孪生”面板仍正常更新 | WebGL 上下文被显卡驱动或浏览器回收（控制台可见 `CONTEXT_LOST_WEBGL`，常见于双显卡切换、GPU 进程重启或同时打开多个占用 GPU 的页面）。`app.js` 已监听 `webglcontextlost` / `webglcontextrestored` 并带 1.5 s 看门狗：浏览器能恢复时直接恢复并隐藏提示；否则约 3.2 s 后自动重载（`?skipboot=1&recovered=1`，跳过启动动画）；若 1 分钟内自动重载已超过 2 次，则停止自动重载并保留遮罩与“立即重新加载三维场景”按钮。`file://` 离线、`/site/`、8765 静态服务与桌面版均适用。 |
| 根站点通过 `http://localhost:8765/` 打开后无实时数据 | 跨域 CORS 需后端在线；`dashboard_server.py` 已对所有 `/api/*` 响应加 `Access-Control-Allow-Origin: *`。若仍失败，使用同源 `http://127.0.0.1:5055/site/` 验证。 |
| `--autocad` 无效果 | 未检测到运行中的 AutoCAD COM 或 pyautocad 连接失败；脚本自动降级为 ezdxf 写 `factory_layout_live.dxf` 并渲染 PNG，属预期稳健行为。 |
| 视频中中文字体与报告不同 | 视频用系统“微软雅黑”（Pillow 加载 `C:\Windows\Fonts\msyh.ttc`），PDF 用同一字体文件嵌入；如换到无该字体的机器重新生成，脚本会回退到宋体 / SimHei，或可从现有交付物直接使用。 |
| `validate_system.py --require-docs` 报 H-Pee / H-digi / H-Cap | 交付物缺失：确认 `Output_Data/Peer_Review_Form.md`、`digital_twin_demo.mp4`、`Capstone3_Report.pdf` 存在；运行 `python tools\make_report.py` 与 `python tools\record_demo.py` 重新生成。 |

---

## 8. 与现有 NEXUS 平台的关系

- 根目录 `E:\数字孪生车间\index.html` 是原有 Three.js 8 工位可视化站点；本次仅增量追加 `twin-bridge.css` 与 `twin-bridge.js` 引用，并在 `app.js` 的 `updateLiveKPIs()` 增加 `window.__twinLive` 判断。原有三维场景、8 工位路线分析、公共工程管道、五视图决策面板、齿轮箱 / 紧固件参数化设计、A3 图纸与 DXF/3D DXF 导出、全局图纸搜索全部保留。
- 桌面版：`E:\数字孪生车间\desktop-app\NEXUS GEARWORKS.exe` 由 `build-desktop.ps1` 重建，`desktop-app\site\` 现已包含 `twin-bridge.js/css`、`core/nexus-modules.js`、`modules/`、`tests/modules-test.html` 与最新 `index.html/app.js/styles.css`；**桌面版启动时自动拉起 `Capstone3\scripts\dashboard_server.py`（127.0.0.1:5055 只读大屏后端，退出时自动关闭），桥接立即可用；若 5055 已有健康后端则复用**，在线显示实时孪生面板，离线（未安装 Python+Flask 等）保持演示模式。网页版直接打开根站点时，双击根目录 `启动实时大屏.cmd` 一键启动同一后端并打开调度大屏。
- 课程评分与提交材料均以 `Capstone3\` 为准；根站点与桌面版的增强只作为“现有前端强项 + 实时数据接入”的加分展示，不改变原有功能入口与操作方式。

---

## 9. 成员1（R1）CAD/工艺场景补齐（2026-12-28）

- `CAD_Models/factory_layout.dxf` / `tools/generate_factory_dxf.py`：新增 `HEAT_TREAT` 图层（`HT-01` 60.0 m² 热处理区 + `HT-FURN-01/02` 两台热处理炉）与 `CHARGER` 图层（`CHG-ZONE` 3.36 m² 充电区 + `CHG-01/02` 两台 7 kW 充电桩）；业务图层 14 个；`TEXT` 图纸说明确认 `CONV-01` 架空（+2200 mm）、`AGV-DEPOT` 位于其下（垂直净空 ≥800 mm），原 1.26 m² 重叠已闭环。
- 新增 `tools/verify_layout_geometry.py` 10 项几何校验（G-01~G-10，全部 PASS）与 `Documentation/工艺流转说明_两个零件.md/.docx`（两个代表零件 GBX-220 壳体 / SHF-120 轴套的工序流转、热处理参数、检测物流衔接及 R3 口径对齐）。
- 已重跑 `run_digital_twin.py` 刷新 `Output_Data/`、`Deliverables/` 与 `CAD_Models/factory_layout_live.dxf`；A* 指标不变（269.474 min / 71.04 min / 240.8 m），`validate_system.py --require-docs` 仍为 **PASS=54, WARN=0, FAIL=0**。报告 PDF / 演示视频未重生成，因全部指标与布局工位坐标保持不变。

---

*最后更新：2026-12-28 · 数据来自 `run_digital_twin.py`、`unittest`（41 用例）与 `validate_system.py --require-docs`（PASS=54）的实际运行产物；如重新运行全链路，请以新生成的 `Output_Data/` 与 `runtime/` 为准并重新生成报告、视频与 `Deliverables/` 副本。*
