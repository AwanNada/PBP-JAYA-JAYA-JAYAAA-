const express = require('express');
const controller = require('./language.controller');

const router = express.Router();

router.post('/language', controller.setLanguage);

module.exports = router;