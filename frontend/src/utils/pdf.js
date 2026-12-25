import { formatDateTime } from './format';

function cellText(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

/**
 * Download a table as a PDF file. columns: [{ label, value: (row) => any, align?: 'right' }].
 * The PDF library is loaded only when someone exports, so it does not slow down the app.
 * The built-in PDF font covers English letters, digits and common symbols only.
 */
export async function downloadPDF(filename, rows, columns, { title = '', subtitle = '', shop } = {}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const margin = 36;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(title, margin, margin + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100);
  const meta = [shop?.name, shop?.branch, subtitle, `${rows.length} row${rows.length === 1 ? '' : 's'}`, `Exported ${formatDateTime(new Date().toISOString())}`]
    .filter(Boolean)
    .join('  |  ');
  doc.text(meta, margin, margin + 22);

  autoTable(doc, {
    startY: margin + 34,
    margin: { left: margin, right: margin, bottom: margin },
    head: [columns.map((c) => c.label)],
    body: rows.map((row) => columns.map((c) => cellText(c.value(row)))),
    columnStyles: Object.fromEntries(columns.map((c, i) => [i, c.align === 'right' ? { halign: 'right' } : {}])),
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 4, overflow: 'linebreak', textColor: 30 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [244, 247, 247] },
    didDrawPage: () => {
      const { width, height } = doc.internal.pageSize;
      doc.setFontSize(8);
      doc.setTextColor(130);
      doc.text(`Page ${doc.getCurrentPageInfo().pageNumber}`, width - margin, height - 16, { align: 'right' });
    },
  });

  doc.save(filename.replace(/\.csv$/i, '.pdf'));
}
