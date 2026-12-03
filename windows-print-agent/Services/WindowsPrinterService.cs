using System.Drawing;
using System.Drawing.Printing;
using System.IO;
using System.Printing;
using PakistanQrPrintAgent.Models;
using PdfiumViewer;

namespace PakistanQrPrintAgent.Services;

public sealed class WindowsPrinterService
{
    public List<string> ListInstalledPrinters()
    {
        var printers = new List<string>();
        foreach (string name in PrinterSettings.InstalledPrinters)
        {
            printers.Add(name);
        }
        return printers;
    }

    public bool IsPrinterOnline(string printerName, out string statusReason)
    {
        try
        {
            using var server = new LocalPrintServer();
            using var queue = server.GetPrintQueue(printerName);
            queue.Refresh();
            if (queue.IsOffline)
            {
                statusReason = "Printer is offline in Windows Spooler.";
                return false;
            }
            if (queue.IsPaperJammed || queue.IsOutOfPaper)
            {
                statusReason = "Printer reports paper jam or out of paper.";
                return false;
            }
            statusReason = "Ready";
            return true;
        }
        catch (Exception ex)
        {
            statusReason = ex.Message;
            return false;
        }
    }

    public void PrintTestPage(string printerName)
    {
        using var doc = new PrintDocument();
        doc.PrinterSettings.PrinterName = printerName;
        doc.DocumentName = "Pakistan QR Print Network - Test Page";
        doc.PrintPage += (_, e) =>
        {
            using var fontTitle = new Font("Segoe UI", 16, FontStyle.Bold);
            using var fontBody = new Font("Segoe UI", 11, FontStyle.Regular);
            e.Graphics?.DrawString("Pakistan QR Print Network", fontTitle, Brushes.DarkBlue, 60, 60);
            e.Graphics?.DrawString($"Printer Verified: {printerName}", fontBody, Brushes.Black, 60, 100);
            e.Graphics?.DrawString($"Timestamp (UTC): {DateTime.UtcNow:yyyy-MM-dd HH:mm:ss}", fontBody, Brushes.Black, 60, 130);
        };
        doc.Print();
    }

    public void PrintDocumentFile(string filePath, string printerName, PrintJobDto job)
    {
        var settings = new PrinterSettings
        {
            PrinterName = printerName,
            Copies = (short)Math.Clamp(job.Copies, 1, 500),
        };

        if (settings.CanDuplex)
        {
            settings.Duplex = job.Sides.Equals("double", StringComparison.OrdinalIgnoreCase)
                ? Duplex.Vertical
                : Duplex.Simplex;
        }

        var pageSettings = new PageSettings(settings)
        {
            Color = job.ColorMode.Equals("color", StringComparison.OrdinalIgnoreCase),
            Landscape = job.Orientation.Equals("landscape", StringComparison.OrdinalIgnoreCase)
        };

        foreach (PaperSize ps in settings.PaperSizes)
        {
            if (ps.PaperName.Contains(job.PaperSize, StringComparison.OrdinalIgnoreCase))
            {
                pageSettings.PaperSize = ps;
                break;
            }
        }

        var ext = Path.GetExtension(filePath).ToLowerInvariant();
        if (ext == ".pdf")
        {
            using var pdf = PdfDocument.Load(filePath);
            using var printDoc = pdf.CreatePrintDocument();
            printDoc.PrinterSettings = settings;
            printDoc.DefaultPageSettings = pageSettings;
            printDoc.DocumentName = $"Order-{job.OrderNumber}";
            printDoc.Print();
        }
        else
        {
            using var image = Image.FromFile(filePath);
            using var printDoc = new PrintDocument();
            printDoc.PrinterSettings = settings;
            printDoc.DefaultPageSettings = pageSettings;
            printDoc.DocumentName = $"Order-{job.OrderNumber}";
            printDoc.PrintPage += (_, e) =>
            {
                if (e.Graphics == null) return;
                var bounds = e.MarginBounds;
                var ratio = Math.Min((double)bounds.Width / image.Width, (double)bounds.Height / image.Height);
                var w = (int)(image.Width * ratio);
                var h = (int)(image.Height * ratio);
                e.Graphics.DrawImage(image, bounds.Left, bounds.Top, w, h);
            };
            printDoc.Print();
        }
    }
}
