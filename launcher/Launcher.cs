using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Reflection;
using System.Security.Cryptography;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

[assembly: AssemblyTitle("Мёртвый Блок")]
[assembly: AssemblyProduct("Мёртвый Блок")]
[assembly: AssemblyFileVersion("2.1.0.0")]
[assembly: AssemblyVersion("2.1.0.0")]

namespace DeadBlockLauncher
{
    public class LauncherForm : Form
    {
        // Default baked-in update server URL (can be replaced by build script or launcher_url.txt)
        private const string DEFAULT_UPDATE_URL = "__DEFAULT_UPDATE_URL__";
        private static readonly Version LauncherVersion = new Version(2, 1, 0);
        private static readonly Color Ink = Color.FromArgb(17, 24, 21);
        private static readonly Color PanelTone = Color.FromArgb(30, 41, 34);
        private static readonly Color Line = Color.FromArgb(71, 91, 77);
        private static readonly Color Cream = Color.FromArgb(245, 238, 219);
        private static readonly Color Muted = Color.FromArgb(185, 199, 184);
        private static readonly Color Amber = Color.FromArgb(240, 188, 107);
        private static readonly Color Good = Color.FromArgb(178, 222, 151);
        private static readonly Color Error = Color.FromArgb(247, 153, 126);

        private readonly string appDataDir;
        private readonly string localGamePath;
        private readonly string localVerPath;
        private readonly string savedUrlPath;

        private string updateBaseUrl = "";
        private string localVersion = "";
        private string remoteVersion = "";
        private string remoteFile = "game.html";
        private string remoteHash = "";
        private string remoteLauncherFile = "";
        private Version remoteLauncherVersion;
        private string remoteChangelog = "";
        private bool isBusy = false;
        private WebClient activeClient;

        private Label lblStatus;
        private Label lblInstalled;
        private Label lblAvailable;
        private TextBox txtChangelog;
        private ProgressBar progressBar;
        private Button btnPlay;
        private Button btnUpdate;
        private Button btnCheck;
        private Button btnConfig;
        private Button btnLauncher;
        private Button btnBrowser;
        private GameWindow gameWindow;

        private static readonly string DefaultDataDirectory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DeadBlock");

        public LauncherForm() : this(DefaultDataDirectory)
        {
        }

        internal LauncherForm(string dataDirectory)
        {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls;

            appDataDir = dataDirectory;
            Directory.CreateDirectory(appDataDir);
            localGamePath = Path.Combine(appDataDir, "МёртвыйБлок.html");
            localVerPath = Path.Combine(appDataDir, "local_version.txt");
            savedUrlPath = Path.Combine(appDataDir, "launcher_url.txt");

            LoadConfigAndLocalState();
            BuildUI();
            RefreshButtons();

            this.Shown += delegate
            {
                if (!string.IsNullOrEmpty(updateBaseUrl))
                {
                    CheckForUpdates();
                }
                else
                {
                    lblStatus.Text = "Откройте «Сервер» и укажите адрес обновлений.";
                    lblStatus.ForeColor = Amber;
                }
            };
        }

        private void LoadConfigAndLocalState()
        {
            // 1. Local installed version
            if (File.Exists(localVerPath) && File.Exists(localGamePath))
            {
                localVersion = File.ReadAllText(localVerPath, Encoding.UTF8).Trim();
            }
            else
            {
                localVersion = "";
            }

            // 2. Priority for Update URL:
            //    a) launcher_url.txt next to the .exe
            //    b) saved URL in %LocalAppData%\DeadBlock\launcher_url.txt
            //    c) baked-in DEFAULT_UPDATE_URL
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string sidecarUrlFile = Path.Combine(exeDir, "launcher_url.txt");

            if (File.Exists(sidecarUrlFile))
            {
                updateBaseUrl = NormalizeUrl(File.ReadAllText(sidecarUrlFile, Encoding.UTF8));
            }
            if (string.IsNullOrEmpty(updateBaseUrl) && File.Exists(savedUrlPath))
            {
                updateBaseUrl = NormalizeUrl(File.ReadAllText(savedUrlPath, Encoding.UTF8));
            }
            if (string.IsNullOrEmpty(updateBaseUrl) && !string.IsNullOrEmpty(DEFAULT_UPDATE_URL) && !DEFAULT_UPDATE_URL.StartsWith("__"))
            {
                updateBaseUrl = NormalizeUrl(DEFAULT_UPDATE_URL);
            }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            try { if (activeClient != null) activeClient.CancelAsync(); } catch { }
            base.OnFormClosing(e);
        }

        private static void DeleteTempFile(string path)
        {
            try
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path)) File.Delete(path);
            }
            catch { }
        }

        private string NormalizeUrl(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string u = raw.Trim();
            if (u.EndsWith("/version.json", StringComparison.OrdinalIgnoreCase))
            {
                u = u.Substring(0, u.Length - "/version.json".Length);
            }
            while (u.EndsWith("/")) u = u.Substring(0, u.Length - 1);
            return u;
        }

        private void BuildUI()
        {
            Text = "Мёртвый Блок • Лаунчер";
            Font = new Font("Segoe UI", 10F);
            AutoScaleMode = AutoScaleMode.Dpi;
            ClientSize = new Size(820, 500);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            BackColor = Ink;
            ForeColor = Cream;

            Panel cover = new Panel { Bounds = new Rectangle(0, 0, 326, 500), BackColor = PanelTone };
            Image city = null;
            using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream("DeadBlock.City"))
            {
                if (source != null)
                {
                    using (Image picture = Image.FromStream(source))
                    {
                        city = new Bitmap(picture);
                    }
                }
            }
            cover.Disposed += delegate { if (city != null) city.Dispose(); };
            cover.Paint += delegate(object sender, PaintEventArgs e)
            {
                Rectangle bounds = cover.ClientRectangle;
                if (city != null) e.Graphics.DrawImage(city, bounds);
                using (LinearGradientBrush shade = new LinearGradientBrush(bounds,
                    Color.FromArgb(11, Ink), Color.FromArgb(244, Ink), LinearGradientMode.Vertical))
                {
                    e.Graphics.FillRectangle(shade, bounds);
                }
                using (Font title = new Font("Segoe UI", 33F, FontStyle.Bold))
                using (Font caption = new Font("Segoe UI", 10F))
                {
                    TextRenderer.DrawText(e.Graphics, "МЁРТВЫЙ", title, new Point(22, 333), Cream,
                        TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                    TextRenderer.DrawText(e.Graphics, "БЛОК", title, new Point(22, 380), Cream,
                        TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                    TextRenderer.DrawText(e.Graphics, "Лаунчер " + LauncherVersion.ToString(), caption,
                        new Point(26, 454), Muted, TextFormatFlags.NoPadding);
                }
                using (SolidBrush mark = new SolidBrush(Amber))
                {
                    e.Graphics.FillRectangle(mark, 25, 319, 36, 3);
                }
            };
            Controls.Add(cover);

            AddLabel("Обновления игры", 355, 28, 400, 33, Cream, 19F, FontStyle.Bold);
            AddLabel("Установлено", 355, 81, 175, 18, Muted, 9F, FontStyle.Regular);
            AddLabel("Доступно", 550, 81, 175, 18, Muted, 9F, FontStyle.Regular);
            lblInstalled = AddLabel("—", 355, 103, 175, 25, Cream, 12F, FontStyle.Bold);
            lblAvailable = AddLabel("—", 550, 103, 175, 25, Amber, 12F, FontStyle.Bold);

            lblStatus = AddLabel("Готов к работе.", 355, 144, 435, 40, Muted, 10F, FontStyle.Regular);
            AddLabel("Что нового", 355, 201, 410, 24, Cream, 10F, FontStyle.Bold);
            txtChangelog = new TextBox {
                Bounds = new Rectangle(355, 232, 435, 117),
                Multiline = true,
                ReadOnly = true,
                ScrollBars = ScrollBars.Vertical,
                BackColor = PanelTone,
                ForeColor = Cream,
                BorderStyle = BorderStyle.FixedSingle,
                Font = new Font("Segoe UI", 10F),
                TabStop = false,
                Text = "После проверки здесь появится описание обновления."
            };
            Controls.Add(txtChangelog);

            progressBar = new ProgressBar {
                Bounds = new Rectangle(355, 359, 435, 6),
                Style = ProgressBarStyle.Continuous
            };
            Controls.Add(progressBar);

            btnPlay = MakeButton("Играть", 355, 383, 208, 46, Amber);
            btnPlay.ForeColor = Ink;
            btnPlay.Click += delegate { LaunchGame(); };
            Controls.Add(btnPlay);

            btnUpdate = MakeButton("Обновить игру", 574, 383, 216, 46, PanelTone);
            btnUpdate.Click += delegate { DownloadUpdate(); };
            Controls.Add(btnUpdate);

            btnCheck = MakeButton("Проверить", 355, 447, 112, 30, Ink);
            btnCheck.Click += delegate { CheckForUpdates(); };
            Controls.Add(btnCheck);

            btnConfig = MakeButton("Сервер", 475, 447, 86, 30, Ink);
            btnConfig.Click += delegate { OpenServerConfigDialog(); };
            Controls.Add(btnConfig);

            btnLauncher = MakeButton("Скачать новый лаунчер", 574, 447, 216, 30, Ink);
            btnLauncher.Click += delegate { OpenLauncherDownload(); };
            Controls.Add(btnLauncher);

            btnBrowser = MakeButton("В браузере", 574, 447, 216, 30, Ink);
            btnBrowser.Click += delegate { OpenBrowserGame(); };
            Controls.Add(btnBrowser);
        }

        private Label AddLabel(string text, int x, int y, int width, int height, Color color, float size, FontStyle style)
        {
            Label label = new Label {
                Text = text,
                Bounds = new Rectangle(x, y, width, height),
                ForeColor = color,
                Font = new Font("Segoe UI", size, style)
            };
            Controls.Add(label);
            return label;
        }

        private Button MakeButton(string text, int x, int y, int w, int h, Color bg)
        {
            Button button = new Button {
                Text = text,
                Bounds = new Rectangle(x, y, w, h),
                BackColor = bg,
                ForeColor = Cream,
                FlatStyle = FlatStyle.Flat,
                UseVisualStyleBackColor = false,
                Font = new Font("Segoe UI", h > 38 ? 11F : 9F, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            button.FlatAppearance.BorderColor = Line;
            button.FlatAppearance.BorderSize = bg == Amber ? 0 : 1;
            button.FlatAppearance.MouseOverBackColor = bg == Amber ? Color.FromArgb(255, 208, 137) : Color.FromArgb(45, 61, 51);
            return button;
        }

        private void RefreshButtons()
        {
            bool hasGame = File.Exists(localGamePath);
            lblInstalled.Text = string.IsNullOrEmpty(localVersion) ? "Не установлено" : localVersion;
            lblAvailable.Text = string.IsNullOrEmpty(remoteVersion) ? "—" : remoteVersion;
            btnPlay.Enabled = !isBusy && hasGame;
            btnCheck.Enabled = !isBusy && !string.IsNullOrEmpty(updateBaseUrl);
            btnConfig.Enabled = !isBusy;
            btnUpdate.Enabled = !isBusy && !string.IsNullOrEmpty(remoteVersion);
            btnUpdate.Text = !hasGame ? "Скачать игру" : (localVersion != remoteVersion ? "Обновить игру" : "Переустановить игру");
            bool newLauncher = remoteLauncherVersion != null && remoteLauncherVersion > LauncherVersion && LauncherDownload() != null;
            btnLauncher.Visible = newLauncher;
            btnLauncher.Enabled = !isBusy;
            btnBrowser.Visible = !newLauncher;
            btnBrowser.Enabled = !isBusy && hasGame;
        }

        private Uri LauncherDownload()
        {
            Uri baseUri;
            if (!Uri.TryCreate(updateBaseUrl.TrimEnd('/') + "/", UriKind.Absolute, out baseUri) ||
                baseUri.Scheme != Uri.UriSchemeHttps || remoteLauncherFile != "launcher.exe") return null;
            return new Uri(baseUri, remoteLauncherFile);
        }

        private void OpenLauncherDownload()
        {
            Uri download = LauncherDownload();
            if (download == null) return;
            try
            {
                Process.Start(new ProcessStartInfo { FileName = download.AbsoluteUri, UseShellExecute = true });
                lblStatus.Text = "Откройте скачанный лаунчер, чтобы начать им пользоваться.";
            }
            catch (Exception ex)
            {
                lblStatus.ForeColor = Error;
                lblStatus.Text = "Не удалось открыть скачивание: " + ex.Message;
            }
        }

        private void CheckForUpdates()
        {
            if (isBusy) return;
            if (string.IsNullOrEmpty(updateBaseUrl))
            {
                OpenServerConfigDialog();
                return;
            }

            isBusy = true;
            progressBar.Value = 0;
            lblStatus.ForeColor = Muted;
            lblStatus.Text = "Проверка обновлений...";
            RefreshButtons();

            WebClient wc = new WebClient();
            activeClient = wc;
            wc.Encoding = Encoding.UTF8;
            wc.Headers.Add("User-Agent", "DeadBlockLauncher/2.0");
            wc.DownloadStringCompleted += delegate(object sender, DownloadStringCompletedEventArgs e)
            {
                if (activeClient == wc) activeClient = null;
                wc.Dispose();
                if (IsDisposed || Disposing) return;
                isBusy = false;

                if (e.Cancelled || e.Error != null)
                {
                    remoteVersion = "";
                    remoteHash = "";
                    remoteLauncherFile = "";
                    remoteLauncherVersion = null;
                    lblStatus.ForeColor = Error;
                    lblStatus.Text = e.Cancelled ? "Проверка обновлений отменена." : "Нет связи с сервером обновлений. Можно играть офлайн.";
                    if (!e.Cancelled)
                    {
                        if (File.Exists(localGamePath))
                        {
                            txtChangelog.Text = "Не удалось подключиться к серверу:\r\n" + e.Error.Message + "\r\n\r\nВы всё равно можете нажать «ИГРАТЬ» в уже скачанную версию!";
                        }
                        else
                        {
                            txtChangelog.Text = "Ошибка подключения к серверу:\r\n" + e.Error.Message + "\r\n\r\nПроверьте адрес через кнопку «Сервер».";
                        }
                    }
                    RefreshButtons();
                    return;
                }

                string json = e.Result ?? "";
                remoteVersion = ExtractJsonString(json, "version");
                string rFile = ExtractJsonString(json, "file");
                remoteFile = Regex.IsMatch(rFile, @"^[a-zA-Z0-9._-]+\.html$") ? rFile : "game.html";
                remoteHash = ExtractJsonString(json, "gameSha256");
                remoteLauncherFile = ExtractJsonString(json, "launcherFile");
                Version.TryParse(ExtractJsonString(json, "launcherVersion"), out remoteLauncherVersion);
                remoteChangelog = Regex.Replace(ExtractJsonString(json, "changelog"), @"\r?\n", "\r\n");
                string date = ExtractJsonString(json, "date");

                if (string.IsNullOrEmpty(remoteVersion))
                {
                    remoteHash = "";
                    remoteLauncherFile = "";
                    remoteLauncherVersion = null;
                    lblStatus.ForeColor = Error;
                    lblStatus.Text = "Файл version.json не найден по указанному адресу.";
                    RefreshButtons();
                    return;
                }

                txtChangelog.Text = "Версия " + remoteVersion + (string.IsNullOrEmpty(date) ? "" : (" (" + date + ")")) + "\r\n\r\n" + remoteChangelog;

                if (!File.Exists(localGamePath))
                {
                    lblStatus.ForeColor = Amber;
                    lblStatus.Text = "Игра готова к загрузке! Нажмите «Скачать игру».";
                }
                else if (localVersion != remoteVersion)
                {
                    lblStatus.ForeColor = Amber;
                    lblStatus.Text = "Доступно новое обновление v" + remoteVersion + "! Нажмите «Обновить игру».";
                }
                else
                {
                    lblStatus.ForeColor = Good;
                    lblStatus.Text = "Установлена последняя версия игры ✓";
                }

                RefreshButtons();
            };

            try
            {
                string manifestUrl = updateBaseUrl + "/version.json?t=" + DateTime.UtcNow.Ticks;
                wc.DownloadStringAsync(new Uri(manifestUrl));
            }
            catch (Exception ex)
            {
                if (activeClient == wc) activeClient = null;
                wc.Dispose();
                isBusy = false;
                remoteVersion = "";
                remoteHash = "";
                remoteLauncherFile = "";
                remoteLauncherVersion = null;
                lblStatus.ForeColor = Error;
                lblStatus.Text = "Некорректный адрес сервера: " + ex.Message;
                RefreshButtons();
            }
        }

        private void DownloadUpdate()
        {
            if (isBusy || string.IsNullOrEmpty(updateBaseUrl) || string.IsNullOrEmpty(remoteVersion)) return;

            isBusy = true;
            progressBar.Value = 0;
            lblStatus.ForeColor = Amber;
            lblStatus.Text = "Скачивание версии v" + remoteVersion + "...";
            RefreshButtons();

            string tempPath = localGamePath + "." + Guid.NewGuid().ToString("N") + ".tmp";
            WebClient wc = new WebClient();
            activeClient = wc;
            wc.Headers.Add("User-Agent", "DeadBlockLauncher/2.0");
            wc.DownloadProgressChanged += delegate(object s, DownloadProgressChangedEventArgs ev)
            {
                if (IsDisposed || Disposing) return;
                if (ev.ProgressPercentage >= 0 && ev.ProgressPercentage <= 100)
                {
                    progressBar.Value = ev.ProgressPercentage;
                }
            };
            wc.DownloadFileCompleted += delegate(object s, System.ComponentModel.AsyncCompletedEventArgs ev)
            {
                if (activeClient == wc) activeClient = null;
                wc.Dispose();
                if (IsDisposed || Disposing)
                {
                    DeleteTempFile(tempPath);
                    return;
                }

                if (ev.Cancelled || ev.Error != null)
                {
                    isBusy = false;
                    DeleteTempFile(tempPath);
                    lblStatus.ForeColor = Error;
                    lblStatus.Text = ev.Cancelled ? "Загрузка отменена." : "Ошибка загрузки: " + ev.Error.Message;
                    RefreshButtons();
                    return;
                }

                try
                {
                    if (remoteHash.Length > 0)
                    {
                        using (SHA256 sha = SHA256.Create())
                        using (FileStream downloaded = File.OpenRead(tempPath))
                        {
                            string actual = BitConverter.ToString(sha.ComputeHash(downloaded)).Replace("-", "");
                            if (!actual.Equals(remoteHash, StringComparison.OrdinalIgnoreCase))
                                throw new IOException("Контрольная сумма не совпала. Попробуйте скачать игру снова.");
                        }
                    }
                    if (File.Exists(localGamePath)) File.Replace(tempPath, localGamePath, null);
                    else File.Move(tempPath, localGamePath);
                    File.WriteAllText(localVerPath, remoteVersion, Encoding.UTF8);
                    localVersion = remoteVersion;
                    progressBar.Value = 100;
                    lblStatus.ForeColor = Good;
                    lblStatus.Text = "Обновление v" + localVersion + " установлено! Можно играть ✓";
                }
                catch (Exception ex)
                {
                    lblStatus.ForeColor = Error;
                    lblStatus.Text = "Не удалось установить игру: " + ex.Message;
                    DeleteTempFile(tempPath);
                }
                isBusy = false;
                RefreshButtons();
            };

            try
            {
                string fileUrl = updateBaseUrl + "/" + remoteFile + "?t=" + DateTime.UtcNow.Ticks;
                wc.DownloadFileAsync(new Uri(fileUrl), tempPath);
            }
            catch (Exception ex)
            {
                if (activeClient == wc) activeClient = null;
                wc.Dispose();
                DeleteTempFile(tempPath);
                isBusy = false;
                lblStatus.ForeColor = Error;
                lblStatus.Text = "Ошибка адреса загрузки: " + ex.Message;
                RefreshButtons();
            }
        }

        private void LaunchGame()
        {
            if (!File.Exists(localGamePath))
            {
                MessageBox.Show("Сначала скачайте игру.", Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (gameWindow != null && !gameWindow.IsDisposed)
            {
                gameWindow.Activate();
                return;
            }
            gameWindow = new GameWindow(localGamePath);
            gameWindow.FormClosed += delegate
            {
                gameWindow = null;
                if (!IsDisposed)
                {
                    Show();
                    Activate();
                }
            };
            Hide();
            gameWindow.Show();
        }

        private void OpenBrowserGame()
        {
            try
            {
                Process.Start(new ProcessStartInfo { FileName = localGamePath, UseShellExecute = true });
            }
            catch (Exception ex)
            {
                MessageBox.Show("Не удалось открыть игру: " + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void OpenServerConfigDialog()
        {
            using (Form dlg = new Form())
            {
                dlg.Text = "Настройка сервера обновлений";
                dlg.Size = new Size(470, 185);
                dlg.StartPosition = FormStartPosition.CenterParent;
                dlg.FormBorderStyle = FormBorderStyle.FixedDialog;
                dlg.MaximizeBox = false;
                dlg.MinimizeBox = false;
                dlg.BackColor = Ink;
                dlg.ForeColor = Color.White;

                Label lbl = new Label();
                lbl.Text = "Вставьте ссылку на сайт/папку с обновлениями\n(например: https://mygame.netlify.app или GitHub Pages):";
                lbl.Font = new Font("Consolas", 9F);
                lbl.Bounds = new Rectangle(16, 14, 425, 36);
                dlg.Controls.Add(lbl);

                TextBox tb = new TextBox();
                tb.Text = updateBaseUrl;
                tb.Font = new Font("Consolas", 9.5F);
                tb.BackColor = PanelTone;
                tb.ForeColor = Color.White;
                tb.Bounds = new Rectangle(16, 56, 422, 26);
                dlg.Controls.Add(tb);

                Button ok = MakeButton("Сохранить и проверить", 16, 98, 220, 34, PanelTone);
                ok.Click += delegate
                {
                    string nextUrl = NormalizeUrl(tb.Text);
                    if (nextUrl != updateBaseUrl)
                    {
                        remoteVersion = "";
                        remoteFile = "game.html";
                        remoteHash = "";
                        remoteLauncherFile = "";
                        remoteLauncherVersion = null;
                        remoteChangelog = "";
                    }
                    updateBaseUrl = nextUrl;
                    try
                    {
                        File.WriteAllText(savedUrlPath, updateBaseUrl, Encoding.UTF8);
                    }
                    catch (Exception ex)
                    {
                        MessageBox.Show("Не удалось сохранить настройки сервера: " + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    }
                    RefreshButtons();
                    dlg.DialogResult = DialogResult.OK;
                    dlg.Close();
                };
                dlg.Controls.Add(ok);

                Button cancel = MakeButton("Отмена", 338, 98, 100, 34, Ink);
                cancel.Click += delegate { dlg.Close(); };
                dlg.Controls.Add(cancel);

                if (dlg.ShowDialog(this) == DialogResult.OK)
                {
                    if (!string.IsNullOrEmpty(updateBaseUrl)) CheckForUpdates();
                    else
                    {
                        lblStatus.Text = "Откройте «Сервер» и укажите адрес обновлений.";
                        lblStatus.ForeColor = Amber;
                        RefreshButtons();
                    }
                }
            }
        }

        // Tiny zero-dependency JSON string field extractor
        private static string ExtractJsonString(string json, string key)
        {
            if (string.IsNullOrEmpty(json)) return "";
            string pattern = "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"";
            Match m = Regex.Match(json, pattern, RegexOptions.Singleline);
            if (!m.Success) return "";
            return Regex.Replace(m.Groups[1].Value, @"\\(u[0-9a-fA-F]{4}|.)", match =>
            {
                string esc = match.Groups[1].Value;
                if (esc.Length == 5 && esc[0] == 'u')
                    return ((char)Convert.ToInt32(esc.Substring(1), 16)).ToString();
                switch (esc)
                {
                    case "\"": return "\"";
                    case "\\": return "\\";
                    case "/": return "/";
                    case "b": return "\b";
                    case "f": return "\f";
                    case "n": return "\n";
                    case "r": return "\r";
                    case "t": return "\t";
                    default: return esc;
                }
            });
        }

        [STAThread]
        public static void Main(string[] args)
        {
            GameRuntime.RegisterAssemblies();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if (args.Length > 0 && args[0] == "--game")
            {
                string directory = args.Length > 1 ? Path.GetFullPath(args[1]) : DefaultDataDirectory;
                string path = Path.Combine(directory, "МёртвыйБлок.html");
                string profile = args.Length > 2 ? Path.GetFullPath(args[2]) : directory;
                if (File.Exists(path)) Application.Run(new GameWindow(path, profile));
                else MessageBox.Show("Сначала скачайте игру в лаунчере.", "Мёртвый Блок");
                return;
            }
            Application.Run(new LauncherForm());
        }
    }
}
