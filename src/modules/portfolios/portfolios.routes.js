const express = require('express');
const controller = require('./portfolios.controller');

const router = express.Router();

router.get('/portfolios', controller.listPortfolios);
router.get('/portfolio/:publicId', controller.showPortfolioDetail);
router.get('/portfolio/:publicId/photo', controller.servePublicPhoto);
router.get('/portfolio/:publicId/pdf', controller.exportPortfolioPdf);

module.exports = router;
