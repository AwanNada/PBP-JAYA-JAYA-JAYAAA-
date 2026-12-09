function setLanguage(req, res) {
  const { lang } = req.body;
  if (lang === 'id' || lang === 'en') {
    req.session.lang = lang;
  }

  const referer = req.get('Referer');
  if (referer && referer.startsWith(`${req.protocol}://${req.get('host')}`)) {
    return res.redirect(referer);
  }
  return res.redirect('/');
}

module.exports = { setLanguage };