using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace DeadBlockLauncher
{
    public class LauncherForm : Form
    {
        // Default baked-in update server URL (can be replaced by build script or launcher_url.txt)
        private const string DEFAULT_UPDATE_URL = "__DEFAULT_UPDATE_URL__";

        private readonly string appDataDir;
        private readonly string localGamePath;
        private readonly string localVerPath;
        private readonly string savedUrlPath;

        private string updateBaseUrl = "";
        private string localVersion = "";
        private string remoteVersion = "";
        private string remoteFile = "game.html";
        private string remoteChangelog = "";
        private bool isBusy = false;

        private Label lblStatus;
        private Label lblVersions;
        private TextBox txtChangelog;
        private ProgressBar progressBar;
        private Button btnPlay;
        private Button btnUpdate;
        private Button btnCheck;
        private Button btnConfig;

        public LauncherForm()
        {
            ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls;

            appDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "DeadBlock"
            );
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
                    lblStatus.Text = "Нажмите «⚙ Сервер» и вставьте ссылку на обновления игры.";
                    lblStatus.ForeColor = Color.FromArgb(245, 195, 75);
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
            else if (File.Exists(savedUrlPath))
            {
                updateBaseUrl = NormalizeUrl(File.ReadAllText(savedUrlPath, Encoding.UTF8));
            }
            else if (!string.IsNullOrEmpty(DEFAULT_UPDATE_URL) && !DEFAULT_UPDATE_URL.StartsWith("__"))
            {
                updateBaseUrl = NormalizeUrl(DEFAULT_UPDATE_URL);
            }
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
            this.Text = "МЁРТВЫЙ БЛОК — Лаунчер";
            this.Size = new Size(560, 440);
            this.MinimumSize = new Size(560, 440);
            this.MaximumSize = new Size(560, 440);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.FormBorderStyle = FormBorderStyle.FixedSingle;
            this.MaximizeBox = false;
            this.BackColor = Color.FromArgb(26, 23, 20);
            this.ForeColor = Color.FromArgb(240, 235, 225);

            // Header panel
            Panel header = new Panel();
            header.BackColor = Color.FromArgb(38, 33, 28);
            header.Bounds = new Rectangle(0, 0, 560, 82);
            this.Controls.Add(header);

            Label lblTitle = new Label();
            lblTitle.Text = "МЁРТВЫЙ БЛОК";
            lblTitle.Font = new Font("Consolas", 22F, FontStyle.Bold);
            lblTitle.ForeColor = Color.FromArgb(235, 78, 56);
            lblTitle.AutoSize = true;
            lblTitle.Location = new Point(20, 14);
            header.Controls.Add(lblTitle);

            Label lblSub = new Label();
            lblSub.Text = "Зомби-выживание в стиле Minecraft • Автообновление";
            lblSub.Font = new Font("Consolas", 9.5F, FontStyle.Regular);
            lblSub.ForeColor = Color.FromArgb(190, 180, 165);
            lblSub.AutoSize = true;
            lblSub.Location = new Point(22, 52);
            header.Controls.Add(lblSub);

            // Version & status labels
            lblVersions = new Label();
            lblVersions.Font = new Font("Consolas", 10F, FontStyle.Bold);
            lblVersions.ForeColor = Color.FromArgb(242, 198, 84);
            lblVersions.Bounds = new Rectangle(22, 96, 500, 22);
            this.Controls.Add(lblVersions);

            lblStatus = new Label();
            lblStatus.Font = new Font("Consolas", 9.5F, FontStyle.Regular);
            lblStatus.ForeColor = Color.FromArgb(215, 210, 200);
            lblStatus.Bounds = new Rectangle(22, 120, 500, 22);
            lblStatus.Text = "Готов к работе.";
            this.Controls.Add(lblStatus);

            // Changelog box
            Label lblNotes = new Label();
            lblNotes.Text = "Что нового в обновлении:";
            lblNotes.Font = new Font("Consolas", 9.5F, FontStyle.Bold);
            lblNotes.ForeColor = Color.FromArgb(185, 175, 160);
            lblNotes.AutoSize = true;
            lblNotes.Location = new Point(22, 150);
            this.Controls.Add(lblNotes);

            txtChangelog = new TextBox();
            txtChangelog.Multiline = true;
            txtChangelog.ReadOnly = true;
            txtChangelog.ScrollBars = ScrollBars.Vertical;
            txtChangelog.BackColor = Color.FromArgb(18, 16, 14);
            txtChangelog.ForeColor = Color.FromArgb(230, 225, 215);
            txtChangelog.BorderStyle = BorderStyle.FixedSingle;
            txtChangelog.Font = new Font("Consolas", 9.5F);
            txtChangelog.Bounds = new Rectangle(22, 172, 500, 126);
            txtChangelog.Text = "Нажмите «Проверить», чтобы загрузить информацию о последней версии игры.";
            this.Controls.Add(txtChangelog);

            // Progress bar
            progressBar = new ProgressBar();
            progressBar.Bounds = new Rectangle(22, 310, 500, 18);
            progressBar.Style = ProgressBarStyle.Continuous;
            this.Controls.Add(progressBar);

            // Buttons row
            btnPlay = MakeButton("▶ ИГРАТЬ", 22, 342, 162, 42, Color.FromArgb(46, 125, 58));
            btnPlay.Click += delegate { LaunchGame(); };
            this.Controls.Add(btnPlay);

            btnUpdate = MakeButton("⬇ ОБНОВИТЬ", 192, 342, 162, 42, Color.FromArgb(168, 74, 38));
            btnUpdate.Click += delegate { DownloadUpdate(); };
            this.Controls.Add(btnUpdate);

            btnCheck = MakeButton("↻ Проверить", 362, 342, 82, 42, Color.FromArgb(58, 52, 46));
            btnCheck.Font = new Font("Consolas", 8.5F, FontStyle.Bold);
            btnCheck.Click += delegate { CheckForUpdates(); };
            this.Controls.Add(btnCheck);

            btnConfig = MakeButton("⚙ Сервер", 450, 342, 72, 42, Color.FromArgb(58, 52, 46));
            btnConfig.Font = new Font("Consolas", 8.5F, FontStyle.Bold);
            btnConfig.Click += delegate { OpenServerConfigDialog(); };
            this.Controls.Add(btnConfig);
        }

        private Button MakeButton(string text, int x, int y, int w, int h, Color bg)
        {
            Button b = new Button();
            b.Text = text;
            b.Bounds = new Rectangle(x, y, w, h);
            b.BackColor = bg;
            b.ForeColor = Color.White;
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderColor = Color.FromArgb(115, 105, 92);
            b.FlatAppearance.BorderSize = 1;
            b.Font = new Font("Consolas", 10.5F, FontStyle.Bold);
            b.Cursor = Cursors.Hand;
            return b;
        }

        private void RefreshButtons()
        {
            bool hasGame = File.Exists(localGamePath);
            string locStr = string.IsNullOrEmpty(localVersion) ? "не установлена" : ("v" + localVersion);
            string remStr = string.IsNullOrEmpty(remoteVersion) ? "—" : ("v" + remoteVersion);
            lblVersions.Text = "Установлена: " + locStr + "   |   На сервере: " + remStr;

            btnPlay.Enabled = !isBusy && hasGame;
            btnCheck.Enabled = !isBusy && !string.IsNullOrEmpty(updateBaseUrl);
            btnConfig.Enabled = !isBusy;

            bool needsUpdate = !string.IsNullOrEmpty(remoteVersion) && (!hasGame || localVersion != remoteVersion);
            btnUpdate.Enabled = !isBusy && !string.IsNullOrEmpty(updateBaseUrl) && !string.IsNullOrEmpty(remoteVersion);
            btnUpdate.Text = !hasGame ? "⬇ СКАЧАТЬ" : (needsUpdate ? "⬇ ОБНОВИТЬ" : "↻ Перекачать");
            btnUpdate.BackColor = needsUpdate
                ? Color.FromArgb(186, 78, 36)
                : Color.FromArgb(72, 64, 56);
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
            lblStatus.ForeColor = Color.FromArgb(220, 215, 200);
            lblStatus.Text = "Проверка обновлений...";
            RefreshButtons();

            WebClient wc = new WebClient();
            wc.Encoding = Encoding.UTF8;
            wc.Headers.Add("User-Agent", "DeadBlockLauncher/1.0");
            wc.DownloadStringCompleted += delegate(object sender, DownloadStringCompletedEventArgs e)
            {
                wc.Dispose();
                isBusy = false;

                if (e.Error != null)
                {
                    lblStatus.ForeColor = Color.FromArgb(245, 115, 95);
                    lblStatus.Text = "Нет связи с сервером обновлений. Можно играть офлайн.";
                    if (File.Exists(localGamePath))
                    {
                        txtChangelog.Text = "Не удалось подключиться к серверу:\r\n" + e.Error.Message + "\r\n\r\nВы всё равно можете нажать «ИГРАТЬ» в уже скачанную версию!";
                    }
                    else
                    {
                        txtChangelog.Text = "Ошибка подключения к серверу:\r\n" + e.Error.Message + "\r\n\r\nПроверьте адрес через кнопку «⚙ Сервер».";
                    }
                    RefreshButtons();
                    return;
                }

                string json = e.Result ?? "";
                remoteVersion = ExtractJsonString(json, "version");
                string rFile = ExtractJsonString(json, "file");
                if (!string.IsNullOrEmpty(rFile)) remoteFile = rFile;
                remoteChangelog = ExtractJsonString(json, "changelog").Replace("\\n", "\r\n");
                string date = ExtractJsonString(json, "date");

                if (string.IsNullOrEmpty(remoteVersion))
                {
                    lblStatus.ForeColor = Color.FromArgb(245, 115, 95);
                    lblStatus.Text = "Файл version.json не найден по указанному адресу.";
                    RefreshButtons();
                    return;
                }

                txtChangelog.Text = "Версия " + remoteVersion + (string.IsNullOrEmpty(date) ? "" : (" (" + date + ")")) + "\r\n\r\n" + remoteChangelog;

                if (!File.Exists(localGamePath))
                {
                    lblStatus.ForeColor = Color.FromArgb(245, 195, 75);
                    lblStatus.Text = "Игра готова к загрузке! Нажмите «⬇ СКАЧАТЬ».";
                }
                else if (localVersion != remoteVersion)
                {
                    lblStatus.ForeColor = Color.FromArgb(255, 185, 65);
                    lblStatus.Text = "Доступно новое обновление v" + remoteVersion + "! Нажмите «⬇ ОБНОВИТЬ».";
                }
                else
                {
                    lblStatus.ForeColor = Color.FromArgb(115, 230, 125);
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
                isBusy = false;
                lblStatus.ForeColor = Color.FromArgb(245, 115, 95);
                lblStatus.Text = "Некорректный адрес сервера: " + ex.Message;
                RefreshButtons();
            }
        }

        private void DownloadUpdate()
        {
            if (isBusy || string.IsNullOrEmpty(updateBaseUrl) || string.IsNullOrEmpty(remoteVersion)) return;

            isBusy = true;
            progressBar.Value = 0;
            lblStatus.ForeColor = Color.FromArgb(245, 200, 90);
            lblStatus.Text = "Скачивание версии v" + remoteVersion + "...";
            RefreshButtons();

            string tempPath = localGamePath + ".tmp";
            WebClient wc = new WebClient();
            wc.Headers.Add("User-Agent", "DeadBlockLauncher/1.0");
            wc.DownloadProgressChanged += delegate(object s, DownloadProgressChangedEventArgs ev)
            {
                if (ev.ProgressPercentage >= 0 && ev.ProgressPercentage <= 100)
                {
                    progressBar.Value = ev.ProgressPercentage;
                }
            };
            wc.DownloadFileCompleted += delegate(object s, System.ComponentModel.AsyncCompletedEventArgs ev)
            {
                wc.Dispose();
                isBusy = false;

                if (ev.Error != null)
                {
                    if (File.Exists(tempPath)) File.Delete(tempPath);
                    lblStatus.ForeColor = Color.FromArgb(245, 115, 95);
                    lblStatus.Text = "Ошибка загрузки: " + ev.Error.Message;
                    RefreshButtons();
                    return;
                }

                try
                {
                    if (File.Exists(localGamePath)) File.Delete(localGamePath);
                    File.Move(tempPath, localGamePath);
                    File.WriteAllText(localVerPath, remoteVersion, Encoding.UTF8);
                    localVersion = remoteVersion;
                    progressBar.Value = 100;
                    lblStatus.ForeColor = Color.FromArgb(115, 230, 125);
                    lblStatus.Text = "Обновление v" + localVersion + " установлено! Можно играть ✓";
                }
                catch (Exception ex)
                {
                    lblStatus.ForeColor = Color.FromArgb(245, 115, 95);
                    lblStatus.Text = "Ошибка сохранения файла: " + ex.Message;
                }
                RefreshButtons();
            };

            try
            {
                string fileUrl = updateBaseUrl + "/" + remoteFile + "?t=" + DateTime.UtcNow.Ticks;
                wc.DownloadFileAsync(new Uri(fileUrl), tempPath);
            }
            catch (Exception ex)
            {
                isBusy = false;
                lblStatus.ForeColor = Color.FromArgb(245, 115, 95);
                lblStatus.Text = "Ошибка адреса загрузки: " + ex.Message;
                RefreshButtons();
            }
        }

        private void LaunchGame()
        {
            if (!File.Exists(localGamePath))
            {
                MessageBox.Show("Сначала скачайте игру кнопкой «СКАЧАТЬ»!", "МЁРТВЫЙ БЛОК", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            try
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = localGamePath,
                    UseShellExecute = true
                });
                lblStatus.ForeColor = Color.FromArgb(115, 230, 125);
                lblStatus.Text = "Игра открыта в браузере!";
            }
            catch (Exception ex)
            {
                MessageBox.Show("Не удалось открыть игру: " + ex.Message, "Ошибка", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void OpenServerConfigDialog()
        {
            Form dlg = new Form();
            dlg.Text = "Настройка сервера обновлений";
            dlg.Size = new Size(470, 185);
            dlg.StartPosition = FormStartPosition.CenterParent;
            dlg.FormBorderStyle = FormBorderStyle.FixedDialog;
            dlg.MaximizeBox = false;
            dlg.MinimizeBox = false;
            dlg.BackColor = Color.FromArgb(30, 27, 24);
            dlg.ForeColor = Color.White;

            Label lbl = new Label();
            lbl.Text = "Вставьте ссылку на сайт/папку с обновлениями\n(например: https://mygame.netlify.app или GitHub Pages):";
            lbl.Font = new Font("Consolas", 9F);
            lbl.Bounds = new Rectangle(16, 14, 425, 36);
            dlg.Controls.Add(lbl);

            TextBox tb = new TextBox();
            tb.Text = updateBaseUrl;
            tb.Font = new Font("Consolas", 9.5F);
            tb.BackColor = Color.FromArgb(18, 16, 14);
            tb.ForeColor = Color.White;
            tb.Bounds = new Rectangle(16, 56, 422, 26);
            dlg.Controls.Add(tb);

            Button ok = MakeButton("Сохранить и проверить", 16, 98, 220, 34, Color.FromArgb(46, 125, 58));
            ok.Click += delegate
            {
                updateBaseUrl = NormalizeUrl(tb.Text);
                File.WriteAllText(savedUrlPath, updateBaseUrl, Encoding.UTF8);
                dlg.DialogResult = DialogResult.OK;
                dlg.Close();
            };
            dlg.Controls.Add(ok);

            Button cancel = MakeButton("Отмена", 338, 98, 100, 34, Color.FromArgb(65, 58, 52));
            cancel.Click += delegate { dlg.Close(); };
            dlg.Controls.Add(cancel);

            if (dlg.ShowDialog(this) == DialogResult.OK && !string.IsNullOrEmpty(updateBaseUrl))
            {
                CheckForUpdates();
            }
        }

        // Tiny zero-dependency JSON string field extractor
        private static string ExtractJsonString(string json, string key)
        {
            if (string.IsNullOrEmpty(json)) return "";
            string pattern = "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"";
            Match m = Regex.Match(json, pattern, RegexOptions.Singleline);
            if (!m.Success) return "";
            return m.Groups[1].Value
                .Replace("\\\"", "\"")
                .Replace("\\\\", "\\")
                .Replace("\\r\\n", "\n")
                .Replace("\\t", "\t");
        }

        [STAThread]
        public static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new LauncherForm());
        }
    }
}
