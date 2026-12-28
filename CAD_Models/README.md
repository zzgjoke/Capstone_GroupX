# CAD_Models（图纸目录 · 按角色归档）

本目录只存 CAD 模型与图纸，并按角色分子目录；说明与校验记录在 `Documentation/`、生成与校验脚本在 `Python_Scripts/`。

| 角色子目录 | 内容（相对本目录） | 说明 |
| --- | --- | --- |
| `R1_CAD_Process/` | `factory_layout.dxf`、`factory_layout_live.dxf` | R1 主交付：40 m × 24 m 车间布局/工位图（mm，AC1024）与实时状态标注样例 |
| `R2_DataExtract_PathPlanning/` | `factory_layout.dxf` | R2 输入副本（与 R1 主图纸 SHA-256 一致），用于 DXF→CSV 提取 |
| `R3_DataOrg_Dispatch/` | `factory_layout.dxf` | R3 元数据引用副本（不作为运行时读取输入） |
| `R5_Pipeline_Dashboard/` | [README.md](R5_Pipeline_Dashboard/README.md) | 指针：R5 完整工程自带图纸位于 `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/CAD_Models/` |

相关文档与工具：
- R1 校验记录：`Documentation/R1_CAD_Process/几何校验记录.md` / `.json`（10 项 G-01…G-10 全部 PASS）
- R1 工艺说明：`Documentation/R1_CAD_Process/工艺流转说明_两个零件.md`
- R1 工具：`Python_Scripts/R1_CAD_Process/tools/generate_factory_dxf.py`、`verify_layout_geometry.py`

约定：只放模型和图纸，不放临时备份文件；图纸块名、属性 tag 与图层名需保持校验器约定（详见 `Documentation/R1_CAD_Process/README.md`）。
