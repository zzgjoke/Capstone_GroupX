# Capstone 3 · AI 辅助开发 Prompt 日志（Prompt_Log）

> 说明：本日志记录在完成 Capstone 3《数字孪生车间——工艺路径、加工优先级与出入库次序优化》过程中，使用 AI 编程助手进行需求拆解、代码生成、调试、验证与文档编写的关键交互。Prompt 内容为实际对话意图的归纳与节选（按阶段整理），不是逐字聊天记录；所有生成代码均在本机 Windows + Python 3.12 环境实际运行验证，数值来自 `run_digital_twin.py` 与 `validate_system.py` 的真实输出。
>
> 使用工具：OpenCode（AI 编程助手）；工作目录：`E:\数字孪生车间`；最终交付目录：`E:\数字孪生车间\Capstone3`。

---

## 1. 总体策略

| 原则 | 做法 |
| --- | --- |
| 不破坏现有资产 | 原有 NEXUS 三维站点（`index.html`、`app.js`、`styles.css`、`modules/`、`vendor/`、设计器、桌面版）保持可用；新功能集中在 `Capstone3/`，根站点仅做增量桥接（`twin-bridge.js/css` + 3 行判断） |
| 先跑通数据链路，再做展示 | 依次完成 DXF → 空间提取 → 数据模型 → 三类 A* → CSV → MQTT → 告警重优化 → 大屏 → 编排 → 验证，最后做报告与视频 |
| 每个结论都要有产物证据 | 所有对比、告警、重优化、验证结果都落盘为 CSV/JSON/TXT；报告与视频只读取落盘数据，不手填数字 |
| 严格区分“脚本”与“工具” | `scripts/` 只放 14 个课程要求的核心脚本；DXF 生成、报告、视频生成器放 `tools/`，确保 `scripts/` 恰好 14 个 `.py` |
| 先自动验收再人眼检查 | `validate_system.py` 做结构/语义断言；再用真实浏览器（Chrome/Edge DevTools）截图验证在线与离线站点；PDF/视频逐页/逐幕目检并迭代修正版式 |

---

## 2. 分阶段 Prompt 记录

### 阶段 0 · 需求对齐与技术选型

**Prompt（归纳）**
> 阅读 Capstone 3 课程要求：7 项功能（DXF 空间提取、数据模型、A* 三类优化、导出 3 个 CSV、paho-mqtt 模拟、实时仪表板、告警禁用并自动重优化）、11 项交付物与评分标准（A 10、B 10、C 15、D 10、E 15、F 15、G 10、H 10、I 5）。本机环境 Windows + Python 3.12，无 node/git/mosquitto；已有 Three.js 展示型站点在 `E:\数字孪生车间`。请规划如何在不破坏现有站点的前提下完成全部要求并给出目录结构。

**AI 输出要点**
- 新建 `Capstone3\`，`scripts\` 放 14 个核心脚本，`tools\` 放辅助生成器，`Output_Data\` 放交付物。
- 不依赖外部 Mosquitto：自实现最小 MQTT 3.1.1 Broker（`mqtt_broker.py`），同时支持 paho-mqtt 2.x 客户端。
- 三类任务均做 A*，且每一类都设计“工业现场常见规则”的贪心基线用于量化对比。
- 保留根站点并新增 `twin-bridge.js/css` 做在线/离线双模式接入。

**人工决策 / 修正**
- 确认交付目录与现有站点分离；确认 `pyautocad` 仅作可选增强、默认用 ezdxf 文件同步保证稳定。
- 确认所有交付物同时复制一份到 `Capstone3\Deliverables\` 便于提交。

---

### 阶段 1 · 工厂布局 DXF 与 ezdxf + Shapely 提取（评分项 A）

**Prompt（归纳）**
> 用 ezdxf 生成 40 m × 24 m 的工厂布局 DXF：4 台 CNC（CNC-01~04）、1 个 CMM 质检站、1 个原料缓冲区、1 条成品输送带、1 个仓储区（含 WH-A~D 四个库位分区）、1 个 AGV 待命点、13 个带属性的传感器点。要求专业图层、块与属性（所属设备、指标、阈值、单位），并编写 `extract_factory.py` 只用 ezdxf + Shapely 提取出 `factory_data.json`，执行包含/重叠/质心等空间查询，不允许硬编码坐标。

**AI 输出要点**
- `tools/generate_factory_dxf.py`：图层 `WALL/MACHINE/INSPECTION/BUFFER/CONVEYOR/WAREHOUSE/WAREHOUSE_ZONE/AGV/SENSOR/ROUTE/TEXT/DIM`；块 `CNC_MACHINE/CMM_STATION/SENSOR_POINT` 带 `ATTDEF`；单位 mm，DXF R2010（AC1024）。
- `scripts/extract_factory.py`：遍历模型空间，优先 `virtual_entities()` 展开 `LWPOLYLINE` 与 `INSERT`；`shapely.geometry.Polygon/Point` 计算面积、质心、contains/overlaps；输出 `spatial_summary`。
- 13 个传感器：4 台 CNC 各 1 温度 + 1 振动、CMM 温度、原料缓冲区温度、仓储区湿度、输送带振动。

**实测结果**
- `CNC=4, CMM=1, sensors=13, warehouse_zones=4, overlaps=[], all_sensors_inside_target=True, sensors_inside_building=13`。
- 曾出现传感器点落在设备多边形外沿（`all_sensors_inside_target=False`），修正布局中传感器/块的插入点后全部通过。

---

### 阶段 2 · 工艺与调度数据模型（评分项 B）

**Prompt（归纳）**
> 在 `factory_data.json` 中补充 `process_model`、`work_orders`、`warehouse_tasks` 与 `transport`：4 个产品族（每族 2 个工单，共 8 单 39 件），每单 4 道工序 OP10/OP20/OP30/OP40；OP10 合格 CNC-01/02/03，OP20 合格 CNC-02/03/04，CMM/CONV 固定；包含单件工时、换型时间、转运时间、AGV 速度与 14 个位置曼哈顿距离矩阵；12 个仓储任务（6 入 + 6 出，含紧急期限）。

**AI 输出要点**
- `scripts/data_model.py`（265 行）：可复现地按固定种子生成产品族工时倍率、工单批量 / 交期 / 优先级与 12 个仓储任务；`schema` 升级为 `capstone3.factory.v2`。
- 运输模型以 AGV 待命点 `(27.0, 4.2)` 为基准，速度 45 m/min，曼哈顿距离 / 分钟矩阵覆盖 CNC×4、CMM、CONT、RAW-BUF、WAREHOUSE、4 个库区与 AGV 待命点。

**实测结果**
- `work_orders=8`、合计 `39` 件、`warehouse_tasks=12`（6 INBOUND + 6 OUTBOUND）、`transport.locations=14`。

---

### 阶段 3 · 通用 A* 框架与三类优化（评分项 C）

**Prompt（归纳）**
> 先写一个通用 A* 框架 `astar_core.py`（优先队列、g 表、父指针、closed、可采纳启发式、上界剪枝、状态重开与统计）。然后分别实现：
> ① 工艺路径优化：4 产品族 × OP10/OP20 的 3×3 机器组合，目标 = 加工 + 换型 + 转运 + 凸 CNC 拥堵成本 `max(0, load−48)×0.9`，贪心基线固定选 CNC-01→CNC-02；
> ② 生产调度：8 工单排列 + list-schedule 解码（OP10→OP20→CMM→CONV），最小化 makespan，贪心基线 EDD（并列按 HIGH 优先级 / 总工时 / 订单号）；
> ③ 仓储出入库：状态 `(mask, last_task)`，目标 = 曼哈顿行程 + 紧急任务超期惩罚 80 m，贪心基线最近邻且忽略期限。
> 三类都要输出 CSV 与 summary，并保证 A* 严格优于各自贪心基线，若结果不优于基线要分析原因。

**AI 输出要点**
- `astar_core.py`（168 行）：`AStarResult`（cost/path/expanded/generated/pushed/reopened/max_frontier/elapsed_ms/optimal），支持 `upper_bound` 初始上界与 `reopen`；自测 demo 最短路径 `B→C→D→F` 成本 5.5。
- `process_optimizer.py`：A* **269.474 min** vs 贪心 357.22 min（-24.56%）；拥堵成本 97.38 → 16.49；CNC 负载由 96.2/108/0/0 均衡为 49.0/58.26/48.06/55.0；扩展 198 状态。
- `schedule_optimizer.py`：A* makespan **71.04 min** vs EDD 76.79 min（-7.49%）；A* 顺序 `WO-1002, WO-1005, WO-1004, WO-1001, WO-1003, WO-1008, WO-1006, WO-1007`；扩展 3 573、最大 frontier 4 346。
- `warehouse_optimizer.py`：A* **240.8 m** vs 最近邻 405.2 m（-40.57%）；紧急惩罚 80 → 0 m；扩展 21 985 状态。

**调试记录**
- 最初排产贪心仅按交期排序，结果与 A* 接近；改为分析“A* 初始上界必须优于贪心”，以 EDD 解作为 `upper_bound`，并用“已排机器负载下界 + 未排工单剩余链下界”剪枝，最终 A* 稳定优于 EDD 7.49%。
- 仓储 A* 在有紧急惩罚时曾出现一次重开；确认是启发式可采纳但非一致时的正常现象，保留重开逻辑并记录 `reopened` 统计。

---

### 阶段 4 · MQTT Broker / 模拟器 / 处理器与告警重优化（评分项 D、E）

**Prompt（归纳）**
> 不用 Mosquitto，写一个内嵌 MQTT 3.1.1 Broker，支持 CONNECT/CONNACK、PUBLISH QoS0/1 + PUBACK、SUBSCRIBE/SUBACK、UNSUBSCRIBE/UNSUBACK、PING、DISCONNECT 及 +/# 通配符；用 paho-mqtt 2.x 写模拟器发布 13 个传感器 × 24 tick（0.5 s）遥测，并在 CNC-02 上注入温度与振动故障；写处理器订阅遥测，落盘 `sensor_log.csv`，超阈值生成告警、禁用设备并自动调用重优化；重优化重跑 A* 工艺与排程，输出独立 CSV 与 `replan_log.csv`，同时更新 `runtime/state.json`。

**AI 输出要点**
- `mqtt_broker.py`（315 行）：纯标准库 `socket` + `selectors`/线程实现；`MQTTBroker.start()/stop()/serve_forever()`。
- `mqtt_simulator.py`（228 行）：`CallbackAPIVersion.VERSION2` + `MQTTv311`；QoS1 发布 `twin/shop/sensors/<sensor_id>` 与 `twin/shop/sim/status`；tick 4 起连续 9 个 tick 放大 CNC-02 温度与振动；实测 `published=312, alarms_injected=15, duration≈13.4 s`。
- `mqtt_processor.py`（440 行）：订阅 `twin/shop/sensors/+` 与 `twin/shop/sim/status`，等待 SUBACK 后开始写盘；Windows 下原子写 JSON 使用 `os.replace` 重试；告警恢复逻辑与事件流。
- `alarm_replan.py`（193 行）：禁用设备 → 重跑 A* 工艺与排程 → `process_plan_replanned.csv`、`schedule_replanned.csv`、追加 `replan_log.csv`。

**实测结果**
- 312 行遥测；CNC-02 tick 5 温度 80.90 > 80 触发 `ALM-001`，tick 6 振动 5.06 > 4.5 触发 `ALM-002`（`ALREADY_DISABLED`）。
- `REPLAN-001`：旧工艺 269.474 → 新工艺 311.772 min；旧 makespan 71.04 → 重排 112.16 min；重排贪心 117.56 min（A* 仍优 4.59%）；受影响工单 `WO-1005|WO-1006`；新排程 CNC-02 分配 0 次。

**调试记录**
- `alarm_replan.py` 最初缺少 `datetime` 导入 → 补齐 `from datetime import datetime, timezone`。
- paho-mqtt 2.x 默认回调 API 与 1.x 不兼容 → 统一改为 `CallbackAPIVersion.VERSION2`。
- Windows 上 `os.replace` 偶发 `PermissionError`（文件被杀毒/索引短暂占用）→ 三个写入模块均加指数退避重试。

---

### 阶段 5 · Flask/SSE 后端与大屏（评分项 F）

**Prompt（归纳）**
> 写 Flask 后端提供 `/api/state`、`/api/factory`、`/api/optimization`、`/api/process`、`/api/schedule`、`/api/warehouse`、`/api/replan`、`/api/cad`、`/api/sensors`、`/api/health` 与 SSE `/api/stream`；再做一个中文深色工业控制室风格的独立实时大屏，展示 SVG 车间布局、KPI、告警时间线、重优化结果、三类 A* 对比、13 个传感器、可切换基线/重优化的甘特图、12 个 AGV 任务序列与事件流。

**AI 输出要点**
- `dashboard_server.py`（249 行）：`create_app(root)` + `DashboardServer`，SSE 在状态序列号变化或心跳时推送完整 state；全部响应加 CORS；挂载 `/site/` 同源测试入口。
- `dashboard/index.html + dashboard.css + dashboard.js`：纯静态、零构建、零 CDN；中文标签与响应式。

**实测结果**
- 用真实浏览器打开 `http://127.0.0.1:5055/`：`SSE 实时在线`、`phase=COMPLETE`、8 工单 / 39 件、112.16 min、13/13 传感器、312 遥测、2 告警、0/1 禁用 CNC-02、5 台设备（4 CNC + CMM）、13 个传感器瓦片、A* 269.5/71.04/240.8、仓储对比卡片、甘特图切换正常；无阻断性 JS 错误。

**调试记录**
- `/site/` 最初错误映射到 `Capstone3/index.html` 导致 404；修正为 `root.parent / index.html` 并实际在浏览器验证在线桥接。
- 800 px 视口下 `fullPage` 截图会因 sticky header 出现重复页头 → 改用 `window.scrollTo` 后分段视口截图，证据见 `Documentation/screenshots/`。

---

### 阶段 6 · 现有 NEXUS 站点增量桥接（保留原有强项）

**Prompt（归纳）**
> 不重写现有 Three.js 站点。新增 `twin-bridge.js/css`：检测 `http://127.0.0.1:5055/api/health`，在线时加载状态、优化与布局数据，建立 SSE，在右上角注入“实时孪生”按钮与可展开实时面板，接管 OEE 环、产量、良率、能耗、在制品等 HUD 显示真实指标；离线或 `file://` 下自动回退原演示模式。只对 `index.html` 与 `app.js` 做最小改动。

**AI 输出要点**
- `twin-bridge.js`：探测 → 拉取 → SSE；`window.__twinLive`、`window.__twinUpdateKpis`、`window.__Capstone3Bridge`；注入按钮与面板（设备、传感器、告警、重优化、连接状态）。
- `app.js`：`updateLiveKPIs()` 开头增加 `if (window.__twinLive) { ... return; }`，在线时不再随机覆盖 HUD。
- 根站点在线验证：`http://127.0.0.1:5055/site/` 显示“实时孪生实时在线”，HUD 显示 `39件 / 100.0% / 26.3kWh / 8单 / 80.0 可用率`，面板 5 台设备、13 传感器、2 条告警、`REPLAN-001`。
- 离线验证：停后端后通过 `serve.ps1` 访问 `http://localhost:8765/`，显示“实时孪生离线演示”，HUD 恢复原演示值（`12,487件 / 99.3% / 3.84kWh / 326件 / 86.5 OEE`），面板提示“实时服务未启动，当前为离线演示模式”。

---

### 阶段 7 · CAD 实时同步与一键编排（评分项 G）

**Prompt（归纳）**
> 写 `cad_sync.py` 把 `runtime/state.json` 中的设备状态同步到新的 DXF（`factory_layout_live.dxf`，禁用设备红色块 + 文字标注 + 新图层）并生成预览 PNG；支持 `--autocad` 时尝试 pyautocad COM，失败自动降级。写 `run_digital_twin.py` 一键按依赖启动所有组件，等待遥测完成，在 `finally` 中优雅关闭并写 `orchestration_result.json`。

**AI 输出要点**
- `cad_sync.py`（361 行）：ezdxf 读取基础布局，复制/添加 `STATUS_LIVE`、`STATUS_DISABLED` 图层与块，matplotlib 输出 `cad_live_preview.png`。
- `run_digital_twin.py`（194 行）：生成/检查 DXF → 提取 → 数据模型 → 三类优化 → Broker(1883) → Dashboard(5055) → Processor → CadSyncThread → SimulatorThread → 等待 → `finally` 关闭。
- 端到端实测：`duration_s=24.66`（前一次运行 19.17 s，随机器磁盘/CPU 负载波动约 20–25 s）、`phase=COMPLETE`、`telemetry_rows=312`、`alarms=2`、`disabled_machines=['CNC-02']`、重优化前后指标完整。

---

### 阶段 8 · 自动验收器 `validate_system.py`

**Prompt（归纳）**
> 写 `validate_system.py`，默认做运行时验收，`--require-docs` 时把 MP4、PDF、评审表、README、Prompt_Log、requirements 也作为硬性检查；输出 `validation_report.txt`，覆盖 6 大类检查并打印 PASS/WARN/FAIL 统计与退出码。

**AI 输出要点**
- 495 行验收脚本，51 项检查（含 `--require-docs` 文档检查）；Flask `test_client` 验证全部 REST 与 SSE 首帧；检查根站点桥接文件与 `app.js` 中 `__twinLive` 逻辑。
- 最近一次（文档齐备前）结果 `PASS=44 WARN=7 FAIL=0 TOTAL=51`，7 个 WARN 全部为尚未生成的文档类交付物；补齐 PDF/MP4/评审表/README/Prompt_Log/requirements 后再次运行变为 `PASS=51 WARN=0 FAIL=0`。

**调试记录**
- `check_dashboard` 曾把根站点路径误写为 `Capstone3` 内 → 修正为 `ROOT.parent`（即 `E:\数字孪生车间`）。

---

### 阶段 9 · 中文技术报告与 30 秒演示视频（评分项 H）

**Prompt（归纳）**
> 用 ReportLab 生成中文 PDF 报告，内容覆盖摘要、架构、布局提取、数据模型、三类 A* 设计、实验结果与对比、MQTT 与告警重优化、实时仪表板与集成、自动化验证、交付物清单与评分自检；图表用 matplotlib 从实际运行产物读取并绘制。再用 Pillow + imageio-ffmpeg 生成 30 秒 1280×720 数据驱动演示视频，贯穿“DXF 提取 → 三类 A* → MQTT 故障 → 告警禁用重优化 → 仪表板/集成/交付总结”。

**AI 输出要点**
- `tools/make_report.py`（约 66 KB）：6 幅 matplotlib 图（架构、三类优化对比、CNC 负载、甘特图、传感器故障、demo 关键帧）；ReportLab 注册 `msyh.ttc / msyhbd.ttc` 中文字体并嵌入；封面 + 14 页正文；实际渲染 PDF 为 745×1053 px 页面预览逐页目检。
- `tools/record_demo.py`（约 50 KB）：6 幕时间线（0–3.5 标题、3.5–8.0 布局、8.0–13.5 三类 A*、13.5–18.5 MQTT、18.5–24.0 告警重优化、24.0–30.0 仪表板与总结）；逐帧 1280×720 裸 RGB 通过管道送入 `imageio_ffmpeg.get_ffmpeg_exe()` 编码 H.264 / yuv420p；输出 `digital_twin_demo.mp4`（30.00 s、900 帧、约 1.6 MB）。
- 视频预览关键帧到临时目录后人工目检并迭代 3 轮：
  1. 发现等宽字体（Consolas）不含中文导致“分 / 基线 / 禁用”等出现方框 → 在 `text()` 中统一对非 ASCII 字符串回退到微软雅黑，并把带中文的图例、结论句改用常规字体；
  2. 发现布局页左侧卡片副标题溢出被右侧地图面板遮挡、地图标题与建筑框重叠、传感器点遮挡 CNC 标签 → 重排卡片为三行、下移地图、传感器点改到设备标签下层绘制；
  3. 发现结尾幕取帧时间 27.2 s 位于转场淡入黑屏、集成页截图与说明互相重叠且下方站点截图被 ticker 裁掉 → 调整结尾取帧到 29.3 s、重做集成页两栏布局、将检查标记“✔”替换为字体可显示的“•”，并修正 A* 对比卡片进度条越界。

**实测结果**
- `Capstone3_Report.pdf`：14 页、约 6.6 MB，中文显示正常，含 6 幅图 + 浏览器截图。
- `digital_twin_demo.mp4`：30.00 s、1280×720、30 fps、H.264 High / yuv420p，约 1.6 MB；`ffmpeg -i` 核对时长与编码；逐幕关键帧（`Documentation/figures/still_*.png`）目检通过。

---

### 阶段 10 · 桌面版同步与根 README

**Prompt（归纳）**
> `build-desktop.ps1` 只复制顶层 html/js/css + `vendor`，未复制 `modules/`，导致桌面版加载各模块 `modules/*/module.css` 与 `module.js` 会 404；请补全复制逻辑，把 `twin-bridge.js/css` 与 `modules/` 同步进 `desktop-app\site\` 并重建 `NEXUS GEARWORKS.exe`，更新桌面使用说明；根 `README.md` 增加 Capstone 3 章节与目录说明。

**处理**
- 修改 `build-desktop.ps1`：`$extra` 列表加入 `modules`；并保留 `vendor/assets/fonts/images` 复制；更新内置“使用说明.txt”增加“Capstone 3 实时孪生（在线/离线）”说明；重新运行 `build-desktop.ps1` 重建 exe 并核对 `desktop-app\site` 文件清单。
- 根 `README.md` 顶部新增“Capstone 3 实时数字孪生”章节与快速命令；文件结构增加 `twin-bridge.*` 与 `Capstone3/`。

### 阶段 11 · 交付后增强：大屏可交互化与站点桥接面板升级（保持验收基线）

**Prompt（归纳）**
> 在不破坏 Capstone 3 既有 7 项功能、11 项交付物、`scripts/` 恰好 14 个核心脚本与 `validate_system.py --require-docs` 验收的前提下，继续完善大屏与站点桥接：重做 AGV 路线展示（每任务独立曲线、编号、起终点、入库/出库配色、避让、选中任务详情）；补充工艺路线 / CNC 负荷 / 工单工序矩阵、传感器历史 sparkline、设备 / 传感器 / 甘特条 / 仓储卡片 / AGV 联动检查栏、内联 favicon、锚点滚动偏移与小屏适配；根站点桥接面板补充三类 A* 对比、A* 路线与排程、设备负荷、重规划详情、CAD 同步与连接中 / 离线 / 重连 / `Esc` 焦点管理；同步 README、Prompt_Log、AGENTS.md，重建桌面版并重跑验收。

**AI 输出要点**
- 大屏（`Capstone3/dashboard/`）：
  - AGV 叠加层重写：12 条二次贝塞尔曲线、12 个编号徽标、碰撞避让（最小间距约 1 420 mm，避开库区 / 输送带 / 待命点 / 仓储标签）、9 条引线、起终点标记；入库 `#22d3ee` / 出库 `#fbbf24`；仅选中任务显示 deadhead 与活动路径流动动画；徽标 / 曲线 / 卡片 / 列表项点击与悬停联动。
  - 新增 `#processPanel`：4 产品族 A* vs 贪心路线、4 台 CNC A* vs 基线负荷（含拥堵阈值竖线）、8 工单 × 32 工序矩阵；`renderProcessPanel` 读取 `/api/process` + `optimization_summary`。
  - 传感器瓦片增加 312 点历史 sparkline 与阈值线；检查栏 `#inspectBar` 支持设备、传感器、甘特条、仓储卡片、AGV 任务选择与键盘 `Enter/Space`，点击布局空白恢复提示；页脚比例尺改用 `layout.width_m/height_m`（40×24 m）并显示 CAD 同步时间。
  - 细节修复：内联 SVG favicon 消除 `/favicon.ico` 404；`section { scroll-margin-top: 116px }`（≤820 px 时 12 px）修复粘性顶栏遮挡锚点；≤820 px 仓储标题换行与响应式栅格；`prefers-reduced-motion` 关闭动画。
- 后端（`scripts/dashboard_server.py`）：`/api/sensors` 返回全量历史（`limit=5000`，`rows` 312 + `total` + `window`），字段与路径保持兼容。
- 站点桥接（`twin-bridge.js/css`）：面板新增三类 A* 卡片、A* 工艺路线与排程、带负荷条的设备、重规划详情、CAD 同步卡；连接中 / 在线 / 离线状态与 6 s 重试、重连按钮；`role=dialog` + `aria-*`、`Esc` 关闭、焦点进入面板并在关闭时回到按钮；面板宽度 398 px、内部滚动、≤720 px 单列布局；`window.__twinLive`、`__twinUpdateKpis`、`__Capstone3Bridge` 接口不变。

**实测结果（真实浏览器）**
- 大屏 1296×886（`http://127.0.0.1:5055/`）：重新加载后网络请求全部 200，无 `/favicon.ico` 404；13 瓦片 / 13 sparkline、4 产品族、4 行负荷、8 行矩阵、32 甘特条、12 仓储卡片、12 AGV 曲线 / 12 徽标 / 9 引线；`#processPanel` 等任意 section 执行 `scrollIntoView` 后顶部 116 px、标题 147–148 px，不再被 100 px 粘性顶栏遮挡；甘特“A* 基线 ↔ 告警重优化”切换正常（32 行，71.04 vs 112.16 min）；键盘 Enter 甘特条 / 点击传感器瓦片后检查栏显示对应详情。
- 大屏 800 px 与 390 px（iframe 视口）：KPI / 工艺 / 传感器 / 仓储 / 甘特栅格重排，无横向溢出；800 px 下工艺矩阵在自身容器内横向滚动；仓储标题在窄屏自动换行。
- 站点（`http://localhost:8765/`）：面板宽 392 px、内部滚动、无横向溢出；在线时三类 A* 卡片、路线 / 排程、5 台设备负荷条、13 传感器、重规划详情、CAD 同步状态全部渲染；停 5055 后自动切离线（`离线演示`、HUD 恢复原演示值、面板提示未连接、大屏链接禁用）；点“重新连接”后恢复在线（`实时在线`、`39件`、`可用率`、`LIVE`）。
- 临时响应式测试页 `_responsive_test.html` 用后即删，不进入交付物。

---

## 3. 关键问题与修复汇总

| # | 问题现象 | 根因 | 修复措施 | 验证 |
| :---: | --- | --- | --- | --- |
| 1 | 传感器 `all_sensors_inside_target=False` | 部分传感器插入点落在设备多边形外 | 校正布局生成器中的传感器点坐标 / 目标块范围 | `validate_system.py` A 类检查 PASS |
| 2 | paho-mqtt 回调签名不匹配 / 连接后立即发布丢消息 | paho 2.x 默认 VERSION1 回调 API；SUBACK 前发布 | 全部使用 `CallbackAPIVersion.VERSION2`；处理器 `_on_subscribe` 事件后再发布状态 / 遥测 | 312 行遥测完整、告警触发 |
| 3 | `alarm_replan.py` 运行报 `NameError: datetime` | 缺少 `datetime` 导入 | 补 `from datetime import datetime, timezone` | 重优化 CSV 与日志生成 |
| 4 | Windows 原子写 JSON 偶发 `PermissionError` | `os.replace` 目标文件被短暂占用 | `state.json` / `cad_sync.json` 写入加 6 次指数退避重试 | 多次全链路运行无失败 |
| 5 | `/site/` 404 | 映射到 `Capstone3/` 而站点在上一级 | `site_root = root.parent` 并新增 `/site/<path>` | 浏览器打开 `:5055/site/` 在线桥接验证 |
| 6 | 真实浏览器验证时 `getComputedStyle(#boot)` 报错 | `#boot` 在加载完成后已被移除 | 改为 `#boot ? className : 'removed'` 安全读取 | 在线 / 离线站点采集成功 |
| 7 | 视频中文显示为方框 | Consolas 等宽字体不含 CJK；个别符号（⇒、✔）不在字体 | 非 ASCII 自动切换微软雅黑；`⇒` 改 `→`；`✔` 改 `•`；逐幕关键帧检查 | 6 幕关键帧无方框、无截断 |
| 8 | 视频布局页/重优化页/集成页文字截断与重叠 | 文本框宽度与换行估计不足、截图尺寸超出 ticker 区域 | 用 `fit_text / text_width` 按实际像素宽度裁剪；卡片副标题分行；重做集成页两栏布局；结尾取帧改到 29.3 s | 目检关键帧与 MP4 抽帧 |
| 9 | 桌面版加载模块样式 / 脚本 404 | `build-desktop.ps1` 只复制顶层文件与 `vendor` | `$extra` 加入 `modules` 并同步 `twin-bridge.*` 后重建 | 核对 `desktop-app\site\modules` 与桥接文件存在 |
| 10 | `validate_system.py` 报根站点路径错误 | 检查函数把 `ROOT` 当成站点根 | 使用 `ROOT.parent` 作为站点根 | 桥接与 `app.js` 检查 PASS |
| 11 | 站点三维场景全白，HUD 与实时数据正常 | 浏览器/显卡驱动回收 WebGL 上下文（`CONTEXT_LOST_WEBGL`，双显卡或 GPU 进程重启时偶发）；`app.js` 原先没有上下文丢失处理，Three.js 画布保持空白，HUD 由 DOM 独立渲染不受影响 | 在 `app.js` 加入 `webglcontextlost/restored` 监听 + 1.5 s 看门狗 + 深色恢复遮罩：可恢复则 `resetState()` + 重设渲染尺寸直接恢复；否则 3.2 s 后 `location.replace(?skipboot=1&recovered=1)` 自动重载；1 分钟内限 2 次自动重载，超限保留遮罩与手动按钮 | 用 `WEBGL_lose_context` 在真实浏览器注入 3 种场景（不恢复→自动重载后场景恢复正常；`restoreContext()`→遮罩自动消失、场景继续；次数超限→遮罩保留并提示+按钮），控制台无错误；`desktop-app/site` 已同步重建 |
| 12 | 项目相关文件散落在 C 盘用户目录、临时目录与回收站 | 桌面快捷方式、Downloads 导出、Pictures 截图、`AppData\Local\NexusGearworks` WebView2 缓存、`%TEMP%` 测试/构建缓存与 OpenCode 工作文件、CrashDumps、回收站旧快捷方式 | 全部迁入 `E:\数字孪生车间`：`exports\`、`desktop-app\user-data\WebView2`、`.build-cache\`、`_归档\`；`Program.cs` 改为便携缓存与 `exports\` 导出，`create-shortcut.ps1` 在项目根生成快捷方式，`build-desktop.ps1` 缓存改到 `.build-cache\` | 逐项迁移日志 `_归档\move_log.txt`（317 条）、`_归档\README.md`；重建桌面 exe 并冒烟启动（窗口正常、缓存只在 E 盘、`%LOCALAPPDATA%\NexusGearworks` 不再生成） |
| 13 | 大屏 AGV 路线为单条金色锯齿线横穿全厂，12 个任务无法区分 | 所有任务共用一个 path，起终点与序列叠加 | 每任务一条二次贝塞尔曲线 + 编号徽标（碰撞避让 + 引线）+ 入库青 / 出库琥珀；仅选中任务高亮 deadhead 与活动动画 | 真实浏览器：12 段 / 12 徽标 / 9 引线，徽标最小间距约 1 420 mm；点击 #5 检查栏显示 `#05 WH-T06 入库 · WO-1005 · CONV-IN → WH-D · 本段 34.5 m · 累计 103.0 m`，悬停 / 点击联动正常 |
| 14 | 大屏信息层级偏静态：传感器只有当前值，缺少工艺路线 / CNC 负荷 / 工序矩阵，点击无检查栏；粘性顶栏遮挡部分锚点 | 前端仅渲染概要，`/api/sensors` 只返回 200 行窗口；`scroll-margin-top` 仅作用于 `section[id]` | 新增 `#processPanel`、sparkline + 阈值线（`/api/sensors` 全量 312 历史）、全元素检查栏与键盘交互；`scroll-margin-top` 覆盖全部 section；内联 favicon；≤820 px 仓储标题换行 | 大屏 1296 / 800 / 390 px 验证通过；所有 section 锚点标题不再被顶栏遮挡；刷新后网络请求全部 200、无 favicon 404 |
| 15 | 站点桥接面板只有 3 个 A* 数值与列表，无路线 / 负荷 / CAD 详情，连接中 / 离线 / 重连状态与键盘关闭不完善 | 初版 `twin-bridge.js/css` 为上线验收的最小实现 | 重写 `twin-bridge.js/css`：三类 A* 卡、A* 路线与排程、设备负荷条、重规划详情、CAD 同步卡；connecting 状态、离线 / 重试 / 重连按钮、`Esc` 关闭与焦点管理、面板滚动与移动端单列 | 8765 在线、停后端离线回退、重启后“重新连接”恢复在线均实测通过；面板无横向溢出 |
| 16 | `AGENTS.md` 快捷方式描述仍提旧快捷方式名 | 迁移文档未同步 | 更新为 `NEXUS GEARWORKS 数字孪生车间.lnk` 并补充缓存 / 导出 / 构建目录约定 | 文档复核 |

---

## 4. 可复用的 Prompt 模板（供后续项目参考）

1. **需求 → 可验收产物清单**：把评分表拆成“功能 / 交付物 / 可自动断言的证据”三列表格，再让 AI 生成实现顺序。
2. **算法对比 Prompt**：明确状态空间、目标函数、启发式可采纳性、基线规则、输出字段与统计项，要求“若 A* 不优于基线必须停下来分析而不是改数据”。
3. **协议集成 Prompt**：指定协议版本、QoS、主题命名、回调 API、退出与重连策略，并要求本地无外部 Broker 也能跑通。
4. **集成编排 Prompt**：按依赖顺序列出组件启动/关闭顺序，要求 `finally` 清理、健康等待、超时与结果 JSON。
5. **文档/视频生成 Prompt**：要求“数据驱动、零手填”，生成后先导出缩略图/关键帧逐页检查版式与字体。
6. **验收器 Prompt**：按工程结构、功能、协议、文档四层设计检查项，每个检查输出可读证据字符串与 PASS/WARN/FAIL 状态。

---

## 5. 人工审查与责任边界

- AI 生成了大部分代码、图、报告与视频脚本；以下工作由人工在本机实际执行与把关：
  - 运行 `run_digital_twin.py`、`validate_system.py`、`make_report.py`、`record_demo.py` 并核对数值；
  - 用真实浏览器检查大屏、在线桥接与离线回退（截图存证）；
  - 逐页/逐幕检查 PDF 与视频并决定修改版式；
  - 运行桌面版构建脚本并核对 `desktop-app\site` 同步；
  - 审核文档中对局限性的如实说明。
- 数值结果可能与重新运行后的结果存在毫秒/秒级差异（例如全链路耗时）；工艺、排程、仓储、遥测与重优化指标来自固定种子与确定性算法，可复现。
