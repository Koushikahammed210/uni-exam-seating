const express = require('express');
const path = require('path');
const db = require('./db');

const app = express();
app.use(express.json());

// Allow Vercel frontend to talk to this backend
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

// ── STATS ──────────────────────────────────────────────────
app.get('/api/stats', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM student)       AS students,
        (SELECT COUNT(*) FROM section)       AS sections,
        (SELECT COUNT(*) FROM room)          AS rooms,
        (SELECT COUNT(*) FROM exam)          AS exams,
        (SELECT COUNT(*) FROM batch)         AS batches,
        (SELECT COUNT(*) FROM seat_allocation) AS seats_allocated
    `);
    res.json(result.rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── EXAMS ──────────────────────────────────────────────────
app.get('/api/exams', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT e.exam_id, c.course_code, c.course_name,
             e.exam_type, e.exam_date, e.start_time, e.duration_minutes
      FROM exam e
      JOIN course c ON c.course_id = e.course_id
      ORDER BY e.exam_date, e.start_time
    `);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── ROOMS ──────────────────────────────────────────────────
app.get('/api/rooms', async (req, res) => {
  try {
    const result = await db.query(`SELECT * FROM room ORDER BY building, room_number`);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── SEATING CHART ──────────────────────────────────────────
app.get('/api/seating', async (req, res) => {
  const { exam_id, room_id } = req.query;
  if (!exam_id || !room_id) return res.status(400).json({ error: 'exam_id and room_id required' });
  try {
    const result = await db.query(`
      SELECT sa.seat_number, st.roll_number, st.full_name,
             se.section_label, b.batch_name,
             r.room_number, c.course_code, e.exam_type, e.exam_date
      FROM seat_allocation sa
      JOIN exam_schedule es ON es.schedule_id = sa.schedule_id
      JOIN student       st ON st.student_id  = sa.student_id
      JOIN section       se ON se.section_id  = st.section_id
      JOIN batch         b  ON b.batch_id     = se.batch_id
      JOIN room          r  ON r.room_id      = es.room_id
      JOIN exam          e  ON e.exam_id      = es.exam_id
      JOIN course        c  ON c.course_id    = e.course_id
      WHERE es.exam_id = $1 AND es.room_id = $2
      ORDER BY sa.seat_number
    `, [exam_id, room_id]);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── AUDIT ──────────────────────────────────────────────────
app.get('/api/audit', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT es.schedule_id, e.exam_date, c.course_code, e.exam_type,
             r.room_number, r.building,
             STRING_AGG(DISTINCT b.batch_name, ' + ') AS batches,
             STRING_AGG(DISTINCT se.section_label, ', ') AS sections,
             COUNT(DISTINCT se.batch_id) AS batch_count,
             CASE WHEN COUNT(DISTINCT se.batch_id) >= 2 THEN 'PASS' ELSE 'FAIL' END AS anti_cheat_status
      FROM exam_schedule es
      JOIN exam    e  ON e.exam_id   = es.exam_id
      JOIN course  c  ON c.course_id = e.course_id
      JOIN room    r  ON r.room_id   = es.room_id
      JOIN section se ON se.section_id = es.section_id
      JOIN batch   b  ON b.batch_id    = se.batch_id
      GROUP BY es.schedule_id, e.exam_date, c.course_code, e.exam_type, r.room_number, r.building
      ORDER BY e.exam_date
    `);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── ROOM FILL ──────────────────────────────────────────────
app.get('/api/room-fill', async (req, res) => {
  try {
    const result = await db.query(`SELECT * FROM view_room_fill ORDER BY exam_date, room_number`);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── STUDENT LOOKUP ─────────────────────────────────────────
app.get('/api/student', async (req, res) => {
  const { roll } = req.query;
  if (!roll) return res.status(400).json({ error: 'roll required' });
  try {
    const info = await db.query(`
      SELECT st.roll_number, st.full_name, st.email,
             se.section_label, b.batch_name
      FROM student st
      JOIN section se ON se.section_id = st.section_id
      JOIN batch   b  ON b.batch_id    = se.batch_id
      WHERE st.roll_number = $1
    `, [roll]);
    if (info.rows.length === 0) return res.status(404).json({ error: 'Student not found' });

    const exams = await db.query(`SELECT * FROM view_student_schedule WHERE roll_number = $1`, [roll]);
    res.json({ student: info.rows[0], exams: exams.rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── BATCHES & SECTIONS ─────────────────────────────────────
app.get('/api/batches', async (req, res) => {
  try {
    const result = await db.query(`SELECT * FROM batch ORDER BY batch_id`);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/sections', async (req, res) => {
  try {
    const result = await db.query(`
      SELECT s.*, b.batch_name FROM section s
      JOIN batch b ON b.batch_id = s.batch_id ORDER BY s.section_id
    `);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ── COURSES ────────────────────────────────────────────────
app.get('/api/courses', async (req, res) => {
  try {
    const result = await db.query(`SELECT * FROM course ORDER BY course_code`);
    res.json(result.rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
