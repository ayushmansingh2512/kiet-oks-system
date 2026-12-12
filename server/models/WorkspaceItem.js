import mongoose from 'mongoose';

const workspaceItemSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
      maxlength: 2000,
    },
    completed: {
      type: Boolean,
      default: false,
      index: true,
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
    },
    category: {
      type: String,
      trim: true,
      default: 'general',
      maxlength: 60,
    },
    dueDate: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

workspaceItemSchema.index({ user: 1, completed: 1, createdAt: -1 });

const WorkspaceItem = mongoose.model('WorkspaceItem', workspaceItemSchema);

export default WorkspaceItem;
