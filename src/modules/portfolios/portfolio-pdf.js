/**
 * Zero-dependency PDF 1.4 generator for public student portfolios.
 * Receives already-filtered public portfolio objects (no NIM, email, or evidence paths).
 */

function toSafePdfText(input) {
  const normalized = String(input || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 10 || (code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      out += normalized[i];
    } else {
      out += '?';
    }
  }
  return out;
}

function escapePdfLiteral(str) {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text, fontSize, maxWidthPt) {
  const safe = toSafePdfText(text);
  const avgCharWidth = fontSize * 0.52;
  const maxChars = Math.max(20, Math.floor(maxWidthPt / avgCharWidth));
  const lines = [];

  for (const paragraph of safe.split('\n')) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        if (word.length <= maxChars) {
          current = word;
        } else {
          for (let i = 0; i < word.length; i += maxChars) {
            lines.push(word.slice(i, i + maxChars));
          }
        }
      } else if (current.length + 1 + word.length <= maxChars) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        if (word.length <= maxChars) {
          current = word;
        } else {
          for (let i = 0; i < word.length; i += maxChars) {
            const chunk = word.slice(i, i + maxChars);
            if (i + maxChars >= word.length) {
              current = chunk;
            } else {
              lines.push(chunk);
              current = '';
            }
          }
        }
      }
    }
    if (current) {
      lines.push(current);
    }
  }

  return lines;
}

function formatDateShort(value) {
  if (!value) {
    return '';
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  const str = String(value);
  return str.length >= 10 ? str.slice(0, 10) : str;
}

/**
 * Build a multi-page A4 PDF 1.4 buffer for a public portfolio.
 */
function buildPortfolioPdfBuffer(portfolio, lang = 'id') {
  const isEn = lang === 'en';
  const PAGE_WIDTH = 595;
  const PAGE_HEIGHT = 842;
  const MARGIN_X = 50;
  const MAX_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
  const BOTTOM_LIMIT = 60;

  const pages = [];
  let ops = [];
  let y = 785;

  function pushPage() {
    pages.push(ops.join('\n'));
    ops = [];
    y = 785;
  }

  function ensureSpace(requiredHeight) {
    if (y - requiredHeight < BOTTOM_LIMIT) {
      pushPage();
    }
  }

  function drawLines(text, { font = 'F1', size = 10, leading = 14, indent = 0 } = {}) {
    const wrapped = wrapText(text, size, MAX_WIDTH - indent);
    for (const line of wrapped) {
      ensureSpace(leading);
      if (line) {
        ops.push(
          `BT /${font} ${size} Tf ${MARGIN_X + indent} ${y} Td (${escapePdfLiteral(line)}) Tj ET`
        );
      }
      y -= leading;
    }
  }

  function drawRule() {
    ensureSpace(12);
    ops.push(`0.75 w 0.75 0.80 0.86 RG ${MARGIN_X} ${y + 4} m ${PAGE_WIDTH - MARGIN_X} ${y + 4} l S 0 0 0 RG`);
    y -= 10;
  }

  function drawSectionHeading(heading) {
    y -= 6;
    ensureSpace(26);
    drawLines(heading, { font: 'F2', size: 12, leading: 16 });
    drawRule();
  }

  // Header
  const facultyLabel = isEn
    ? portfolio.faculty_name_en || 'Faculty of Science and Technology'
    : portfolio.faculty_name_id || 'Fakultas Sains dan Teknologi';

  drawLines(facultyLabel.toUpperCase(), { font: 'F2', size: 9, leading: 13 });
  drawLines(portfolio.full_name, { font: 'F2', size: 18, leading: 24 });
  drawLines(`${isEn ? 'Study Program' : 'Program Studi'}: ${portfolio.program_name}`, {
    font: 'F1',
    size: 11,
    leading: 15
  });
  drawLines(`${isEn ? 'Public Portfolio ID' : 'ID Portofolio Publik'}: ${portfolio.public_id}`, {
    font: 'F1',
    size: 9,
    leading: 13
  });
  drawRule();

  if (portfolio.bio) {
    drawSectionHeading(isEn ? 'Profile Summary' : 'Ringkasan Profil');
    drawLines(portfolio.bio, { font: 'F1', size: 10, leading: 14 });
  }

  // Verified Achievements
  drawSectionHeading(
    isEn
      ? `Verified Achievements (${portfolio.achievements.length})`
      : `Prestasi Terverifikasi (${portfolio.achievements.length})`
  );
  if (portfolio.achievements.length === 0) {
    drawLines(
      isEn ? 'No public verified achievements.' : 'Belum ada prestasi terverifikasi yang dipublikasikan.',
      { font: 'F1', size: 10, leading: 14 }
    );
  } else {
    portfolio.achievements.forEach((ach, idx) => {
      ensureSpace(44);
      const catName = isEn ? ach.category_name_en : ach.category_name_id;
      const lvlName = ach.level_name_id
        ? ` | ${isEn ? ach.level_name_en : ach.level_name_id}`
        : '';
      drawLines(`${idx + 1}. ${ach.title}`, { font: 'F2', size: 10.5, leading: 14 });
      drawLines(
        `${catName}${lvlName} | ${ach.organizer} | ${ach.achievement_year}${ach.rank_or_award ? ` | ${ach.rank_or_award}` : ''}`,
        { font: 'F1', size: 9.5, leading: 13, indent: 12 }
      );
      if (ach.description) {
        drawLines(ach.description, { font: 'F1', size: 9.5, leading: 13, indent: 12 });
      }
      y -= 4;
    });
  }

  // Organization Experiences (Student-Submitted)
  drawSectionHeading(
    isEn
      ? `Organization Experiences [Student-Submitted] (${portfolio.organizations.length})`
      : `Pengalaman Organisasi [Diajukan Mahasiswa] (${portfolio.organizations.length})`
  );
  if (portfolio.organizations.length === 0) {
    drawLines(
      isEn ? 'No public organization records.' : 'Belum ada riwayat organisasi yang dipublikasikan.',
      { font: 'F1', size: 10, leading: 14 }
    );
  } else {
    portfolio.organizations.forEach((org, idx) => {
      ensureSpace(40);
      const start = formatDateShort(org.start_date);
      const end = org.end_date ? formatDateShort(org.end_date) : isEn ? 'Present' : 'Sekarang';
      const label = isEn ? 'Student-Submitted' : 'Diajukan Mahasiswa';
      drawLines(`${idx + 1}. ${org.organization_name} - ${org.position} [${label}]`, {
        font: 'F2',
        size: 10.5,
        leading: 14
      });
      drawLines(`${start} s.d. ${end}`, { font: 'F1', size: 9.5, leading: 13, indent: 12 });
      if (org.description) {
        drawLines(org.description, { font: 'F1', size: 9.5, leading: 13, indent: 12 });
      }
      y -= 4;
    });
  }

  // Trainings & Seminars (Student-Submitted)
  drawSectionHeading(
    isEn
      ? `Trainings & Seminars [Student-Submitted] (${portfolio.trainings.length})`
      : `Pelatihan & Seminar [Diajukan Mahasiswa] (${portfolio.trainings.length})`
  );
  if (portfolio.trainings.length === 0) {
    drawLines(
      isEn ? 'No public training records.' : 'Belum ada riwayat pelatihan yang dipublikasikan.',
      { font: 'F1', size: 10, leading: 14 }
    );
  } else {
    portfolio.trainings.forEach((tr, idx) => {
      ensureSpace(40);
      const start = formatDateShort(tr.start_date);
      const end = tr.end_date ? formatDateShort(tr.end_date) : isEn ? 'Single day' : 'Selesai';
      const label = isEn ? 'Student-Submitted' : 'Diajukan Mahasiswa';
      drawLines(`${idx + 1}. ${tr.name} [${label}]`, { font: 'F2', size: 10.5, leading: 14 });
      drawLines(`${tr.organizer} | ${start}${tr.end_date ? ` - ${end}` : ''}`, {
        font: 'F1',
        size: 9.5,
        leading: 13,
        indent: 12
      });
      if (tr.description) {
        drawLines(tr.description, { font: 'F1', size: 9.5, leading: 13, indent: 12 });
      }
      y -= 4;
    });
  }

  // Footer note
  y -= 6;
  drawRule();
  drawLines(
    isEn
      ? 'Privacy notice: NIM, email, and private evidence files are omitted. Only achievements are administrator-verified; organization and training records are student-submitted.'
      : 'Catatan privasi: NIM, email, dan dokumen bukti privat tidak disertakan. Hanya prestasi yang diverifikasi admin; data organisasi dan pelatihan diajukan langsung oleh mahasiswa.',
    { font: 'F1', size: 8.5, leading: 12 }
  );

  if (ops.length > 0 || pages.length === 0) {
    pushPage();
  }

  // Assemble PDF 1.4 objects
  const objects = [];
  const pageCount = pages.length;
  const firstPageObjId = 5;
  const pageKidsRefs = [];
  for (let i = 0; i < pageCount; i++) {
    pageKidsRefs.push(`${firstPageObjId + i * 2} 0 R`);
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageKidsRefs.join(' ')}] /Count ${pageCount} >>\nendobj\n`
  );
  objects.push(
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
  );
  objects.push(
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'
  );

  for (let i = 0; i < pageCount; i++) {
    const pageObjId = firstPageObjId + i * 2;
    const contentObjId = pageObjId + 1;
    const streamBody = pages[i];
    const streamByteLen = Buffer.byteLength(streamBody, 'latin1');

    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamBody}\nendstream\nendobj\n`
    );
  }

  const header = '%PDF-1.4\n';
  let body = '';
  const offsets = [0];
  let currentOffset = Buffer.byteLength(header, 'latin1');

  for (const objStr of objects) {
    offsets.push(currentOffset);
    body += objStr;
    currentOffset += Buffer.byteLength(objStr, 'latin1');
  }

  const xrefStart = currentOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(header + body + xref + trailer, 'latin1');
}

module.exports = {
  buildPortfolioPdfBuffer,
  toSafePdfText,
  wrapText
};
