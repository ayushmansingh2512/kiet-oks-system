import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import studentRoutes from './routes/studentRoutes.js';
import officialRoutes from './routes/officialRoutes.js';
import oksRoutes from './routes/oksRoutes.js';
import internalRoutes from './routes/internalRoutes.js';
import adminPanelRoutes from './routes/adminPanelRoutes.js';

const app = express();

const PORT = process.env.PORT || 5000;
const mongoUri = process.env.MONGO_URI;
const jwtSecret = process.env.JWT_SECRET;
const googleClientId = process.env.GOOGLE_CLIENT_ID;

if (!mongoUri || !jwtSecret || !googleClientId) {
  console.error(
    'Missing required environment variables in .env (MONGO_URI, JWT_SECRET, GOOGLE_CLIENT_ID)'
  );
  process.exit(1);
}

const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(',').map((o) => o.trim())
  : true;

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;

  if (!isDbConnected) {
    return res.status(503).json({
      status: 'degraded',
      dbConnected: false,
      uptime: process.uptime(),
    });
  }

  return res.status(200).json({
    status: 'ok',
    dbConnected: true,
    uptime: process.uptime(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/official', officialRoutes);
app.use('/api/oks', oksRoutes);
app.use('/api/internal', internalRoutes);
app.use('/api/admin-panel', adminPanelRoutes);

app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }
  if (err?.name === 'MulterError') {
    return res.status(400).json({ error: err.message });
  }
  if (err?.name === 'ValidationError') {
    return res.status(400).json({ error: err.message });
  }
  console.error('Unhandled server error:', err);
  return res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
  });
});

async function startServer() {
  await connectDB(mongoUri);

  const server = app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
  });

  server.on('error', (err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}

startServer();
