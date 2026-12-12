import express from 'express';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { queryOksAI } from '../utils/aiClient.js';

const router = express.Router();

router.use(authMiddleware);

// POST /api/oks/query
router.post('/query', async (req, res, next) => {
  try {
    const { query, scope, department } = req.body ?? {};
    if (!query || typeof query !== 'string' || query.trim().length < 2) {
      return res.status(400).json({ error: 'Query must be at least 2 characters.' });
    }

    const result = await queryOksAI({
      query: query.trim(),
      user_id: req.user._id.toString(),
      user_department: req.user.department || 'General',
      scope_override: scope || null,
      department_override: department || null,
    });

    return res.status(200).json(result);
  } catch (err) {
    if (err.response) {
      return res.status(err.response.status).json({
        error: err.response.data?.detail || 'AI Engine query failed.',
      });
    }
    if (err.code === 'ECONNREFUSED') {
      return res.status(503).json({
        error: 'AI Engine is currently unreachable. Ensure FastAPI is running on FASTAPI_URL.',
      });
    }
    return next(err);
  }
});

export default router;
