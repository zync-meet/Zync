const axios = require('axios');
const Project = require('../models/Project');
const User = require('../models/User');
const cache = require('../utils/cache');
const { getInstallationOctokit, invalidateInstallationCaches } = require('../utils/githubInstallation');
const { decryptToken } = require('../utils/githubToken');
const { invalidateProjectCache } = require('../utils/projectCache');
const { RequestError } = require('../utils/requestError');

const API = 'https://api.github.com';
const MAX_ABOUT = 350;

/** Requests to GitHub in the name of a person. */
const asPerson = (user) => {
  const github = user?.githubIntegration;
  const token = github?.connected && github.accessToken ? decryptToken(github.accessToken) : null;
  if (!token) throw new RequestError(400, 'Connect your GitHub account first');
  return (method, path, data) =>
    axios({
      method,
      url: `${API}${path}`,
      data,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      timeout: 15000,
    });
};

const reasonOf = (error) => {
  if (error instanceof RequestError) return error.message;
  const { data, status = error.status } = error.response || {};
  if (!status) return 'GitHub did not answer. Please try again.';
  if (/not accessible/i.test(data?.message)) return 'The Zync app is not allowed to make repositories. Allow it on GitHub, or make the repository there and add it.';
  return (data?.errors || []).map((item) => item.message).filter(Boolean).join('. ') || data?.message || 'GitHub refused.';
};

/** GitHub allows no line breaks in the short text about a repository. */
const oneLine = (text) => String(text || '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, MAX_ABOUT);

const createRepo = async (user, { name, description, isPrivate }) => {
  const github = asPerson(user);
  const { installationId } = user.githubIntegration;
  let repo;
  try {
    ({ data: repo } = await github('post', '/user/repos', { name, description: oneLine(description), private: isPrivate, auto_init: true }));
  } catch (error) {
    throw new RequestError(400, `The GitHub repository was not made. ${reasonOf(error)}`);
  }
  if (installationId) {
    // Not needed when the Zync app may see every repository; GitHub then refuses.
    await github('put', `/user/installations/${Number(installationId)}/repositories/${Number(repo.id)}`).catch((error) =>
      console.warn('[GitHub] The new repository was not added to the Zync app:', reasonOf(error))
    );
  }
  await invalidateInstallationCaches(user.uid);
  return { githubRepoName: repo.name, githubRepoOwner: repo.owner.login };
};

const list = (items, format = (item) => `- ${item}`) => (items || []).map(format).join('\n');
const section = (title, ...parts) => {
  const body = parts.filter(Boolean).join('\n\n');
  return body ? `## ${title}\n\n${body}` : '';
};
const page = (...parts) => `${parts.filter(Boolean).join('\n\n')}\n`;
const named = (title, items) => (items?.length ? `### ${title}\n\n${list(items)}` : '');

const planFiles = ({ name, description, architecture: plan }) => {
  const { frontend = {}, backend = {}, database = {}, integrations } = plan;
  const todo = (text) => `- [ ] ${text}`;
  return {
    'README.md': page(
      `# ${name}`,
      description,
      section('How it is planned', plan.highLevel, 'See [the plan](docs/ARCHITECTURE.md) and [the list of tasks](docs/TODO.md).')
    ),
    'docs/ARCHITECTURE.md': page(
      `# Plan of ${name}`,
      plan.highLevel,
      section('Frontend', frontend.structure, frontend.routing, named('Pages', frontend.pages), named('Components', frontend.components)),
      section('Backend', backend.structure, backend.authFlow, named('APIs', backend.apis), named('Controllers', backend.controllers), named('Services', backend.services)),
      section('Database', database.design, named('Collections', database.collections), named('Relationships', [database.relationships].flat().filter(Boolean))),
      section('How the parts talk to each other', plan.apiFlow),
      section('Technologies', list(integrations))
    ),
    'docs/TODO.md': page(
      `# To do for ${name}`,
      section('Frontend', list(frontend.pages, (item) => todo(`Page: ${item}`)), list(frontend.components, (item) => todo(`Component: ${item}`))),
      section('Backend', list(backend.apis, (item) => todo(`API: ${item}`)), list(backend.services, (item) => todo(`Service: ${item}`))),
      section('Database', list(database.collections, (item) => todo(`Collection: ${item}`))),
      section('Technologies', list(integrations, (item) => todo(`Set up ${item}`)))
    ),
  };
};

/** A repository that GitHub just made has only a README with the name and the short text. */
const isStillNew = async (github, repo, name) => {
  const { data: files } = await github('get', `${repo}/contents/`);
  if (files.length !== 1 || files[0].name !== 'README.md') return null;
  const { data: readme } = await github('get', `${repo}/contents/README.md`);
  const lines = Buffer.from(readme.content, 'base64').toString().split('\n').filter((line) => line.trim());
  return lines.length <= 2 && lines[0] === `# ${name}` ? readme.sha : null;
};

/** Puts the plan in the repository of the project, but only when nothing else is there yet. */
const addPlanFiles = async (user, project) => {
  if (!project.githubRepoName) return false;
  try {
    const github = asPerson(user);
    const repo = `/repos/${project.githubRepoOwner}/${project.githubRepoName}`;
    const sha = await isStillNew(github, repo, project.githubRepoName);
    if (!sha) return false;
    for (const [path, content] of Object.entries(planFiles(project))) {
      await github('put', `${repo}/contents/${path}`, {
        message: `docs: add ${path}`,
        content: Buffer.from(content).toString('base64'),
        ...(path === 'README.md' ? { sha } : {}),
      });
    }
    return true;
  } catch (error) {
    console.warn('[GitHub] The plan was not added to the repository:', reasonOf(error));
    throw new RequestError(502, `The plan is saved, but it was not added to GitHub. ${reasonOf(error)}`);
  }
};

/** Requests to GitHub as the Zync app, which the owner of the project installed. */
const asApp = async (project) => {
  if (!project.githubRepoName || !project.githubRepoOwner) throw new RequestError(400, 'This project has no GitHub repository');
  const octokit = await getInstallationOctokit(project.ownerUid).catch((error) => {
    console.warn('[GitHub] No access for the Zync app:', error.message);
    throw new RequestError(400, 'The Zync app has no access to this repository. Install it on GitHub first.');
  });
  const repo = { owner: project.githubRepoOwner, repo: project.githubRepoName };
  return (route, options) => octokit.request(route, { ...repo, ...options });
};

/** For each person in the project: "yes", "invited", "no" or "no-github". */
const listAccess = async (project) => {
  const github = await asApp(project);
  try {
    const [people, waiting] = await Promise.all([
      github('GET /repos/{owner}/{repo}/collaborators', { per_page: 100 }),
      github('GET /repos/{owner}/{repo}/invitations', { per_page: 100 }),
    ]);
    const has = new Set(people.data.map(({ login }) => login.toLowerCase()));
    const invited = new Set(waiting.data.map(({ invitee }) => invitee?.login.toLowerCase()));
    const members = await User.find({ uid: { $in: project.team } }).select('uid githubIntegration').lean();
    return Object.fromEntries(
      members.map(({ uid, githubIntegration }) => {
        const login = githubIntegration?.username?.toLowerCase();
        if (!login) return [uid, 'no-github'];
        return [uid, has.has(login) ? 'yes' : invited.has(login) ? 'invited' : 'no'];
      })
    );
  } catch (error) {
    throw new RequestError(502, `GitHub did not say who has access. ${reasonOf(error)}`);
  }
};

const giveAccess = async (project, uid) => {
  const member = project.team.includes(uid) && (await User.findOne({ uid }).select('githubIntegration').lean());
  if (!member) throw new RequestError(400, 'This person is not in the project');
  const username = member.githubIntegration?.username;
  if (!username) throw new RequestError(400, 'This person has not connected GitHub yet');
  const github = await asApp(project);
  try {
    await github('PUT /repos/{owner}/{repo}/collaborators/{username}', { username, permission: 'push' });
  } catch (error) {
    throw new RequestError(502, `GitHub did not send the invitation. ${reasonOf(error)}`);
  }
};

const cleanWebsite = (value) => {
  const website = typeof value === 'string' ? value.trim() : '';
  if (website && !/^https?:\/\/\S+$/i.test(website)) throw new RequestError(400, 'The website must start with https://');
  return website;
};

const cleanTopics = (value) => {
  if (!Array.isArray(value) || value.length > 20 || value.some((topic) => !/^[a-z0-9][a-z0-9-]{0,49}$/.test(topic))) {
    throw new RequestError(400, 'Up to 20 topics, each with small letters, numbers and hyphens only');
  }
  return value;
};

const cleanDetails = (input = {}) => ({
  about: { description: oneLine(input.description), homepage: cleanWebsite(input.homepage) },
  topics: cleanTopics(input.topics || []),
});

/** Changes what GitHub shows about the repository. */
const updateRepo = async (project, input) => {
  const { about, topics } = cleanDetails(input);
  const github = await asApp(project);
  try {
    await github('PATCH /repos/{owner}/{repo}', about);
    await github('PUT /repos/{owner}/{repo}/topics', { names: topics });
  } catch (error) {
    throw new RequestError(502, `GitHub did not save this. ${reasonOf(error)}`);
  }
};

const LIST_SECONDS = 300;
const REPOS_PER_PAGE = 100;
/** Enough for nearly everyone; the answer says when there are more. */
const MAX_PAGES = 5;
const listKey = (uid) => `gh:repos:${uid}`;

/** What every request with a person's own token has to do when GitHub no longer accepts it. */
const connectAgain = async (uid) => {
  await User.updateOne({ uid }, { $set: { 'githubIntegration.connected': false } });
  await cache.invalidate(`user:me:${uid}`);
  return new RequestError(409, 'GitHub no longer lets Zync in. Please connect GitHub again.');
};

const loadPerson = (uid) => User.findOne({ uid }).select('uid githubIntegration').lean();

/** All repositories a person can see on GitHub, those with the newest changes first. */
const listRepos = async (uid) => {
  const kept = await cache.getJson(listKey(uid));
  if (kept) return kept;
  const github = asPerson(await loadPerson(uid));
  const repos = [];
  let more = true;
  try {
    for (let number = 1; more && number <= MAX_PAGES; number += 1) {
      const { data } = await github('get', `/user/repos?sort=updated&per_page=${REPOS_PER_PAGE}&page=${number}`);
      repos.push(...data);
      more = data.length === REPOS_PER_PAGE;
    }
  } catch (error) {
    if (error.response?.status === 401) throw await connectAgain(uid);
    throw new RequestError(502, `Your repositories could not be loaded. ${reasonOf(error)}`);
  }
  const result = {
    more,
    repos: repos.map((repo) => ({
      id: repo.id,
      name: repo.name,
      owner: repo.owner.login,
      ownerPicture: repo.owner.avatar_url,
      url: repo.html_url,
      description: repo.description || '',
      homepage: repo.homepage || '',
      topics: repo.topics || [],
      language: repo.language,
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      visibility: repo.visibility,
      updatedAt: repo.updated_at,
      canEdit: Boolean(repo.permissions?.admin),
    })),
  };
  cache.setJson(listKey(uid), result, LIST_SECONDS);
  return result;
};

/** Changes what GitHub shows about a repository, with the person's own rights there. */
const updateOwnRepo = async (uid, owner, name, input) => {
  const { about, topics } = cleanDetails(input);
  const github = asPerson(await loadPerson(uid));
  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  try {
    await github('patch', path, about);
    await github('put', `${path}/topics`, { names: topics });
  } catch (error) {
    if (error.response?.status === 401) throw await connectAgain(uid);
    throw new RequestError(502, `GitHub did not save this. ${reasonOf(error)}`);
  } finally {
    await cache.invalidate(listKey(uid));
  }
};

const readRepoDetails = async (project) => {
  const github = await asApp(project);
  try {
    const { data } = await github('GET /repos/{owner}/{repo}');
    return { description: data.description || '', homepage: data.homepage || '', topics: data.topics || [] };
  } catch (error) {
    throw new RequestError(502, `Could not read the repository. ${reasonOf(error)}`);
  }
};

/** Follows renamed repositories and marks those that are gone. Returns true when something changed. */
const checkRepos = async (uid) => {
  const user = await User.findOne({ uid }).select('githubIntegration').lean();
  if (!user?.githubIntegration?.connected || !user.githubIntegration.accessToken) return false;
  const github = asPerson(user);
  const projects = await Project.find({ ownerUid: uid, githubRepoName: { $nin: [null, ''] } }).lean();
  const changed = await Promise.all(
    projects.map(async (project) => {
      const update = await github('get', `/repos/${project.githubRepoOwner}/${project.githubRepoName}`).then(
        ({ data }) => {
          if (data.name === project.githubRepoName) return project.githubDisconnectedAt ? { githubDisconnectedAt: null } : null;
          // A project that has the name of its repository keeps it.
          const name = project.name === project.githubRepoName ? { name: data.name } : {};
          return { ...name, githubRepoName: data.name, githubDisconnectedAt: null };
        },
        (error) => (error.response?.status === 404 && !project.githubDisconnectedAt ? { githubDisconnectedAt: new Date() } : null)
      );
      if (!update) return false;
      await Project.updateOne({ _id: project._id }, { $set: update });
      await invalidateProjectCache(project);
      return true;
    })
  );
  return changed.includes(true);
};

module.exports = {
  addPlanFiles, checkRepos, createRepo, giveAccess, listAccess, listRepos, planFiles, readRepoDetails, updateOwnRepo, updateRepo,
};
