const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://postgres:XicvUJxmLWSIFxTnBpQqyKGGPrhlwARc@ballast.proxy.rlwy.net:12671/railway',
  ssl: { rejectUnauthorized: false }
});

module.exports = pool;