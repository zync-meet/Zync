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
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const {
  getProjectWithSteps,
  getProjectsWithSteps,
} = require('../utils/projectHelper');
const cache = require('../utils/cache');
const { forgetIssues } = require('../services/issueSyncService');
const { deleteTasks } = require('../services/taskService');
const { decryptToken } = require('../utils/githubToken');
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

    const changesRepo = ['githubRepoName', 'githubRepoOwner'].some(
      (key) => key in filteredUpdates && filteredUpdates[key] !== project[key]
    );
    if (changesRepo) {
      if (project.ownerUid !== req.user.uid) {
        return res.status(403).json({ message: 'Only the project owner can change the GitHub repository' });
      }
      await forgetIssues(project);
      filteredUpdates.githubRepoIds = [];
    }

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
router.use(require('./projectGithubRoutes'));
router.use(require('./projectAiRoutes'));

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



module.exports = router;
