const service = require('./portfolios.service');
const { createPortfolioPdf, portfolioLines } = require('./portfolio-pdf');

function handleError(error, req, res, next) {
  if (error.status) return res.status(error.status).render('portfolios/not-found', { message: error.message });
  return next(error);
}

async function directory(req, res, next) {
  try {
    const result = await service.getDirectory(req.query);
    return res.render('portfolios/index', result);
  } catch (error) {
    return handleError(error, req, res, next);
  }
}

async function detail(req, res, next) {
  try {
    const data = await service.getPublicPortfolio(req.params.publicId);
    return res.render('portfolios/show', data);
  } catch (error) {
    return handleError(error, req, res, next);
  }
}

async function photo(req, res, next) {
  try {
    const data = await service.getPublicPhoto(req.params.publicId);
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type(data.mimeType);
    return res.sendFile(data.filePath);
  } catch (error) {
    if (error.status === 404) return res.sendStatus(404);
    return next(error);
  }
}

async function pdf(req, res, next) {
  try {
    const data = await service.getPublicPortfolio(req.params.publicId);
    const output = createPortfolioPdf(portfolioLines(data));
    res.set('Cache-Control', 'no-store');
    res.type('application/pdf');
    res.set('Content-Disposition', `attachment; filename="portfolio-${data.profile.public_id}.pdf"`);
    return res.send(output);
  } catch (error) {
    return handleError(error, req, res, next);
  }
}

module.exports = { directory, detail, photo, pdf };
