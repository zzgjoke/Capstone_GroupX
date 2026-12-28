# CAD_Models（模板目录 · 角色图纸索引）

本目录保留课程模板说明；项目的 CAD 图纸与几何校验材料按角色存放在以下目录：

| 角色目录 | 内容 |
| --- | --- |
| [`R1_CAD_Process/CAD_Models/`](../R1_CAD_Process/CAD_Models/) | 主交付：`factory_layout.dxf`（40 m × 24 m 车间布局/工位图，mm，AC1024）与 `factory_layout_live.dxf`（实时状态标注样例） |
| [`R1_CAD_Process/Documentation/`](../R1_CAD_Process/Documentation/) | `几何校验记录.md/.json`（10 项 G-01…G-10 全部 PASS）、工艺流转说明 |
| [`R1_CAD_Process/tools/`](../R1_CAD_Process/tools/) | `generate_factory_dxf.py`、`verify_layout_geometry.py` |
| [`R2_DataExtract_PathPlanning/CAD_Models/`](../R2_DataExtract_PathPlanning/CAD_Models/) | `factory_layout.dxf` 输入副本（与 R1 源文件 SHA-256 一致），用于 DXF→CSV 提取 |
| [`R3_DataOrg_Dispatch/CAD_Models/`](../R3_DataOrg_Dispatch/CAD_Models/) | `factory_layout.dxf` 元数据引用副本 |
| [`R5_Pipeline_Dashboard/Capstone3/CAD_Models/`](../R5_Pipeline_Dashboard/Capstone3/CAD_Models/) | 端到端管道运行时使用的 DXF、实时同步图与预览图 |

约定：只放模型和图纸，不放临时备份文件；图纸块名、属性 tag 与图层名需保持校验器约定（详见 `R1_CAD_Process/README.md`）。
