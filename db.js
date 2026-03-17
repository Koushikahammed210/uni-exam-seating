const { Pool } = require('pg');

const pool = new Pool({
  host:     'localhost',
  port:     5432,
  database: 'uni_exam_seating',
  user:     'postgres',      // change to your pgAdmin username if different
  password: 'Whoami?1', // change to your pgAdmin password
});

module.exports = pool;
