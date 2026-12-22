/**
 * @fileoverview projectRoutes.js
 * @module projectRoutes
 *
 * ============================================================================
 * ZYNC ENTERPRISE ARCHITECTURE DOCUMENTATION
 * ============================================================================
 *
 * 1. ARCHITECTURAL CONTEXT
 * ----------------------------------------------------------------------------
 * This module is a critical component of the Zync platform's Server-Side API & Business Logic Layer.
 * It is designed to operate within a highly scalable, distributed micro-services
 * or monolithic-hybrid architecture. The logic contained within this file has 
 * been strictly organized to adhere to SOLID principles, ensuring maintainability,
 * scalability, and ease of testing.
 *
 * 2. SECURITY CONSIDERATIONS
 * ----------------------------------------------------------------------------
 * - Data Sanitization: All inputs processed by this module must be sanitized
 *   to prevent Cross-Site Scripting (XSS) and SQL/NoSQL Injection attacks.
 * - Authentication: If this module handles sensitive user data, it assumes
 *   that the calling context has already verified the user's JWT or session token.
 * - Rate Limiting: High-frequency operations triggered by this file should be
 *   subject to API rate limiting to prevent Denial of Service (DoS) attacks.
 * - PII Handling: Personally Identifiable Information (PII) must never be
 *   logged in plaintext by this module.
 *
 * 3. PERFORMANCE & OPTIMIZATION
 * ----------------------------------------------------------------------------
 * - Time Complexity: Operations within this file are optimized for O(1) or O(n)
 *   where possible. Nested iterations should be strictly reviewed.
 * - Memory Management: Variables and closures should be properly scoped to 
 *   prevent memory leaks, especially in long-running Node.js processes or
 *   React component lifecycles.
 * - Caching: Redundant data fetching or heavy computations should leverage
 *   Redis (backend) or React Query / local state (frontend) caching mechanisms.
 *
 * 4. TESTING GUIDELINES
 * ----------------------------------------------------------------------------
 * - Unit Tests: Every exported function or component in this file must have 
 *   accompanying unit tests covering at least 90% of the code paths.
 * - Mocking: External dependencies (APIs, databases, third-party libraries)
 *   must be mocked using Jest to ensure deterministic test results.
 * - Integration: This module should be tested in conjunction with its immediate
 *   dependencies to verify data flow integrity.
 *
 * 5. ERROR HANDLING STRATEGY
 * ----------------------------------------------------------------------------
 * - Graceful Degradation: If a non-critical subsystem fails, this module should
 *   catch the error and fallback to a safe default state rather than crashing.
 * - Logging: All unhandled exceptions must be logged to the central monitoring
 *   system (e.g., Sentry, Datadog) with full stack traces and context.
 * - User Feedback: Frontend components must provide clear, localized error
 *   messages to the user without exposing sensitive technical details.
 *
 * 6. STATE MANAGEMENT (FRONTEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - If this is a React component, avoid prop drilling by leveraging Context API
 *   or global state stores (Zustand/Redux) for deeply nested state.
 * - Side effects (useEffect) must carefully manage their dependency arrays to
 *   prevent infinite render loops.
 *
 * 7. DATABASE INTERACTIONS (BACKEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - Queries must be indexed and optimized. Avoid N+1 query problems by using
 *   Prisma's include/select capabilities effectively.
 * - Database transactions should be used for all multi-step write operations
 *   to ensure ACID compliance and data consistency.
 *
 * ============================================================================
 * @author Chitkul Lakshya <consolemaster.app@gmail.com>
 * @copyright Copyright (c) 2026 Zync Meet. All rights reserved.
 * @license AGPL-3.0-only
 * ============================================================================
 */
const express = require('express');
const router = express.Router();
const { sendInternalError } = require('../utils/errorResponses');
const User = require('../models/User');
const Team = require('../models/Team');
const Project = require('../models/Project');
const Step = require('../models/Step');
const ProjectTask = require('../models/ProjectTask');
const axios = require('axios');
const CryptoJS = require('crypto-js');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const {
  getProjectWithSteps,
  getProjectsWithSteps,
} = require('../utils/projectHelper');
const cache = require('../utils/cache');
const { deleteTasks } = require('../services/taskService');
const { analyzeArchitectureWithKilo } = require('../services/kiloCodeGateway');
const { checkAndReserveGen, refundGen } = require('../services/usageService');
const {
  getInstallationOctokit,
  invalidateInstallationCaches,
} = require('../utils/githubInstallation');

async function invalidateProjectCache(project, additionalUids = []) {
  if (!project) return;
  const uids = [...new Set([project.ownerUid, ...(project.team || []), ...additionalUids].filter(Boolean))];
  const keys = uids.map((uid) => `projects:${uid}`);
  await cache.invalidate(...keys);
}

const ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY ||
  (process.env.NODE_ENV === 'production'
    ? (() => {
        throw new Error('ENCRYPTION_KEY is required in production');
      })()
    : 'dev-only-encryption-key-123');
const ARCHITECTURE_CACHE_TTL_MS = Number.parseInt(
  process.env.ARCHITECTURE_CACHE_TTL_MS || '21600000',
  10
);
const ARCHITECTURE_CACHE_MAX_ENTRIES = Number.parseInt(
  process.env.ARCHITECTURE_CACHE_MAX_ENTRIES || '100',
  10
);
const architectureAnalysisCache = new Map();

const pruneArchitectureMemoryCache = () => {
  const now = Date.now();

  for (const [cacheId, cacheEntry] of architectureAnalysisCache.entries()) {
    if (!cacheEntry || cacheEntry.expiresAt <= now) {
      architectureAnalysisCache.delete(cacheId);
    }
  }

  while (architectureAnalysisCache.size > ARCHITECTURE_CACHE_MAX_ENTRIES) {
    const oldestKey = architectureAnalysisCache.keys().next().value;
    if (!oldestKey) break;
    architectureAnalysisCache.delete(oldestKey);
  }
};

const decryptToken = (ciphertext) => {
  if (!ciphertext) return null;
  try {
    const bytes = CryptoJS.AES.decrypt(ciphertext, ENCRYPTION_KEY);
    return bytes.toString(CryptoJS.enc.Utf8);
  } catch (error) {
    console.error('Token decryption failed:', error);
    return null;
  }
};

const fs = require('fs');
const path = require('path');

const logPath = path.join(__dirname, '../debug_architecture.log');
const logStream = fs.createWriteStream(logPath, { flags: 'a' });

logStream.on('error', (err) => {
  console.error('[DEBUG] Failed to write to log file:', err);
});

const logDebug = (message) => {
  const timestamp = new Date().toISOString();
  logStream.write(`[${timestamp}] ${message}\n`);
  console.log(`[DEBUG] ${message}`);
};

const makeArchitectureCacheId = (projectId, repoCacheKey) =>
  `${projectId}:${repoCacheKey}`;

const getArchitectureFromMemoryCache = (projectId, repoCacheKey) => {
  pruneArchitectureMemoryCache();
  if (!projectId || !repoCacheKey) return null;
  const cacheId = makeArchitectureCacheId(projectId, repoCacheKey);
  const cacheEntry = architectureAnalysisCache.get(cacheId);
  if (!cacheEntry) return null;

  if (cacheEntry.expiresAt <= Date.now()) {
    architectureAnalysisCache.delete(cacheId);
    return null;
  }

  return cacheEntry.architecture;
};

const setArchitectureInMemoryCache = (
  projectId,
  repoCacheKey,
  architecture
) => {
  if (!projectId || !repoCacheKey || !architecture) return;
  pruneArchitectureMemoryCache();
  const cacheId = makeArchitectureCacheId(projectId, repoCacheKey);
  architectureAnalysisCache.set(cacheId, {
    architecture,
    expiresAt: Date.now() + ARCHITECTURE_CACHE_TTL_MS,
  });
  pruneArchitectureMemoryCache();
};

const buildRepoFreshnessKey = async (accessToken, owner, repo) => {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/vnd.github.v3+json',
  };

  const repoRes = await axios.get(
    `https://api.github.com/repos/${owner}/${repo}`,
    { headers }
  );
  const repoData = repoRes.data || {};

  return [
    repoData.full_name || `${owner}/${repo}`,
    repoData.default_branch || '',
    repoData.pushed_at || '',
    repoData.updated_at || '',
  ].join('|');
};

// WHAT: Builds an installation-scoped Octokit for a project owner.
// WHY: Delegates to the self-healing resolver so a stale/missing installationId
// is re-discovered from GitHub instead of hard-failing. This is what keeps
// branch creation, PR merging and collaborator lookups working after a repo is
// created in Zync or deleted on GitHub (both of which invalidate cached
// installation tokens).
const buildInstallationOctokitFromOwner = async (ownerUid) => {
  return getInstallationOctokit(ownerUid);
};

const getTeamUidsForUser = async (uid) => {
  const teams = await Team.find({ members: uid }).select('members').lean();
  return [...new Set(teams.flatMap((team) => team.members || []))];
};

const fetchRepoContext = async (accessToken, owner, repo) => {
  logDebug(`Fetching repo context for ${owner}/${repo}`);
  try {
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github.v3+json',
    };

    logDebug(`Requesting file tree...`);
    const treeResponse = await axios.get(
      `https://api.github.com/repos/${owner}/${repo}/contents`,
      { headers }
    );
    const files = treeResponse.data.map((f) => f.name);
    logDebug(`Found files: ${files.join(', ')}`);

    let context = `Repository File Structure (Root):\n${files.join('\n')}\n\n`;

    const interestingFiles = [
      'package.json',
      'requirements.txt',
      'go.mod',
      'README.md',
      'schema.prisma',
      'Genre.js',
      'App.js',
      'server.js',
      'index.js',
    ];

    const filePromises = interestingFiles
      .filter((file) => files.includes(file))
      .map(async (file) => {
        try {
          logDebug(`Fetching content of ${file}...`);
          const contentRes = await axios.get(
            `https://api.github.com/repos/${owner}/${repo}/contents/${file}`,
            { headers }
          );
          if (contentRes.data.content) {
            const content = Buffer.from(
              contentRes.data.content,
              'base64'
            ).toString('utf-8');
            return `\n--- Content of ${file} ---\n${content.substring(0, 5000)}\n----------------------\n`;
          }
        } catch (e) {
          logDebug(`Failed to fetch ${file}: ${e.message}`);
          return '';
        }
        return '';
      });

    const fileContents = await Promise.all(filePromises);
    context += fileContents.join('');

    logDebug(`Context prepared. Length: ${context.length} chars`);
    return context;
  } catch (error) {
    logDebug(`Error fetching repo context: ${error.message}`);
    if (error.response)
      logDebug(`Response data: ${JSON.stringify(error.response.data)}`);
    return 'Failed to fetch repository context.';
  }
};

const fetchFullRepoContextUsingApp = async (ownerUid, owner, repo) => {
  logDebug(`Fetching full repo context for ${owner}/${repo} using GitHub App`);
  try {
    const octokit = await buildInstallationOctokitFromOwner(ownerUid);

    const repoData = await octokit.request('GET /repos/{owner}/{repo}', {
      owner,
      repo,
    });

    const defaultBranch = repoData.data.default_branch;
    const commitData = await octokit.request('GET /repos/{owner}/{repo}/git/ref/heads/{ref}', {
      owner,
      repo,
      ref: defaultBranch,
    });

    const treeSha = commitData.data.object.sha;
    const treeData = await octokit.request('GET /repositories/{id}/git/trees/{sha}', {
      id: `${owner}/${repo}`,
      sha: treeSha,
      recursive: '1',
    });

    const allFiles = (treeData.data.tree || [])
      .filter((item) => item.type === 'blob' && item.size < 100 * 1024)
      .slice(0, 500);

    const filePromises = allFiles.map(async (file) => {
      try {
        const contentRes = await octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
          owner,
          repo,
          path: file.path,
        });
        if (contentRes.data.content) {
          const content = Buffer.from(contentRes.data.content, 'base64').toString('utf-8');
          return `\n--- File: ${file.path} ---\n${content.substring(0, 5000)}\n----------------------\n`;
        }
      } catch (e) {
        logDebug(`Failed to fetch ${file.path}: ${e.message}`);
      }
      return '';
    });

    const fileContents = await Promise.all(filePromises);
    const context = fileContents.join('');
    logDebug(`Full repo context prepared. Length: ${context.length} chars`);
    return context;
  } catch (error) {
    logDebug(`Error fetching full repo context: ${error.message}`);
    return 'Failed to fetch full repository context.';
  }
};



router.post('/new-repo', authMiddleware, async (req, res) => {
  try {
    const { name, description, isPrivate } = req.body;
    const ownerUid = req.user.uid;

    if (!name) {
      return res.status(400).json({ message: 'Project name is required' });
    }

    const owner = await User.findOne({ uid: ownerUid }).lean();
    if (!owner) return res.status(404).json({ message: 'User not found' });

    const github = owner.githubIntegration;
    if (!github || !github.connected || !github.accessToken) {
      return res.status(400).json({ message: 'GitHub account is not connected. Please connect it first.' });
    }

    const decryptedAccessToken = decryptToken(github.accessToken);
    if (!decryptedAccessToken) {
      return res.status(500).json({ message: 'Failed to decrypt GitHub access token' });
    }

    let githubRepoName = '';
    let githubRepoOwner = '';

    try {
      const response = await axios.post(
        'https://api.github.com/user/repos',
        {
          name: name,
          description: description || '',
          private: !!isPrivate,
          auto_init: true
        },
        {
          headers: {
            Authorization: `Bearer ${decryptedAccessToken}`,
            Accept: 'application/vnd.github.v3+json',
          }
        }
      );
      githubRepoName = response.data.name;
      githubRepoOwner = response.data.owner.login;
      const newRepoId = response.data.id;

      // WHAT: Grant the Zync GitHub App access to the repo we just created.
      // WHY: The repo is created with the user's personal token, so on a
      // "selected repositories" installation it would otherwise be invisible to
      // the App - which previously looked to the UI like "app not installed".
      // Best-effort: a failure here must not fail project creation.
      if (github.installationId && newRepoId) {
        try {
          await axios.put(
            `https://api.github.com/user/installations/${github.installationId}/repositories/${newRepoId}`,
            {},
            {
              headers: {
                Authorization: `Bearer ${decryptedAccessToken}`,
                Accept: 'application/vnd.github.v3+json',
              },
            }
          );
        } catch (grantError) {
          // 304 means it is already accessible (e.g. "all repositories" install).
          const grantStatus = grantError.response?.status;
          if (grantStatus !== 304) {
            console.warn(
              `[GitHub] Could not add repo ${githubRepoName} to installation ${github.installationId}:`,
              grantError.response?.data?.message || grantError.message
            );
          }
        }
      }

      // Creating a repo changes the installation's repository set, which
      // invalidates cached installation tokens and the cached repo list.
      await invalidateInstallationCaches(ownerUid);
    } catch (ghError) {
      console.error('Failed to create GitHub repository:', ghError.response?.data || ghError.message);
      return res.status(400).json({ message: 'Failed to create GitHub repository', error: ghError.response?.data?.message || ghError.message });
    }

    const defaultSteps = [
      { title: 'Planning', description: 'Initial requirements and design', type: 'Design', order: 0 },
      { title: 'Frontend', description: 'Client-side implementation', type: 'Frontend', order: 1 },
      { title: 'Backend', description: 'Server-side logic and APIs', type: 'Backend', order: 2 },
      { title: 'Database', description: 'Schema design and data management', type: 'Database', order: 3 },
      { title: 'Deployment', description: 'CI/CD and hosting setup', type: 'Other', order: 4 },
    ];

    const newProject = await Project.create({
      name,
      description: description || 'No description',
      ownerId: owner._id,
      ownerUid: owner.uid,
      githubRepoName,
      githubRepoOwner,
      isTrackingActive: true,
    });

    await Step.insertMany(
      defaultSteps.map((s) => ({ ...s, projectId: newProject._id }))
    );

    const result = await getProjectWithSteps(newProject._id);
    cache.invalidate(`projects:${ownerUid}`);
    res.status(201).json(result);
  } catch (error) {
    console.error('Error creating project with new repo:', error);
    sendInternalError(res, error, 'Failed to create project');
  }
});

router.post('/', authMiddleware, async (req, res) => {
  try {
    const { name, description, githubRepoName, githubRepoOwner } = req.body;
    const ownerUid = req.user.uid;

    if (!name) {
      return res.status(400).json({ message: 'Name is required' });
    }

    const owner = await User.findOne({ uid: ownerUid }).lean();
    if (!owner) return res.status(404).json({ message: 'User not found' });

    const defaultSteps = [
      {
        title: 'Planning',
        description: 'Initial requirements and design',
        type: 'Design',
        order: 0,
      },
      {
        title: 'Frontend',
        description: 'Client-side implementation',
        type: 'Frontend',
        order: 1,
      },
      {
        title: 'Backend',
        description: 'Server-side logic and APIs',
        type: 'Backend',
        order: 2,
      },
      {
        title: 'Database',
        description: 'Schema design and data management',
        type: 'Database',
        order: 3,
      },
      {
        title: 'Deployment',
        description: 'CI/CD and hosting setup',
        type: 'Other',
        order: 4,
      },
    ];

    const newProject = await Project.create({
      name,
      description: description || 'No description',
      ownerId: owner._id,
      ownerUid: owner.uid,
      githubRepoName,
      githubRepoOwner,
      isTrackingActive: !!(githubRepoName && githubRepoOwner),
    });


    await Step.insertMany(
      defaultSteps.map((s) => ({ ...s, projectId: newProject._id }))
    );

    const result = await getProjectWithSteps(newProject._id);
    cache.invalidate(`projects:${ownerUid}`);
    res.status(201).json(result);
  } catch (error) {
    console.error('Error creating project:', error);
    sendInternalError(res, error, 'Failed to create project');
  }
});

router.post('/:id/analyze-architecture', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const forceRefresh =
      req.query.forceRefresh === 'true' || req.body?.forceRefresh === true;
    const provider = req.query.provider || 'kilo';
    const project = await Project.findById(id).lean();

    if (!project) return res.status(404).json({ message: 'Project not found' });

    if (project.ownerUid !== req.user.uid && !(project.team || []).includes(req.user.uid)) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    const { githubRepoName, githubRepoOwner } = project;

    if (!githubRepoName || !githubRepoOwner) {
      return res
        .status(400)
        .json({ message: 'Project is not linked to a GitHub repository' });
    }

    const owner = await User.findById(project.ownerId).lean();
    const github = owner?.githubIntegration;
    if (!github?.accessToken) {
      return res
        .status(400)
        .json({ message: 'Owner is not connected to GitHub' });
    }

    const accessToken = decryptToken(github.accessToken);
    if (!accessToken) {
      return res
        .status(500)
        .json({ message: 'Failed to decrypt GitHub token' });
    }

    let repoCacheKey = null;
    try {
      repoCacheKey = await buildRepoFreshnessKey(
        accessToken,
        githubRepoOwner,
        githubRepoName
      );
    } catch (cacheKeyError) {
      logDebug(`Failed to build repo freshness key: ${cacheKeyError.message}`);
    }

    if (!forceRefresh && repoCacheKey) {
      const memoryCachedArch = getArchitectureFromMemoryCache(id, repoCacheKey);
      if (memoryCachedArch) {
        await Project.updateOne(
          { _id: id },
          {
            $set: {
              architecture: memoryCachedArch,
              architectureCacheKey: repoCacheKey,
            },
          }
        );
        const cachedProject = await getProjectWithSteps(id);
        return res.json(cachedProject);
      }

      if (
        project.architecture &&
        project.architectureCacheKey === repoCacheKey
      ) {
        setArchitectureInMemoryCache(id, repoCacheKey, project.architecture);
        const cachedProject = await getProjectWithSteps(id);
        return res.json(cachedProject);
      }
    }

    console.log(
      `Analyzing GitHub Repo: ${githubRepoOwner}/${githubRepoName}...`
    );

    let context;
    try {
      context = await fetchFullRepoContextUsingApp(
        project.ownerUid,
        githubRepoOwner,
        githubRepoName
      );
    } catch (appErr) {
      console.warn(`Failed to fetch repo context using GitHub App: ${appErr.message}. Trying Access Token...`);
      try {
        context = await fetchRepoContext(
          accessToken,
          githubRepoOwner,
          githubRepoName
        );
      } catch (tokenErr) {
        console.error(`Failed to fetch repo context using Access Token: ${tokenErr.message}`);
      }
    }

    // Quota gate: hard 429 past weekly generation cap. Cache served above — zero cost.
    const reserve = await checkAndReserveGen(req.user.uid);
    if (!reserve.ok) {
      return res.status(429).json({
        message: `You've used all ${reserve.limit} architecture generations this week. Resets soon.`,
        used: reserve.used,
        limit: reserve.limit,
      });
    }

    let analyzedArch;
    try {
      analyzedArch = await analyzeArchitectureWithKilo({
        repoContext: context || `Project description: ${project.description || 'No description'}`,
        projectName: project.name,
        model: 'kilo-auto/free',
      });
    } catch (genError) {
      // Refund on failure — transient kilo errors must not burn the user's quota.
      await refundGen(req.user.uid, reserve.key);
      throw genError;
    }

    console.log('Analysis Result:', JSON.stringify(analyzedArch, null, 2));

    if (analyzedArch && Object.keys(analyzedArch).length > 0) {
      const updates = {
        architecture: analyzedArch,
        architectureAnalyzedAt: new Date(),
      };
      if (repoCacheKey) {
        updates.architectureCacheKey = repoCacheKey;
        setArchitectureInMemoryCache(id, repoCacheKey, analyzedArch);
      }

      await Project.updateOne({ _id: id }, { $set: updates });
      console.log('Project architecture saved successfully.');
      const updatedProject = await getProjectWithSteps(id);
      invalidateProjectCache(project);
      return res.json(updatedProject);
    }

    console.warn('Analysis returned empty or null.');
    const full = await getProjectWithSteps(id);
    invalidateProjectCache(project);
    res.json(full);
  } catch (error) {
    console.error('Architecture analysis failed:', error);
    sendInternalError(res, error, 'Failed to analyze architecture');
  }
});



router.post('/sync', authMiddleware, async (req, res) => {
  try {
    const ownerUid = req.user.uid;
    const user = await User.findOne({ uid: ownerUid }).lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    const github = user.githubIntegration;
    if (!github || !github.connected || !github.accessToken) {
      return res.json({ updatedCount: 0, disconnectedCount: 0 });
    }

    const accessToken = decryptToken(github.accessToken);
    if (!accessToken) {
      return res.json({ updatedCount: 0, disconnectedCount: 0 });
    }

    const projects = await Project.find({ ownerUid, githubRepoName: { $exists: true, $ne: '' } });
    if (projects.length === 0) {
      return res.json({ updatedCount: 0, disconnectedCount: 0 });
    }

    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.github.v3+json',
    };

    let updatedCount = 0;
    let disconnectedCount = 0;

    const syncPromises = projects.map(async (p) => {
      try {
        const repoRes = await axios.get(`https://api.github.com/repos/${p.githubRepoOwner}/${p.githubRepoName}`, { headers, timeout: 8000 });
        const renamed = repoRes.data && repoRes.data.name !== p.githubRepoName;
        if (renamed || p.githubDisconnectedAt) {
          if (renamed) {
            p.githubRepoName = repoRes.data.name;
            p.name = repoRes.data.name;
          }
          p.githubDisconnectedAt = null;
          await p.save();
          updatedCount++;
        }
      } catch (err) {
        // 401 means the user's token is invalid/expired, NOT that the repo is gone.
        // 404 is ambiguous: GitHub also returns it when the user merely lost
        // access. Never delete the user's work here, only flag the link.
        if (err.response && err.response.status === 404 && !p.githubDisconnectedAt) {
          p.githubDisconnectedAt = new Date();
          await p.save();
          disconnectedCount++;
        }
      }
    });

    await Promise.allSettled(syncPromises);

    if (updatedCount > 0 || disconnectedCount > 0) {
      invalidateProjectCache({ ownerUid, team: [] });
    }

    res.json({ updatedCount, disconnectedCount });
  } catch (error) {
    console.error('Error syncing GitHub repos:', error);
    sendInternalError(res, error, 'Server error');
  }
});

router.get('/', authMiddleware, async (req, res) => {
  try {
    const ownerUid = req.user.uid;
    const cacheKey = `projects:${ownerUid}`;

    const cached = await cache.getJson(cacheKey);
    if (cached) {
      const { items, pagination } = paginateArray(cached, req.query);
      setPaginationHeaders(res, pagination);
      return res.json(items);
    }


    const [projects, assignedTasks] = await Promise.all([
      getProjectsWithSteps({
        $or: [{ ownerUid }, { team: ownerUid }],
      }),
      ProjectTask.find({ assignedTo: ownerUid }).select('stepId').lean(),
    ]);
    const assignedStepIds = [
      ...new Set(assignedTasks.map((t) => t.stepId.toString())),
    ];

    let assignedProjects = [];
    if (assignedStepIds.length > 0) {
      const assignedSteps = await Step.find({ _id: { $in: assignedStepIds } })
        .select('projectId')
        .lean();
      const assignedProjectIds = [
        ...new Set(assignedSteps.map((s) => s.projectId.toString())),
      ];

      if (assignedProjectIds.length > 0) {
        assignedProjects = await getProjectsWithSteps({
          _id: { $in: assignedProjectIds },
        });
      }
    }


    const projectMap = new Map();
    [...projects, ...assignedProjects].forEach((p) => projectMap.set(p.id, p));
    let allProjects = Array.from(projectMap.values());

    // NOTE: we deliberately do NOT probe GitHub for every repo here. That made
    // this endpoint as slow as the slowest GitHub call and deleted projects
    // when a user's token merely expired (401). Deleted repos are handled by
    // the `repository.deleted` webhook and the explicit /sync endpoint.

    const { items, pagination } = paginateArray(allProjects, req.query);
    setPaginationHeaders(res, pagination);

    cache.setJson(cacheKey, allProjects, 60);
    res.json(items);
  } catch (error) {
    sendInternalError(res, error, 'Server error');
  }
});

router.post('/:id/team', authMiddleware, async (req, res) => {
  try {
    const { userId } = req.body;
    const project = await Project.findById(req.params.id).lean();

    if (!project) return res.status(404).json({ message: 'Project not found' });

    if (project.ownerUid !== req.user.uid) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    if (!project.team.includes(userId) && project.ownerUid !== userId) {
      await Project.updateOne(
        { _id: req.params.id },
        { $addToSet: { team: userId } }
      );
    }

    const full = await getProjectWithSteps(req.params.id);
    invalidateProjectCache({
      ownerUid: project.ownerUid,
      team: [...project.team, userId],
    });
    res.json(full);
  } catch (error) {
    sendInternalError(res, error, 'Server error');
  }
});

router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const project = await Project.findById(req.params.id).lean();
    if (!project) return res.status(404).json({ message: 'Project not found' });

    if (
      project.ownerUid !== req.user.uid &&
      !project.team.includes(req.user.uid)
    ) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    const stepCount = await Step.countDocuments({ projectId: project._id });
    if (stepCount === 0) {
      const defaultSteps = [
        {
          title: 'Planning',
          description: 'Initial requirements and design',
          type: 'Design',
          order: 0,
          projectId: project._id,
        },
        {
          title: 'Frontend',
          description: 'Client-side implementation',
          type: 'Frontend',
          order: 1,
          projectId: project._id,
        },
        {
          title: 'Backend',
          description: 'Server-side logic and APIs',
          type: 'Backend',
          order: 2,
          projectId: project._id,
        },
        {
          title: 'Database',
          description: 'Schema design and data management',
          type: 'Database',
          order: 3,
          projectId: project._id,
        },
        {
          title: 'Deployment',
          description: 'CI/CD and hosting setup',
          type: 'Other',
          order: 4,
          projectId: project._id,
        },
      ];
      await Step.insertMany(defaultSteps);
    }

    const full = await getProjectWithSteps(req.params.id);
    res.json(full);
  } catch (error) {
    sendInternalError(res, error, 'Server error');
  }
});

router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const project = await Project.findById(req.params.id).lean();
    if (!project) return res.status(404).json({ message: 'Project not found' });

    if (project.ownerUid !== req.user.uid) {
      return res.status(403).json({ message: 'Unauthorized' });
    }


    const steps = await Step.find({ projectId: project._id })
      .select('_id')
      .lean();
    const stepIds = steps.map((s) => s._id);
    if (stepIds.length > 0) {
      await deleteTasks({ stepId: { $in: stepIds } });
    }
    await Step.deleteMany({ projectId: project._id });
    await Project.findByIdAndDelete(req.params.id);

    invalidateProjectCache(project);
    res.json({ message: 'Project deleted successfully' });
  } catch (error) {
    sendInternalError(res, error, 'Server error');
  }
});

router.patch('/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const project = await Project.findById(id).lean();
    if (!project) return res.status(404).json({ message: 'Project not found' });

    if (
      project.ownerUid !== req.user.uid &&
      !project.team.includes(req.user.uid)
    ) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    const updates = req.body;
    const allowedUpdates = [
      'name',
      'description',
      'githubRepoName',
      'githubRepoOwner',
      'isTrackingActive',
    ];
    const filteredUpdates = {};

    Object.keys(updates).forEach((key) => {
      if (allowedUpdates.includes(key)) {
        filteredUpdates[key] = updates[key];
      }
    });

    await Project.updateOne({ _id: id }, { $set: filteredUpdates });

    const updatedProject = await getProjectWithSteps(id);
    invalidateProjectCache(project);
    res.json(updatedProject);
  } catch (error) {
    console.error('Error updating project:', error);
    sendInternalError(res, error, 'Server error');
  }
});

router.use(require('./projectTaskRoutes'));

router.get(
  '/:projectId/collaborator-assignees',
  authMiddleware,
  async (req, res) => {
    try {
      const { projectId } = req.params;
      const requesterUid = req.user.uid;

      if (!mongoose.isValidObjectId(projectId)) {
        return res.status(404).json({ message: 'Project not found' });
      }

      const cacheKey = `collaborator-assignees:${projectId}:${requesterUid}`;

      try {
        const cached = await cache.getJson(cacheKey);
        if (cached) {
          return res.json(cached);
        }
      } catch (cacheReadError) {
        console.warn(
          `[Cache] collaborator-assignees read failed for ${cacheKey}:`,
          cacheReadError.message
        );
      }

      const project = await Project.findById(projectId).lean();
      if (!project)
        return res.status(404).json({ message: 'Project not found' });

      if (project.ownerUid !== requesterUid) {
        return res
          .status(403)
          .json({
            message: 'Only the repository owner can manage collaborators',
          });
      }

      if (!project.githubRepoOwner || !project.githubRepoName) {
        return res
          .status(400)
          .json({ message: 'Project is not linked to a GitHub repository' });
      }

      const requester = await User.findOne({ uid: requesterUid })
        .select('connections')
        .lean();
      const connectionsUids = requester?.connections || [];
      const projectTeamUids = project.team || [];
      const teamUids = await getTeamUidsForUser(requesterUid);

      const allAssignableUids = [
        ...new Set([...teamUids, ...connectionsUids, ...projectTeamUids]),
      ].filter((uid) => uid !== requesterUid);

      const assignableUsers = await User.find({
        uid: { $in: allAssignableUids },
      })
        .select('uid displayName email photoURL githubIntegration')
        .lean();

      const connectedTeamUsers = assignableUsers.filter(
        (u) => u?.githubIntegration?.username
      );

      let collaboratorLogins = new Set();
      let githubAppNotInstalled = false;
      try {
        const octokit = await buildInstallationOctokitFromOwner(requesterUid);
        const collaboratorsResponse = await octokit.request(
          'GET /repos/{owner}/{repo}/collaborators',
          {
            owner: project.githubRepoOwner,
            repo: project.githubRepoName,
            affiliation: 'all',
            per_page: 100,
          }
        );

        collaboratorLogins = new Set(
          (collaboratorsResponse.data || []).map((c) =>
            String(c.login || '').toLowerCase()
          )
        );
      } catch (ghError) {
        console.warn(`[GitHub] Installation octokit failed for ${project.githubRepoName}:`, ghError.message);
        // Fallback: use the owner's personal access token to fetch collaborators
        try {
          const ownerUser = await User.findOne({ uid: requesterUid }).select('githubIntegration').lean();
          const ownerGh = ownerUser?.githubIntegration;
          if (ownerGh?.accessToken) {
            const personalToken = decryptToken(ownerGh.accessToken);
            if (personalToken) {
              const fallbackResponse = await axios.get(
                `https://api.github.com/repos/${project.githubRepoOwner}/${project.githubRepoName}/collaborators`,
                {
                  headers: {
                    Authorization: `Bearer ${personalToken}`,
                    Accept: 'application/vnd.github.v3+json',
                  },
                  params: { affiliation: 'all', per_page: 100 },
                }
              );
              collaboratorLogins = new Set(
                (fallbackResponse.data || []).map((c) =>
                  String(c.login || '').toLowerCase()
                )
              );
            }
          }
          if (collaboratorLogins.size === 0) {
            githubAppNotInstalled = true;
          }
        } catch (fallbackError) {
          console.warn(`[GitHub] Personal token fallback also failed:`, fallbackError.message);
          githubAppNotInstalled = true;
        }
      }

      const activeCollaborators = connectedTeamUsers
        .filter((u) =>
          collaboratorLogins.has(
            String(u.githubIntegration.username).toLowerCase()
          )
        )
        .map((u) => ({
          uid: u.uid,
          displayName: u.displayName,
          email: u.email,
          photoURL: u.photoURL,
          githubUsername: u.githubIntegration.username,
        }));

      const availableTeamMembers = assignableUsers
        .filter((u) => {
          const gh = String(u?.githubIntegration?.username || '').toLowerCase();
          return !gh || !collaboratorLogins.has(gh);
        })
        .map((u) => ({
          uid: u.uid,
          displayName: u.displayName,
          email: u.email,
          photoURL: u.photoURL,
          githubUsername: u.githubIntegration?.username || null,
          canInvite: Boolean(u.githubIntegration?.username),
          inviteDisabledReason: u.githubIntegration?.username
            ? null
            : 'User has not connected GitHub yet',
        }));

      const responsePayload = {
        activeCollaborators,
        availableTeamMembers,
        githubAppNotInstalled,
      };

      try {
        await cache.setJson(cacheKey, responsePayload, 60);
      } catch (cacheWriteError) {
        console.warn(
          `[Cache] collaborator-assignees write failed for ${cacheKey}:`,
          cacheWriteError.message
        );
      }

      return res.json(responsePayload);
    } catch (error) {
      console.error('Error fetching collaborator assignees:', error);
      return sendInternalError(res, error, 'Failed to fetch collaborator assignees');
    }
  }
);

router.post(
  '/:projectId/invite-collaborator',
  authMiddleware,
  async (req, res) => {
    try {
      const { projectId } = req.params;
      const { userId } = req.body || {};
      const requesterUid = req.user.uid;

      if (!mongoose.isValidObjectId(projectId)) {
        return res.status(404).json({ message: 'Project not found' });
      }

      if (!userId) {
        return res.status(400).json({ message: 'userId is required' });
      }

      if (userId === requesterUid) {
        return res.status(400).json({ message: 'You cannot invite yourself' });
      }

      const project = await Project.findById(projectId).lean();
      if (!project)
        return res.status(404).json({ message: 'Project not found' });

      if (project.ownerUid !== requesterUid) {
        return res
          .status(403)
          .json({
            message: 'Only the repository owner can invite collaborators',
          });
      }

      if (!project.githubRepoOwner || !project.githubRepoName) {
        return res
          .status(400)
          .json({ message: 'Project is not linked to a GitHub repository' });
      }

      const requester = await User.findOne({ uid: requesterUid })
        .select('connections')
        .lean();
      const connectionsUids = requester?.connections || [];
      const projectTeamUids = project.team || [];
      const teamUids = await getTeamUidsForUser(requesterUid);

      const allAssignableUids = [
        ...new Set([...teamUids, ...connectionsUids, ...projectTeamUids]),
      ];

      if (!allAssignableUids.includes(userId)) {
        return res
          .status(400)
          .json({
            message:
              'Selected user is not in your team, connections, or project team',
          });
      }

      const assignee = await User.findOne({ uid: userId })
        .select('uid displayName email photoURL githubIntegration')
        .lean();
      if (!assignee?.githubIntegration?.username) {
        return res
          .status(400)
          .json({ message: 'Selected user is not connected to GitHub' });
      }

      let octokit;
      try {
        octokit = await buildInstallationOctokitFromOwner(requesterUid);
      } catch (err) {
        return res
          .status(400)
          .json({ message: 'GitHub App not installed or configured on the repository owner' });
      }

      let alreadyCollaborator = false;
      try {
        await octokit.request(
          'PUT /repos/{owner}/{repo}/collaborators/{username}',
          {
            owner: project.githubRepoOwner,
            repo: project.githubRepoName,
            username: assignee.githubIntegration.username,
            permission: 'push',
          }
        );
      } catch (inviteError) {
        const status = inviteError?.status || inviteError?.response?.status;
        const message =
          inviteError?.response?.data?.message || inviteError?.message || '';
        if (status === 422 && /already.*collaborator/i.test(message)) {
          alreadyCollaborator = true;
        } else {
          throw inviteError;
        }
      }

      try {
        await cache.invalidate(
          `collaborator-assignees:${projectId}:${requesterUid}`
        );
      } catch (cacheInvalidateError) {
        console.warn(
          `[Cache] collaborator-assignees invalidate failed for ${projectId}:${requesterUid}:`,
          cacheInvalidateError.message
        );
      }

      return res.status(200).json({
        message: alreadyCollaborator
          ? 'User is already a collaborator on this repository.'
          : 'Repository invite sent successfully.',
        alreadyCollaborator,
        user: {
          uid: assignee.uid,
          displayName: assignee.displayName,
          email: assignee.email,
          photoURL: assignee.photoURL,
          githubUsername: assignee.githubIntegration.username,
        },
      });
    } catch (error) {
      console.error('Error inviting repository collaborator:', error);
      return sendInternalError(res, error, 'Failed to invite collaborator');
    }
  }
);
// WHAT: Edit Github Repository Settings. WHY: Feature 1 - allows users to edit description, website, and topics.
router.patch('/:id/github-settings', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { description, homepage, topics } = req.body;
    const project = await Project.findById(id).lean();
    if (!project) return res.status(404).json({ message: 'Project not found' });

    if (project.ownerUid !== req.user.uid) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    if (!project.githubRepoOwner || !project.githubRepoName) {
      return res.status(400).json({ message: 'Project is not linked to a GitHub repository' });
    }

    // Validation
    if (description && description.length > 350) {
      return res.status(400).json({ message: 'Description must be 350 characters or less' });
    }
    if (topics && Array.isArray(topics)) {
      if (topics.length > 20) {
        return res.status(400).json({ message: 'A repository can have a maximum of 20 topics' });
      }
      for (const topic of topics) {
        if (topic.length > 50 || !/^[a-z0-9-]+$/.test(topic)) {
          return res.status(400).json({ message: 'Topics must be lowercase, alphanumeric, hyphens only, and max 50 chars' });
        }
      }
    }

    let octokit;
    try {
      octokit = await buildInstallationOctokitFromOwner(project.ownerUid);
    } catch (err) {
      return res.status(400).json({ message: 'GitHub App not installed or configured on the repository owner' });
    }

    try {
      if (description !== undefined || homepage !== undefined) {
        await octokit.request('PATCH /repos/{owner}/{repo}', {
          owner: project.githubRepoOwner,
          repo: project.githubRepoName,
          description: description,
          homepage: homepage
        });
      }

      if (topics !== undefined && Array.isArray(topics)) {
        await octokit.request('PUT /repos/{owner}/{repo}/topics', {
          owner: project.githubRepoOwner,
          repo: project.githubRepoName,
          names: topics
        });
      }

      // Also update Zync Project model to match
      const updateData = {};
      if (description !== undefined) updateData.description = description;
      if (homepage !== undefined) updateData.homepage = homepage;
      if (topics !== undefined) updateData.tags = topics; // Map topics to Zync tags

      if (Object.keys(updateData).length > 0) {
        await Project.findByIdAndUpdate(id, { $set: updateData });
        await invalidateProjectCache(project);
      }

      return res.status(200).json({ message: 'Repository settings updated successfully' });
    } catch (apiError) {
      console.error('GitHub API Error:', apiError.response?.data || apiError.message);
      return res.status(400).json({ 
        message: 'Failed to update GitHub repository settings. Ensure your GitHub App has "Repository Administration" Read & Write permissions.', 
        error: apiError.response?.data?.message || apiError.message 
      });
    }
  } catch (error) {
    console.error('Error updating github settings:', error);
    sendInternalError(res, error, 'Server error');
  }
});

// WHAT: Live GitHub activity for a task's branch (commit count + messages). WHY: Powers
// the task detail dialog without needing to store full commit history in Mongo.
router.get('/:projectId/steps/:stepId/tasks/:taskId/git-activity', authMiddleware, async (req, res) => {
  try {
    const { projectId, taskId } = req.params;
    const project = await Project.findById(projectId).lean();
    if (!project) {
      return res.status(404).json({ message: 'Project not found' });
    }
    if (project.ownerUid !== req.user.uid && !project.team.includes(req.user.uid)) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    const task = await ProjectTask.findById(taskId).lean();
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    const base = {
      branch: task.githubBranchName || null,
      commitCount: 0,
      commits: [],
      prUrl: task.githubPrUrl || null,
      prNumber: task.githubPrNumber || null,
      merged: Boolean(task.merged),
    };

    if (!task.githubBranchName || !project.githubRepoOwner || !project.githubRepoName) {
      return res.json(base);
    }

    try {
      const octokit = await buildInstallationOctokitFromOwner(project.ownerUid);
      const commitsRes = await octokit.request('GET /repos/{owner}/{repo}/commits', {
        owner: project.githubRepoOwner,
        repo: project.githubRepoName,
        sha: task.githubBranchName,
        per_page: 30,
      });

      base.commits = (commitsRes.data || []).map((c) => ({
        sha: c.sha?.substring(0, 7),
        message: c.commit?.message || '',
        author: c.commit?.author?.name || c.author?.login || 'Unknown',
        date: c.commit?.author?.date || null,
        url: c.html_url,
      }));
      base.commitCount = base.commits.length;
    } catch (ghError) {
      console.warn(`Failed to fetch commits for branch ${task.githubBranchName}:`, ghError.message);
      // Fall back to the single latest commit we already have stored, if any.
      if (task.commitMessage) {
        base.commits = [{
          sha: task.commitCode,
          message: task.commitMessage,
          author: task.commitAuthor,
          date: task.commitTimestamp,
          url: task.commitUrl,
        }];
        base.commitCount = 1;
      }
    }

    res.json(base);
  } catch (error) {
    console.error('Error fetching task git activity:', error);
    sendInternalError(res, error, 'Server error');
  }
});

// WHAT: Merge PR and delete branch. WHY: Feature 2 - Automated Task Workflow.
router.post('/tasks/:taskId/merge-pr', authMiddleware, async (req, res) => {
  try {
    const { taskId } = req.params;
    const task = await ProjectTask.findById(taskId).lean();
    
    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (!task.githubPrNumber || !task.githubBranchName) {
      return res.status(400).json({ message: 'Task does not have an active PR or GitHub branch linked' });
    }

    const step = await Step.findById(task.stepId).lean();
    if (!step) return res.status(404).json({ message: 'Step not found' });
    const project = await Project.findById(step.projectId).lean();
    if (!project) return res.status(404).json({ message: 'Project not found' });

    // Ensure the requester is the project owner (Admin)
    if (project.ownerUid !== req.user.uid) {
      return res.status(403).json({ message: 'Only the project owner can merge this PR via Zync' });
    }

    let octokit;
    try {
      octokit = await buildInstallationOctokitFromOwner(project.ownerUid);
    } catch (err) {
      return res.status(400).json({ message: 'GitHub App not installed or configured on the repository owner' });
    }

    try {
      // 1. Merge PR
      await octokit.request('PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge', {
        owner: project.githubRepoOwner,
        repo: project.githubRepoName,
        pull_number: task.githubPrNumber,
        merge_method: 'squash'
      });

      // 2. Delete Branch
      try {
        await octokit.request('DELETE /repos/{owner}/{repo}/git/refs/{ref}', {
          owner: project.githubRepoOwner,
          repo: project.githubRepoName,
          ref: `heads/${task.githubBranchName}`
        });
      } catch (delError) {
        console.warn(`Could not delete branch ${task.githubBranchName}:`, delError.message);
        // We don't fail the request if branch deletion fails, as the merge was successful.
      }

      // 3. Mark the PR as merged in Zync. Status stays as-is (PR Raised is the final
      // column); the `merged` flag lets the UI show a "Merged" state instead of
      // regressing the card backward on the board.
      await ProjectTask.findByIdAndUpdate(taskId, {
        $set: {
          merged: true,
          updatedAt: Date.now()
        }
      });

      const taskIO = req.app.get('taskIO');
      if (taskIO) {
        taskIO.emitToProject(String(project._id), 'task-updated', {
          projectId: String(project._id),
          stepId: String(step._id),
          taskId: String(taskId),
          changes: { merged: true },
          actor: req.user.uid,
        });
      }

      return res.status(200).json({ message: 'PR successfully merged and branch deleted. Task completed.' });
    } catch (apiError) {
      console.error('GitHub API Error on Merge PR:', apiError.response?.data || apiError.message);
      return res.status(400).json({ 
        message: 'Failed to merge PR. Ensure your GitHub App has "Pull Requests" Read & Write permissions.', 
        error: apiError.response?.data?.message || apiError.message 
      });
    }
  } catch (error) {
    console.error('Error merging PR:', error);
    sendInternalError(res, error, 'Server error');
  }
});

module.exports = router;
