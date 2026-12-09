function requireRole(role) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      return res.redirect('/auth/login');
    }
    if (req.session.user.role !== role) {
      return res.status(403).send('Akses ditolak.');
    }
    return next();
  };
}

module.exports = requireRole;