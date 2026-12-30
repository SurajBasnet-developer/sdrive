export interface SamplePaperSection {
  heading: string;
  note?: string;
  questions: Array<{ number: string; text: string; marks: string }>;
}

export interface SamplePaperSpec {
  institution: string;
  department: string;
  examTitle: string;
  courseCode: string;
  subject: string;
  year: number;
  semester: string;
  duration: string;
  maxMarks: number;
  instructions: string[];
  sections: SamplePaperSection[];
}

function escapePdfText(input: string): string {
  // Replace non-ASCII smart punctuation with clean ASCII equivalents for Helvetica PDF standard font
  const sanitized = input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E]/g, ' ');
  return sanitized.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a clean, spec-compliant PDF 1.4 Buffer representing a university question paper.
 * Uses built-in Type1 fonts (Helvetica, Helvetica-Bold) so no external font assets are required.
 */
export function generateQuestionPaperPdf(spec: SamplePaperSpec): Buffer {
  const pageWidth = 595; // A4 width in pt
  const pageHeight = 842; // A4 height in pt
  const marginX = 54;
  const contentWidth = pageWidth - marginX * 2;

  const pages: string[][] = [];
  let commands: string[] = [];
  let y = pageHeight - 58;

  const ensureSpace = (needed: number) => {
    if (y - needed < 64) {
      pages.push(commands);
      commands = [];
      y = pageHeight - 58;
      // Subtle continuation header
      commands.push('0.45 0.48 0.54 rg');
      commands.push(`BT /F1 8.5 Tf ${marginX} ${y + 18} Td (${escapePdfText(`${spec.courseCode}  -  ${spec.subject} (${spec.semester} ${spec.year})`)}) Tj ET`);
      commands.push('0.82 0.85 0.89 RG 0.5 w');
      commands.push(`${marginX} ${y + 10} m ${pageWidth - marginX} ${y + 10} l S`);
      commands.push('0 0 0 rg');
      y -= 10;
    }
  };

  // Header box top rule
  commands.push('0.12 0.23 0.37 RG 1.8 w');
  commands.push(`${marginX} ${y} m ${pageWidth - marginX} ${y} l S`);
  y -= 24;

  // Institution & Department
  commands.push('0.12 0.23 0.37 rg');
  commands.push(`BT /F2 12 Tf ${marginX} ${y} Td (${escapePdfText(spec.institution.toUpperCase())}) Tj ET`);
  y -= 16;
  commands.push('0.32 0.38 0.46 rg');
  commands.push(`BT /F1 10 Tf ${marginX} ${y} Td (${escapePdfText(spec.department)}) Tj ET`);
  y -= 22;

  // Exam title
  commands.push('0.06 0.09 0.16 rg');
  commands.push(`BT /F2 16 Tf ${marginX} ${y} Td (${escapePdfText(spec.examTitle)}) Tj ET`);
  y -= 19;
  commands.push(`BT /F2 12 Tf ${marginX} ${y} Td (${escapePdfText(`${spec.courseCode}: ${spec.subject}`)}) Tj ET`);
  y -= 22;

  // Metadata strip
  commands.push('0.94 0.96 0.98 rg');
  commands.push(`${marginX} ${y - 6} ${contentWidth} 24 re f`);
  commands.push('0.80 0.84 0.89 RG 0.6 w');
  commands.push(`${marginX} ${y - 6} ${contentWidth} 24 re S`);
  commands.push('0.12 0.18 0.28 rg');
  commands.push(`BT /F2 9.5 Tf ${marginX + 10} ${y + 2} Td (${escapePdfText(`Term: ${spec.semester} ${spec.year}`)}) Tj ET`);
  commands.push(`BT /F2 9.5 Tf ${marginX + 195} ${y + 2} Td (${escapePdfText(`Duration: ${spec.duration}`)}) Tj ET`);
  commands.push(`BT /F2 9.5 Tf ${pageWidth - marginX - 115} ${y + 2} Td (${escapePdfText(`Max Marks: ${spec.maxMarks}`)}) Tj ET`);
  y -= 30;

  // Candidate Instructions
  commands.push('0.06 0.09 0.16 rg');
  commands.push(`BT /F2 10 Tf ${marginX} ${y} Td (Instructions to Candidates:) Tj ET`);
  y -= 14;
  commands.push('0.25 0.30 0.38 rg');
  for (let i = 0; i < spec.instructions.length; i++) {
    const wrapped = wrapText(`${i + 1}. ${spec.instructions[i]}`, 88);
    for (const line of wrapped) {
      ensureSpace(14);
      commands.push(`BT /F1 9.5 Tf ${marginX + 8} ${y} Td (${escapePdfText(line)}) Tj ET`);
      y -= 13;
    }
  }

  y -= 10;
  commands.push('0.78 0.82 0.88 RG 0.7 w');
  commands.push(`${marginX} ${y} m ${pageWidth - marginX} ${y} l S`);
  y -= 24;

  // Sections & Questions
  for (const section of spec.sections) {
    ensureSpace(48);
    commands.push('0.12 0.23 0.37 rg');
    commands.push(`BT /F2 11.5 Tf ${marginX} ${y} Td (${escapePdfText(section.heading)}) Tj ET`);
    y -= 14;
    if (section.note) {
      commands.push('0.40 0.45 0.52 rg');
      const noteLines = wrapText(section.note, 90);
      for (const nl of noteLines) {
        commands.push(`BT /F1 9 Tf ${marginX} ${y} Td (${escapePdfText(nl)}) Tj ET`);
        y -= 12;
      }
      y -= 4;
    }
    commands.push('0.06 0.09 0.16 rg');

    for (const q of section.questions) {
      const textLines = wrapText(q.text, 73);
      ensureSpace(textLines.length * 14 + 14);
      commands.push(`BT /F2 10 Tf ${marginX} ${y} Td (${escapePdfText(q.number)}) Tj ET`);
      commands.push(`BT /F2 9 Tf ${pageWidth - marginX - 54} ${y} Td (${escapePdfText(q.marks)}) Tj ET`);
      for (const tl of textLines) {
        commands.push(`BT /F1 10 Tf ${marginX + 34} ${y} Td (${escapePdfText(tl)}) Tj ET`);
        y -= 14;
      }
      y -= 8;
    }
    y -= 10;
  }

  // End marker
  ensureSpace(26);
  y -= 4;
  commands.push('0.40 0.45 0.52 rg');
  commands.push(`BT /F2 9.5 Tf ${marginX + 190} ${y} Td (--- END OF QUESTION PAPER ---) Tj ET`);
  pages.push(commands);

  // Add footers to each page
  const totalPages = pages.length;
  for (let p = 0; p < totalPages; p++) {
    const f = pages[p];
    f.push('0.82 0.85 0.89 RG 0.5 w');
    f.push(`${marginX} 44 m ${pageWidth - marginX} 44 l S`);
    f.push('0.45 0.48 0.54 rg');
    f.push(`BT /F1 8 Tf ${marginX} 31 Td (${escapePdfText(`${spec.courseCode} | ${spec.institution} Archive`)}) Tj ET`);
    f.push(`BT /F1 8 Tf ${pageWidth - marginX - 52} 31 Td (${escapePdfText(`Page ${p + 1} of ${totalPages}`)}) Tj ET`);
  }

  // Assemble PDF objects
  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj(''); // placeholder 1
  const pagesId = addObj(''); // placeholder 2
  const fontRegularId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const fontBoldId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  const pageIds: number[] = [];
  for (const cmds of pages) {
    const stream = cmds.join('\n');
    const streamLen = Buffer.byteLength(stream, 'utf8');
    const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
        `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> ` +
        `/Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  // Serialize with exact byte offsets
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
