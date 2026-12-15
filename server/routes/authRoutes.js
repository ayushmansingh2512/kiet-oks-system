import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { OAuth2Client } from 'google-auth-library';
import User, { DEPARTMENTS } from '../models/User.js';
import { authMiddleware } from '../middleware/authMiddleware.js';

const router = express.Router();

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

function getAllowedDomain() {
  return (process.env.ALLOWED_DOMAIN || 'kiet.edu').toLowerCase().trim();
}

function getEmailDomain(email) {
  if (typeof email !== 'string') return '';
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split('@');
  if (parts.length !== 2 || !parts[0]) return '';
  return parts[1];
}

function isKietEmail(email) {
  return getEmailDomain(email) === getAllowedDomain();
}

function isGmailEmail(email) {
  return getEmailDomain(email) === 'gmail.com';
}

function isPermittedDomain(email) {
  return isKietEmail(email) || isGmailEmail(email);
}

function signToken(user) {
  return jwt.sign(
    {
      userId: user._id.toString(),
      email: user.email,
      role: user.role,
      department: user.department,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

// POST /api/auth/google
router.post('/google', authLimiter, async (req, res, next) => {
  try {
    const idToken = req.body?.idToken || req.body?.credential;
    if (!idToken || typeof idToken !== 'string') {
      return res.status(400).json({ error: 'Google ID token is required.' });
    }

    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ error: 'Invalid or expired Google ID token.' });
    }

    if (!payload?.email || !payload.email_verified) {
      return res.status(403).json({ error: 'Google account email must be verified.' });
    }

    const email = payload.email.trim().toLowerCase();
    if (!isPermittedDomain(email)) {
      return res.status(403).json({
        error: `Access restricted to @${getAllowedDomain()} or Role-Admin-verified @gmail.com addresses.`,
      });
    }

    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({
        name: payload.name || email.split('@')[0],
        email,
        googleId: payload.sub,
        avatar: payload.picture || '',
        authProvider: 'google',
        role: 'student',
        department: 'General',
        isVerified: isKietEmail(email),
        lastLoginAt: new Date(),
      });
    } else {
      if (!user.isActive) {
        return res.status(403).json({ error: 'Account is deactivated. Contact an administrator.' });
      }
      if (!user.googleId) user.googleId = payload.sub;
      if (!user.avatar && payload.picture) user.avatar = payload.picture;
      user.lastLoginAt = new Date();
      await user.save();
    }

    if (user.isVerified === false) {
      return res.status(403).json({
        error:
          'Your @gmail.com account has been registered and is pending verification by Role Admin (/role-admin).',
      });
    }

    const token = signToken(user);
    return res.status(200).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/register
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { name, email, password, department } = req.body ?? {};

    if (!name || typeof name !== 'string' || name.trim().length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ error: 'Valid email is required.' });
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!isPermittedDomain(normalizedEmail)) {
      return res.status(403).json({
        error: `Registration restricted to @${getAllowedDomain()} or Role-Admin-verified @gmail.com addresses.`,
      });
    }

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const chosenDepartment = DEPARTMENTS.includes(department) ? department : 'General';
    const passwordHash = await bcrypt.hash(password, 12);
    const autoVerified = isKietEmail(normalizedEmail);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      authProvider: 'local',
      role: 'student',
      department: chosenDepartment,
      isVerified: autoVerified,
      lastLoginAt: new Date(),
    });

    if (!autoVerified) {
      return res.status(201).json({
        pendingVerification: true,
        message:
          'Account created! Your @gmail.com account must be verified by Role Admin (/role-admin) before you can sign in.',
        user,
      });
    }

    const token = signToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/login
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body ?? {};

    if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!isPermittedDomain(normalizedEmail)) {
      return res.status(403).json({
        error: `Access restricted to @${getAllowedDomain()} or Role-Admin-verified @gmail.com addresses.`,
      });
    }

    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'Account is deactivated. Contact an administrator.' });
    }

    if (!user.passwordHash) {
      return res.status(401).json({
        error: 'This account uses Google Sign-In. Please sign in with Google.',
      });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (user.isVerified === false) {
      return res.status(403).json({
        error:
          'Your @gmail.com account is pending verification by Role Admin (/role-admin).',
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const token = signToken(user);
    return res.status(200).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

// GET /api/auth/me
router.get('/me', authMiddleware, (req, res) => {
  return res.status(200).json({ user: req.user });
});

export default router;
