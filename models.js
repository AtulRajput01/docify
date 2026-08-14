import mongoose from 'mongoose';

// Activity/Audit Log Schema
const activityLogSchema = new mongoose.Schema({
  document_id: { type: Number, index: true },
  folder_id: { type: Number, index: true },
  user_id: { type: Number },
  username: { type: String, required: true },
  action: { type: String, required: true }, // e.g., 'CREATE_FOLDER', 'UPLOAD_FILE', 'DOWNLOAD_FILE', 'DELETE_FILE'
  details: { type: String },
  timestamp: { type: Date, default: Date.now }
});

export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);

// Document Comments Schema
const commentSchema = new mongoose.Schema({
  document_id: { type: Number, required: true, index: true },
  username: { type: String, required: true },
  comment: { type: String, required: true },
  timestamp: { type: Date, default: Date.now }
});

export const Comment = mongoose.model('Comment', commentSchema);
