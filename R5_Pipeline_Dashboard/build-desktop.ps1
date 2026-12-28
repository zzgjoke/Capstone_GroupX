param(
  [switch]$Clean
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = $PSScriptRoot
$app = Join-Path $root 'desktop-app'
$site = Join-Path $app 'site'
$src = Join-Path $root 'desktop-src'
$wv2Version = '1.0.4402.50'
$cache = Join-Path $root ('.build-cache\nexus-wv2-' + $wv2Version)
$pkg = Join-Path $cache 'pkg'

$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw 'C# compiler not found (.NET Framework 4.x required).' }

if ($Clean -and (Test-Path $app)) {
  Remove-Item $app -Recurse -Force
}
New-Item -ItemType Directory -Force $app | Out-Null
New-Item -ItemType Directory -Force $site | Out-Null

# 1. WebView2 SDK
$coreDll = Join-Path $pkg 'lib\net462\Microsoft.Web.WebView2.Core.dll'
if (-not (Test-Path $coreDll)) {
  New-Item -ItemType Directory -Force $cache | Out-Null
  $zip = Join-Path $cache 'wv2.zip'
  $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$wv2Version/microsoft.web.webview2.$wv2Version.nupkg"
  Write-Host "Downloading WebView2 SDK $wv2Version ..."
  Invoke-WebRequest $url -OutFile $zip -UseBasicParsing -TimeoutSec 180
  Expand-Archive $zip $pkg -Force
}
Copy-Item $coreDll $app -Force
Copy-Item (Join-Path $pkg 'lib\net462\Microsoft.Web.WebView2.WinForms.dll') $app -Force
Copy-Item (Join-Path $pkg 'runtimes\win-x64\native\WebView2Loader.dll') $app -Force

# 2. Icon
$ico = Join-Path $src 'app.ico'
if (-not (Test-Path $ico)) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $src 'make-icon.ps1')
}
Copy-Item $ico $app -Force

# 3. Website files (all top-level html/js/css plus vendor / assets / fonts / images / core / modules / tests)
Get-ChildItem $root -File | Where-Object { $_.Extension -in '.html', '.js', '.css' } | ForEach-Object {
  if ($_.Name -notin @('build-desktop.ps1', 'serve.ps1')) { Copy-Item $_.FullName $site -Force }
}
foreach ($extra in @('vendor', 'assets', 'fonts', 'images', 'core', 'modules', 'tests')) {
  $extraPath = Join-Path $root $extra
  if (Test-Path $extraPath) { Copy-Item $extraPath $site -Recurse -Force }
}

# 4. Compile
Write-Host 'Compiling NEXUS GEARWORKS.exe ...'
& $csc /nologo /target:winexe /platform:x64 /optimize+ /debug- `
  "/out:$app\NEXUS GEARWORKS.exe" `
  "/win32icon:$ico" `
  "/win32manifest:$(Join-Path $src 'app.manifest')" `
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
  "/r:$app\Microsoft.Web.WebView2.Core.dll" `
  "/r:$app\Microsoft.Web.WebView2.WinForms.dll" `
  (Join-Path $src 'Program.cs')
if ($LASTEXITCODE -ne 0) { throw "Compilation failed with exit code $LASTEXITCODE" }

# 5. Notes
$notes = @'
NEXUS GEARWORKS 数字孪生车间 · 桌面版
=====================================

双击 “NEXUS GEARWORKS.exe” 即可打开，无需浏览器、无需联网。

功能与网页版一致
----------------
· 全厂三维数字孪生、8 工位流程、设备与仓储动画
· 工艺路线优化（单一数据源，驱动流程视图 / 质检门 / 场景标签 / 导光带）
  - 8 工位节拍 80 / 88 / 96 / 84 / 90 / 100 / 88 / 78 s，瓶颈 OP-60 总成装配 100 s
  - 流程平衡率 88.0%，端到端前置时间 12 min 29 s，单件节拍合计 704 s
  - 工序间转运合计 45 s，在制 326 件，订单需求节拍 130.9 s，瓶颈产能余量 +30.9%
  - 产能 864 台/日；地面导光带带箭头流动纹理与 8 个工位信标，流程视图 / 巡演时增强
· 端到端公用工程管道（默认开启，可整层隐藏）
  - 5 种介质：天然气 / 循环冷却水 / 回水回收 / 压缩空气 / 切削磨削液
  - 22 条支管接入 8 工位设备，右侧设分配/回收集管与 OP-60 介质分配座
  - 27 条管流粒子按供出 / 回流方向循环；实例化合批，低绘制开销
  - 左端公用工程源站、右端分配与回收集管各设发光标牌
· 右侧决策面板五视图：总览 / 流程 / 设备 / 质量 / 能耗
  - 顶部标签与左侧导航联动，场景标题随视图切换
  - 总览工位矩阵、流程 KPI / 路线事实 / 瓶颈卡 / 管线介质清单 / 工位路线列表、
    设备健康、质量缺陷与质检门、能耗分时负荷 / 分项排行与节能建议
  - 点击管线介质行可高亮对应管道；工位矩阵、流程 / 设备行、质检门可定位聚焦
· 顶部工具栏：自动环绕 / 标注 / 路线 / 管线 / 复位 / 宽屏 / 巡演
· 自适应渲染分辨率与超采样（标准屏 1.5× / 高 DPI 最高 2×），
  帧率不足时自动分级降采样并在稳定后逐级恢复
· 顶栏“同步频率”实时显示当前渲染帧率
· 右上角人员信息：陈工 / 工程师
· 齿轮箱参数化设计（左侧“齿轮箱”或订单卡片进入）· GB 国标参数
  - 模数按 GB/T 1357-2008 第一系列（1 / 1.25 / 1.5 / 2 / 2.5 / 3 / 4 mm）
    选取或输入，非标准值自动就近归一
  - 压力角按 GB/T 1356-2001 固定 20°（只读）；精度等级按
    GB/T 10095.1 分 6 / 7 / 8 级；材料 20CrMnTi / 42CrMo / 40Cr（GB/T 3077）
  - 参数按功率与转速 / 齿轮副几何 / 材料与精度分组
  - 滑块 + 带单位数字输入框双向同步；越界标红，提交自动夹紧归一
  - 自动计算 Fp / fpt / Fa / Fr 偏差、侧隙与齿轮质量，并按 GB/T 3480
    执行强度校核；平键 GB/T 1095/1096、轴承 GB/T 276、箱体 GB/T 9439
  - 4 张 A3 图纸（总装图 / 主动齿轮 / 从动齿轮 / 参数表）采用
    GB/T 14689-2008 图幅与 GB/T 10609.1-2008 标题栏
  - 可导出 SVG / PNG / DXF（AutoCAD R2007 / AC1021）/ 打印 PDF / JSON
  - 三维模型舞台右上角“导出 3D DXF”：AutoCAD 三维 3DFACE 三角网格（按部件
    分层 BASE / HOUSING / FASTENER / GEAR1 / GEAR2 / SHAFT / BEARING / COLLAR，
    毫米、Z 轴向上、真彩色）；“渲染 PNG”：2400 × 1800 工作室级效果图
· 紧固件参数化设计（左侧“紧固件”或订单卡片“紧固件设计”进入）· GB/T 标准件
  - 六类标准件：六角头螺栓（GB/T 5782 / 5783）、内六角圆柱头螺钉
    （GB/T 70.1）、六角螺母（GB/T 6170 / 6172.1 薄型 / 889.1 锁紧）、
    平垫圈（GB/T 97.1）、双头螺柱（GB/T 897–900）、地脚螺栓（GB/T 799）
  - 螺纹 GB/T 193 / 196；性能等级 GB/T 3098.1/.2/.6；
    公差 GB/T 3103.1 / 3103.3；硬度 GB/T 4340.1 / 231.1
  - 每项尺寸参数均支持滑块 + 带单位数字输入框，动态范围随公称直径、
    螺母型式等联动；越界标红，提交自动夹紧；数字框与预设 / 重置同步
  - 实时三维模型 + 预紧力 / 扭矩 / 强度 / 支承面校核
  - 自动生成 A3 零件简图（GB/T 图框 + 标题栏 + 技术要求），
    可导出 SVG / PNG / DXF（AutoCAD R2007 / AC1021）/ 打印 PDF / 导出 JSON
  - 三维模型舞台右上角“导出 3D DXF”（BODY / THREAD / SOCKET / NYLON 分层，
    毫米、Z 轴向上）与“渲染 PNG”（2400 × 1800 工作室级效果图）
  - “同步至 MES” 会把当前紧固件规格与拧紧扭矩写入 OP-60 总装工位
· 参数导出 JSON、同步至 MES
· DXF 图纸导出
  - 齿轮箱与紧固件图纸工具栏均提供“导出 DXF”按钮
  - ASCII DXF（R2007 / AC1021，UTF-8），模型空间 1:1 毫米，A3 420 × 297 mm
  - 标准图层 OUTLINE / THIN / CENTER / HIDDEN / DIM / TEXT / FRAME / TITLE
  - 文字样式 GB（gbenor.shx + gbcbig.shx），中文与 φ（%%c）符号正常
  - 可直接在 AutoCAD 中打开、编辑与打印；若缺少国标字体，在 STYLE 中
    将 GB 样式替换为本机已安装的 SHX 大字体或“宋体 / 微软雅黑”即可
· 三维模型导出 AutoCAD 3D DXF 与工作室渲染
  - 齿轮箱、紧固件设计器的三维模型舞台右上角均有“导出 3D DXF / 渲染 PNG”
  - 三维 DXF 为 R2007 / AC1021 纯 ASCII，三角网格 3DFACE（非 ACIS 实体），
    模型空间 1:1 毫米（$INSUNITS = 4），Z 轴向上，X/Y 居中、底面 Z = 0
  - 按部件分层并写入真彩色：齿轮箱 BASE / HOUSING / FASTENER / GEAR1 /
    GEAR2 / SHAFT / BEARING / COLLAR；紧固件 BODY / THREAD / SOCKET / NYLON
  - *Active 视口预设东南等轴测方向 (1, -1, 1)；AutoCAD 默认二维线框下显示
    各层颜色轮廓，切换“真实 / 概念 / 着色”视觉样式即可看到真彩色实体
  - 工作室渲染 PNG 为 2400 × 1800（离屏 1.5× 超采样），含渐变背景、金属
    反射、接触阴影、品牌图框与标题参数；玻璃 / 发光 / 网格等辅助件不参与导出
  - 文件命名：GBX-2407_m{m}_z{z1}x{z2}_{material}_3D.dxf / _render.png；
    紧固件如 FST-HB-M12X50_bolt_88_zinc_3D.dxf / _render.png
· 顶栏全局图纸搜索
  - 检索 47 条图纸方案：齿轮箱 4 类图纸 × 7 组参数、紧固件 6 类标准件
  - 支持图号 / 名称 / 规格 / 材料 / 标准 / 参数（如 GBX-2407、M12×50、i=2）
  - “全部 / 齿轮箱 / 紧固件”分类筛选；空查询显示最近搜索与精选图纸
  - 无结果时提供建议词与跨类别切换，拼写误差 / 漏字自动容错
  - 最近搜索与分类筛选保存在本机 WebView2 缓存中
· Capstone 3 实时数字孪生（在线 / 离线双模式）
  - 桌面版随 site\ 一并包含 twin-bridge.js / twin-bridge.css、core\nexus-modules.js
    与 modules 五视图模块，启动后右上角出现“实时孪生”按钮
  - 模块化离线自测页位于 site\tests\modules-test.html，可脱离网络直接打开，
    校验模块内核、5 个 manifest 与模块间零直接引用（页面显示 PASS / FAIL 汇总）
  - 启动时自动拉起本地实时后端（Capstone3\scripts\dashboard_server.py，
    http://127.0.0.1:5055，只读 REST/SSE，后台无窗口运行），退出时若由本程序
    启动则自动优雅关闭；无需手敲任何命令即可显示“实时孪生实时在线”
  - 若本机已有 dashboard_server.py 或 run_digital_twin.py 在 5055 运行，则直接复用；
    探测失败时侧滑面板提供“重新连接”并通知桌面宿主再次确保后端
  - 在线时点击展开侧滑面板：运行阶段、5 台设备状态、13 传感器实时值、告警时间线、
    A* 三类优化对比与 REPLAN-001 自动重优化结果；同时 HUD 的 OEE / 产量 / 良率 /
    能耗 / 在制品被真实数据接管（8 工单 / 39 件 / 100.0% 良率 / 80.0 可用率 等）
  - 未安装 Python + Flask 或后端启动失败时自动回退“实时孪生离线演示”，HUD 恢复
    原演示循环，原有三维车间、五视图面板、齿轮箱 / 紧固件设计器与导出功能不受影响
  - 网页版打开 index.html 时无法从浏览器直接拉起本地进程，可双击项目根目录的
    “启动实时大屏.cmd”（等价于 start-live.ps1，可加 -Stop 停止）一键启动后端并打开
    大屏；桌面 exe 不内置 Python 运行时，离线演示无需任何后端或网络

快捷操作
--------
· F11            切换全屏 / 退出全屏
· 页面“宽屏”按钮  进入沉浸视图，Esc 退出
· 工具栏“路线 / 管线” 切换工艺路线导光带与端到端管道的显示 / 隐藏
· Ctrl+K 或 /     聚焦顶栏搜索
· 搜索面板       ↑ / ↓ 选择，Enter 打开工程图，Alt+Enter 打开三维模型，Esc 收起
· 右侧面板       顶部标签或左侧导航切换五视图；窄屏时点 × 或 Esc 收起
· 数字输入框     直接键入参数，Enter 或失焦确认；越界标红并自动夹紧
· 三维模型        拖拽旋转、滚轮缩放
· 零件简图        拖拽平移、滚轮缩放、双击适应窗口；Esc 依次退出全屏图纸 / 图纸视图 / 设计器
· 导出文件       JSON / SVG / PNG / DXF / 3D DXF / 渲染 PNG 默认保存到 E:\数字孪生车间\exports，同名自动追加 (1)、(2)…
· 设计器打开时    暂停主场景渲染；工程图纸模式停止三维渲染，节省 GPU
· 清晰度          跨显示器 / 系统缩放变化时自动同步采样倍率

运行环境
--------
· Windows 10 / 11（64 位）
· 使用系统自带 Microsoft Edge WebView2 内核渲染
· 首次启动会在 desktop-app\user-data\WebView2 创建缓存（随项目保存在 E 盘，不写入 C 盘用户目录）
· 所有导出文件保存在 E:\数字孪生车间\exports；项目快捷方式位于 E:\数字孪生车间\NEXUS GEARWORKS 数字孪生车间.lnk

注意事项
--------
· 请保持整个 desktop-app 文件夹完整，不要单独移动 exe。
· 本程序由本地脚本编译，未做数字签名；如安全软件提示，请选择允许。
· 修改网站源码后，在上一级目录运行 build-desktop.ps1 可重新生成。
'@
[IO.File]::WriteAllText((Join-Path $app '使用说明.txt'), $notes, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ''
Write-Host "Done: $app\NEXUS GEARWORKS.exe"
Get-ChildItem $app | Select-Object Name, Length
