import express from 'express';
import { authMiddleware } from '../middleware/authMiddleware.js';
import ChatMessage from '../models/ChatMessage.js';
import CommunityPost from '../models/CommunityPost.js';
import DocumentMeta from '../models/DocumentMeta.js';
import { ingestToAI, queryOksAI } from '../utils/aiClient.js';

const router = express.Router();

router.use(authMiddleware);

// GET /api/oks/history
router.get('/history', async (req, res, next) => {
  try {
    const messages = await ChatMessage.find({ user: req.user._id })
      .sort({ createdAt: 1 })
      .limit(100);
    return res.status(200).json({ messages });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/oks/history
router.delete('/history', async (req, res, next) => {
  try {
    await ChatMessage.deleteMany({ user: req.user._id });
    return res.status(200).json({ cleared: true });
  } catch (err) {
    return next(err);
  }
});

// POST /api/oks/query
router.post('/query', async (req, res, next) => {
  try {
    const { query, scope, department } = req.body ?? {};
    if (!query || typeof query !== 'string' || query.trim().length < 2) {
      return res.status(400).json({ error: 'Query must be at least 2 characters.' });
    }

    const cleanQuery = query.trim();
    const result = await queryOksAI({
      query: cleanQuery,
      user_id: req.user._id.toString(),
      user_department: req.user.department || 'General',
      scope_override: scope || null,
      department_override: department || null,
    });

    await ChatMessage.insertMany([
      {
        user: req.user._id,
        role: 'user',
        text: cleanQuery,
      },
      {
        user: req.user._id,
        role: 'assistant',
        text: result.answer || '',
        routing: result.routing,
        sourcesCount: Array.isArray(result.sources) ? result.sources.length : 0,
        triplesCount: Array.isArray(result.graph_triples) ? result.graph_triples.length : 0,
      },
    ]);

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

// POST /api/oks/sync
// Re-ingests failed/pending (or all with ?force=true) CommunityPosts & DocumentMeta into FastAPI SQLite Graph-RAG
router.post('/sync', async (req, res, next) => {
  try {
    const force = req.query.force === 'true';
    const isPrivileged = ['executive', 'admin'].includes(req.user.role);
    const statusFilter = force ? {} : { ingestionStatus: { $ne: 'ingested' } };

    // 1. Sync CommunityPosts
    const posts = await CommunityPost.find(statusFilter);
    let postsSynced = 0;
    let postsFailed = 0;

    for (const post of posts) {
      try {
        await ingestToAI({
          source_id: post._id.toString(),
          title: post.title,
          scope: 'student_post',
          department: post.department === 'General' ? 'ALL' : post.department,
          domain_tag: post.domainTag || 'culture',
          owner_id: post.author.toString(),
          text: `${post.title}\n\n${post.content}`,
        });
        post.ingestionStatus = 'ingested';
        await post.save();
        postsSynced += 1;
      } catch {
        post.ingestionStatus = 'failed';
        await post.save();
        postsFailed += 1;
      }
    }

    // 2. Sync DocumentMeta (official_oks + current user's student_personal; or all if privileged)
    const docQuery = {
      ...statusFilter,
      $or: [
        { scope: 'official_oks' },
        ...(isPrivileged
          ? [{ scope: 'student_personal' }]
          : [{ scope: 'student_personal', uploadedBy: req.user._id }]),
      ],
    };
    const docs = await DocumentMeta.find(docQuery);
    let docsSynced = 0;
    let docsFailed = 0;

    for (const doc of docs) {
      try {
        const aiRes = await ingestToAI({
          source_id: doc._id.toString(),
          title: doc.title,
          scope: doc.scope,
          department: doc.department,
          domain_tag: doc.domainTag,
          owner_id: doc.scope === 'student_personal' ? doc.uploadedBy.toString() : '',
          file_path: doc.storagePath,
        });
        doc.ingestionStatus = 'ingested';
        doc.chunkCount = aiRes.chunk_count || 0;
        doc.errorMessage = '';
        await doc.save();
        docsSynced += 1;
      } catch (err) {
        doc.ingestionStatus = 'failed';
        doc.errorMessage = err.response?.data?.detail || err.message;
        await doc.save();
        docsFailed += 1;
      }
    }

    return res.status(200).json({
      postsSynced,
      postsFailed,
      docsSynced,
      docsFailed,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
