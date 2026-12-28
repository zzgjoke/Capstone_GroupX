# R5_Pipeline_Dashboard · 输出数据位置说明

R5（许泽昊 `XZHJAKE`）为自包含的完整工程副本，运行与交付产物不拆分到本目录，而随工程保存在：

- `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/Output_Data/`：全链路 `factory_data.json`、`process_plan.csv`、`schedule.csv`、`warehouse_sequence.csv`、`sensor_log.csv`、`replan_log.csv`、`validation_report.txt`（PASS=54 WARN=0 FAIL=0）、`Capstone3_Report.pdf`、`digital_twin_demo.mp4`、`Peer_Review_Form.md`、`cad_live_preview.png` 等
- `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/Deliverables/`：交付物副本
- `Python_Scripts/R5_Pipeline_Dashboard/Capstone3/runtime/`：管道运行时状态与验收结果
- `Python_Scripts/R5_Pipeline_Dashboard/exports/`：站点导出的 DXF 与渲染 PNG 样例

注意：运行 `run_all.py` 会重写副本内的 `Capstone3/Output_Data/` 与 `runtime/`；如需保留旧快照，请在临时副本中运行。详见 `Python_Scripts/R5_Pipeline_Dashboard/README.md`。
