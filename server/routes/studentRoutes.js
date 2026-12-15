import fs from 'node:fs';
import express from 'express';
import mongoose from 'mongoose';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { createUploader } from '../middleware/uploadMiddleware.js';
import { deleteFromAI, ingestToAI } from '../utils/aiClient.js';
import WorkspaceItem from '../models/WorkspaceItem.js';
import CommunityPost from '../models/CommunityPost.js';
import DocumentMeta from '../models/DocumentMeta.js';

const router = express.Router();
const personalUpload = createUploader('student_personal');

// All student portal routes require a valid @kiet.edu JWT
router.use(authMiddleware);

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

// ==========================================
// 1. Personal To-Dos / Checklists
// ==========================================

// GET /api/student/todos
router.get('/todos', async (req, res, next) => {
  try {
    const filter = { user: req.user._id };
    if (req.query.completed === 'true') filter.completed = true;
    if (req.query.completed === 'false') filter.completed = false;

    const items = await WorkspaceItem.find(filter).sort({ completed: 1, createdAt: -1 });
    return res.status(200).json({ items });
  } catch (err) {
    return next(err);
  }
});

// POST /api/student/todos
router.post('/todos', async (req, res, next) => {
  try {
    const { title, notes, priority, category, dueDate } = req.body ?? {};
    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Todo title is required.' });
    }

    const item = await WorkspaceItem.create({
      user: req.user._id,
      title: title.trim(),
      notes: typeof notes === 'string' ? notes.trim() : '',
      priority: ['low', 'medium', 'high'].includes(priority) ? priority : 'medium',
      category: typeof category === 'string' && category.trim() ? category.trim() : 'general',
      dueDate: dueDate ? new Date(dueDate) : undefined,
    });

    return res.status(201).json({ item });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/student/todos/:id
router.patch('/todos/:id', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid todo ID.' });
    }

    const updates = {};
    const { title, notes, completed, priority, category, dueDate } = req.body ?? {};
    if (typeof title === 'string' && title.trim()) updates.title = title.trim();
    if (typeof notes === 'string') updates.notes = notes.trim();
    if (typeof completed === 'boolean') updates.completed = completed;
    if (['low', 'medium', 'high'].includes(priority)) updates.priority = priority;
    if (typeof category === 'string' && category.trim()) updates.category = category.trim();
    if (dueDate !== undefined) updates.dueDate = dueDate ? new Date(dueDate) : null;

    const item = await WorkspaceItem.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    );

    if (!item) {
      return res.status(404).json({ error: 'Todo item not found.' });
    }

    return res.status(200).json({ item });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/student/todos/:id
router.delete('/todos/:id', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid todo ID.' });
    }

    const item = await WorkspaceItem.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!item) {
      return res.status(404).json({ error: 'Todo item not found.' });
    }

    return res.status(200).json({ deletedId: item._id });
  } catch (err) {
    return next(err);
  }
});

// ==========================================
// 2. Department Community Posts (student_post)
// ==========================================

// GET /api/student/posts
router.get('/posts', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.department && ['MCA', 'Admissions', 'General'].includes(req.query.department)) {
      filter.department = req.query.department;
    }

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
    const posts = await CommunityPost.find(filter)
      .populate('author', 'name email department role')
      .sort({ createdAt: -1 })
      .limit(limit);

    return res.status(200).json({ posts });
  } catch (err) {
    return next(err);
  }
});

// POST /api/student/posts
router.post('/posts', async (req, res, next) => {
  try {
    const { title, content, department, domainTag, tags } = req.body ?? {};
    if (!title || typeof title !== 'string' || title.trim().length < 3) {
      return res.status(400).json({ error: 'Post title must be at least 3 characters.' });
    }
    if (!content || typeof content !== 'string' || content.trim().length < 10) {
      return res.status(400).json({ error: 'Post content must be at least 10 characters.' });
    }

    const post = await CommunityPost.create({
      title: title.trim(),
      content: content.trim(),
      author: req.user._id,
      department: ['MCA', 'Admissions', 'General'].includes(department)
        ? department
        : req.user.department || 'MCA',
      domainTag: ['culture', 'academics', 'admissions', 'policies', 'fees'].includes(domainTag)
        ? domainTag
        : 'culture',
      scope: 'student_post',
      tags: Array.isArray(tags)
        ? tags.filter((t) => typeof t === 'string').map((t) => t.trim()).slice(0, 10)
        : [],
    });

    try {
      await ingestToAI({
        source_id: post._id.toString(),
        title: post.title,
        scope: 'student_post',
        department: post.department === 'General' ? 'ALL' : post.department,
        domain_tag: post.domainTag,
        owner_id: req.user._id.toString(),
        text: `${post.title}\n\n${post.content}`,
      });
      post.ingestionStatus = 'ingested';
      await post.save();
    } catch (aiErr) {
      console.warn('CommunityPost AI ingest skipped/failed:', aiErr.message);
      post.ingestionStatus = 'failed';
      await post.save();
    }

    await post.populate('author', 'name email department role');
    return res.status(201).json({ post });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/student/posts/:id
router.delete('/posts/:id', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid post ID.' });
    }

    const post = await CommunityPost.findById(req.params.id);
    if (!post) {
      return res.status(404).json({ error: 'Community post not found.' });
    }

    const isOwner = post.author.toString() === req.user._id.toString();
    const isPrivileged = ['executive', 'admin'].includes(req.user.role);
    if (!isOwner && !isPrivileged) {
      return res.status(403).json({ error: 'Forbidden: you can only delete your own posts.' });
    }

    await post.deleteOne();
    await deleteFromAI(post._id.toString());
    return res.status(200).json({ deletedId: post._id });
  } catch (err) {
    return next(err);
  }
});

// ==========================================
// 3. Personal Vault Files (student_personal)
// ==========================================

// GET /api/student/files
router.get('/files', async (req, res, next) => {
  try {
    const files = await DocumentMeta.find({
      scope: 'student_personal',
      uploadedBy: req.user._id,
    }).sort({ createdAt: -1 });

    return res.status(200).json({ files });
  } catch (err) {
    return next(err);
  }
});

// GET /api/student/files/:id/content
router.get('/files/:id/content', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid file ID.' });
    }

    const doc = await DocumentMeta.findOne({
      _id: req.params.id,
      scope: 'student_personal',
      uploadedBy: req.user._id,
    });

    if (!doc || !doc.storagePath || !fs.existsSync(doc.storagePath)) {
      return res.status(404).json({ error: 'Personal file not found on disk.' });
    }

    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(doc.originalName || doc.title)}"`
    );
    return fs.createReadStream(doc.storagePath).pipe(res);
  } catch (err) {
    return next(err);
  }
});

// POST /api/student/files
router.post('/files', personalUpload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'File is required (multipart field "file").' });
    }

    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim()
        : req.file.originalname;

    const doc = await DocumentMeta.create({
      title,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      storagePath: req.file.path,
      scope: 'student_personal',
      department: req.user.department === 'MCA' ? 'MCA' : 'ALL',
      domainTag: 'personal',
      uploadedBy: req.user._id,
      ingestionStatus: 'pending',
    });

    try {
      const aiRes = await ingestToAI({
        source_id: doc._id.toString(),
        title: doc.title,
        scope: 'student_personal',
        department: doc.department,
        domain_tag: 'personal',
        owner_id: req.user._id.toString(),
        file_path: doc.storagePath,
      });
      doc.ingestionStatus = 'ingested';
      doc.chunkCount = aiRes.chunk_count || 0;
      await doc.save();
    } catch (aiErr) {
      console.warn('Personal file AI ingest skipped/failed:', aiErr.message);
      doc.ingestionStatus = 'failed';
      doc.errorMessage = aiErr.message;
      await doc.save();
    }

    return res.status(201).json({ file: doc });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/student/files/:id
router.delete('/files/:id', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid file ID.' });
    }

    const doc = await DocumentMeta.findOneAndDelete({
      _id: req.params.id,
      scope: 'student_personal',
      uploadedBy: req.user._id,
    });

    if (!doc) {
      return res.status(404).json({ error: 'Personal file not found.' });
    }

    if (doc.storagePath && fs.existsSync(doc.storagePath)) {
      fs.unlinkSync(doc.storagePath);
    }
    await deleteFromAI(doc._id.toString());

    return res.status(200).json({ deletedId: doc._id });
  } catch (err) {
    return next(err);
  }
});

export default router;
