import fs from 'node:fs';
import express from 'express';
import mongoose from 'mongoose';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { requireRole } from '../middleware/roleGuard.js';
import { createUploader } from '../middleware/uploadMiddleware.js';
import { deleteFromAI, ingestToAI } from '../utils/aiClient.js';
import DocumentMeta, { DOC_DEPARTMENTS, DOMAIN_TAGS } from '../models/DocumentMeta.js';
import VoiceAgentConfig, { VOICE_TONES } from '../models/VoiceAgentConfig.js';
import CallLog from '../models/CallLog.js';

const router = express.Router();
const officialUpload = createUploader('official_oks');

// Strict RBAC: ONLY executive or admin may access official OKS, voice config, or call logs
router.use(authMiddleware, requireRole('executive', 'admin'));

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

// ==========================================
// 1. Official OKS Documents (official_oks)
// ==========================================

// GET /api/official/docs
router.get('/docs', async (req, res, next) => {
  try {
    const filter = { scope: 'official_oks' };
    if (req.query.department && DOC_DEPARTMENTS.includes(req.query.department)) {
      filter.department = req.query.department;
    }
    if (req.query.domainTag && DOMAIN_TAGS.includes(req.query.domainTag)) {
      filter.domainTag = req.query.domainTag;
    }

    const docs = await DocumentMeta.find(filter)
      .populate('uploadedBy', 'name email role department')
      .sort({ createdAt: -1 });

    return res.status(200).json({ docs });
  } catch (err) {
    return next(err);
  }
});

// GET /api/official/docs/:id/content
router.get('/docs/:id/content', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }

    const doc = await DocumentMeta.findOne({
      _id: req.params.id,
      scope: 'official_oks',
    });

    if (!doc || !doc.storagePath || !fs.existsSync(doc.storagePath)) {
      return res.status(404).json({ error: 'Official document not found on disk.' });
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

// POST /api/official/docs
router.post('/docs', officialUpload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'File is required (multipart field "file").' });
    }

    const { title, department, domainTag } = req.body ?? {};
    const chosenDepartment = DOC_DEPARTMENTS.includes(department) ? department : 'ALL';
    const chosenDomainTag =
      DOMAIN_TAGS.includes(domainTag) && domainTag !== 'personal' ? domainTag : 'policies';

    const doc = await DocumentMeta.create({
      title: typeof title === 'string' && title.trim() ? title.trim() : req.file.originalname,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      storagePath: req.file.path,
      scope: 'official_oks',
      department: chosenDepartment,
      domainTag: chosenDomainTag,
      uploadedBy: req.user._id,
      ingestionStatus: 'pending',
    });

    try {
      const aiRes = await ingestToAI({
        source_id: doc._id.toString(),
        title: doc.title,
        scope: 'official_oks',
        department: doc.department,
        domain_tag: doc.domainTag,
        owner_id: '',
        file_path: doc.storagePath,
      });
      doc.ingestionStatus = 'ingested';
      doc.chunkCount = aiRes.chunk_count || 0;
      await doc.save();
    } catch (aiErr) {
      console.warn('Official doc AI ingest skipped/failed:', aiErr.message);
      doc.ingestionStatus = 'failed';
      doc.errorMessage = aiErr.message;
      await doc.save();
    }

    await doc.populate('uploadedBy', 'name email role department');
    return res.status(201).json({ doc });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/official/docs/:id
router.delete('/docs/:id', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }

    const doc = await DocumentMeta.findOne({
      _id: req.params.id,
      scope: 'official_oks',
    });

    if (!doc) {
      return res.status(404).json({ error: 'Official document not found.' });
    }

    const isCreator = doc.uploadedBy?.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin';
    if (!isCreator && !isAdmin) {
      return res.status(403).json({
        error: 'Forbidden: only an admin or the document creator can delete this document.',
      });
    }

    await doc.deleteOne();

    if (doc.storagePath && fs.existsSync(doc.storagePath)) {
      fs.unlinkSync(doc.storagePath);
    }
    await deleteFromAI(doc._id.toString());

    return res.status(200).json({ deletedId: doc._id });
  } catch (err) {
    return next(err);
  }
});

// ==========================================
// 2. Twilio Voice Agent Configuration
// ==========================================

// GET /api/official/voice-config
router.get('/voice-config', async (req, res, next) => {
  try {
    let config = await VoiceAgentConfig.findOne({ configKey: 'default' }).populate(
      'updatedBy',
      'name email role'
    );

    if (!config) {
      config = await VoiceAgentConfig.create({ configKey: 'default', updatedBy: req.user._id });
    }

    return res.status(200).json({ config });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/official/voice-config
router.put('/voice-config', async (req, res, next) => {
  try {
    const {
      twilioPhoneNumber,
      greetingMessage,
      voiceTone,
      voiceName,
      systemPromptRules,
      isActive,
    } = req.body ?? {};

    const updates = { updatedBy: req.user._id };
    if (typeof twilioPhoneNumber === 'string') updates.twilioPhoneNumber = twilioPhoneNumber.trim();
    if (typeof greetingMessage === 'string' && greetingMessage.trim()) {
      updates.greetingMessage = greetingMessage.trim();
    }
    if (VOICE_TONES.includes(voiceTone)) updates.voiceTone = voiceTone;
    if (typeof voiceName === 'string' && voiceName.trim()) updates.voiceName = voiceName.trim();
    if (typeof systemPromptRules === 'string' && systemPromptRules.trim()) {
      updates.systemPromptRules = systemPromptRules.trim();
    }
    if (typeof isActive === 'boolean') updates.isActive = isActive;

    const config = await VoiceAgentConfig.findOneAndUpdate(
      { configKey: 'default' },
      { $set: updates },
      { returnDocument: 'after', upsert: true, runValidators: true }
    ).populate('updatedBy', 'name email role');

    return res.status(200).json({ config });
  } catch (err) {
    return next(err);
  }
});

// ==========================================
// 3. Twilio Call Logs & Transcripts
// ==========================================

// GET /api/official/call-logs
router.get('/call-logs', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
    const logs = await CallLog.find().sort({ createdAt: -1 }).limit(limit);
    return res.status(200).json({ logs });
  } catch (err) {
    return next(err);
  }
});

// GET /api/official/call-logs/:id
router.get('/call-logs/:id', async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid call log ID.' });
    }

    const log = await CallLog.findById(req.params.id);
    if (!log) {
      return res.status(404).json({ error: 'Call log not found.' });
    }

    return res.status(200).json({ log });
  } catch (err) {
    return next(err);
  }
});

export default router;
