import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

const app = express();

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------
const allowedOrigins = [
  process.env.FRONTEND_URL,
  'https://smarthubz.vercel.app',
  'https://www.smarthubz.vercel.app',
  'https://smarthubzbackend.vercel.app',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5000',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5000',
].filter(Boolean).map(o => o.replace(/\/$/, ''));

app.use(cors({
  origin(origin, cb) {
    // Allow server-to-server / curl requests (no Origin header)
    if (!origin) return cb(null, true);
    const normalised = origin.replace(/\/$/, '');
    if (allowedOrigins.includes(normalised)) return cb(null, true);
    // Log unexpected origins but allow — avoids hard blocks on CDN edge nodes
    console.warn(`⚠️  CORS: unexpected origin "${origin}" — allowing`);
    cb(null, true);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposedHeaders: ['Content-Range', 'X-Content-Range'],
  optionsSuccessStatus: 200,
  maxAge: 86400,
}));

// ---------------------------------------------------------------------------
// Body parsers
// ---------------------------------------------------------------------------
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Serve local uploads only in development
if (process.env.NODE_ENV !== 'production' && fs.existsSync(path.join(__dirname, 'uploads'))) {
  app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
}

// ---------------------------------------------------------------------------
// MongoDB connection
// ---------------------------------------------------------------------------
let mongoDBConnected = false;
let connectionAttempts = 0;
let lastConnectionError = null;

const mongoURI = process.env.MONGODB_URI || 'mongodb://localhost:27017/smarthub';

const connectToMongoDB = async () => {
  connectionAttempts++;
  try {
    await mongoose.connect(mongoURI, {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS:          45000,
      connectTimeoutMS:         10000,
      maxPoolSize:              10,   // allow more concurrent queries
      minPoolSize:              1,    // keep at least one connection alive between requests
      maxIdleTimeMS:            60000,
      family:                   4,
      retryWrites:              true,
      w:                        'majority',
    });
    mongoDBConnected = true;
    lastConnectionError = null;
    console.log(`✅ MongoDB connected (attempt ${connectionAttempts}) — ${mongoose.connection.name}@${mongoose.connection.host}`);
  } catch (err) {
    mongoDBConnected = false;
    lastConnectionError = err.message;
    console.error(`❌ MongoDB connection failed (attempt ${connectionAttempts}): ${err.message}`);

    if (process.env.NODE_ENV !== 'production') {
      process.exit(1);
    }

    // Retry with exponential back-off in production (max 4 retries)
    if (connectionAttempts < 4) {
      const delay = Math.pow(2, connectionAttempts) * 1000; // 2s, 4s, 8s
      console.log(`⏱  Retrying in ${delay}ms…`);
      setTimeout(connectToMongoDB, delay);
    }
  }
};

mongoose.connection.on('error',        (err) => { mongoDBConnected = false; console.error('❌ MongoDB error:', err.message); });
mongoose.connection.on('disconnected', ()    => { mongoDBConnected = false; console.warn('⚠️  MongoDB disconnected'); });
mongoose.connection.on('connected',    ()    => { mongoDBConnected = true; });
mongoose.connection.on('reconnected',  ()    => { mongoDBConnected = true; console.log('✅ MongoDB reconnected'); });

// Start connection — intentionally non-blocking so the Lambda initialises fast.
// Individual route handlers already handle the case where DB isn't ready.
connectToMongoDB();

// ---------------------------------------------------------------------------
// DB-ready middleware
// ---------------------------------------------------------------------------
// On a cold start the DB connection may not be established yet.
// Rather than stalling every request for up to 10 s with a polling loop
// (the previous pattern that caused slow page loads), we do a single fast
// check and return 503 immediately if the DB is still not up.
// In practice Vercel keeps the Lambda warm and the connection persists
// across requests, so this path is only hit on the very first invocation.
const DB_BYPASS = new Set(['/health', '/diagnose']);

app.use('/api/', (req, res, next) => {
  // Auth routes handle their own DB wait where needed
  if (req.path.startsWith('/auth')) return next();
  if (DB_BYPASS.has(req.path))      return next();

  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      message: 'Service temporarily unavailable — database is connecting. Please retry in a moment.',
    });
  }
  next();
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
import authRoutes           from './routes/auth.js';
import projectRoutes        from './routes/projects.js';
import profileRoutes        from './routes/profile.js';
import serviceRoutes        from './routes/services.js';
import contactRoutes        from './routes/contact.js';
import serviceRequestRoutes from './routes/serviceRequests.js';
import adminSettingsRoutes  from './routes/adminSettings.js';
import { initializeEmailService } from './services/emailService.js';

app.use('/api/auth',             authRoutes);
app.use('/api/projects',         projectRoutes);
app.use('/api/profile',          profileRoutes);
app.use('/api/services',         serviceRoutes);
app.use('/api/contact',          contactRoutes);
app.use('/api/service-requests', serviceRequestRoutes);
app.use('/api/admin/settings',   adminSettingsRoutes);

console.log('✅ Routes mounted');

// Initialise email service (non-blocking)
initializeEmailService().catch(err =>
  console.error('⚠️  Email service init error (non-critical):', err.message)
);

// ---------------------------------------------------------------------------
// Utility endpoints
// ---------------------------------------------------------------------------
app.get('/api/health', (req, res) => {
  const state = mongoose.connection.readyState;
  const labels = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  res.status(state === 1 ? 200 : 503).json({
    status: 'running',
    database: { connected: state === 1, state: labels[state] },
    environment: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/diagnose', (req, res) => {
  const state = mongoose.connection.readyState;
  const labels = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  res.json({
    database: {
      state: labels[state],
      connected: state === 1,
      host: mongoose.connection.host || null,
      name: mongoose.connection.name || null,
      connectionAttempts,
      lastConnectionError,
      uriConfigured: !!process.env.MONGODB_URI,
    },
    server: {
      environment: process.env.NODE_ENV || 'development',
      nodeVersion: process.version,
      uptime: process.uptime(),
    },
    config: {
      JWT_SECRET_SET:              !!process.env.JWT_SECRET,
      CLOUDINARY_CLOUD_NAME_SET:   !!process.env.CLOUDINARY_CLOUD_NAME,
      GMAIL_USER_SET:              !!process.env.GMAIL_USER,
      GMAIL_USER_SECONDARY_SET:    !!process.env.GMAIL_USER_SECONDARY,
    },
    timestamp: new Date().toISOString(),
  });
});

app.get('/api', (req, res) => {
  res.json({
    message: 'SmartHub Backend API',
    version: '1.0.0',
    endpoints: ['/api/health', '/api/diagnose', '/api/profile', '/api/projects', '/api/services', '/api/contact', '/api/auth'],
  });
});

// Redirect bare paths (without /api prefix) with a helpful message
app.get('/:slug(profile|projects|services|contact|auth|health|diagnose)', (req, res) => {
  res.status(301).json({
    message: `Use /api prefix for API endpoints`,
    correctUrl: `https://${req.get('host')}/api/${req.params.slug}`,
  });
});

// ---------------------------------------------------------------------------
// Error handlers
// ---------------------------------------------------------------------------
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.message);
  res.status(err.status || 500).json({
    message: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
});

app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

export default app;
