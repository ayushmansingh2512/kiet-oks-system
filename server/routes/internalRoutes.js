import express from 'express';
import VoiceAgentConfig from '../models/VoiceAgentConfig.js';
import CallLog from '../models/CallLog.js';

const router = express.Router();

function requireInternalApiKey(req, res, next) {
  const expected = process.env.INTERNAL_API_KEY;
  const provided = req.headers['x-internal-api-key'];
  if (!expected || !provided || provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized internal service call.' });
  }
  return next();
}

router.use(requireInternalApiKey);

// GET /api/internal/voice-config
router.get('/voice-config', async (_req, res, next) => {
  try {
    let config = await VoiceAgentConfig.findOne({ configKey: 'default' });
    if (!config) {
      config = await VoiceAgentConfig.create({ configKey: 'default' });
    }
    return res.status(200).json({ config });
  } catch (err) {
    return next(err);
  }
});

// POST /api/internal/call-logs
router.post('/call-logs', async (req, res, next) => {
  try {
    const {
      callSid,
      streamSid,
      callerNumber,
      calledNumber,
      status,
      durationSeconds,
      departmentDetected,
      transcript,
      summary,
      toolsUsed,
      startedAt,
      endedAt,
    } = req.body ?? {};

    if (!callSid || !callerNumber) {
      return res.status(400).json({ error: 'callSid and callerNumber are required.' });
    }

    const log = await CallLog.findOneAndUpdate(
      { callSid },
      {
        $set: {
          streamSid: streamSid || '',
          callerNumber,
          calledNumber: calledNumber || '',
          status: ['in_progress', 'completed', 'failed'].includes(status) ? status : 'completed',
          durationSeconds: Number(durationSeconds) || 0,
          departmentDetected: ['MCA', 'Admissions', 'General', 'Unknown'].includes(
            departmentDetected
          )
            ? departmentDetected
            : 'Unknown',
          transcript: Array.isArray(transcript) ? transcript : [],
          summary: typeof summary === 'string' ? summary : '',
          toolsUsed: Array.isArray(toolsUsed) ? toolsUsed : [],
          startedAt: startedAt ? new Date(startedAt) : new Date(),
          endedAt: endedAt ? new Date(endedAt) : new Date(),
        },
      },
      { returnDocument: 'after', upsert: true, runValidators: true }
    );

    return res.status(201).json({ log });
  } catch (err) {
    return next(err);
  }
});

export default router;
