import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import User, { DEPARTMENTS, ROLES } from '../models/User.js';

const router = express.Router();

const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});

function checkPassword(provided) {
  const expected = process.env.ADMIN_PANEL_PASSWORD || '';
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function requireAdminPassword(req, res, next) {
  const provided = req.headers['x-admin-password'];
  if (!checkPassword(provided)) {
    return res.status(401).json({ error: 'Invalid admin password.' });
  }
  return next();
}

router.use(adminLimiter);

// POST /api/admin-panel/verify
router.post('/verify', (req, res) => {
  const { password } = req.body ?? {};
  if (!checkPassword(password)) {
    return res.status(401).json({ error: 'Invalid admin password.' });
  }
  return res.status(200).json({ ok: true });
});

// GET /api/admin-panel/users
router.get('/users', requireAdminPassword, async (_req, res, next) => {
  try {
    const users = await User.find()
      .select('name email role department isActive isVerified authProvider lastLoginAt createdAt')
      .sort({ createdAt: -1 });
    return res.status(200).json({ users });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/admin-panel/users/:id
router.patch('/users/:id', requireAdminPassword, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid user ID.' });
    }

    const { role, department, isActive, isVerified } = req.body ?? {};
    const updates = {};

    if (role !== undefined) {
      if (!ROLES.includes(role)) {
        return res.status(400).json({ error: `Invalid role. Must be one of: ${ROLES.join(', ')}` });
      }
      updates.role = role;
    }

    if (department !== undefined) {
      if (!DEPARTMENTS.includes(department)) {
        return res
          .status(400)
          .json({ error: `Invalid department. Must be one of: ${DEPARTMENTS.join(', ')}` });
      }
      updates.department = department;
    }

    if (typeof isActive === 'boolean') {
      updates.isActive = isActive;
    }

    if (typeof isVerified === 'boolean') {
      updates.isVerified = isVerified;
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    ).select('name email role department isActive isVerified authProvider lastLoginAt createdAt');

    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    return res.status(200).json({ user });
  } catch (err) {
    return next(err);
  }
});

export default router;
