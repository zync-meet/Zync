const axios = require('axios');
const Project = require('../models/Project');
const User = require('../models/User');
const { decryptToken } = require('./githubToken');

const HOUR = 60 * 60 * 1000;
const MAX_CACHED = 1000;
const tokenChecks = new Map();
const lower = (value) => String(value || '').toLowerCase();

const tokenCanRead = async (uid, github, fullName) => {
  const cacheKey = `${uid}:${lower(fullName)}`;
  const cached = tokenChecks.get(cacheKey);
  if (cached && cached.until > Date.now()) return cached.allowed;
  const token = decryptToken(github.accessToken);
  if (!token) return false;
  const allowed = await axios
    .get(`https://api.github.com/repos/${fullName.split('/').map(encodeURIComponent).join('/')}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.v3+json' },
      timeout: 8000,
    })
    .then(() => true, () => false);
  if (tokenChecks.size >= MAX_CACHED) tokenChecks.clear();
  tokenChecks.set(cacheKey, { allowed, until: Date.now() + HOUR });
  return allowed;
};

/**
 * Anyone can type any repository name into a project. News about a private
 * repository may only reach a project whose owner can open that repository.
 */
const ownerCanUseRepo = async (project, repository, installationId) => {
  if (repository.private === false) return true;
  const owner = await User.findOne({ uid: project.ownerUid }).select('githubIntegration').lean();
  const github = owner?.githubIntegration || {};
  if (github.username && lower(github.username) === lower(repository.full_name).split('/')[0]) return true;
  if (installationId && String(github.installationId || '') === String(installationId)) return true;
  return tokenCanRead(project.ownerUid, github, repository.full_name);
};

const findLinkedProjects = async (repository, installationId) => {
  if (!repository?.full_name) return [];
  const [githubRepoOwner, githubRepoName] = repository.full_name.split('/');
  const projects = await Project.find({
    $or: [{ githubRepoOwner, githubRepoName }, ...(repository.id ? [{ githubRepoIds: String(repository.id) }] : [])],
  }).lean();
  const allowed = await Promise.all(projects.map((project) => ownerCanUseRepo(project, repository, installationId)));
  return projects.filter((_project, index) => allowed[index]);
};

/** A project can follow more repositories, but its Issues are those of its own one. */
const isMainRepo = (project, repository) =>
  lower(repository?.full_name) === lower(`${project.githubRepoOwner}/${project.githubRepoName}`);

module.exports = { findLinkedProjects, isMainRepo };
