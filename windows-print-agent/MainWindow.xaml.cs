using System.IO;
using System.Windows;
using PakistanQrPrintAgent.Models;
using PakistanQrPrintAgent.Services;

namespace PakistanQrPrintAgent;

public partial class MainWindow : Window
{
    private readonly WindowsPrinterService _printerService = new();
    private readonly HashSet<string> _processedJobIds = new();
    private readonly string _logDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "PakistanQrPrintAgent", "logs");
    private readonly string _spoolDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "PakistanQrPrintAgent", "spool");

    private CancellationTokenSource? _cts;
    private AgentApiClient? _client;
    private List<PrintJobDto> _currentPending = new();
    private int _completedCount = 0;
    private int _failedCount = 0;

    public MainWindow()
    {
        InitializeComponent();
        LoadPrinters();
    }

    private void LoadPrinters()
    {
        var printers = _printerService.ListInstalledPrinters();
        PrinterCombo.ItemsSource = printers;
        if (printers.Count > 0) PrinterCombo.SelectedIndex = 0;
    }

    private void AppendLog(string message)
    {
        var line = $"[{DateTime.Now:HH:mm:ss}] {message}";
        Dispatcher.Invoke(() =>
        {
            LogListBox.Items.Insert(0, line);
            if (LogListBox.Items.Count > 200) LogListBox.Items.RemoveAt(200);
        });
        try
        {
            Directory.CreateDirectory(_logDir);
            File.AppendAllText(Path.Combine(_logDir, $"agent_{DateTime.Now:yyyyMMdd}.log"), line + Environment.NewLine);
        }
        catch { }
    }

    private void StartStopBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_cts != null)
        {
            _cts.Cancel();
            _cts = null;
            StartStopBtn.Content = "Start Agent";
            StatusText.Text = "Stopped";
            AppendLog("Print Agent stopped by operator.");
            return;
        }

        var url = ServerUrlBox.Text.Trim();
        var token = TokenBox.Password.Trim();
        var printer = PrinterCombo.SelectedItem?.ToString() ?? "";

        if (string.IsNullOrWhiteSpace(url) || string.IsNullOrWhiteSpace(token) || string.IsNullOrWhiteSpace(printer))
        {
            System.Windows.MessageBox.Show("Enter Server URL, Device Auth Token, and select a Windows Printer.");
            return;
        }

        _client = new AgentApiClient(url, token);
        _cts = new CancellationTokenSource();
        StartStopBtn.Content = "Stop Agent";
        StatusText.Text = $"Connected · Polling {printer}";
        AppendLog($"Started polling on printer: {printer}");
        _ = PollLoopAsync(_client, printer, _cts.Token);
    }

    private async Task PollLoopAsync(AgentApiClient client, string printer, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var online = _printerService.IsPrinterOnline(printer, out var reason);
                await client.SendHeartbeatAsync(printer, online ? "online" : "offline", ct);

                var res = await client.FetchPendingJobsAsync(ct);
                if (res != null)
                {
                    Dispatcher.Invoke(() =>
                    {
                        ShopIdLabel.Text = res.ShopId;
                        _currentPending = res.Jobs;
                        PendingCountLabel.Text = res.Jobs.Count.ToString();
                        JobsListBox.ItemsSource = res.Jobs
                            .Select(j => $"{j.OrderNumber} | {j.FileName} | {j.PaperSize} {j.ColorMode} x{j.Copies} | {j.PrintStatus}")
                            .ToList();
                    });

                    if (!online)
                    {
                        AppendLog($"Printer offline ({reason}). Retaining {res.Jobs.Count} job(s) safely.");
                    }
                    else
                    {
                        foreach (var job in res.Jobs)
                        {
                            if (_processedJobIds.Contains(job.JobId)) continue;
                            await ProcessSingleJobAsync(client, job, printer, ct);
                        }
                    }
                }
            }
            catch (OperationCanceledException) { break; }
            catch (Exception ex)
            {
                AppendLog($"Polling error: {ex.Message}");
            }

            try { await Task.Delay(TimeSpan.FromSeconds(5), ct); }
            catch (OperationCanceledException) { break; }
        }
    }

    private async Task ProcessSingleJobAsync(AgentApiClient client, PrintJobDto job, string printer, CancellationToken ct)
    {
        _processedJobIds.Add(job.JobId);
        string? localPath = null;
        try
        {
            AppendLog($"Downloading {job.OrderNumber} ({job.FileName})...");
            await client.ReportStatusAsync(job.JobId, "Downloading", null, false, ct);
            localPath = await client.DownloadAuthorizedDocumentAsync(job, _spoolDir, ct);

            await client.ReportStatusAsync(job.JobId, "Printing", null, false, ct);
            AppendLog($"Spooling {job.OrderNumber} to {printer}...");
            _printerService.PrintDocumentFile(localPath, printer, job);

            await client.ReportStatusAsync(job.JobId, "Printed", null, true, ct);
            _completedCount++;
            Dispatcher.Invoke(() => CompletedCountLabel.Text = _completedCount.ToString());
            AppendLog($"Completed {job.OrderNumber}.");
        }
        catch (Exception ex)
        {
            _failedCount++;
            Dispatcher.Invoke(() => FailedCountLabel.Text = _failedCount.ToString());
            AppendLog($"Failed {job.OrderNumber}: {ex.Message}");
            await client.ReportStatusAsync(job.JobId, "Failed", ex.Message, false, ct);
            _processedJobIds.Remove(job.JobId); // Allow retry
        }
        finally
        {
            if (localPath != null && File.Exists(localPath))
            {
                try { File.Delete(localPath); } catch { }
            }
        }
    }

    private void TestPrintBtn_Click(object sender, RoutedEventArgs e)
    {
        var printer = PrinterCombo.SelectedItem?.ToString();
        if (string.IsNullOrWhiteSpace(printer)) return;
        try
        {
            _printerService.PrintTestPage(printer);
            AppendLog($"Test page sent to {printer}.");
        }
        catch (Exception ex)
        {
            AppendLog($"Test print failed: {ex.Message}");
        }
    }

    private async void ManualConfirmBtn_Click(object sender, RoutedEventArgs e)
    {
        if (_client == null || JobsListBox.SelectedIndex < 0 || JobsListBox.SelectedIndex >= _currentPending.Count)
            return;
        var job = _currentPending[JobsListBox.SelectedIndex];
        await _client.ReportStatusAsync(job.JobId, "Printed", null, true);
        _completedCount++;
        CompletedCountLabel.Text = _completedCount.ToString();
        AppendLog($"Manually confirmed printed: {job.OrderNumber}");
    }
}
