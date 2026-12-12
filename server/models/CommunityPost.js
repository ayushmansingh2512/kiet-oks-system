import mongoose from 'mongoose';

const communityPostSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 200,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      minlength: 10,
      maxlength: 5000,
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    department: {
      type: String,
      enum: ['MCA', 'Admissions', 'General'],
      default: 'MCA',
      index: true,
    },
    domainTag: {
      type: String,
      enum: ['culture', 'academics', 'admissions', 'policies', 'fees'],
      default: 'culture',
    },
    scope: {
      type: String,
      default: 'student_post',
      immutable: true,
    },
    tags: {
      type: [String],
      default: [],
    },
    ingestionStatus: {
      type: String,
      enum: ['pending', 'ingested', 'failed'],
      default: 'pending',
    },
  },
  {
    timestamps: true,
  }
);

communityPostSchema.index({ department: 1, createdAt: -1 });

const CommunityPost = mongoose.model('CommunityPost', communityPostSchema);

export default CommunityPost;
