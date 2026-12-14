require('dotenv').config();
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../../src/app');
const pool = require('../../src/config/database');
const {
  getPublicDirectory,
  getPublicPortfolioByPublicId,
  getPublicPhotoFilename
} = require('../../src/modules/portfolios/portfolios.service');
const {
  buildPortfolioPdfBuffer
} = require('../../src/modules/portfolios/portfolio-pdf');

describe('Public Portfolios HTTP Routes & Privacy Guards', () => {
  let server;
  let baseUrl;
  let demoPublicId;

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const [rows] = await pool.query(
      `SELECT sp.public_id
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE u.email = ?
       LIMIT 1`,
      ['user@fst.ac.id']
    );
    demoPublicId = rows[0] ? rows[0].public_id : null;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  });

  it('serves GET / and GET /portfolios without leaking NIM or email', async () => {
    for (const route of ['/', '/portfolios']) {
      const res = await fetch(`${baseUrl}${route}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /Mahasiswa Demo FST/);
      assert.doesNotMatch(html, /11220910000099/);
      assert.doesNotMatch(html, /user@fst\.ac\.id/);
    }
  });

  it('serves GET /portfolio/:publicId for public portfolio without NIM or email', async () => {
    assert.ok(demoPublicId, 'Expected demo student public_id in local database');
    const res = await fetch(`${baseUrl}/portfolio/${demoPublicId}`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Mahasiswa Demo FST/);
    assert.match(html, /Diajukan Mahasiswa|Student-Submitted/);
    assert.doesNotMatch(html, /11220910000099/);
    assert.doesNotMatch(html, /user@fst\.ac\.id/);
  });

  it('returns 404 when accessing portfolio detail with NIM instead of UUID', async () => {
    const res = await fetch(`${baseUrl}/portfolio/11220910000099`);
    assert.equal(res.status, 404);
  });

  it('exports valid PDF on GET /portfolio/:publicId/pdf without NIM or email', async () => {
    assert.ok(demoPublicId, 'Expected demo student public_id in local database');
    const res = await fetch(`${baseUrl}/portfolio/${demoPublicId}/pdf`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/pdf/);

    const arrayBuf = await res.arrayBuffer();
    const pdfBuf = Buffer.from(arrayBuf);
    const pdfText = pdfBuf.toString('latin1');

    assert.ok(pdfText.startsWith('%PDF-1.4\n'), 'PDF must start with %PDF-1.4 header');
    assert.ok(pdfText.trimEnd().endsWith('%%EOF'), 'PDF must end with %%EOF');
    assert.match(pdfText, /Mahasiswa Demo FST/);
    assert.doesNotMatch(pdfText, /11220910000099/);
    assert.doesNotMatch(pdfText, /user@fst\.ac\.id/);
  });
});

describe('Portfolios Service & PDF Unit Tests (mocked pool)', () => {
  it('combines category and year in a single EXISTS subquery and fixes %q% LIKE pattern', async () => {
    const calls = [];
    const mockPool = {
      async query(sql, params) {
        calls.push({ sql, params });
        if (sql.includes('SELECT COUNT(*)')) {
          return [[{ total: 0 }]];
        }
        return [[]];
      }
    };

    await getPublicDirectory(mockPool, {
      q: 'Gemastik',
      program: '2',
      category: 'competition',
      year: '2025',
      allowKeywordSearch: true
    });

    const countCall = calls.find((c) => c.sql.includes('SELECT COUNT(*)'));
    assert.ok(countCall);

    // Ensure no literal \% bug in LIKE parameter
    assert.ok(countCall.params.includes('%Gemastik%'));
    assert.ok(!countCall.params.includes('%Gemastik\\%'));
    assert.ok(!countCall.params.includes('\\%Gemastik%'));

    // Ensure program filter applied (Option B)
    assert.match(countCall.sql, /sp\.study_program_id = \?/);

    // Ensure category + year share a single EXISTS subquery
    const existsMatches = countCall.sql.match(/FROM achievements ax/g) || [];
    assert.equal(existsMatches.length, 1);
    assert.match(countCall.sql, /cat\.code = \? AND ax\.achievement_year = \?/);
  });

  it('returns null for private portfolio detail and photo', async () => {
    const mockPool = {
      async query() {
        return [[]];
      }
    };
    const uuid = '11111111-2222-4333-8444-555555555555';
    assert.equal(await getPublicPortfolioByPublicId(mockPool, uuid), null);
    assert.equal(await getPublicPhotoFilename(mockPool, uuid), null);
    assert.equal(await getPublicPortfolioByPublicId(mockPool, 'not-a-uuid'), null);
  });

  it('builds PDF containing achievements and Student-Submitted labels without NIM/email', () => {
    const samplePortfolio = {
      public_id: '11111111-2222-4333-8444-555555555555',
      full_name: 'Siti Aisyah',
      program_name: 'Teknik Informatika',
      faculty_name_id: 'Fakultas Sains dan Teknologi',
      faculty_name_en: 'Faculty of Science and Technology',
      bio: 'Fokus di bidang keamanan siber dan pengembangan web.',
      achievements: [
        {
          title: 'Juara 1 Capture The Flag Nasional',
          description: 'Tim terbaik kategori keamanan jaringan.',
          organizer: 'Kemdikbud',
          achievement_year: 2025,
          rank_or_award: 'Juara 1',
          category_name_id: 'Kompetisi',
          category_name_en: 'Competition',
          level_name_id: 'Nasional',
          level_name_en: 'National'
        }
      ],
      organizations: [
        {
          organization_name: 'Himpunan Mahasiswa TI',
          position: 'Ketua Divisi Riset',
          start_date: '2024-01-01',
          end_date: null,
          description: 'Mengelola workshop rutin.'
        }
      ],
      trainings: [
        {
          name: 'Workshop Keamanan Aplikasi Web',
          organizer: 'FST UIN',
          start_date: '2024-08-15',
          end_date: '2024-08-16',
          description: 'Pelatihan OWASP Top 10.'
        }
      ]
    };

    const bufId = buildPortfolioPdfBuffer(samplePortfolio, 'id');
    const textId = bufId.toString('latin1');
    assert.ok(textId.startsWith('%PDF-1.4\n'));
    assert.ok(textId.trimEnd().endsWith('%%EOF'));
    assert.match(textId, /Juara 1 Capture The Flag Nasional/);
    assert.match(textId, /Diajukan Mahasiswa/);

    const bufEn = buildPortfolioPdfBuffer(samplePortfolio, 'en');
    const textEn = bufEn.toString('latin1');
    assert.match(textEn, /Student-Submitted/);
  });
});
