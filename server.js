import express from 'express';
import cors from 'cors';
import multer from 'multer';
import dotenv from 'dotenv';
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { 
  initDatabases, 
  getMysqlConnection, 
  s3, 
  checkHealth 
} from './db.js';
import { ActivityLog, Comment } from './models.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Multer in-memory storage for file uploads
const upload = multer({ storage: multer.memoryStorage() });

// Helper to extract user context from headers
const getUserContext = (req) => {
  const userId = req.headers['x-user-id'] ? parseInt(req.headers['x-user-id']) : null;
  const username = req.headers['x-user-name'] || 'anonymous';
  return { userId, username };
};

// 1. Health Status endpoint
app.get('/api/health', async (req, res) => {
  const health = await checkHealth();
  res.json(health);
});

// 2. Fetch Users (relational MySQL)
app.get('/api/users', async (req, res) => {
  try {
    const pool = await getMysqlConnection();
    const [rows] = await pool.query('SELECT id, username, email, created_at FROM users');
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Fetch Folders/Vaults (relational MySQL)
app.get('/api/folders', async (req, res) => {
  try {
    const pool = await getMysqlConnection();
    const [rows] = await pool.query(`
      SELECT f.*, u.username as creator_name 
      FROM folders f 
      LEFT JOIN users u ON f.created_by = u.id
      ORDER BY f.created_at DESC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Create Folder (relational MySQL + MongoDB log)
app.post('/api/folders', async (req, res) => {
  const { name } = req.body;
  const { userId, username } = getUserContext(req);

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Folder name is required' });
  }

  try {
    const pool = await getMysqlConnection();
    const [result] = await pool.query(
      'INSERT INTO folders (name, created_by) VALUES (?, ?)',
      [name.trim(), userId]
    );
    const folderId = result.insertId;

    // Log action to MongoDB
    const log = new ActivityLog({
      folder_id: folderId,
      user_id: userId,
      username: username,
      action: 'FOLDER_CREATE',
      details: `Created vault folder "${name.trim()}"`
    });
    await log.save();

    res.status(201).json({ id: folderId, name: name.trim(), created_by: userId, creator_name: username });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      res.status(400).json({ error: 'Folder name already exists' });
    } else {
      res.status(500).json({ error: err.message });
    }
  }
});

// 5. Fetch documents in a Folder (relational MySQL)
app.get('/api/folders/:folderId/documents', async (req, res) => {
  const { folderId } = req.params;
  try {
    const pool = await getMysqlConnection();
    const [rows] = await pool.query(`
      SELECT d.*, u.username as uploader_name 
      FROM documents d 
      LEFT JOIN users u ON d.uploaded_by = u.id
      WHERE d.folder_id = ?
      ORDER BY d.uploaded_at DESC
    `, [folderId]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Upload file to Folder (S3 upload + MySQL document meta + MongoDB log)
app.post('/api/folders/:folderId/documents', upload.single('file'), async (req, res) => {
  const { folderId } = req.params;
  const { userId, username } = getUserContext(req);
  const file = req.file;

  if (!file) {
    return res.status(400).json({ error: 'No file provided' });
  }

  // Handle custom file name input and preserve file extension if not provided
  let docName = req.body.customName && req.body.customName.trim()
    ? req.body.customName.trim()
    : file.originalname;

  const originalExt = file.originalname.includes('.') 
    ? file.originalname.split('.').pop() 
    : '';

  if (originalExt && !docName.toLowerCase().endsWith(`.${originalExt.toLowerCase()}`)) {
    docName = `${docName}.${originalExt}`;
  }

  const s3Key = `${Date.now()}-${file.originalname}`;
  const bucketName = process.env.S3_BUCKET_NAME || 'document-vault';

  try {
    // A. Upload file to MinIO S3
    await s3.send(new PutObjectCommand({
      Bucket: bucketName,
      Key: s3Key,
      Body: file.buffer,
      ContentType: file.mimetype,
    }));

    // B. Insert metadata into MySQL
    const pool = await getMysqlConnection();
    const [result] = await pool.query(
      `INSERT INTO documents (name, s3_key, file_size, mime_type, folder_id, uploaded_by) 
       VALUES (?, ?, ?, ?, ?, ?)`,
      [docName, s3Key, file.size, file.mimetype, folderId, userId]
    );
    const documentId = result.insertId;

    // C. Log upload in MongoDB
    const log = new ActivityLog({
      document_id: documentId,
      folder_id: parseInt(folderId),
      user_id: userId,
      username: username,
      action: 'FILE_UPLOAD',
      details: `Uploaded file "${docName}" (original: "${file.originalname}") (${(file.size / 1024).toFixed(2)} KB)`
    });
    await log.save();

    res.status(201).json({
      id: documentId,
      name: docName,
      s3_key: s3Key,
      file_size: file.size,
      mime_type: file.mimetype,
      folder_id: parseInt(folderId),
      uploaded_by: userId,
      uploader_name: username
    });

  } catch (err) {
    console.error('File upload failed:', err);
    res.status(500).json({ error: err.message });
  }
});

// 7. Proxy Download file from S3 (MongoDB log download + Serve file stream)
app.get('/api/documents/:id/download', async (req, res) => {
  const { id } = req.params;
  const { userId, username } = getUserContext(req);

  try {
    const pool = await getMysqlConnection();
    const [rows] = await pool.query('SELECT * FROM documents WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }
    const doc = rows[0];
    const bucketName = process.env.S3_BUCKET_NAME || 'document-vault';

    // A. Request stream from S3/MinIO
    const command = new GetObjectCommand({
      Bucket: bucketName,
      Key: doc.s3_key,
    });
    const s3Response = await s3.send(command);

    // B. Log activity in MongoDB
    const log = new ActivityLog({
      document_id: doc.id,
      folder_id: doc.folder_id,
      user_id: userId,
      username: username,
      action: 'FILE_DOWNLOAD',
      details: `Downloaded file "${doc.name}"`
    });
    await log.save();

    // C. Pipe S3 response body stream directly to client response
    res.setHeader('Content-Type', doc.mime_type);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.name)}"`);
    
    // AWS SDK v3 Body stream can be cast/piped directly
    s3Response.Body.pipe(res);

  } catch (err) {
    console.error('File download failed:', err);
    res.status(500).json({ error: err.message });
  }
});

// 8. Delete document (Delete S3 + MySQL + MongoDB log)
app.delete('/api/documents/:id', async (req, res) => {
  const { id } = req.params;
  const { userId, username } = getUserContext(req);

  try {
    const pool = await getMysqlConnection();
    const [rows] = await pool.query('SELECT * FROM documents WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }
    const doc = rows[0];
    const bucketName = process.env.S3_BUCKET_NAME || 'document-vault';

    // A. Delete object from S3
    try {
      await s3.send(new DeleteObjectCommand({
        Bucket: bucketName,
        Key: doc.s3_key,
      }));
    } catch (s3Err) {
      console.warn('S3 object deletion warning:', s3Err.message);
      // Proceeding with MySQL delete even if S3 file is missing
    }

    // B. Delete record from MySQL (Cascade delete is not explicitly required if we do it manually, but we have cascade setup)
    await pool.query('DELETE FROM documents WHERE id = ?', [id]);

    // C. Log deletion in MongoDB
    const log = new ActivityLog({
      document_id: doc.id,
      folder_id: doc.folder_id,
      user_id: userId,
      username: username,
      action: 'FILE_DELETE',
      details: `Deleted file "${doc.name}"`
    });
    await log.save();

    res.json({ success: true, message: `Document "${doc.name}" deleted successfully.` });

  } catch (err) {
    console.error('File deletion failed:', err);
    res.status(500).json({ error: err.message });
  }
});

// 9. Fetch MongoDB comments for a document
app.get('/api/documents/:id/comments', async (req, res) => {
  const { id } = req.params;
  try {
    const comments = await Comment.find({ document_id: parseInt(id) }).sort({ timestamp: 1 });
    res.json(comments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 10. Post a MongoDB comment for a document
app.post('/api/documents/:id/comments', async (req, res) => {
  const { id } = req.params;
  const { comment } = req.body;
  const { username } = getUserContext(req);

  if (!comment || !comment.trim()) {
    return res.status(400).json({ error: 'Comment body is required' });
  }

  try {
    const newComment = new Comment({
      document_id: parseInt(id),
      username: username,
      comment: comment.trim()
    });
    await newComment.save();
    res.status(201).json(newComment);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 11. Fetch MongoDB activity logs for a document or folder
app.get('/api/documents/:id/logs', async (req, res) => {
  const { id } = req.params;
  try {
    const logs = await ActivityLog.find({ document_id: parseInt(id) }).sort({ timestamp: -1 });
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 12. Fetch MongoDB activity logs for a specific folder
app.get('/api/folders/:folderId/logs', async (req, res) => {
  const { folderId } = req.params;
  try {
    const logs = await ActivityLog.find({ folder_id: parseInt(folderId) }).sort({ timestamp: -1 });
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Startup Databases setup and Launch express
async function startServer() {
  try {
    await initDatabases();
    app.listen(PORT, () => {
      console.log(`Backend server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Server startup failed due to database connection error:', err);
    process.exit(1);
  }
}

startServer();
