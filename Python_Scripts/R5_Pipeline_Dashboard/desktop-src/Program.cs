using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("NEXUS GEARWORKS")]
[assembly: AssemblyProduct("NEXUS GEARWORKS 精密齿轮数字孪生车间")]
[assembly: AssemblyDescription("精密齿轮制造数字孪生车间桌面应用")]
[assembly: AssemblyCompany("NEXUS GEARWORKS")]
[assembly: AssemblyFileVersion("1.0.0.0")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace NexusGearworks
{
    internal static class Program
    {
        [DllImport("Shcore.dll")]
        private static extern int SetProcessDpiAwareness(int value);

        [STAThread]
        private static void Main()
        {
            try { SetProcessDpiAwareness(2); } catch { }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }

    internal sealed class MainForm : Form
    {
        private const string AppTitle = "NEXUS GEARWORKS · 精密齿轮数字孪生车间";

        private const string KeyScript =
            "window.addEventListener('keydown',function(e){" +
            "if(e.key==='F11'){e.preventDefault();window.chrome.webview.postMessage('toggle-fullscreen');}" +
            "},true);";

        private const int GWL_STYLE = -16;
        private const int WS_OVERLAPPEDWINDOW = 0x00CF0000;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOOWNERZORDER = 0x0200;
        private const uint SWP_FRAMECHANGED = 0x0020;

        private const string BackendHost = "127.0.0.1";
        private const int BackendPort = 5055;

        private readonly WebView2 webView;
        private bool fullscreen;
        private FormWindowState savedState = FormWindowState.Normal;
        private Rectangle savedBounds;
        private Process backendProcess;
        private string backendStopFile;

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);

        private static string AppDirectory
        {
            get { return Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location); }
        }

        public MainForm()
        {
            Text = AppTitle;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(5, 14, 20);
            AutoScaleMode = AutoScaleMode.Dpi;
            MinimumSize = new Size(1000, 700);
            KeyPreview = true;

            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            int width = Math.Min(1600, area.Width - 60);
            int height = Math.Min(1000, area.Height - 60);
            Size = new Size(Math.Max(width, 1000), Math.Max(height, 700));

            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            webView = new WebView2();
            webView.Dock = DockStyle.Fill;
            webView.DefaultBackgroundColor = Color.FromArgb(5, 14, 20);
            Controls.Add(webView);

            Load += OnFormLoad;
            KeyDown += OnFormKeyDown;
            FormClosing += OnFormClosing;
        }

        private async void OnFormLoad(object sender, EventArgs e)
        {
            ApplyDarkTitleBar();
            EnsureBackendRunning();

            string index = Path.Combine(AppDirectory, "site", "index.html");
            if (!File.Exists(index))
            {
                MessageBox.Show(this,
                    "未找到页面文件：\n" + index +
                    "\n\n请保持 desktop-app 文件夹完整，不要单独移动 exe。",
                    AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
                return;
            }

            try
            {
                // Portable user data: keep the WebView2 cache inside the project
                // (desktop-app\user-data\WebView2) instead of %LOCALAPPDATA%.
                string dataFolder = Path.Combine(AppDirectory, "user-data", "WebView2");
                Directory.CreateDirectory(dataFolder);

                CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions();
                string debugPort = Environment.GetEnvironmentVariable("NEXUS_DEBUG_PORT");
                int parsedPort;
                if (!string.IsNullOrEmpty(debugPort) && int.TryParse(debugPort, out parsedPort) &&
                    parsedPort > 0 && parsedPort < 65536)
                {
                    options.AdditionalBrowserArguments = "--remote-debugging-port=" + parsedPort;
                }

                CoreWebView2Environment environment =
                    await CoreWebView2Environment.CreateAsync(null, dataFolder, options);
                await webView.EnsureCoreWebView2Async(environment);

                CoreWebView2 core = webView.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.IsSwipeNavigationEnabled = false;
                core.Settings.IsPasswordAutosaveEnabled = false;
                core.Settings.IsGeneralAutofillEnabled = false;

                core.NewWindowRequested += OnNewWindowRequested;
                core.ContainsFullScreenElementChanged += OnFullScreenElementChanged;
                core.WebMessageReceived += OnWebMessageReceived;
                core.DownloadStarting += OnDownloadStarting;

                await core.AddScriptToExecuteOnDocumentCreatedAsync(KeyScript);
                core.Navigate(new Uri(index).AbsoluteUri);
            }
            catch (Exception ex)
            {
                MessageBox.Show(this,
                    "无法启动内置浏览器内核（WebView2）。\n\n" + ex.Message +
                    "\n\n请先安装 Microsoft Edge WebView2 Runtime：\n" +
                    "https://developer.microsoft.com/microsoft-edge/webview2/",
                    AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        private void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            try { System.Diagnostics.Process.Start(e.Uri); } catch { }
        }

        private void OnDownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            try
            {
                // Keep every export inside the project: <project>\exports (sibling of desktop-app).
                string projectRoot = Path.GetDirectoryName(AppDirectory);
                string downloads = Path.Combine(projectRoot ?? AppDirectory, "exports");
                Directory.CreateDirectory(downloads);

                string fileName = Path.GetFileName(e.ResultFilePath);
                if (string.IsNullOrEmpty(fileName)) fileName = "GBX-2407-download";

                string target = Path.Combine(downloads, fileName);
                string stem = Path.GetFileNameWithoutExtension(fileName);
                string ext = Path.GetExtension(fileName);
                int index = 1;
                while (File.Exists(target))
                {
                    target = Path.Combine(downloads, stem + " (" + index + ")" + ext);
                    index++;
                }
                e.ResultFilePath = target;
            }
            catch { }
        }

        private void OnWebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                string message = e.TryGetWebMessageAsString();
                if (message == "toggle-fullscreen") ToggleFullscreen();
                else if (message == "ensure-backend") EnsureBackendRunning();
            }
            catch { }
        }

        // ------------------------------------------------------------------
        // Local real-time dashboard backend (Capstone3/scripts/dashboard_server.py)
        // ------------------------------------------------------------------
        private static bool IsPortOpen(string host, int port)
        {
            try
            {
                using (TcpClient client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect(host, port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(180)) return false;
                    client.EndConnect(ar);
                    return true;
                }
            }
            catch { return false; }
        }

        private static string FindPython()
        {
            string explicitPath = Environment.GetEnvironmentVariable("NEXUS_PYTHON");
            if (!string.IsNullOrEmpty(explicitPath) && File.Exists(explicitPath)) return explicitPath;

            string[] names = new string[] { "pythonw.exe", "python.exe" };
            try
            {
                string pathVar = Environment.GetEnvironmentVariable("PATH") ?? "";
                string[] dirs = pathVar.Split(';');
                for (int n = 0; n < names.Length; n++)
                {
                    for (int i = 0; i < dirs.Length; i++)
                    {
                        string dir = dirs[i].Trim().Trim('"');
                        if (dir.Length == 0) continue;
                        try
                        {
                            string candidate = Path.Combine(dir, names[n]);
                            if (File.Exists(candidate)) return candidate;
                        }
                        catch { }
                    }
                }
            }
            catch { }

            try
            {
                string local = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Programs", "Python");
                if (Directory.Exists(local))
                {
                    string[] pyDirs = Directory.GetDirectories(local, "Python3*");
                    Array.Sort(pyDirs);
                    Array.Reverse(pyDirs);
                    for (int i = 0; i < pyDirs.Length; i++)
                    {
                        for (int n = 0; n < names.Length; n++)
                        {
                            string candidate = Path.Combine(pyDirs[i], names[n]);
                            if (File.Exists(candidate)) return candidate;
                        }
                    }
                }
            }
            catch { }
            return null;
        }

        // Starts a read-only Flask/SSE backend on 127.0.0.1:5055 when none is
        // running. If an orchestrator or the user already started one, reuse it.
        private void EnsureBackendRunning()
        {
            if (IsPortOpen(BackendHost, BackendPort)) return;
            if (backendProcess != null)
            {
                try { if (!backendProcess.HasExited) return; }
                catch { }
            }
            try
            {
                string projectRoot = Path.GetDirectoryName(AppDirectory);
                if (string.IsNullOrEmpty(projectRoot)) return;
                string script = Path.Combine(projectRoot, "Capstone3", "scripts", "dashboard_server.py");
                if (!File.Exists(script)) return;
                string python = FindPython();
                if (python == null) return;
                string runtime = Path.Combine(projectRoot, "Capstone3", "runtime");
                Directory.CreateDirectory(runtime);
                backendStopFile = Path.Combine(runtime, ".desktop-dashboard.stop");
                try { if (File.Exists(backendStopFile)) File.Delete(backendStopFile); } catch { }

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = python;
                psi.Arguments = "-X utf8 \"" + script + "\" --host " + BackendHost + " --port " + BackendPort +
                                " --stop-file \"" + backendStopFile + "\"";
                psi.WorkingDirectory = Path.Combine(projectRoot, "Capstone3");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                Process started = Process.Start(psi);
                if (started != null) backendProcess = started;
            }
            catch
            {
                backendProcess = null;
            }
        }

        private void StopOwnedBackend()
        {
            Process proc = backendProcess;
            backendProcess = null;
            if (proc == null) return;
            try
            {
                if (!string.IsNullOrEmpty(backendStopFile))
                {
                    try { File.WriteAllText(backendStopFile, "stop\n"); } catch { }
                }
                if (!proc.WaitForExit(2500))
                {
                    try { proc.Kill(); } catch { }
                    try { proc.WaitForExit(1000); } catch { }
                }
            }
            catch { }
            finally
            {
                try { proc.Dispose(); } catch { }
                try
                {
                    if (!string.IsNullOrEmpty(backendStopFile) && File.Exists(backendStopFile))
                        File.Delete(backendStopFile);
                }
                catch { }
            }
        }

        private void OnFullScreenElementChanged(object sender, object e)
        {
            try
            {
                bool active = webView.CoreWebView2.ContainsFullScreenElement;
                SetFullscreen(active);
            }
            catch { }
        }

        private void OnFormKeyDown(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.F11)
            {
                ToggleFullscreen();
                e.Handled = true;
                e.SuppressKeyPress = true;
            }
            else if (e.KeyCode == Keys.Escape && fullscreen)
            {
                SetFullscreen(false);
                e.Handled = true;
                e.SuppressKeyPress = true;
            }
        }

        private void ToggleFullscreen()
        {
            SetFullscreen(!fullscreen);
        }

        private void SetFullscreen(bool active)
        {
            if (active == fullscreen) return;
            fullscreen = active;

            // Use Win32 window styles instead of FormBorderStyle / WindowState toggles:
            // changing FormBorderStyle recreates the form handle and breaks the WebView2 surface.
            if (active)
            {
                savedState = WindowState;
                savedBounds = savedState == FormWindowState.Normal ? Bounds : RestoreBounds;
                if (WindowState != FormWindowState.Normal) WindowState = FormWindowState.Normal;

                Rectangle area = Screen.FromHandle(Handle).Bounds;
                int style = GetWindowLong(Handle, GWL_STYLE);
                SetWindowLong(Handle, GWL_STYLE, style & ~WS_OVERLAPPEDWINDOW);
                SetWindowPos(Handle, IntPtr.Zero, area.X, area.Y, area.Width, area.Height,
                    SWP_FRAMECHANGED | SWP_NOZORDER | SWP_NOOWNERZORDER);
            }
            else
            {
                int style = GetWindowLong(Handle, GWL_STYLE);
                SetWindowLong(Handle, GWL_STYLE, style | WS_OVERLAPPEDWINDOW);
                if (savedState == FormWindowState.Maximized)
                {
                    SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0,
                        SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER);
                    WindowState = FormWindowState.Maximized;
                }
                else
                {
                    SetWindowPos(Handle, IntPtr.Zero, savedBounds.X, savedBounds.Y, savedBounds.Width, savedBounds.Height,
                        SWP_FRAMECHANGED | SWP_NOZORDER | SWP_NOOWNERZORDER);
                    WindowState = FormWindowState.Normal;
                    Bounds = savedBounds;
                }
            }
        }

        private void ApplyDarkTitleBar()
        {
            try
            {
                int value = 1;
                if (DwmSetWindowAttribute(Handle, 20, ref value, sizeof(int)) != 0)
                {
                    DwmSetWindowAttribute(Handle, 19, ref value, sizeof(int));
                }
            }
            catch { }
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            StopOwnedBackend();
            try { webView.Dispose(); } catch { }
        }
    }
}
