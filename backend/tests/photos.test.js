/** Only a person's or team's own old photo is deleted. People can write any address into their profile. */
process.env.CLOUDINARY_CLOUD_NAME = 'zync';
jest.mock('cloudinary', () => ({ v2: { config: jest.fn(), uploader: { destroy: jest.fn(async () => ({})) } } }));
const { cloudinary, deletePhoto } = require('../services/cloudinaryService');

const at = (path) => `https://res.cloudinary.com/zync/image/upload/v17/${path}`;
const { destroy } = cloudinary.uploader;
beforeEach(() => destroy.mockClear());

test('the own photo is deleted', async () => {
  await deletePhoto(at('zync-profiles/profile_ana_123.webp'), 'user', 'ana');
  expect(destroy).toHaveBeenLastCalledWith('zync-profiles/profile_ana_123');
  await deletePhoto(at('zync-profiles/profile_linkedin:7_5.webp'), 'user', 'linkedin:7');
  expect(destroy).toHaveBeenLastCalledWith('zync-profiles/profile_linkedin:7_5');
  await deletePhoto(at('zync-teams/team_t1_9.jpg'), 'team', 't1');
  expect(destroy).toHaveBeenLastCalledWith('zync-teams/team_t1_9');
});

test.each([
  ["somebody else's", at('zync-profiles/profile_bob_123.webp')],
  ['a similar name', at('zync-profiles/profile_ana_x_123.webp')],
  ["a team's", at('zync-teams/team_ana_123.webp')],
  ['another website', 'https://evil.com/res.cloudinary.com/zync-profiles/profile_ana_123.webp'],
  ['not an address', 'cloudinary.com'],
  ['broken signs', at('zync-profiles/%E0%A4%A')],
  ['nothing', null],
])('left alone: %s', async (_, url) => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await deletePhoto(url, 'user', 'ana');
  expect(destroy).not.toHaveBeenCalled();
});
