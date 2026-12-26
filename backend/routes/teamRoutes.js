const express = require('express');
const verifyToken = require('../middleware/authMiddleware');
const teams = require('../services/teamService');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const { handleErrors } = require('../utils/requestError');

const router = express.Router();
router.use(verifyToken);

const listOf = (load) =>
  handleErrors(async (req, res) => {
    const { items, pagination } = paginateArray(await load(req.user.uid), req.query);
    setPaginationHeaders(res, pagination);
    res.json(items);
  });

router.get('/owned', listOf(teams.listOwned));
router.get('/mine', listOf(teams.listMine));

router.post('/create', handleErrors(async (req, res) => {
  res.status(201).json(await teams.create(req.user.uid, req.body || {}));
}));
router.post('/join', handleErrors(async (req, res) => {
  res.json(await teams.requestToJoin(req.user.uid, req.body?.inviteCode));
}));
router.post('/invite', handleErrors(async (req, res) => {
  await teams.invite(req.user.uid, req.body || {});
  res.json({ message: 'Invitation sent successfully' });
}));

router.get('/:teamId/details', handleErrors(async (req, res) => {
  res.json(await teams.details(req.params.teamId, req.user.uid));
}));
router.get('/:teamId/activity', handleErrors(async (req, res) => {
  res.json(await teams.activity(req.params.teamId, req.user.uid, req.query));
}));
router.patch('/:teamId/name', handleErrors(async (req, res) => {
  res.json(await teams.rename(req.params.teamId, req.user.uid, req.body?.name));
}));
router.delete('/:teamId', handleErrors(async (req, res) => {
  await teams.remove(req.params.teamId, req.user.uid, req.body?.pin);
  res.json({ message: 'Team deleted successfully' });
}));

router.post('/:teamId/accept-member', handleErrors(async (req, res) => {
  res.json(await teams.acceptMember(req.params.teamId, req.user.uid, req.body?.userId));
}));
router.post('/:teamId/reject-member', handleErrors(async (req, res) => {
  res.json(await teams.declineMember(req.params.teamId, req.user.uid, req.body?.userId));
}));
router.delete('/:teamId/members/:memberUid', handleErrors(async (req, res) => {
  await teams.removeMember(req.params.teamId, req.user.uid, req.params.memberUid);
  res.json({ message: 'Member removed successfully' });
}));
router.post('/:teamId/leave', handleErrors(async (req, res) => {
  await teams.leave(req.params.teamId, req.user.uid);
  res.json({ message: 'Left team successfully' });
}));

router.post('/:teamId/promote-admin', handleErrors(async (req, res) => {
  res.json(await teams.setAdmin(req.params.teamId, req.user.uid, req.body?.userId, true));
}));
router.post('/:teamId/demote-admin', handleErrors(async (req, res) => {
  res.json(await teams.setAdmin(req.params.teamId, req.user.uid, req.body?.userId, false));
}));
router.post('/:teamId/transfer-ownership', handleErrors(async (req, res) => {
  await teams.transfer(req.params.teamId, req.user.uid, req.body || {});
  res.json({ message: 'Ownership transferred successfully' });
}));

module.exports = router;
