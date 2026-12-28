# Capstone 3 同行评审表 · Peer Review Form

> 课程：数字孪生车间 — 工艺路径、加工优先级与出入库次序优化  
> 项目：NEXUS GEARWORKS 数字孪生车间（Capstone 3 实时优化与调度扩展）  
> 评审形式：同伴互评 / 交付物复核  
> 评审日期：______________　评审人：______________　学号 / 小组：______________

---

## 1. 评审说明

本表用于同伴评审人按课程 7 项功能要求、11 项交付物与 9 项评分权重，对 `E:\数字孪生车间\Capstone3` 进行可复现的验收与评分。建议评审人先按第 2 节命令完整运行一次，再依据证据逐项打分；所有结论均应来自实际检查而非仅凭说明文档。

**评审证据根目录**：`E:\数字孪生车间\Capstone3`

| 评审步骤 | 命令（在 Capstone3 目录执行） | 期望结果 |
| --- | --- | --- |
| ① 安装依赖 | `python -m pip install --only-binary=:all: -r requirements.txt` | 全部依赖可导入 |
| ② 运行时验收 | `python scripts\validate_system.py` | `PASS=51, WARN=0, FAIL=0`（文档齐备时） |
| ③ 一键全链路运行 | `python scripts\run_digital_twin.py` | 约 20–25 s，`phase=COMPLETE`、遥测 312 行、告警 2 条、禁用 `CNC-02`、`REPLAN-001` |
| ④ 最终交付验收 | `python scripts\validate_system.py --require-docs` | `PASS=51, WARN=0, FAIL=0`，退出码 0 |
| ⑤ 打开实时大屏 | 运行 `python scripts\dashboard_server.py --port 5055` 后访问 `http://127.0.0.1:5055/` | 大屏 SSE 实时在线，显示 13 传感器、A* 指标、甘特图与告警重优化 |
| ⑥ 打开现有三维站点 | 未启动后端时直接双击 `E:\数字孪生车间\index.html`；或通过 `http://127.0.0.1:5055/site/` 在线打开 | 离线：右上角显示“实时孪生离线演示”；在线：显示“实时孪生实时在线”并接管 HUD KPI |

> 说明：一次完整运行 `run_digital_twin.py` 会重写 `Output_Data/` 下 CSV、`runtime/` 状态与 `validation_report.txt` 的部分运行期内容，但不会改动 `scripts/`、`dashboard/`、`tools/` 与 PDF / MP4。评审人复跑后应以新生成的 `sensor_log.csv` 与 `replan_log.csv` 为准。

---

## 2. 11 项交付物核对

| # | 交付物 | 位置 | 核对要点 | 评审人勾选 |
| --- | --- | --- | --- | --- |
| 1 | `factory_data.json` | `Output_Data/` | 含 DXF 图层/块/实体、4 CNC、1 CMM、原料缓冲区、输送带、仓储区 + 4 库区、AGV 待命点、13 传感器、Shapely 空间校验、工艺/工单/仓储/运输模型 | ☐ |
| 2 | `process_plan.csv` | `Output_Data/` | 32 行 = 8 工单 × 4 工序；含设备、起止时间、单件/批量工时、A* 与贪心路线对照 | ☐ |
| 3 | `schedule.csv` | `Output_Data/` | 32 行；A* makespan 71.04 min，EDD 贪心 76.79 min；OP10→OP20→CMM→CONV 先后约束正确 | ☐ |
| 4 | `warehouse_sequence.csv` | `Output_Data/` | 12 个 AGV 任务（6 入库 + 6 出库）；A* 240.8 m vs 最近邻贪心 405.2 m；紧急任务 0 超期 | ☐ |
| 5 | `sensor_log.csv` | `Output_Data/` | 312 行 = 13 传感器 × 24 tick；含温度/振动/湿度、阈值、越限标记、告警状态与故障注入标记 | ☐ |
| 6 | `replan_log.csv` | `Output_Data/` | `REPLAN-001`：触发传感器/指标/数值、动作、禁用设备、受影响工单、前后代价与 makespan、重排 vs 贪心收益；另有 `process_plan_replanned.csv`、`schedule_replanned.csv` | ☐ |
| 7 | `validation_report.txt` | `Output_Data/` | 51 项检查逐项 PASS；含关键指标、11 项交付物清单、评分对照与复现命令 | ☐ |
| 8 | `scripts/` | `Capstone3/scripts/` | **恰好 14 个 `.py`**；覆盖空间提取、数据模型、A*、三类优化、MQTT Broker/模拟器/处理器、告警重优化、CAD 同步、Flask/SSE、一键编排、自动验证 | ☐ |
| 9 | `digital_twin_demo.mp4` | `Output_Data/` | 30.00 s，1280×720，30 fps，H.264 / yuv420p，约 1.6 MB；6 幕：标题、DXF 提取、三类 A* 对比、MQTT 故障遥测、告警禁用与重优化、仪表板/集成/交付总结 | ☐ |
| 10 | `Capstone3_Report.pdf` | `Output_Data/` | 中文技术报告（约 14 页）：摘要、架构、布局提取、数据模型、A* 算法、实验对比、MQTT 与告警重优化、仪表板与集成、验证与评分自检 | ☐ |
| 11 | `Peer_Review_Form.md` | `Capstone3/`、`Output_Data/`、`Deliverables/` | 本评审表 | ☐ |

**评审人交付物完整性结论**：☐ 11 / 11 齐备　☐ 缺 ______ 项

---

## 3. 评分表（满分 100 分）

> 评分权重来自课程评分标准。评审人可在“建议得分”列直接写分数，并在“评审意见”列写明扣分或加分依据。

| 评分项 | 分值 | 课程要求 | 项目证据（可复核） | 自检 | 建议得分 | 评审意见 |
| --- | :---: | --- | --- | :---: | :---: | --- |
| **A 工厂数据提取** | 10 | 用 ezdxf / pyautocad 读取 DXF，提取布局并做空间查询 | `tools/generate_factory_dxf.py` 生成 `CAD_Models/factory_layout.dxf`（13 图层、带属性块）；`scripts/extract_factory.py` 用 ezdxf + Shapely 提取并校验：4 CNC、1 CMM、原料缓冲区、输送带、WMS 4 库区、AGV 待命点、13 传感器；`overlaps=[]`、`sensors_inside_target=True`、`sensors_inside_building=13` | 10 | ____ | |
| **B 调度模型** | 10 | 建立工艺路线、工单、设备能力与调度参数模型 | `scripts/data_model.py` + `factory_data.json`：4 产品族（F-A~F-D）、8 工单（WO-1001~1008）、39 件、32 工序；OP10 合格 CNC-01/02/03、OP20 合格 CNC-02/03/04；CMM/CONV 固定资源；换型时间、单件工时、转运矩阵（14 位置）与 12 个 AGV 任务 | 10 | ____ | |
| **C A* 优化** | 15 | 工艺路径、加工优先级、出入库次序三类任务用 A* 优化，并与基线对比 | `scripts/astar_core.py` 通用 A*（可采纳启发式、优先队列、重开、上界剪枝、统计）；① 工艺路径 269.474 vs 357.22 min（**-24.56%**，拥堵成本 97.38→16.49）；② 排产 makespan 71.04 vs 76.79 min（**-7.49%**）；③ 仓储 240.80 vs 405.20 m（**-40.57%**，紧急惩罚 80→0）；均严格优于贪心基线，搜索统计完整（198 / 3573 / 21985 次扩展） | 15 | ____ | |
| **D MQTT 集成** | 10 | 用 paho-mqtt 发布/订阅模拟传感器数据 | `scripts/mqtt_broker.py` 内嵌 MQTT 3.1.1 Broker（QoS0/1、通配符、SUBACK/PUBACK）；`scripts/mqtt_simulator.py` 以 paho-mqtt 2.x 发布 13 传感器 × 24 tick × 0.5 s = 312 条（`twin/shop/sensors/<id>`，QoS1）并注入 CNC-02 温升/振动故障；`scripts/mqtt_processor.py` 订阅并落盘 `sensor_log.csv` | 10 | ____ | |
| **E 告警重优化** | 15 | 阈值告警后禁用设备并自动重优化 | 温度 80.90 ℃ > 80 ℃ 触发 `ALM-001` → 禁用 `CNC-02`（`enabled=false`、`DISABLED`）→ 自动运行 `alarm_replan.execute_replan()`：新工艺总代价 311.77 min、重排 makespan 112.16 min，较重排贪心 117.56 min 仍优 **4.59%**；振动告警 `ALM-002` 标记 `ALREADY_DISABLED` 不重复重排；`replan_log.csv` 完整记录，`process_plan_replanned.csv` / `schedule_replanned.csv` 独立保存，`cad_sync` 同步红色禁用块 | 15 | ____ | |
| **F 实时仪表板** | 15 | 实时展示工厂、传感器、告警与优化结果 | `scripts/dashboard_server.py`（Flask，9 JSON API + SSE `/api/stream` + `/site/` 同源入口）；`dashboard/` 独立中文调度大屏（SVG 布局、KPI、告警时间线、重优化卡、13 传感器瓦片、可切换基线/重优化的甘特图、A* 对比、AGV 12 任务序列、事件流）；现有 NEXUS 三维站点通过 `twin-bridge.js/css` 在线接管 HUD 与侧滑实时面板，离线 / `file://` 自动回退且不破坏原有 3D/设计器功能 | 15 | ____ | |
| **G 系统集成** | 10 | 一键启动全部组件、优雅关闭、端到端可复现 | `scripts/run_digital_twin.py` 依次运行布局生成、提取、数据模型、三类优化，再启动 Broker(1883)、Dashboard(5055)、遥测处理器、CAD 同步线程、模拟器；完成后按“模拟器→处理器→CAD 同步→仪表板→Broker”在 `finally` 中关闭；写 `runtime/orchestration_result.json`；实测 24.66 s、`phase=COMPLETE`、退出码 0 | 10 | ____ | |
| **H 技术报告** | 10 | 报告完整反映需求、设计、算法、实验与结果 | `Output_Data/Capstone3_Report.pdf`：约 14 页中文报告，含 6 幅数据驱动图表、6 张以上过程截图/视频关键帧、三类 A* 实验表、告警重优化事件表、评分自检、交付物清单与复现命令；所有数值均读取实际运行产物 | 10 | ____ | |
| **I 同行评审** | 5 | 提供同伴评审表并完成评审 | 本表：交付物清单、逐项评分、复现记录、功能测试用例与改进建议 | 5 | ____ | |
| **合计** | **100** | | | **100** | **____** | |

### 3.1 评分等级参考

| 等级 | 分数区间 | 说明 |
| --- | :---: | --- |
| 优秀 A | 90–100 | 全部功能与交付物完整，A* 三类均优于基线且证据充分，系统可一键复现，报告与演示质量高 |
| 良好 B | 80–89 | 主体完整，个别交付物或证据链存在小缺口 |
| 合格 C | 70–79 | 核心功能可运行，但功能或文档有明显缺项 |
| 待改进 D | 60–69 | 仅部分功能可运行，需要补做关键模块 |
| 不合格 F | < 60 | 无法复现或核心要求缺失 |

**评审人总评等级**：☐ A（90–100）　☐ B（80–89）　☐ C（70–79）　☐ D（60–69）　☐ F（<60）

---

## 4. 功能验收测试用例（建议逐项实测）

| 编号 | 验收场景 | 操作 / 检查 | 期望结果 | 自测 | 评审 |
| :---: | --- | --- | --- | :---: | :---: |
| T-01 | DXF 布局生成 | 删除 `CAD_Models/factory_layout.dxf` 后运行 `python tools\generate_factory_dxf.py`，再用 AutoCAD 或 ezdxf 打开 | 生成 AC1024 DXF，13 图层，4 CNC + 1 CMM + 原料缓冲区 + 输送带 + 仓储区 4 库区 + AGV 待命点 + 13 个带属性传感器块 | 通过 | ☐ |
| T-02 | 空间提取与校验 | `python scripts\extract_factory.py`，查看 `factory_data.json` | `cnc_count=4`、`inspection_count=1`、`sensor_count=13`、`all_sensors_inside_target=true`、`machine_overlaps=[]`、`warehouse_zone_count=4` | 通过 | ☐ |
| T-03 | 数据模型 | `python scripts\data_model.py` | `work_orders` 8 条、合计 39 件；`warehouse_tasks` 12 条（6 INBOUND + 6 OUTBOUND）；`transport` 含 14 位置距离矩阵；模型版本 `capstone3.factory.v2` | 通过 | ☐ |
| T-04 | 工艺路径 A* | `python scripts\process_optimizer.py` | A* 269.474 min < 贪心 357.22 min；32 行 `process_plan.csv`；CNC 负载 49.0 / 58.26 / 48.06 / 55.0 min | 通过 | ☐ |
| T-05 | 生产调度 A* | `python scripts\schedule_optimizer.py` | A* makespan 71.04 min < EDD 76.79 min；32 行 `schedule.csv`；A* 顺序从 WO-1002 开始 | 通过 | ☐ |
| T-06 | 仓储出入库 A* | `python scripts\warehouse_optimizer.py` | A* 240.8 m < 最近邻 405.2 m；12 行 `warehouse_sequence.csv`；A* 紧急任务惩罚 0 | 通过 | ☐ |
| T-07 | MQTT 遥测 | `python scripts\run_digital_twin.py` 后检查 `sensor_log.csv` | 312 行 = 13 × 24；CNC-02 tick 5 温度 80.90 > 80、tick 6 振动 5.06 > 4.5 起越限并恢复 | 通过 | ☐ |
| T-08 | 告警重优化 | 查看 `replan_log.csv`、`process_plan_replanned.csv`、`schedule_replanned.csv`、`runtime\state.json` | 2 条告警，`ALM-001` 触发 `REPLAN-001`；CNC-02 被禁用且新排程无任何 CNC-02 分配；`ALM-002` 为 `ALREADY_DISABLED`；状态 `phase=COMPLETE` | 通过 | ☐ |
| T-09 | 实时大屏（在线） | 启动 `dashboard_server.py --port 5055`，浏览器访问 `http://127.0.0.1:5055/` | 页面显示“SSE 实时在线”、`phase=COMPLETE`、8 工单 / 39 件、110+ min 重排 makespan、13/13 传感器、312 遥测、2 告警、禁用 CNC-02、A* 三类对比、甘特图可切换、仓储 12 行 | 通过 | ☐ |
| T-10 | 现有站点桥接（在线） | 后端运行时访问 `http://127.0.0.1:5055/site/`（或 8765 静态服务 + 5055 后端） | 右上角“实时孪生实时在线”，点击打开面板显示 phase、5 设备、13 传感器、2 告警、`REPLAN-001`；HUD KPI 被真实数据接管；原 3D 场景与设计器正常 | 通过 | ☐ |
| T-11 | 现有站点离线 / `file://` 回退 | 停止后端，直接双击打开 `E:\数字孪生车间\index.html` | 右上角“实时孪生离线演示”；控制台无未捕获错误；KPI 保持原演示循环，面板提示“实时服务未启动，当前为离线演示模式” | 通过 | ☐ |
| T-12 | 最终自动验收 | `python scripts\validate_system.py --require-docs` | `PASS=51 WARN=0 FAIL=0`，退出码 0；`Output_Data\validation_report.txt` 更新 | 通过 | ☐ |

---

## 5. 评审人复核记录

### 5.1 复现环境

| 项目 | 记录 |
| --- | --- |
| 操作系统 | Windows 10 / 11（64 位） |
| Python 版本 | 3.12.10（评审人实际：__________） |
| AutoCAD / pyautocad | AutoCAD 2026 已安装；`--autocad` 为可选，默认 ezdxf 文件同步（评审人实际：__________） |
| 浏览器 | Edge / Chrome（评审人实际：__________） |
| 复现时间 | ____ 年 __ 月 __ 日 __:__ |
| `validate_system.py --require-docs` 结果 | PASS ____ / WARN ____ / FAIL ____ |
| `run_digital_twin.py` 结果 | phase __________；遥测 ______ 行；告警 ______ 条；禁用设备 __________；耗时 ______ s |

### 5.2 复现观察

- 一键运行是否成功：☐ 是　☐ 否，现象：________________________________________________
- 大屏是否正常显示实时数据：☐ 是　☐ 否，现象：________________________________________
- 现有站点在线桥接是否生效：☐ 是　☐ 否，现象：______________________________________
- 离线 / `file://` 回退是否正常：☐ 是　☐ 否，现象：____________________________________
- 视频是否能播放且约 30 s：☐ 是　☐ 否，现象：________________________________________
- PDF 是否可读、中文是否正常显示：☐ 是　☐ 否，现象：__________________________________
- 14 个脚本是否均可运行 / 语法正确：☐ 是　☐ 否，现象：________________________________

---

## 6. 同行评审意见

### 6.1 主要优点（请评审人填写）

1. ____________________________________________________________________________
2. ____________________________________________________________________________
3. ____________________________________________________________________________

**项目组自评要点（供评审参考）**：

- 以 **DXF 为唯一空间数据源**，ezdxf + Shapely 自动提取并校验，避免硬编码布局；4 CNC / 1 CMM / 缓冲区 / 输送带 / 4 库区 / AGV / 13 传感器全部符合题目。
- **三类 A* 优化均严格优于贪心基线**，并公开统一框架、启发式设计与搜索统计（扩展 / 生成 / frontier / 重开 / 耗时），可复现、可审计。
- **告警闭环完整**：MQTT 遥测 → 阈值告警 → 禁用设备 → 重新求解工艺路径与排程 → 输出独立重优化 CSV 与 replan 日志 → CAD 同步红色禁用块 → 仪表板推送，不是“只报警不处理”。
- **对现有 NEXUS 站点是增量增强**：`twin-bridge.js/css` 在线接管实时数据，离线 / `file://` 自动回退，保留原有 Three.js 八工位可视化、齿轮箱 / 紧固件参数化设计与 DXF 导出能力。
- **无外部服务依赖**：内嵌 MQTT Broker 与纯 Python 工具链，`reportlab` 生成中文 PDF、`imageio-ffmpeg` 生成 30 s 视频，实验室断网环境也可复现。

### 6.2 发现的问题 / 建议改进（请评审人填写）

| 编号 | 位置 / 文件 | 问题描述 | 严重程度（高/中/低） | 改进建议 | 项目组回复 |
| :---: | --- | --- | :---: | --- | --- |
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |

**项目组已知局限（如实说明）**：

1. 生产调度以工单排列 + list-schedule 解码器搜索（8! = 40 320 个叶节点），未使用 CP-SAT / MILP 求解器；对更大规模工单数需要改用分支定界 / 约束规划或滚动时域。
2. 遥测数据来自模拟器而非真实 CNC / OPC UA 网关；故障注入仅针对 CNC-02，尚未覆盖多设备连锁故障。
3. 无人值守长时间运行时，现有 NEXUS 站点中部分模块内部仍有演示用随机事件与进度定时器；`twin-bridge` 已接管核心 KPI 与实时面板，但若要彻底替换全部模块内部演示数据，需要进一步改造各模块。
4. `--autocad` COM 同步依赖本机 AutoCAD 处于可连接状态（AutoCAD 2026 已安装）；未启用时默认以 `factory_layout_live.dxf` + PNG 预览完成同步，属稳健降级策略。

### 6.3 对课程 / 项目的整体评价

________________________________________________________________________________  
________________________________________________________________________________  
________________________________________________________________________________

### 6.4 评审结论

☐ 通过，建议得分 ______ / 100，等级 ______  
☐ 修改后通过（需整改项：________________________________________________）  
☐ 不通过（原因：________________________________________________________）

评审人签名：______________　　日期：______ 年 __ 月 __ 日

项目组确认签名：______________　　日期：______ 年 __ 月 __ 日

---

## 7. 附录：评审用关键文件索引

| 用途 | 路径 |
| --- | --- |
| 实时调度大屏入口 | `dashboard/index.html`（由 `http://127.0.0.1:5055/` 提供） |
| 基础 / 实时 DXF | `CAD_Models/factory_layout.dxf`、`CAD_Models/factory_layout_live.dxf` |
| 基础 / 重优化排程 | `Output_Data/schedule.csv`、`Output_Data/schedule_replanned.csv` |
| 基础 / 重优化工艺 | `Output_Data/process_plan.csv`、`Output_Data/process_plan_replanned.csv` |
| 遥测 / 重优化日志 | `Output_Data/sensor_log.csv`、`Output_Data/replan_log.csv` |
| 运行时共享状态 | `runtime/state.json`、`runtime/optimization_summary.json`、`runtime/cad_sync.json`、`runtime/orchestration_result.json` |
| 报告图表 | `Documentation/figures/`（架构、优化对比、CNC 负载、甘特图、传感器故障、演示关键帧） |
| 真实浏览器截图 | `Documentation/screenshots/`（大屏 6 张、现有站点在线 / 离线 2 张） |
| 技术报告与视频 | `Output_Data/Capstone3_Report.pdf`、`Output_Data/digital_twin_demo.mp4` |
| 说明与日志 | `README.md`、`Prompt_Log.md`、`requirements.txt`、`Output_Data/validation_report.txt` |
