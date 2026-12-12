import mongoose from 'mongoose';

const transcriptTurnSchema = new mongoose.Schema(
  {
    speaker: {
      type: String,
      enum: ['caller', 'agent', 'tool'],
      required: true,
    },
    text: {
      type: String,
      required: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const callLogSchema = new mongoose.Schema(
  {
    callSid: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    streamSid: {
      type: String,
      default: '',
    },
    callerNumber: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    calledNumber: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['in_progress', 'completed', 'failed'],
      default: 'completed',
      index: true,
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    departmentDetected: {
      type: String,
      enum: ['MCA', 'Admissions', 'General', 'Unknown'],
      default: 'Unknown',
    },
    transcript: {
      type: [transcriptTurnSchema],
      default: [],
    },
    summary: {
      type: String,
      default: '',
    },
    toolsUsed: {
      type: [String],
      default: [],
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    endedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

callLogSchema.index({ createdAt: -1 });

const CallLog = mongoose.model('CallLog', callLogSchema);

export default CallLog;
