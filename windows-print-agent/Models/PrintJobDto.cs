namespace PakistanQrPrintAgent.Models;

public sealed class PrintJobDto
{
    public string JobId { get; set; } = string.Empty;
    public string OrderId { get; set; } = string.Empty;
    public string OrderNumber { get; set; } = string.Empty;
    public string ShopId { get; set; } = string.Empty;
    public string FileId { get; set; } = string.Empty;
    public string FileName { get; set; } = string.Empty;
    public string FileMimeType { get; set; } = string.Empty;
    public int PageCount { get; set; }
    public int Copies { get; set; } = 1;
    public string PaperSize { get; set; } = "A4";
    public string ColorMode { get; set; } = "bw";
    public string Sides { get; set; } = "single";
    public string Orientation { get; set; } = "portrait";
    public string? PageRange { get; set; }
    public string PaymentStatus { get; set; } = "unpaid";
    public string PrintStatus { get; set; } = "Queued";
    public string SignedDownloadUrl { get; set; } = string.Empty;
}

public sealed class AgentJobsResponse
{
    public string ShopId { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    public List<PrintJobDto> Jobs { get; set; } = new();
}
