const crypto = require('crypto');

function csrfProtection(req, res, next) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }

  res.locals.csrfToken = req.session.csrfToken;

  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  const submittedToken =
    (req.body && req.body._csrf) || req.headers['x-csrf-token'];

  if (
    !submittedToken ||
    typeof submittedToken !== 'string' ||
    submittedToken !== req.session.csrfToken
  ) {
    return res.status(403).send('Invalid or missing CSRF token.');
  }

  return next();
}

module.exports = csrfProtection;
