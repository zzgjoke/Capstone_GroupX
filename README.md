# Capstone_GroupX 项目说明

Capstone 项目文件夹模板，包含 CAD 模型、Python 脚本、输出数据和文档四个目录。

## 目录结构

```
Capstone_GroupX/
├── CAD_Models/          # CAD 模型与工程图
├── Python_Scripts/      # 参数化绘图与数据处理脚本
├── Output_Data/         # 计算与实验结果输出
├── Documentation/       # 成员分工、WBS 与项目文档
└── README.md
```

## 团队成员与角色分工

| 成员 | GitHub 账号 | 主岗代码/角色 | 兼岗 | 核心职责 | 唯一主要产出 |
| ---- | ----------- | ------------- | ---- | -------- | ------------ |
| 江星宇 | xunyu129 | R1 CAD/图纸 + 工艺场景 | 无 | 梳理两个零件工序流转，规划车间布局，AutoCAD 绘制 2D 平面/工位图并做几何校验 | 车间布局/工位 DXF 图纸、几何校验记录 |
| 汤圣峰 | yexi68 | R2 数据提取 | B 路径规划 | DXF→CSV 提取工位坐标与 AGV 通道节点/边；A* 路径规划与路径平滑 | CSV 坐标/路网表 + A* 模块 |
| 张智高 | zzgjack | R3 数据组织 | C 多车调度 | CSV→MES JSON 生成 map.json、tasks.json；任务分配与多车调度、路口冲突/等待 | map.json、tasks.json + 调度模块 |
| 朱文峰 | zzgjoke | R4 MQTT 通信 | 无 | 建立发布/订阅与主题体系，负责运输任务下发、状态/位置上报的 MQTT 收发与联调 | MQTT 主题规范、发布/订阅通信模块 |
| 许泽昊 | XZHJAKE | R5 管道/看板集成 | 无 | 编写 run_all 端到端管道，集成 MQTT 与调度结果，实现 2D 动画/Dashboard，接入 AI 自动测试四道防线 | 端到端管道、2D 动画/看板、run_all |

> 仓库协作者（Write 权限）：xunyu129、yexi68、zzgjack、XZHJAKE；管理员：zzgjoke。
> 分工原则：一人一岗、主岗 R1–R5 与兼岗互斥，详细任务落点见 Documentation。

## 项目文档

- [成员分工与 WBS](Documentation/成员分工与WBS.md)
- [5人分工与任务落点方案](Documentation/5人分工与任务落点方案.md)
- [Documentation 文档索引](Documentation/README.md)
- [项目看板 Project](https://github.com/users/zzgjoke/projects/1)

## 协作规范

- 每人优先在自己的负责目录内提交，跨目录修改先同步。
- 提交信息写清“模块 + 改动内容”，例如：`Python_Scripts: 添加 DXF 解析脚本`。
- 不提交临时文件、缓存文件夹和本地绝对路径。
- 每周同步一次进度，里程碑节点由组长汇总到计划文档。

## 成员分工

成员分工与WBS见Documentation