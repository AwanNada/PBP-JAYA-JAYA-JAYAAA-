const express = require('express');
const controller = require('./auth.controller');
const { requireAuth, redirectIfAuthenticated } = require('../../middleware/require-auth');

const router = express.Router();

router.get('/auth/register', redirectIfAuthenticated, controller.showRegister);
router.post('/auth/register', redirectIfAuthenticated, controller.handleRegister);

router.get('/auth/login', redirectIfAuthenticated, controller.showLogin);
router.post('/auth/login', redirectIfAuthenticated, controller.handleLogin);

router.post('/auth/logout', requireAuth, controller.handleLogout);

module.exports = router;