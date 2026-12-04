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
    if (!origin) return cb(null, true);
    const normalised = origin.replace(/\/$/, '');
    if (allowedOrigins.includes(normalised)) return cb(null, true);
    cb(null, true); // allow all — CORS blocking would break CDN edge nodes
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
// NOTE: multer handles multipart/form-data itself — these only cover
// application/json and application/x-www-form-urlencoded.
// ---------------------------------------------------------------------------
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

if (process.env.NODE_ENV !== 'production' && fs.existsSync(path.join(__dirname, 'uploads'))) {
  app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
}

// ---------------------------------------------------------------------------
// MongoDB — cached-connection pattern for Vercel serverless
// ---------------------------------------------------------------------------
// `_connectionPromise` must live on `global`, NOT as a module-level variable.
// Vercel reuses the same Node.js process (and therefore `global`) across warm
// invocations of the same Lambda container, but each import of this module
// creates a fresh module scope — so a module-level variable is reset on every
// cold start AND on every re-import, which is why every request was
// reconnecting even on warm containers.
// ---------------------------------------------------------------------------
const MONGO_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/smarthub';
const MONGO_OPTS = {
  serverSelectionTimeoutMS: 15000,
  socketTimeoutMS:          45000,
  connectTimeoutMS:         15000,
  maxPoolSize:              10,
  minPoolSize:              1,
  maxIdleTimeMS:            120000, // keep idle connections alive longer
  family:                   4,
  retryWrites:              true,
  w:                        'majority',
};

const connectDB = () => {
  // Use global to survive across warm Lambda invocations
  if (global._mongoPromise) return global._mongoPromise;

  global._mongoPromise = mongoose
    .connect(MONGO_URI, MONGO_OPTS)
    .then(() => {
      console.log(`✅ MongoDB connected — ${mongoose.connection.name}@${mongoose.connection.host}`);
    })
    .catch((err) => {
      console.error('❌ MongoDB connection failed:', err.message);
      global._mongoPromise = null; // allow retry on next request
      throw err;
    });

  return global._mongoPromise;
};

mongoose.connection.on('error',        (err) => { console.error('❌ MongoDB error:', err.message); global._mongoPromise = null; });
mongoose.connection.on('disconnected', ()    => { console.warn('⚠️  MongoDB disconnected');        global._mongoPromise = null; });
mongoose.connection.on('reconnected',  ()    => console.log('✅ MongoDB reconnected'));

// DB-ready middleware — awaits connection on every request.
// On warm Lambdas the promise is already resolved so this is instant.
// On cold starts it waits up to 15 s for Atlas to respond.
app.use('/api/', async (req, res, next) => {
  // Health and diagnose endpoints must work even if DB is down
  if (req.path === '/health' || req.path === '/diagnose') return next();

  try {
    await connectDB();
    next();
  } catch (err) {
    console.error(`DB unavailable for ${req.method} /api${req.path}:`, err.message);
    return res.status(503).json({
      message: 'Database temporarily unavailable. Please try again in a moment.',
    });
  }
});

// Kick off the connection immediately on module load so it is likely
// ready by the time the first request arrives.
connectDB().catch(() => {});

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
import chatRoutes           from './routes/chat.js';
import { initializeEmailService } from './services/emailService.js';

app.use('/api/auth',             authRoutes);
app.use('/api/projects',         projectRoutes);
app.use('/api/profile',          profileRoutes);
app.use('/api/services',         serviceRoutes);
app.use('/api/contact',          contactRoutes);
app.use('/api/service-requests', serviceRequestRoutes);
app.use('/api/admin/settings',   adminSettingsRoutes);
app.use('/api/chat',             chatRoutes);

console.log('✅ Routes mounted');

initializeEmailService().catch(err =>
  console.error('⚠️  Email service init error (non-critical):', err.message)
);

// ---------------------------------------------------------------------------
// Utility endpoints
// ---------------------------------------------------------------------------
app.get('/api/health', async (req, res) => {
  const state  = mongoose.connection.readyState;
  const labels = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  res.status(state === 1 ? 200 : 503).json({
    status:      'running',
    database:    { connected: state === 1, state: labels[state] },
    environment: process.env.NODE_ENV || 'development',
    timestamp:   new Date().toISOString(),
  });
});

app.get('/api/diagnose', (req, res) => {
  const state  = mongoose.connection.readyState;
  const labels = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  res.json({
    database: {
      state:              labels[state],
      connected:          state === 1,
      host:               mongoose.connection.host || null,
      name:               mongoose.connection.name || null,
      uriConfigured:      !!process.env.MONGODB_URI,
    },
    server: {
      environment:  process.env.NODE_ENV || 'development',
      nodeVersion:  process.version,
      uptime:       process.uptime(),
    },
    config: {
      CLOUDINARY_SET: !!process.env.CLOUDINARY_CLOUD_NAME,
      GMAIL_SET:      !!process.env.GMAIL_USER,
      JWT_SET:        !!process.env.JWT_SECRET,
    },
    timestamp: new Date().toISOString(),
  });
});

app.get('/api', (req, res) => {
  res.json({ message: 'SmartHub Backend API', version: '1.0.0' });
});

// ---------------------------------------------------------------------------
// Error handlers
// ---------------------------------------------------------------------------
app.use((err, req, res, _next) => {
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
