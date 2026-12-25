# Capstone_GroupX

Capstone 小组零件仓库，按统一模板管理 CAD 源文件、Python 脚本、输出数据和项目文档。

## 目录结构

```text
Capstone_GroupX/
├── CAD_Models/        # DWG 与 DXF 源文件
├── Python_Scripts/    # 全部 .py 脚本
├── Output_Data/       # JSON / CSV / DXF 产物
├── Documentation/     # README 与 PromptLog
└── README.md
```

## 命名规范

- 文件名一律使用小写字母、数字和下划线（`snake_case`）。
- 禁止使用中文、空格和特殊字符。
- 示例：`h32a_part.dwg`、`export_dxf.py`、`part_list.csv`。

## 目录说明

- `CAD_Models/`：存放零件图纸与模型的 DWG、DXF 源文件。
- `Python_Scripts/`：存放全部 Python 脚本（`.py`）。
- `Output_Data/`：存放脚本生成的 JSON、CSV、DXF 等产物。
- `Documentation/`：存放项目文档、README 与 PromptLog。

> 各空文件夹中的 `.gitkeep` 仅用于让 Git 保留该目录，可忽略。
