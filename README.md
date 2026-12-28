# Capstone_GroupX 项目说明

数字孪生车间 Capstone 项目（5 人分工：R1–R5）。仓库保留课程模板的四个顶层目录（`CAD_Models/`、`Python_Scripts/`、`Output_Data/`、`Documentation/`）作为入口索引，**全部可运行内容按角色归档在 `R1_*` … `R5_*` 五个独立目录中**：每个角色目录自带脚本、输入快照、输出、文档与测试，进入该目录后即可独立运行，无需跨目录导入。

## 仓库结构

```text
Capstone_GroupX/
├── R1_CAD_Process/            # 江星宇：CAD/图纸 + 工艺场景（几何校验）
├── R2_DataExtract_PathPlanning/  # 汤圣峰：数据提取 + 兼岗 B 路径规划（A* + 平滑）
├── R3_DataOrg_Dispatch/       # 张智高：数据组织（map/tasks JSON）+ 兼岗 C 多车调度
├── R4_MQTT/                   # 朱文峰：MQTT 主题规范 + AGV 任务/状态/位置通信模块
├── R5_Pipeline_Dashboard/     # 许泽昊：run_all 端到端管道 + 2D/3D 看板 + AI 四道防线测试
├── CAD_Models/                # 模板目录：指向各角色 CAD 图纸与校验记录
├── Python_Scripts/            # 模板目录：指向各角色脚本与测试
├── Output_Data/               # 模板目录：指向各角色输出数据与结果
├── Documentation/             # 分工方案、WBS、角色内容映射总表、仓库结构与独立运行说明
└── README.md
```

## 团队成员与角色分工

| 成员 | GitHub 账号 | 主岗代码/角色 | 兼岗 | 核心职责 | 唯一主要产出 | 角色目录 |
| ---- | ----------- | ------------- | ---- | -------- | ------------ | -------- |
| 江星宇 | xunyu129 | R1 CAD/图纸 + 工艺场景 | 无 | 梳理两个零件工序流转，规划车间布局，绘制 2D 平面/工位图并做几何校验 | 车间布局/工位 DXF 图纸、几何校验记录 | [`R1_CAD_Process/`](R1_CAD_Process/README.md) |
| 汤圣峰 | yexi68 | R2 数据提取 | B 路径规划 | DXF→CSV 提取工位坐标与 AGV 通道节点/边；A* 路径规划与路径平滑 | CSV 坐标/路网表 + A* 模块 | [`R2_DataExtract_PathPlanning/`](R2_DataExtract_PathPlanning/README.md) |
| 张智高 | zzgjack | R3 数据组织 | C 多车调度 | CSV→MES JSON 生成 map.json、tasks.json；任务分配与多车调度、路口冲突/等待 | map.json、tasks.json + 调度模块 | [`R3_DataOrg_Dispatch/`](R3_DataOrg_Dispatch/README.md) |
| 朱文峰 | zzgjoke | R4 MQTT 通信 | 无 | 建立发布/订阅与主题体系，负责运输任务下发、状态/位置上报的 MQTT 收发与联调 | MQTT 主题规范、发布/订阅通信模块 | [`R4_MQTT/`](R4_MQTT/README.md) |
| 许泽昊 | XZHJAKE | R5 管道/看板集成 | 无 | 编写 run_all 端到端管道，集成 MQTT 与调度结果，实现 2D 动画/Dashboard，接入 AI 自动测试四道防线 | 端到端管道、2D 动画/看板、run_all | [`R5_Pipeline_Dashboard/`](R5_Pipeline_Dashboard/README.md) |

> 仓库协作者（Write 权限）：xunyu129、yexi68、zzgjack、XZHJAKE；管理员：zzgjoke。
> 分工原则：一人一岗、主岗 R1–R5 与兼岗互斥；P1 不写复杂代码；测试由 AI 自动执行四道防线（语法→类型→边界值→抽查），不设人工质检岗。详细任务落点见 Documentation。

## 各角色独立运行（进入对应目录后）

| 角色 | 一键命令 | 核心验证结果（2026-12-28） |
| ---- | -------- | --------------------------- |
| R1 | `python run_r1.py` | 几何校验 10/10 PASS，3 项测试 OK；输出 `Documentation/几何校验记录.md/.json` |
| R2 | `python run_r2.py` | 20 工位 / 38 节点 / 37 边（21 主路 + 16 支路）全连通；A* 路线 8→5、11→4 航点并保持最优代价；13 项测试 OK |
| R3 | `python run_r3.py` | `map.json` 20 工位/14 运输位置、`tasks.json` 12 任务（6 入/6 出/3 加急）；2 车调度 12 任务冲突 0、等待 218 s、makespan 18.767 min；A* 排程 71.04 vs 76.79 min（-7.49%）、仓储排序 240.8 vs 405.2 m（-40.57%）；10 项测试 OK |
| R4 | `python run_r4.py` | 嵌入式 broker 演示 4 任务全部完成、30 条状态、40 条位置上报；24 项测试 OK（含新增 bridge 8 项） |
| R5 | `python run_all.py` | 全链路 18 s 左右：24 ticks / 312 条遥测、CNC-02 告警重排 71.04→112.16 min；`validate_system.py --require-docs` **PASS=54 WARN=0 FAIL=0**；`run_all` 9 项 + Capstone3 41 项测试 OK |

依赖安装：`python -m pip install -r R5_Pipeline_Dashboard/Capstone3/requirements.txt`；R2/R4 纯网络/文件演示与 R3 适配脚本仅依赖标准库或该清单中的 `ezdxf/shapely/paho-mqtt/Flask` 等。各角色测试均在隔离临时副本中实际跑通，详见 [仓库结构与独立运行说明](Documentation/仓库结构与独立运行说明.md)。

## 项目文档

- [成员分工与 WBS](Documentation/成员分工与WBS.md)
- [5人分工与任务落点方案](Documentation/5人分工与任务落点方案.md)
- [角色内容映射总表](Documentation/角色内容映射总表.md) — 源内容 → 角色目录 → 交付物/测试的完整对照
- [仓库结构与独立运行说明](Documentation/仓库结构与独立运行说明.md) — 目录结构、逐角色命令、隔离验证与禁止上传项
- [Documentation 文档索引](Documentation/README.md)
- 模板目录索引：[CAD_Models](CAD_Models/README.md) · [Python_Scripts](Python_Scripts/README.md) · [Output_Data](Output_Data/README.md)
- [项目看板 Project](https://github.com/users/zzgjoke/projects/1)

## 协作规范

- 每人优先在自己的负责目录内提交，跨目录修改先同步；根目录四个模板目录仅保留索引说明。
- 提交信息写清“模块 + 改动内容”，例如：`R2_DataExtract_PathPlanning: 更新 A* 平滑测试`。
- 不提交临时文件、缓存文件夹（`__pycache__`、`.pyc`、`.build-cache`）、归档/历史原型目录、桌面端 `user-data` 与本机绝对路径产物。
- 每周同步一次进度，里程碑节点由组长汇总到计划文档。

## 成员分工

成员分工与WBS见Documentation，任务落点与交付物对照见 [角色内容映射总表](Documentation/角色内容映射总表.md)。
