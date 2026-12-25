const express = require('express');
const verifyToken = require('../middleware/authMiddleware');
const { searchDesigns, SITES } = require('../services/designCollection');
const { handleErrors } = require('../utils/requestError');

const router = express.Router();

/** Designs for the Design page: `q` is the search, `site` one of the sites, `page` starts at 1. */
router.get('/', verifyToken, handleErrors(async (req, res) => {
  const { q, site, page } = req.query;
  res.json({ ...searchDesigns({ text: q, site, page }), sites: SITES });
}));

module.exports = router;
