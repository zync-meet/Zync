const { getInstallationOctokit } = require('../utils/githubInstallation');
const { RequestError } = require('../utils/requestError');

const MAX_FILES = 40;
const MAX_PER_FOLDER = 6;
const MAX_FILE_BYTES = 100 * 1024;
const MAX_FILE_CHARS = 5000;
const PARALLEL = 8;

const SKIP_FOLDER = /(^|\/)(node_modules|dist|build|out|vendor|coverage|\.git|\.next|\.venv|venv|__pycache__|__snapshots__|fixtures|public|assets)\//i;
const SKIP_FILE = /(^|\/)(\.env[^/]*|package-lock\.json|[^/]*(secret|credential)[^/]*|[^/]*\.(min\.js|lock|pem|key|p12|keystore|map|snap)|[^/]*[._-](test|spec)\.[^/]*)$|(^|\/)(__tests__|tests?|e2e)\//i;
const CODE = /\.(jsx?|tsx?|mjs|cjs|py|go|rb|java|kt|cs|php|rs|swift|dart|vue|svelte|sql|prisma|graphql|proto)$/i;
const MANIFEST = /(^|\/)(package\.json|requirements\.txt|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|Gemfile|composer\.json|pubspec\.yaml)$/i;
const INFRA = /(^|\/)(Dockerfile|docker-compose[^/]*\.ya?ml|render\.yaml|vercel\.json|serverless\.ya?ml|firebase\.json)$/i;
const TOKENS = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)|\b(sk-[\w-]{16,}|gsk_\w{16,}|gh[pousr]_\w{20,}|AKIA[A-Z0-9]{12,}|AIza[\w-]{30,}|xox[abpr]-[\w-]{10,})\b|(mongodb(\+srv)?|postgres(ql)?|mysql|rediss?):\/\/[^\s'"`]*:[^\s'"`]*@[^\s'"`]*/g;

/** How much a file says about how the project is built. 0 means: do not read it. */
const weigh = (path) => {
  if (SKIP_FOLDER.test(path) || SKIP_FILE.test(path)) return 0;
  const depth = path.split('/').length - 1;
  if (/^readme(\.md)?$/i.test(path)) return 100;
  if (MANIFEST.test(path)) return 95 - depth * 5;
  if (INFRA.test(path)) return 80 - depth * 5;
  if (!CODE.test(path)) return 0;
  const kinds = [
    [/(^|\/)(models?|schemas?|entities|migrations|prisma)\/|schema\.(prisma|sql|graphql)$/i, 75],
    [/(^|\/)(routes?|routers?|controllers?|api|endpoints)\//i, 72],
    [/(^|\/)(index|main|app|server|manage|settings|urls)\.[a-z]+$/i, 70],
    [/(^|\/)(services?|lib|core|jobs|workers?|sockets?|middlewares?)\//i, 55],
    [/(^|\/)(pages|views|screens)\//i, 50],
    [/(^|\/)(components|hooks|store|state)\//i, 30],
  ];
  return (kinds.find(([pattern]) => pattern.test(path))?.[1] || 20) - depth * 2;
};

const chooseFiles = (files) => {
  const perFolder = new Map();
  return files
    .map((file) => ({ ...file, weight: file.size <= MAX_FILE_BYTES ? weigh(file.path) : 0 }))
    .filter((file) => file.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.path.localeCompare(b.path))
    .filter(({ path }) => {
      const folder = path.split('/').slice(0, -1).join('/');
      const taken = perFolder.get(folder) || 0;
      perFolder.set(folder, taken + 1);
      return taken < MAX_PER_FOLDER;
    })
    .slice(0, MAX_FILES);
};

const readFailed = (error, name) => {
  const status = error.status || error.response?.status;
  if (error instanceof RequestError) return error;
  if (error.code?.startsWith('GITHUB_')) {
    return new RequestError(400, 'The Zync GitHub App is not installed for the project owner, so Zync cannot read the code.');
  }
  if (status === 409) return new RequestError(400, `${name} is empty. Push some code first.`);
  if (status === 403 || status === 404) {
    return new RequestError(400, `Zync cannot read ${name}. On GitHub, give the Zync app access to this repository.`);
  }
  return new RequestError(502, 'GitHub did not answer, so Zync could not read the code. Please try again.');
};

const connect = async (project) => {
  const { githubRepoOwner: owner, githubRepoName: repo, ownerUid } = project;
  if (!owner || !repo) throw new RequestError(400, 'This project is not linked to a GitHub repository.');
  const octokit = await getInstallationOctokit(ownerUid);
  return (route, options = {}) => octokit.request(route, { owner, repo, ...options }).then((response) => response.data);
};

/** Reads the list of files and the most telling ones. Throws a RequestError that says what went wrong. */
const readRepo = async (project) => {
  const name = `${project.githubRepoOwner}/${project.githubRepoName}`;
  try {
    const request = await connect(project);
    const info = await request('GET /repos/{owner}/{repo}');
    const tree = await request('GET /repos/{owner}/{repo}/git/trees/{tree_sha}', {
      tree_sha: info.default_branch,
      recursive: '1',
    });
    const blobs = (tree.tree || []).filter((item) => item.type === 'blob');
    const chosen = chooseFiles(blobs);
    if (chosen.length === 0) throw new RequestError(400, `Zync found no code in ${name} yet. Push some code first.`);

    const files = [];
    for (let start = 0; start < chosen.length; start += PARALLEL) {
      const batch = chosen.slice(start, start + PARALLEL).map(async ({ path, sha }) => {
        const blob = await request('GET /repos/{owner}/{repo}/git/blobs/{file_sha}', { file_sha: sha });
        const text = Buffer.from(blob.content || '', 'base64').toString('utf8');
        return { path, text: text.replace(TOKENS, '[removed]').slice(0, MAX_FILE_CHARS) };
      });
      for (const result of await Promise.allSettled(batch)) if (result.status === 'fulfilled') files.push(result.value);
    }
    if (files.length === 0) throw new RequestError(502, `Zync could not open the files in ${name}. Please try again.`);

    return {
      name,
      branch: info.default_branch,
      treeSha: tree.sha,
      private: info.private !== false,
      paths: blobs.map((blob) => blob.path).filter((path) => !SKIP_FOLDER.test(path) && !SKIP_FILE.test(path)),
      files,
    };
  } catch (error) {
    throw readFailed(error, name);
  }
};

/** The repository as text for the AI, most telling files first, no longer than `maxChars`. */
const describeRepo = ({ paths, files }, maxChars) => {
  const listLimit = Math.floor(maxChars * 0.25);
  let list = '';
  for (const path of paths) {
    if (list.length + path.length + 1 > listLimit) break;
    list += `${path}\n`;
  }
  let text = `FILE NAMES (${paths.length} in total)\n${list}\nFILE CONTENTS\n`;
  for (const file of files) {
    const part = `\n--- ${file.path} ---\n${file.text}\n`;
    if (text.length + part.length > maxChars) continue;
    text += part;
  }
  return text;
};

module.exports = { chooseFiles, describeRepo, readRepo };
