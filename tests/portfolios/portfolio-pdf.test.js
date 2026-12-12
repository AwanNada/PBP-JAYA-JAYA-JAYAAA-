const assert = require('node:assert/strict');
const test = require('node:test');
const { createPortfolioPdf, portfolioLines } = require('../../src/modules/portfolios/portfolio-pdf');

test('builds a multi-page PDF with valid object offsets and escaped text', () => {
  const lines = ['PORTOFOLIO', 'Nama (contoh) \\ uji', ...Array.from({ length: 60 }, (_, index) => `Baris ${index + 1}`)];
  const pdf = createPortfolioPdf(lines);
  const text = pdf.toString('ascii');

  assert.equal(text.startsWith('%PDF-1.4\n'), true);
  assert.match(text, /\/Count 2/);
  assert.ok(text.includes(String.raw`Nama \(contoh\) \\ uji`));
  assert.match(text, /%%EOF\n$/);

  const startXref = Number(text.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.equal(text.slice(startXref).startsWith('xref\n'), true);
  const xrefLines = text.slice(startXref).split('\n');
  const [, size] = xrefLines[1].split(' ').map(Number);
  for (let objectId = 1; objectId < size; objectId += 1) {
    const offset = Number(xrefLines[2 + objectId].slice(0, 10));
    assert.equal(text.slice(offset).startsWith(`${objectId} 0 obj\n`), true);
  }
});

test('exports only public portfolio fields and labels student-submitted activity', () => {
  const lines = portfolioLines({
    profile: { full_name: 'Nama Publik', program_name: 'Biologi', bio: 'Bio publik', nim: 'PRIVATE-NIM', email: 'private@example.test' },
    achievements: [{ title: 'Lomba Sains', category_name: 'Kompetisi', achievement_year: 2024, organizer: 'FST', rank_or_award: 'Juara 1' }],
    organizations: [{ organization_name: 'BEM', position: 'Anggota', start_date: '2023-01-01', end_date: null }],
    trainings: [{ name: 'Seminar', organizer: 'FST', start_date: '2024-01-01', end_date: '2024-01-02' }],
    evidenceDocuments: ['PRIVATE-FILE'],
  }).join('\n');

  assert.match(lines, /Nama Publik/);
  assert.match(lines, /Lomba Sains/);
  assert.match(lines, /DIKIRIM OLEH MAHASISWA/);
  assert.doesNotMatch(lines, /PRIVATE-NIM|private@example\.test|PRIVATE-FILE/);
});
