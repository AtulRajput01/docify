import mysql from 'mysql2/promise';
import mongoose from 'mongoose';
import { S3Client, CreateBucketCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import dotenv from 'dotenv';

dotenv.config();

// S3 Client Setup (configured for MinIO S3-compatibility)
export const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT,
  region: process.env.S3_REGION,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
  forcePathStyle: true, // Required for MinIO
});

export let mysqlPool = null;

// Initialize MySQL pool
export async function getMysqlConnection() {
  if (!mysqlPool) {
    mysqlPool = mysql.createPool({
      host: process.env.MYSQL_HOST,
      port: parseInt(process.env.MYSQL_PORT || '3306'),
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      database: process.env.MYSQL_DATABASE,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
    });
  }
  return mysqlPool;
}

// Check database connection states for API Health Endpoint
export async function checkHealth() {
  const status = {
    mysql: 'disconnected',
    mongodb: 'disconnected',
    s3: 'disconnected',
  };

  // MySQL Check
  try {
    const pool = await getMysqlConnection();
    await pool.query('SELECT 1');
    status.mysql = 'connected';
  } catch (err) {
    status.mysql = `error: ${err.message}`;
  }

  // MongoDB Check
  try {
    if (mongoose.connection.readyState === 1) {
      status.mongodb = 'connected';
    } else {
      status.mongodb = 'disconnected';
    }
  } catch (err) {
    status.mongodb = `error: ${err.message}`;
  }

  // S3 Check
  try {
    const bucketName = process.env.S3_BUCKET_NAME || 'document-vault';
    await s3.send(new HeadBucketCommand({ Bucket: bucketName }));
    status.s3 = 'connected';
  } catch (err) {
    status.s3 = `error: ${err.message}`;
  }

  return status;
}

// Database and S3 Bootstrap (Run on server startup)
export async function initDatabases() {
  console.log('Initializing Secure Document Vault connections...');

  // 1. MySQL Init & Tables setup
  try {
    const pool = await getMysqlConnection();
    console.log('MySQL: Connected successfully.');

    // Users Table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(255) NOT NULL UNIQUE,
        email VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Folders Table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS folders (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL UNIQUE,
        created_by INT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);

    // Documents Table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS documents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        s3_key VARCHAR(255) NOT NULL,
        file_size INT NOT NULL,
        mime_type VARCHAR(255) NOT NULL,
        folder_id INT NOT NULL,
        uploaded_by INT,
        uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE,
        FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    console.log('MySQL: Schemas verified/migrated.');

    // Seed mock users if empty
    const [users] = await pool.query('SELECT * FROM users LIMIT 1');
    if (users.length === 0) {
      console.log('MySQL: Seeding mock users...');
      await pool.query('INSERT INTO users (username, email) VALUES (?, ?), (?, ?)', [
        'alex_vault', 'alex@securevault.io',
        'sarah_cyber', 'sarah@securevault.io'
      ]);
      console.log('MySQL: Seeding completed.');
    }
  } catch (err) {
    console.error('MySQL initialization failed:', err);
    throw err;
  }

  // 2. MongoDB Init
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('MongoDB: Connected successfully.');
  } catch (err) {
    console.error('MongoDB initialization failed:', err);
    throw err;
  }

  // 3. S3 Bucket Init
  try {
    const bucketName = process.env.S3_BUCKET_NAME || 'document-vault';
    try {
      await s3.send(new HeadBucketCommand({ Bucket: bucketName }));
      console.log(`S3/MinIO: Bucket "${bucketName}" already exists.`);
    } catch (err) {
      if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) {
        console.log(`S3/MinIO: Bucket "${bucketName}" not found. Creating...`);
        await s3.send(new CreateBucketCommand({ Bucket: bucketName }));
        console.log(`S3/MinIO: Bucket "${bucketName}" created successfully.`);
      } else {
        throw err;
      }
    }
  } catch (err) {
    console.error('S3/MinIO initialization failed:', err);
    throw err;
  }

  console.log('Secure Document Vault Initialization completed.');
}
