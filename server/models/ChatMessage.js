import mongoose from 'mongoose';

const chatMessageSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    text: {
      type: String,
      required: true,
    },
    routing: {
      scope: String,
      department: String,
      domain_tag: String,
    },
    sourcesCount: {
      type: Number,
      default: 0,
    },
    triplesCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

chatMessageSchema.index({ user: 1, createdAt: 1 });

const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);

export default ChatMessage;
