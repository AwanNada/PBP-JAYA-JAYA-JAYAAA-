const fs = require('fs');
const path = require('path');
const defaultPool = require('../../config/database');
const { UPLOAD_DIR } = require('../../middleware/upload');
const {
  getPublicDirectory,
  getHomeHeaderStats,
  getPublicPortfolioByPublicId,
  getPublicPhotoFilename
} = require('./portfolios.service');
const { buildPortfolioPdfBuffer } = require('./portfolio-pdf');

function isEnLocale(res) {
  return Boolean(res && res.locals && res.locals.lang === 'en');
}

function msg(res, idText, enText) {
  return isEnLocale(res) ? enText : idText;
}

/**
 * Factory for public portfolio controller handlers with injectable pool and upload directory.
 */
function createPortfoliosController(pool = defaultPool, uploadDir = UPLOAD_DIR) {
  /**
   * Delegated handler for GET / (Option 2 integration preserving home.ejs).
   */
  async function showHome(req, res) {
    try {
      const directory = await getPublicDirectory(pool, {
        q: req.query.q,
        program: req.query.program,
        category: req.query.category,
        year: req.query.year,
        sort: req.query.sort,
        page: req.query.page,
        allowKeywordSearch: true
      });
      const stats = await getHomeHeaderStats(pool, req.session.user);

      return res.render('home', {
        title: msg(res, 'Beranda Publik', 'Public Home'),
        programs: directory.programs,
        categories: directory.categories,
        years: directory.years,
        portfolios: directory.portfolios,
        totalVerifiedSystem: stats.totalVerifiedSystem,
        studentSummary: stats.studentSummary,
        filters: directory.filters,
        pagination: directory.pagination
      });
    } catch (err) {
      console.error('Home page error:', err.message);
      return res.status(500).send(
        msg(
          res,
          'Terjadi kesalahan saat memuat beranda.',
          'An error occurred while loading the home page.'
        )
      );
    }
  }

  /**
   * Public directory route GET /portfolios filtered by program, category, year, and page.
   */
  async function listPortfolios(req, res) {
    try {
      const directory = await getPublicDirectory(pool, {
        program: req.query.program,
        category: req.query.category,
        year: req.query.year,
        sort: req.query.sort,
        page: req.query.page,
        allowKeywordSearch: false
      });

      return res.render('portfolios/index', {
        title: msg(res, 'Direktori Portofolio Publik', 'Public Portfolio Directory'),
        programs: directory.programs,
        categories: directory.categories,
        years: directory.years,
        portfolios: directory.portfolios,
        filters: directory.filters,
        pagination: directory.pagination
      });
    } catch (err) {
      console.error('List public portfolios error:', err.message);
      return res.status(500).send(
        msg(
          res,
          'Gagal memuat direktori portofolio publik.',
          'Failed to load public portfolio directory.'
        )
      );
    }
  }

  /**
   * Public portfolio detail route GET /portfolio/:publicId.
   */
  async function showPortfolioDetail(req, res) {
    try {
      const portfolio = await getPublicPortfolioByPublicId(pool, req.params.publicId);
      if (!portfolio) {
        return res.status(404).send(
          msg(
            res,
            'Portofolio tidak ditemukan atau bersifat privat.',
            'Portfolio not found or is private.'
          )
        );
      }

      return res.render('portfolios/detail', {
        title: `${portfolio.full_name} — ${msg(res, 'Portofolio', 'Portfolio')}`,
        portfolio
      });
    } catch (err) {
      console.error('Show public portfolio detail error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat portofolio.', 'Failed to load portfolio.')
      );
    }
  }

  /**
   * Serve student profile photo ONLY when their portfolio is public.
   */
  async function servePublicPhoto(req, res) {
    try {
      const storedFilename = await getPublicPhotoFilename(pool, req.params.publicId);
      if (!storedFilename) {
        return res.status(404).send(
          msg(res, 'Foto portofolio tidak tersedia.', 'Portfolio photo not available.')
        );
      }

      const resolvedDir = path.resolve(uploadDir);
      const absolutePath = path.resolve(resolvedDir, path.basename(storedFilename));
      if (!absolutePath.startsWith(resolvedDir + path.sep) || !fs.existsSync(absolutePath)) {
        return res.status(404).send(
          msg(res, 'File foto tidak ditemukan.', 'Photo file not found.')
        );
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.sendFile(absolutePath);
    } catch (err) {
      console.error('Serve public portfolio photo error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal memuat foto profil.', 'Failed to load profile photo.')
      );
    }
  }

  /**
   * Export public portfolio as PDF GET /portfolio/:publicId/pdf.
   */
  async function exportPortfolioPdf(req, res) {
    try {
      const portfolio = await getPublicPortfolioByPublicId(pool, req.params.publicId);
      if (!portfolio) {
        return res.status(404).send(
          msg(
            res,
            'Portofolio tidak ditemukan atau bersifat privat.',
            'Portfolio not found or is private.'
          )
        );
      }

      const pdfBuffer = buildPortfolioPdfBuffer(
        portfolio,
        isEnLocale(res) ? 'en' : 'id'
      );
      const shortId = portfolio.public_id.slice(0, 8);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="portfolio-${shortId}.pdf"`
      );
      return res.send(pdfBuffer);
    } catch (err) {
      console.error('Export portfolio PDF error:', err.message);
      return res.status(500).send(
        msg(res, 'Gagal mengekspor portofolio ke PDF.', 'Failed to export portfolio PDF.')
      );
    }
  }

  return {
    showHome,
    listPortfolios,
    showPortfolioDetail,
    servePublicPhoto,
    exportPortfolioPdf
  };
}

const defaultController = createPortfoliosController();

module.exports = {
  ...defaultController,
  createPortfoliosController
};
