using System;
using System.Drawing;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace DeadBlockLauncher
{
    internal static class GameRuntime
    {
        private const string ResourcePrefix = "DeadBlock.WebView2.";
        private const string LoaderVersion = "1.0.4370.26";

        internal static void RegisterAssemblies()
        {
            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args)
            {
                string name = new AssemblyName(args.Name).Name;
                if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
                using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourcePrefix + name))
                using (MemoryStream bytes = new MemoryStream())
                {
                    if (stream == null) return null;
                    stream.CopyTo(bytes);
                    return Assembly.Load(bytes.ToArray());
                }
            };
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr LoadLibrary(string filename);

        internal static void LoadNativeSdk(string dataDirectory)
        {
            string arch = !Environment.Is64BitProcess ? "x86" :
                Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") == "ARM64" ? "arm64" : "x64";
            string directory = Path.Combine(dataDirectory, "WebView2Sdk", LoaderVersion, arch);
            Directory.CreateDirectory(directory);
            string loader = Path.Combine(directory, "WebView2Loader.dll");
            Action extractLoader = () =>
            {
                string temp = loader + "." + Guid.NewGuid().ToString("N") + ".tmp";
                try
                {
                    using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourcePrefix + arch))
                    using (FileStream destination = File.Create(temp))
                    {
                        if (source == null) throw new IOException("Не найден встроенный загрузчик WebView2.");
                        source.CopyTo(destination);
                    }
                    try { File.Move(temp, loader); }
                    catch (IOException) { if (!File.Exists(loader)) throw; }
                }
                finally
                {
                    try { if (File.Exists(temp)) File.Delete(temp); } catch { }
                }
            };
            if (!File.Exists(loader)) extractLoader();
            if (LoadLibrary(loader) == IntPtr.Zero)
            {
                try { File.Delete(loader); } catch { }
                extractLoader();
                if (LoadLibrary(loader) == IntPtr.Zero)
                    throw new IOException("Не удалось загрузить WebView2Loader.dll.");
            }
        }
    }

    internal sealed class GameWindow : Form
    {
        private const string Host = "deadblock.example";
        private readonly string dataDirectory;
        private readonly string gamePath;
        private WebView2 webView;

        internal GameWindow(string gamePath, string dataDirectory = null)
        {
            this.gamePath = gamePath;
            this.dataDirectory = dataDirectory ?? Path.GetDirectoryName(gamePath);
            Text = "Мёртвый Блок";
            BackColor = Color.FromArgb(17, 24, 21);
            MinimumSize = new Size(640, 480);
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1280, 800);
            WindowState = FormWindowState.Maximized;
        }

        protected override async void OnShown(EventArgs args)
        {
            base.OnShown(args);
            try
            {
                GameRuntime.LoadNativeSdk(dataDirectory);
                await LoadGameAsync();
            }
            catch (Exception error)
            {
                if (IsDisposed) return;
                DialogResult fallback = MessageBox.Show(this,
                    "Не удалось открыть окно игры. Проверьте, установлен ли Microsoft Edge WebView2 Runtime.\n\n" +
                    error.Message + "\n\nОткрыть игру в браузере?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
                if (fallback == DialogResult.Yes)
                {
                    try { Process.Start(new ProcessStartInfo { FileName = gamePath, UseShellExecute = true }); }
                    catch (Exception browserError) { MessageBox.Show(this, browserError.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); }
                }
                Close();
            }
        }

        private async Task LoadGameAsync()
        {
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null,
                Path.Combine(dataDirectory, "GameProfile"));
            if (IsDisposed) return;
            webView = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor, AllowExternalDrop = false };
            Controls.Add(webView);
            await webView.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;

            CoreWebView2 core = webView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsPinchZoomEnabled = false;
            core.SetVirtualHostNameToFolderMapping(Host, Path.GetDirectoryName(gamePath), CoreWebView2HostResourceAccessKind.Deny);
            string gameUrl = "https://" + Host + "/" + Uri.EscapeDataString(Path.GetFileName(gamePath));
            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs ev)
            {
                ev.Cancel = !string.Equals(ev.Uri, gameUrl, StringComparison.OrdinalIgnoreCase);
            };
            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs ev) { ev.Handled = true; };
            core.WindowCloseRequested += delegate { Close(); };
            await core.AddScriptToExecuteOnDocumentCreatedAsync("window.deadBlockDesktop = true;");
            if (!IsDisposed) core.Navigate(gameUrl);
        }
    }
}
