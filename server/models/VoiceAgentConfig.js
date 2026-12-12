import mongoose from 'mongoose';

export const VOICE_TONES = ['helpful_warm', 'formal_admissions', 'concise_academic'];

const voiceAgentConfigSchema = new mongoose.Schema(
  {
    configKey: {
      type: String,
      default: 'default',
      unique: true,
    },
    twilioPhoneNumber: {
      type: String,
      trim: true,
      default: '',
    },
    greetingMessage: {
      type: String,
      trim: true,
      default:
        'Hello! Welcome to KIET Group of Institutions Admissions & Academic Helpdesk. How can I help you today?',
      maxlength: 500,
    },
    voiceTone: {
      type: String,
      enum: VOICE_TONES,
      default: 'helpful_warm',
    },
    voiceName: {
      type: String,
      trim: true,
      default: 'Aoede',
    },
    systemPromptRules: {
      type: String,
      trim: true,
      default:
        'Answer concisely for phone callers using verified KIET OKS knowledge. Always call query_oks before stating fees, dates, eligibility, or policies. If information is unavailable, offer to connect with the Admissions Office.',
      maxlength: 4000,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

const VoiceAgentConfig = mongoose.model('VoiceAgentConfig', voiceAgentConfigSchema);

export default VoiceAgentConfig;
