function asciiText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[—–]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pdfEscape(value) {
  return asciiText(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrap(value, width = 86) {
  const words = asciiText(value).split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (word.length > width) {
      if (line) lines.push(line);
      line = '';
      for (let index = 0; index < word.length; index += width) lines.push(word.slice(index, index + width));
      continue;
    }
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function createPortfolioPdf(lines) {
  const pageLines = [];
  for (let index = 0; index < lines.length; index += 52) pageLines.push(lines.slice(index, index + 52));
  if (!pageLines.length) pageLines.push(['Student Achievement and Portfolio']);

  const fontId = 3 + (pageLines.length * 2);
  const objects = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  const pageRefs = pageLines.map((_, index) => `${3 + index * 2} 0 R`).join(' ');
  objects[2] = `<< /Type /Pages /Kids [${pageRefs}] /Count ${pageLines.length} >>`;

  pageLines.forEach((linesForPage, pageIndex) => {
    const pageId = 3 + pageIndex * 2;
    const contentId = pageId + 1;
    const commands = linesForPage.map((line, lineIndex) => {
      const y = 798 - (lineIndex * 14);
      const size = pageIndex === 0 && lineIndex === 0 ? 16 : 10;
      return `BT /F1 ${size} Tf 44 ${y} Td (${pdfEscape(line)}) Tj ET`;
    }).join('\n');
    const stream = Buffer.from(commands, 'ascii');
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = Buffer.concat([
      Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, 'ascii'),
      stream,
      Buffer.from('\nendstream', 'ascii'),
    ]);
  });
  objects[fontId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';

  const chunks = [Buffer.from('%PDF-1.4\n', 'ascii')];
  const offsets = [0];
  let position = chunks[0].length;
  for (let id = 1; id < objects.length; id += 1) {
    const object = objects[id];
    const bytes = Buffer.isBuffer(object)
      ? Buffer.concat([Buffer.from(`${id} 0 obj\n`, 'ascii'), object, Buffer.from('\nendobj\n', 'ascii')])
      : Buffer.from(`${id} 0 obj\n${object}\nendobj\n`, 'ascii');
    offsets[id] = position;
    chunks.push(bytes);
    position += bytes.length;
  }
  const xrefOffset = position;
  const xref = [`xref\n0 ${objects.length}\n`, '0000000000 65535 f \n'];
  for (let id = 1; id < objects.length; id += 1) xref.push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  xref.push(`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  chunks.push(Buffer.from(xref.join(''), 'ascii'));
  return Buffer.concat(chunks);
}

function portfolioLines(data) {
  const { profile, achievements, organizations, trainings } = data;
  const lines = [
    'PORTOFOLIO PRESTASI MAHASISWA',
    profile.full_name,
    `Fakultas Sains dan Teknologi | ${profile.program_name}`,
  ];
  if (profile.bio) lines.push(...wrap(`Tentang: ${profile.bio}`));
  lines.push('', 'PRESTASI TERVERIFIKASI');
  if (!achievements.length) lines.push('Belum ada prestasi publik.');
  for (const item of achievements) {
    lines.push(...wrap(`${item.title} — ${item.category_name}, ${item.achievement_year}`));
    lines.push(...wrap(`Penyelenggara: ${item.organizer}${item.rank_or_award ? ` | Penghargaan: ${item.rank_or_award}` : ''}`));
    if (item.description) lines.push(...wrap(item.description));
    lines.push('');
  }
  lines.push('PENGALAMAN ORGANISASI (DIKIRIM OLEH MAHASISWA)');
  if (!organizations.length) lines.push('Belum ada pengalaman organisasi publik.');
  for (const item of organizations) {
    lines.push(...wrap(`${item.position} — ${item.organization_name} (${item.start_date}${item.end_date ? ` s.d. ${item.end_date}` : ' — sekarang'})`));
    if (item.description) lines.push(...wrap(item.description));
  }
  lines.push('', 'PELATIHAN DAN SEMINAR (DIKIRIM OLEH MAHASISWA)');
  if (!trainings.length) lines.push('Belum ada pelatihan publik.');
  for (const item of trainings) {
    lines.push(...wrap(`${item.name} — ${item.organizer} (${item.start_date}${item.end_date ? ` s.d. ${item.end_date}` : ''})`));
    if (item.description) lines.push(...wrap(item.description));
  }
  return lines;
}

module.exports = { createPortfolioPdf, portfolioLines };
