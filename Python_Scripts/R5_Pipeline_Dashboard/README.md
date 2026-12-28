# R5_Pipeline_Dashboard · 管道 / 看板集成（负责人：许泽昊 `XZHJAKE`）

本目录是五人分工中的 **R5 主岗（管道 / 看板集成）** 的独立可运行工作区：用 `run_all.py` 串起端到端数字孪生管道，集成 MQTT 遥测与三类 A* 调度结果，提供 2D 实时看板 / 3D 站点桥接与 AGV 动画，并把 **AI 自动测试四道防线（语法 → 类型 → 边界值 → 抽查）** 固化为可重复执行的脚本。本角色不改写 R1–R4 各自工作区，运行全部在本目录内闭合。

## 1. 职责与交付物

| 交付要求 | 落点 |
| --- | --- |
| `run_all` 端到端管道 | `run_all.py`：调用 `Capstone3/scripts/run_digital_twin.py`（DXF → 数据提取/建模 → 三类 A* → MQTT Broker → Dashboard → Processor → CAD Sync → 遥测模拟/CNC-02 告警 → A* 重排 → 优雅关闭），成功后调用 `Capstone3/scripts/validate_system.py --require-docs` |
| 2D 实时看板 / 动画 | `Capstone3/dashboard/`（`index.html` + `dashboard.css` + `dashboard.js`，Flask REST + SSE `dashboard_server.py`）；2D 平面布局、设备/传感器状态、AGV 12 条出入库路径、工艺路线/负荷/甘特矩阵、告警与重排详情 |
| 3D 站点与桥接 | 站点根 `index.html`、`app.js`、`styles.css`、`core/`、`modules/`、`vendor/`、`twin-bridge.js/.css`（右上角“实时孪生”接入 `http://127.0.0.1:5055`，离线自动回退演示）；说明见 `NEXUS_GEARWORKS_README.md` |
| 一键启动与桌面壳 | `启动实时大屏.cmd`、`start-live.ps1`、`serve.ps1`、`desktop-src/`、`desktop-app/`（不含用户数据）、`exports/` 与预览 PNG |
| 管道内环实现（14 个核心脚本） | `Capstone3/scripts/`：`extract_factory.py`、`data_model.py`、`astar_core.py`、`process_optimizer.py`、`schedule_optimizer.py`、`warehouse_optimizer.py`、`mqtt_broker.py`、`mqtt_simulator.py`、`mqtt_processor.py`、`alarm_replan.py`、`cad_sync.py`、`dashboard_server.py`、`validate_system.py`、`run_digital_twin.py` |
| 交付物与文档 | `Capstone3/Output_Data/`、`Capstone3/Deliverables/`、`Capstone3/runtime/`（本次快照）、`Capstone3/README.md`、`Capstone3/Prompt_Log.md`、`Capstone3/Peer_Review_Form.md`、`Capstone3/Documentation/` |
| 测试 | `tests/test_run_all.py`（9 项命令构造/编排测试）；`Capstone3/tests/`（10 个测试文件，41 项 unittest）；`tests/modules-test.html`（站点模块离线测试页） |

> 新增适配：`run_all.py`、`tests/test_run_all.py`、`README.md`。`Capstone3/` 为原 Capstone 3 工程的完整副本；站点根目录为原 NEXUS 站点（原站点 README 重命名为 `NEXUS_GEARWORKS_README.md` 以免与角色 README 冲突）。本目录不放入 `__pycache__`、`desktop-app/user-data` 等本机缓存/用户数据。

## 2. 目录结构（摘要）

```text
R5_Pipeline_Dashboard/
├─ README.md                     # 本文件（R5 角色说明）
├─ run_all.py                    # 新增：端到端管道 + 验收
├─ NEXUS_GEARWORKS_README.md     # 原三维站点说明（含 Capstone 3 接入章节）
├─ index.html / app.js / styles.css / twin-bridge.js / twin-bridge.css
├─ drawing.js / dxf-export.js / fastener-*.js / gear* / search.js / gb-standards.js / model-export.js
├─ core/  modules/  vendor/      # 站点脚本、模块与第三方依赖
├─ tests/
│  ├─ modules-test.html          # 站点模块离线测试页
│  └─ test_run_all.py            # 新增：run_all 单元测试
├─ desktop-src/  desktop-app/    # Electron/WebView2 桌面壳（已剔除 user-data）
├─ exports/  *.png               # 导出样例与预览图
├─ 启动实时大屏.cmd / start-live.ps1 / serve.ps1
└─ Capstone3/                    # 原 Capstone 3 工程完整副本
   ├─ README.md / Prompt_Log.md / Peer_Review_Form.md / requirements.txt
   ├─ scripts/                   # 14 个核心脚本（含 validate_system.py）
   ├─ dashboard/                 # 2D 看板前端（REST + SSE）
   ├─ Output_Data/               # factory_data.json、三类 A* 结果、sensor_log、replan_log、validation_report.txt、PDF/MP4/评审表
   ├─ runtime/                   # state.json、orchestration_result.json、replan_result.json 等本次运行快照
   ├─ Deliverables/              # 交付物副本
   ├─ Documentation/             # 工艺流转说明
   ├─ CAD_Models/  tests/  tools/  dashboard/
   └─ ...
```

## 3. 独立运行（在 `Python_Scripts\R5_Pipeline_Dashboard` 目录下）

依赖：Python 3.12+ 及 `Capstone3/requirements.txt`（`ezdxf`、`shapely`、`paho-mqtt`、`numpy`、`matplotlib`、`Flask`、`reportlab`、`imageio`、`imageio-ffmpeg`、`Pillow` 等）。

```powershell
# 0) 安装依赖（首次）
python -m pip install -r Capstone3\requirements.txt

# 1) 只跑 R5 run_all 自身测试（秒级，不启动管道）
python -m unittest discover -s tests -p "test_*.py" -v

# 2) 只核对将要执行的命令
python run_all.py --dry-run

# 3) 一键端到端：管道 + 最终交付验收（需本机 1883 / 5055 端口空闲）
python run_all.py
python run_all.py --ticks 12 --interval 0.3 --mqtt-port 18830 --dash-port 15055   # 换端口/缩短时长
python run_all.py --runtime-only        # 验收不带 --require-docs
python run_all.py --skip-validate       # 只跑管道

# 4) 分步执行（在 Capstone3 目录下）
cd Capstone3
python scripts\run_digital_twin.py
python scripts\validate_system.py --require-docs
python -m unittest discover -s tests -p "test_*.py" -v      # 41 项单元测试
```

> 全链路会重写 `Capstone3/Output_Data/` 与 `Capstone3/runtime/` 中的运行时产物（`factory_data.json`、`*.csv`、`state.json`、`validation_report.txt` 等），这是正常行为。请在本目录的副本或干净工作区中运行；`run_all.py` 的默认端口与课程演示一致（MQTT 1883、Dashboard 5055）。

### 3.1 `run_all.py` 设计

- `build_pipeline_command(...)` / `build_validation_command(...)` 为纯函数，单测无需启动任何子进程；CLI 参数 `--host/--mqtt-port/--dash-port/--ticks/--interval/--seed/--fault-device/--fault-start/--fault-cycles/--autocad` 原样透传给 `run_digital_twin.py`。
- 两个子进程都以 `cwd = Capstone3/` 启动，保持 `validate_system.py` 中 `ROOT = Capstone3`、站点位于 `ROOT.parent` 的路径假设不变。
- 管道失败（非零退出码）立即短路并返回同一退出码，不执行验收；验收失败同样返回非零。
- `--dry-run` 仅打印两条完整命令；`--runtime-only` 去掉 `--require-docs`；`--skip-validate` 仅跑管道。

### 3.2 AI 自动测试四道防线

| 防线 | 含义 | 本目录落点 |
| --- | --- | --- |
| ① 语法 | 所有核心脚本/适配脚本必须能编译、可导入 | `validate_system.py` S-01/S-02：`scripts/` 恰好 14 个脚本并逐个 `py_compile`；各角色 `run_r*.py` 同样先执行再测试 |
| ② 类型 / 契约 | JSON schema、字段、CLI 参数与退出码契约 | `Capstone3/tests/` 41 项（如 `*_result.json` 契约、`sensor_log.csv` 字段、CLI `--result-json` 结构）；R2/R3/R4 各自的契约测试；`tests/test_run_all.py` 命令构造测试 |
| ③ 边界值 | 非法输入、不可达/负代价、设备禁用、缺文件等负向用例 | R2 `test_astar_core` 负代价/不可达、R3 `Reservations` 容量冲突、R4 非法主题/载荷、Capstone3 `test_optimizers` 禁用 CNC-02 重排、R5 管道失败短路用例 |
| ④ 抽查 / 端到端 | 真实全链路运行 + 自动验收报告，无需人工质检岗 | `run_all.py` → `run_digital_twin.py`（24 ticks，312 条遥测，CNC-02 告警重排）→ `validate_system.py --require-docs`（54 项检查 + 网站模块检查 + 文档硬性检查） |

### 本次验证结果（2026-12-28 快照）

```text
run_digital_twin.py: phase COMPLETE, telemetry_rows=312, alarms=2, disabled=[CNC-02],
  REPLAN-001 makespan 71.04 -> 112.16 min (replan A* 优于贪心 4.59%), duration 18.01 s
validate_system.py --require-docs: PASS=54 WARN=0 FAIL=0 TOTAL=54
Capstone3 unit tests: 41 tests OK
R5 run_all tests: 9 tests OK
```

详见 `Capstone3/Output_Data/validation_report.txt` 与 `Capstone3/runtime/orchestration_result.json`。

## 4. 与其他角色的关系

- **R1 → R5**：`CAD_Models/factory_layout.dxf` 为管道输入；`cad_sync.py` 运行时从 `runtime/state.json` 更新 `factory_layout_live.dxf`（R1 目录保留独立快照）。
- **R2/R3 → R5**：`Capstone3/scripts/` 保留原版 `extract_factory.py`、`astar_core.py`、`process_optimizer.py`、`schedule_optimizer.py`、`warehouse_optimizer.py`；R5 的 2D 看板直接展示 `optimization_summary.json`、`schedule.csv`、`warehouse_sequence.csv` 与告警重排结果。R2/R3 角色目录是各自独立可运行版本，不依赖 R5 目录。
- **R4 → R5**：R5 的 `mqtt_broker.py` / `mqtt_simulator.py` / `mqtt_processor.py` / `alarm_replan.py` 使用同一主题命名空间 `twin/shop/agv/...`；R4 的 `Python_Scripts/R4_MQTT/scripts/mqtt_agv_bridge.py` 演示 AGV 任务/状态/位置桥接，主题规范见 `Documentation/R4_MQTT/MQTT主题规范.md`。
- **独立边界**：R5 不导入 R1–R4 目录的任何模块；R1–R4 也不导入 R5 目录。跨角色只通过文件快照与文档化约定衔接。

## 5. 已知边界

- `run_all.py` 的完整运行需要本机端口可用且依赖齐全；若 1883/5055 被占用，用 `--mqtt-port/--dash-port` 换端口（站点桥接默认连 5055，换端口后需在站点设置中调整或使用 `--runtime-only` 仅做数据验收）。
- `run_digital_twin.py` 若检测到同端口已有健康的 Capstone 3 大屏，会复用而不关闭它；否则自行启动并在结束时关闭。
- `desktop-app/` 仅保留可分发壳与站点副本，不含 `user-data`；桌面端构建脚本 `build-desktop.ps1` 仅供 Windows 环境参考。
- 看板/站点的 3D 渲染依赖 WebGL 与外部 CDN 不可用时的本地 `vendor/` 资源；离线场景使用 `file://` 打开时自动进入演示模式。
