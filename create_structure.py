import os
import sys

# 默认生成路径，也可以在命令行传入自定义路径：python create_structure.py D:\\My_Project
base = sys.argv[1] if len(sys.argv) > 1 else r"D:\CAD_Work\Capstone_GroupX"

dirs = ["CAD_Models", "Python_Scripts",
        "Output_Data", "Documentation"]

for d in dirs:
    os.makedirs(os.path.join(base, d), exist_ok=True)

readme = os.path.join(base, "README.md")
if not os.path.exists(readme):
    with open(readme, "w", encoding="utf-8") as f:
        f.write("# Capstone_GroupX 项目说明\n\n")
        f.write("成员分工与WBS见Documentation\n")

print("项目骨架创建完成:", base)
