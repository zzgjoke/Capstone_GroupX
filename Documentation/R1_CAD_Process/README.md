# R1_CAD_Process · CAD / 图纸 + 工艺场景（负责人：江星宇 `xunyu129`）

本角色是五人分工中的 **R1 主岗（CAD/图纸 + 工艺场景）** 独立可运行工作区。仓库顶层只保留 `CAD_Models/`、`Python_Scripts/`、`Output_Data/`、`Documentation/` 四个分类目录，R1 的图纸、脚本与文档分别归档在对应分类下的 `R1_CAD_Process/` 子目录。R1 不设兼岗；按分工方案不写复杂业务代码，只维护车间布局 DXF、工艺流转说明，并用现成校验工具输出可复现的几何校验记录。工具通过 `Path(__file__).resolve()` 定位仓库根，只使用仓库相对路径，不依赖其他角色目录。

## 1. 职责与交付物

| 交付要求 | 落点（仓库根目录相对路径） |
| --- | --- |
| 车间布局 / 工位 DXF | `CAD_Models/R1_CAD_Process/factory_layout.dxf`（40 m × 24 m，单位 mm，AutoCAD R2010/AC1024；设备块、传感器点、原料区、输送带、仓储 4 分区、AGV 待命/充电区、热处理区、AGV 主路 ROUTE） |
| 实时同步图纸样例 | `CAD_Models/R1_CAD_Process/factory_layout_live.dxf`（含状态图层，供校验 G-08 对照） |
| 工艺场景说明 | `Documentation/R1_CAD_Process/工艺流转说明_两个零件.md` + 原始 `Documentation/R1_CAD_Process/工艺流转说明_两个零件.docx`（毛坯 → CNC → CMM → 输送/入库 的工艺流转、两个零件族场景） |
| 几何校验记录 | `Documentation/R1_CAD_Process/几何校验记录.md`、`Documentation/R1_CAD_Process/几何校验记录.json`（10 项 G-01…G-10，全部 PASS，含 SHA-256、逐项证据与复现命令） |
| 可复现工具 | `Python_Scripts/R1_CAD_Process/tools/generate_factory_dxf.py`（从参数生成基础布局）、`Python_Scripts/R1_CAD_Process/tools/verify_layout_geometry.py`（ezdxf + shapely 独立校验） |
| 入口与测试 | `Python_Scripts/R1_CAD_Process/run_r1.py`、`Python_Scripts/R1_CAD_Process/tests/test_r1_layout.py`（3 项） |

> 相比原 Capstone 3：`verify_layout_geometry.py` 的 R1 副本做了移植适配：默认 `--out-dir` 改为 `Documentation/R1_CAD_Process/`；校验记录中的 DXF 路径改为仓库相对路径（`CAD_Models/R1_CAD_Process/factory_layout.dxf`，不写入本机绝对路径）；Markdown 复现命令改为仓库根目录下可执行的命令。`make_report.py` / `record_demo.py` 属 R5 集成产物，不放入 R1，避免出现无法在 R1 独立运行的脚本。

## 2. 目录结构（分类优先，角色独立）

```text
仓库根目录/
├─ CAD_Models/R1_CAD_Process/
│  ├─ factory_layout.dxf             # 基础布局（95,167 字节，SHA-256 e6dd8ccb...20819f）
│  └─ factory_layout_live.dxf        # 实时状态标注样例
├─ Python_Scripts/R1_CAD_Process/
│  ├─ run_r1.py
│  ├─ tools/
│  │  ├─ generate_factory_dxf.py
│  │  └─ verify_layout_geometry.py
│  └─ tests/
│     └─ test_r1_layout.py
└─ Documentation/R1_CAD_Process/
   ├─ README.md                      # 本文件
   ├─ 工艺流转说明_两个零件.md
   ├─ 工艺流转说明_两个零件.docx
   ├─ 几何校验记录.md
   └─ 几何校验记录.json
```

## 3. 独立运行

依赖：Python 3.12+、`ezdxf>=1.4.5`、`shapely>=2.0`（完整清单见 `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/requirements.txt`）。

以下命令均在**仓库根目录**执行；也可进入 `Python_Scripts/R1_CAD_Process/` 后直接执行 `python run_r1.py`。

```powershell
# 一键：校验几何 + 跑测试
python Python_Scripts/R1_CAD_Process/run_r1.py

# 重新生成基础 DXF 后再校验（会覆盖 CAD_Models/R1_CAD_Process/factory_layout.dxf）
python Python_Scripts/R1_CAD_Process/run_r1.py --regenerate

# 分步命令 = 几何校验记录中的复现方式
python Python_Scripts/R1_CAD_Process/tools/verify_layout_geometry.py --out-dir Documentation/R1_CAD_Process
python Python_Scripts/R1_CAD_Process/tools/generate_factory_dxf.py --out CAD_Models/R1_CAD_Process/factory_layout.dxf
python -m unittest discover -s Python_Scripts/R1_CAD_Process/tests -p "test_*.py" -v
```

### 3.1 校验内容（`verify_layout_geometry.py`）

| 编号 | 检查项 | 本次结果 |
| --- | --- | --- |
| G-01 | DXF 可读性、版本与单位（AC1024，$INSUNITS=4 mm，audit 0 错误） | PASS |
| G-02 | 车间外轮廓 40 m × 24 m（960 m²）、600 mm 内墙边距、14 个业务图层齐全 | PASS |
| G-03 | 设备块 5 个（4 CNC + 1 CMM）、传感器块 13 个、块属性无缺失 | PASS |
| G-04 | 设备全部落入内墙且设备间无重叠 | PASS |
| G-05 | 原料区/输送带/仓储区/AGV 待命点及 4 个库区均在位、互不重叠 | PASS |
| G-06 | 13 个传感器坐标均落入各自 TARGET 设备/区域 | PASS |
| G-07 | 设备与主要功能区平面投影干涉检查（CONV-01 与 AGV-DEPOT 为已确认立体交叉，其余无未确认干涉） | PASS |
| G-08 | `factory_layout_live.dxf` 实时状态标注与基础图纸一致（22 个插入块） | PASS |
| G-09 | 热处理区 HT-01（60 m²）与 2 台热处理炉完整性/定位 | PASS |
| G-10 | AGV 充电区 CHG-ZONE（3.36 m²）与 2 个充电桩完整性/定位 | PASS |

### 本次验证结果（2026-12-28，分类优先结构下重跑）

```text
[geometry] overall=PASS PASS=10 WARN=0 FAIL=0 total=10
Documentation/R1_CAD_Process/几何校验记录.md / .json 已更新（dxf.path = CAD_Models/R1_CAD_Process/factory_layout.dxf）
tests: Ran 3 tests ... OK
```

测试覆盖：
1. 规范布局 10 项全部 PASS，SHA-256/文件大小/路径与交付记录一致，Markdown 复现命令不含本机绝对路径；
2. 负向校验：把一台 CNC 块移到车间外（100,100）后，校验器返回非零并报 `G-04` FAIL，证明不是“橡皮图章”；
3. 生成器闭环：`generate_factory_dxf.py` 重新生成 DXF 后，图层/实体结构与基准一致，校验 10 项全 PASS。

## 4. 几何与工艺场景要点

- **坐标系**：模型空间毫米（mm），原点在车间西南角；`geometry` 校验用多段线/块轮廓构成闭合多边形，shapely 做包含、相交与面积检查。
- **主要功能区**：原料缓冲区 `RAW-BUF`（西侧）、成品输送带 `CONV-01`（南侧 y≈4.3 m，架空 +2200 mm）、成品仓储区（东侧，含 WH-A/WH-B/WH-C/WH-D 四分区）、AGV 待命点 `AGV-DEPOT`、充电区 `CHG-ZONE`（含 CHG-01/CHG-02 两个充电桩）、热处理区 `HT-01`（含 HT-FURN-01/02）。
- **工艺流转（两个零件）**：详见 `Documentation/R1_CAD_Process/工艺流转说明_两个零件.md`；R1 只维护图纸与工艺场景说明，具体数据提取/优化由 R2、R3 根据图纸自动完成。
- **与 R2 的衔接**：`CAD_Models/R1_CAD_Process/factory_layout.dxf` 与 `CAD_Models/R2_DataExtract_PathPlanning/factory_layout.dxf` 为同一文件副本（SHA-256 一致），R2 的 `extract_factory.py` / `dxf_to_csv.py` 可直接读取；R1 不导入 R2 代码。

## 5. 已知边界

- 图纸只描述平面几何与立体交叉说明，不包含三维实体、载荷/承重与消防分区；CAD 修改需保持块名、属性 tag、图层名与校验器约定一致，否则校验会失败。
- `factory_layout_live.dxf` 是实时状态标注样例，由 R5 全链路 `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/scripts/cad_sync.py` 在运行时更新；R1 独立目录只保存快照，不自动刷新。
- 校验记录中的时间是生成时间；重新运行 `run_r1.py` 会更新该时间与哈希，属于预期行为。
