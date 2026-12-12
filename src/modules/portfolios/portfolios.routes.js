const express = require('express');
const controller = require('./portfolios.controller');

const router = express.Router();
router.get('/portfolios', controller.directory);
router.get('/portfolio/:publicId/photo', controller.photo);
router.get('/portfolio/:publicId/pdf', controller.pdf);
router.get('/portfolio/:publicId', controller.detail);

module.exports = router;
