using System.IO;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using PakistanQrPrintAgent.Models;

namespace PakistanQrPrintAgent.Services;

public sealed class AgentApiClient
{
    private readonly HttpClient _http;
    private readonly string _baseUrl;
    private readonly string _agentToken;
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly HashSet<string> AllowedMimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "application/pdf",
        "image/jpeg",
        "image/jpg",
        "image/png"
    };

    public AgentApiClient(string baseUrl, string agentToken)
    {
        _baseUrl = baseUrl.TrimEnd('/');
        _agentToken = agentToken.Trim();
        _http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        _http.DefaultRequestHeaders.Add("X-Agent-Token", _agentToken);
    }

    public async Task<bool> SendHeartbeatAsync(string printerName, string status, CancellationToken ct)
    {
        var resp = await _http.PostAsJsonAsync(
            $"{_baseUrl}/api/agent/heartbeat",
            new { printerName, status },
            ct
        );
        return resp.IsSuccessStatusCode;
    }

    public async Task<AgentJobsResponse?> FetchPendingJobsAsync(CancellationToken ct)
    {
        var resp = await _http.GetAsync($"{_baseUrl}/api/agent/jobs", ct);
        if (!resp.IsSuccessStatusCode) return null;
        return await resp.Content.ReadFromJsonAsync<AgentJobsResponse>(JsonOpts, ct);
    }

    public async Task<string> DownloadAuthorizedDocumentAsync(PrintJobDto job, string downloadFolder, CancellationToken ct)
    {
        if (!AllowedMimeTypes.Contains(job.FileMimeType))
        {
            throw new InvalidOperationException($"Blocked unsupported MIME type: {job.FileMimeType}");
        }
        if (string.IsNullOrWhiteSpace(job.SignedDownloadUrl) || !job.SignedDownloadUrl.StartsWith("/api/files/download/"))
        {
            throw new InvalidOperationException("Invalid signed download path.");
        }

        Directory.CreateDirectory(downloadFolder);
        var ext = job.FileMimeType.Equals("application/pdf", StringComparison.OrdinalIgnoreCase) ? ".pdf"
            : job.FileMimeType.Contains("png", StringComparison.OrdinalIgnoreCase) ? ".png" : ".jpg";

        var safeName = $"{job.JobId}_{Path.GetFileNameWithoutExtension(job.FileName)}{ext}";
        foreach (var ch in Path.GetInvalidFileNameChars())
        {
            safeName = safeName.Replace(ch, '_');
        }

        var fullTarget = Path.GetFullPath(Path.Combine(downloadFolder, safeName));
        var fullFolder = Path.GetFullPath(downloadFolder) + Path.DirectorySeparatorChar;
        if (!fullTarget.StartsWith(fullFolder, StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("Path confinement check failed.");
        }

        using var resp = await _http.GetAsync($"{_baseUrl}{job.SignedDownloadUrl}", ct);
        resp.EnsureSuccessStatusCode();
        await using var fs = new FileStream(fullTarget, FileMode.Create, FileAccess.Write, FileShare.None);
        await resp.Content.CopyToAsync(fs, ct);

        return fullTarget;
    }

    public async Task ReportStatusAsync(string jobId, string status, string? errorMessage = null, bool deleteAfterPrint = true, CancellationToken ct = default)
    {
        await _http.PostAsJsonAsync(
            $"{_baseUrl}/api/agent/jobs/{Uri.EscapeDataString(jobId)}/status",
            new { status, errorMessage, deleteAfterPrint },
            ct
        );
    }
}
