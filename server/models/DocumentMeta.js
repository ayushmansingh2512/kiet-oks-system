import mongoose from 'mongoose';

export const DOC_SCOPES = ['official_oks', 'student_personal'];
export const DOC_DEPARTMENTS = ['MCA', 'Admissions', 'ALL'];
export const DOMAIN_TAGS = [
  'fees',
  'admissions',
  'academics',
  'policies',
  'culture',
  'personal',
];

const documentMetaSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    storagePath: {
      type: String,
      required: true,
    },
    scope: {
      type: String,
      enum: DOC_SCOPES,
      required: true,
      index: true,
    },
    department: {
      type: String,
      enum: DOC_DEPARTMENTS,
      default: 'ALL',
      index: true,
    },
    domainTag: {
      type: String,
      enum: DOMAIN_TAGS,
      default: 'policies',
      index: true,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    ingestionStatus: {
      type: String,
      enum: ['pending', 'ingested', 'failed'],
      default: 'pending',
      index: true,
    },
    chunkCount: {
      type: Number,
      default: 0,
    },
    errorMessage: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

documentMetaSchema.index({ scope: 1, department: 1, domainTag: 1 });

const DocumentMeta = mongoose.model('DocumentMeta', documentMetaSchema);

export default DocumentMeta;
