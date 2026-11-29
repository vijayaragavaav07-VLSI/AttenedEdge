import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

interface ReportOptions {
  title: string;
  subtitle?: string;
  filename: string;
  meta?: [string, string][];
  summary?: [string, string][];
  columns: string[];
  rows: (string | number)[][];
  orientation?: "portrait" | "landscape";
}

export const pdfReportService = {
  generatePDF(options: ReportOptions) {
    try {
      const doc = new jsPDF({
        unit: "pt",
        format: "a4",
        orientation: options.orientation || (options.columns.length > 5 ? "landscape" : "portrait"),
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 40;
      let y = 48;

      // Brand Header
      doc.setFont("helvetica", "bold");
      doc.setFontSize(20);
      doc.setTextColor(80, 91, 212); // #505BD4 Primary
      doc.text("AttendEdge", margin, y);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(92, 97, 120);
      doc.text("Smart Attendance Management · 9-State Verilog FSM & Supabase Architecture", margin, y + 14);

      // Separator Line
      doc.setDrawColor(214, 208, 196);
      doc.line(margin, y + 24, pageWidth - margin, y + 24);

      y += 48;

      // Report Title
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.setTextColor(27, 35, 64);
      doc.text(options.title, margin, y);
      y += 18;

      // Metadata Key-Values
      if (options.meta && options.meta.length > 0) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.5);
        doc.setTextColor(60, 65, 85);
        options.meta.forEach(([k, v]) => {
          doc.text(`${k}: ${v}`, margin, y);
          y += 13;
        });
      }

      // Summary KPIs
      if (options.summary && options.summary.length > 0) {
        y += 4;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        doc.setTextColor(27, 35, 64);
        const sumLine = options.summary.map(([k, v]) => `${k}: ${v}`).join("   |   ");
        doc.text(sumLine, margin, y);
        y += 14;
      }

      // AutoTable
      autoTable(doc, {
        startY: y + 8,
        head: [options.columns],
        body: options.rows,
        styles: {
          fontSize: 8.5,
          cellPadding: 4,
          textColor: [27, 35, 64],
        },
        headStyles: {
          fillColor: [80, 91, 212],
          textColor: [255, 255, 255],
          fontStyle: "bold",
        },
        alternateRowStyles: {
          fillColor: [250, 248, 245],
        },
        margin: { left: margin, right: margin, bottom: 40 },
      });

      // Page numbers footer
      const totalPages = doc.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(92, 97, 120);
        doc.text("AttendEdge Smart Attendance System · Electronics Engineering", margin, pageHeight - 20);
        doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 20, { align: "right" });
      }

      doc.save(`${options.filename}.pdf`);
    } catch (e) {
      console.warn("jsPDF export error, falling back to window print:", e);
      window.print();
    }
  },

  printReport(options: ReportOptions) {
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>${options.title}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 24px; color: #1B2340; }
            h1 { color: #505BD4; margin: 0 0 4px 0; font-size: 24px; }
            h2 { margin: 16px 0 8px 0; font-size: 18px; }
            .meta { color: #5C6178; font-size: 13px; margin-bottom: 16px; }
            table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 13px; }
            th, td { border: 1px solid #E6E1D8; padding: 8px 10px; text-align: left; }
            th { background: #505BD4; color: #fff; }
            tr:nth-child(even) { background: #FAF8F5; }
          </style>
        </head>
        <body>
          <h1>AttendEdge</h1>
          <div class="meta">Smart Attendance Management · 9-State Verilog FSM & Supabase</div>
          <hr />
          <h2>${options.title}</h2>
          <div class="meta">
            ${(options.meta || []).map(([k, v]) => `<div><b>${k}:</b> ${v}</div>`).join("")}
          </div>
          <table>
            <thead>
              <tr>${options.columns.map((c) => `<th>${c}</th>`).join("")}</tr>
            </thead>
            <tbody>
              ${options.rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}
            </tbody>
          </table>
          <script>window.onload = function() { window.print(); window.close(); };</script>
        </body>
      </html>
    `;
    printWindow.document.write(html);
    printWindow.document.close();
  },
};
