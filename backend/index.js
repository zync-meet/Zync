/**
 * @fileoverview index.js
 * @module index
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
require('dotenv').config();
const mongoose = require('mongoose');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
const { createRateLimiters } = require('./config/rateLimit');
require('dotenv').config();
const { loadSheddingMiddleware } = require('./middleware/loadShedding');

// Every outbound axios call (GitHub, Google, LinkedIn, ...) gets a default
// timeout so a slow upstream can never hang a request indefinitely. Individual
// calls may still override this.
require('axios').defaults.timeout = 15000;

const app = express();


app.set('trust proxy', 1);

app.get('/favicon.ico', (req, res) => res.status(204).end());

const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:8080',
  'http://localhost:8081',
  'http://localhost:8082',
  'http://localhost:8083',
  'http://127.0.0.1:8081',
  'http://localhost:3000',
  ...(process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',')
    : []),
  process.env.FRONTEND_URL,
].filter(Boolean);

// CORS config lives in config/cors.js so it is unit-testable; rejection
// behaviour (403, not 500) is covered by tests/cors_rejection.test.js.
const { createCorsOptions } = require('./config/cors');
const corsOptions = createCorsOptions({
  allowedOrigins,
  isProduction: process.env.NODE_ENV === 'production',
});

const server = http.createServer(app);
const io = new Server(server, {
  // Room for the images of a canvas; see MAX_YJS_UPDATE_BYTES in noteSocketHandler.
  maxHttpBufferSize: 5 * 1024 * 1024,
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
  },
});

app.set('io', io);

// Must run before the handlers below: see registerSocketAuth.
require('./sockets/socketAuth').registerSocketAuth(io);
require('./sockets/noteSocketHandler')(io);
require('./sockets/presenceSocketHandler')(io);
require('./sockets/chatSocketHandler')(io);
const taskIO = require('./sockets/taskSocketHandler')(io);
// The root namespace carries project/task broadcasts (full project data),
// so it must be authenticated too — anonymous connections are rejected.
require('./sockets/rootSocketHandler')(io);

app.set('taskIO', taskIO);
require('./services/notificationService').attach(io);
require('./services/meetingService').startReminders();
require('./services/chatFiles').startCleanup();

const PORT = process.env.PORT || 5000;

const projectRoutes = require('./routes/projectRoutes');
const userRoutes = require('./routes/userRoutes');
const sessionRoutes = require('./routes/sessionRoutes');
const designRoutes = require('./routes/designRoutes');
const inspirationRoutes = require('./routes/inspirationRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const webhookRoutes = require('./routes/webhookRoutes');
const generationRoutes = require('./routes/generateProjectRoutes');
const githubRoutes = require('./routes/github');
const linkRoutes = require('./routes/linkRoutes');
const githubAppWebhook = require('./routes/githubAppWebhook');
const noteRoutes = require('./routes/noteRoutes');
const chatRoutes = require('./routes/chatRoutes');
const taskRoutes = require('./routes/taskRoutes');
const calendarRoutes = require('./routes/calendarRoutes');
const supportRoutes = require('./routes/supportRoutes');
const internalMetricsRoutes = require('./routes/internalMetrics');
const collaboratorRoutes = require('./routes/collaboratorRoutes');
const architectureAgentRoutes = require('./routes/architectureAgentRoutes');
const { createSecurityMiddleware } = require('./config/csp');
const errorHandler = require('./middleware/errorHandler');

app.use(createSecurityMiddleware());

// gzip/deflate responses (project trees, notes and the inspiration list are large JSON).
app.use(require('compression')());

app.use(cors(corsOptions));

const isProduction = process.env.NODE_ENV === 'production';
app.use('/api/', ...createRateLimiters({ isProduction }));
app.use('/api/', loadSheddingMiddleware);


const webhookJsonParser = express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  },
});
app.use('/api/webhooks', webhookJsonParser);
app.use('/api/github-app', webhookJsonParser);

// Long notes are bigger than the default 100kb body limit.
app.use('/api/notes', express.json({ limit: '5mb' }));
app.use(express.json());

// Uploaded files are NOT served publicly. The generic upload route is
// auth-gated + quota'd; profile photos go through Cloudinary. If a file needs
// to be fetched, expose an authenticated download endpoint instead.

app.use('/api/projects', projectRoutes);
app.use('/api/generate-project', generationRoutes);
app.use('/api/github', githubRoutes);
app.use('/api/link', linkRoutes);
app.use('/api/users', userRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/design', designRoutes);
app.use('/api/inspiration', inspirationRoutes);
app.use('/api/notes', noteRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/architecture-agent', architectureAgentRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/upload', uploadRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/github-app', githubAppWebhook);
app.use('/api/meet', require('./routes/meetRoutes'));
app.use('/api/linkedin', require('./routes/linkedinRoutes'));
app.use('/api/teams', require('./routes/teamRoutes'));
app.use('/api/google', require('./routes/googleRoutes'));
app.use('/api/calendar', calendarRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/collaborator', collaboratorRoutes);
// Internal routes require an admin secret — never public. Set INTERNAL_API_SECRET.
const internalAuth = (req, res, next) => {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret) {
    return res.status(503).json({ message: 'Internal API not configured' });
  }
  if (req.get('x-internal-secret') !== secret) {
    return res.status(403).json({ message: 'Forbidden' });
  }
  next();
};
app.use('/internal', internalAuth, internalMetricsRoutes);


// Unknown API routes return JSON, not Express's default HTML error page.
app.use(['/api', '/internal'], (req, res) => {
  res.status(404).json({ message: 'Not found' });
});

const distPath = path.join(__dirname, '..', 'dist');
const distIndexHtml = path.join(distPath, 'index.html');
// Health check endpoint with memory monitoring
app.get('/health', (req, res) => {
  const memoryUsage = process.memoryUsage();
  const heapUsedMB = Math.round(memoryUsage.heapUsed / 1024 / 1024);
  const heapTotalMB = Math.round(memoryUsage.heapTotal / 1024 / 1024);
  const rssMB = Math.round(memoryUsage.rss / 1024 / 1024);

  // Determine health status based on memory usage
  const memoryLimit = 512; // 512 MB for Render free tier
  const memoryPercent = (heapUsedMB / memoryLimit) * 100;

  let status = 'healthy';
  if (memoryPercent > 80) status = 'degraded';
  if (memoryPercent > 95) status = 'critical';

  const healthData = {
    status,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: {
      heapUsed: `${heapUsedMB}MB`,
      heapTotal: `${heapTotalMB}MB`,
      rss: `${rssMB}MB`,
      limit: `${memoryLimit}MB`,
      percent: `${Math.round(memoryPercent)}%`
    },
    system: {
      platform: process.platform,
      nodeVersion: process.version,
      arch: process.arch
    }
  };

  const statusCode = status === 'healthy' ? 200 : (status === 'degraded' ? 200 : 503);
  res.status(statusCode).json(healthData);
});
if (fs.existsSync(distIndexHtml)) {
  app.use(express.static(distPath));


  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/internal')) {
      return next();
    }
    if (req.method !== 'GET') {
      return next();
    }
    return res.sendFile(distIndexHtml);
  });
} else {
  app.get('/', (req, res) => {
    res.send('API is running...');
  });
}


const MONGO_OPTIONS = {
  dbName: 'ZYNC_USER',
  retryWrites: false,
  tls: true,
  // tlsAllowInvalidCertificates intentionally removed: disabling certificate
  // validation on production TLS is a MITM vector. Use a trusted CA for the
  // database instead of disabling validation.
  serverSelectionTimeoutMS: 30000,
  socketTimeoutMS: 60000,
  connectTimeoutMS: 30000,
  autoCreate: false,
  autoIndex: false,
};

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 5000;

async function connectWithRetry(attempt = 1) {
  const mongoUri =
    process.env.MONGO_URI && String(process.env.MONGO_URI).trim();
  if (!mongoUri) {
    console.warn(
      '⚠️  MONGO_URI not set — skipping database connection (API will run without MongoDB).'
    );
    return;
  }
  const isLocalMongo = mongoUri.includes('127.0.0.1') || mongoUri.includes('localhost');
  const mongoOpts = {
    ...MONGO_OPTIONS,
    tls: isLocalMongo ? false : true,
    ...(isLocalMongo ? {} : { dbName: 'ZYNC_USER' }),
  };
  if (isLocalMongo) {
    delete mongoOpts.dbName;
  }
  try {
    const conn = await mongoose.connect(mongoUri, mongoOpts);
    console.log(`✅ MongoDB Connected: ${conn.connection.host}`);
    console.log(`   Database Name: ${conn.connection.name}`);
  } catch (err) {
    console.error(
      `❌ MongoDB Connection Error (attempt ${attempt}/${MAX_RETRIES}): ${err.message}`
    );
    if (attempt < MAX_RETRIES) {
      console.log(`   Retrying in ${RETRY_DELAY_MS / 1000}s...`);
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      return connectWithRetry(attempt + 1);
    }
    console.error(
      '⚠️  All DB connection attempts failed — server continues without DB.'
    );
  }
}

connectWithRetry().catch((err) => {
  console.error('[MongoDB] Unexpected connection bootstrap error:', err);
});


const { connectRedis } = require('./utils/redisClient');
connectRedis();

const startServer = (port) => {
  const onError = (error) => {
    server.off('error', onError);

    if (error.code === 'EADDRINUSE') {
      console.error(`\n❌ ERROR: Port ${port} is already in use!`);
      console.error(`Please kill the process using it (e.g., zombie Node process) or change PORT in .env\n`);
      process.exit(1);
    }

    console.error(
      'Failed to start HTTP server:',
      error && error.code,
      error && error.message,
      error
    );
    process.exit(1);
  };

  server.once('error', onError);

  const listenPort = Number(port) || 5000;
  console.log(
    `Binding HTTP server on 0.0.0.0:${listenPort} (PORT=${process.env.PORT || '(unset)'})`
  );

  server.listen(listenPort, '0.0.0.0', () => {
    server.off('error', onError);
    console.log(`🚀 Server successfully started on port ${listenPort}`);
  });
};

// Before anyone connects, because joining the other servers resets the rooms.
require('./sockets/cluster').joinCluster(io).finally(() => startServer(PORT));

// Keep-alive must outlive typical reverse-proxy idle timeouts (ALB/nginx/Render
// use 60s) or clients see sporadic 502s on reused connections.
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Shutdown] ${signal} received, draining...`);
  const force = setTimeout(() => process.exit(1), 15000);
  force.unref();
  try {
    await new Promise((resolve) => server.close(resolve));
    io.close();
    await require('./services/noteDocStore').flushAll();
    await mongoose.disconnect().catch(() => {});
  } finally {
    process.exit(0);
  }
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled promise rejection:', reason);
});

app.use(errorHandler);
