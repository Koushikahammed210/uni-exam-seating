const express = require('express');
const path    = require('path');
const pool    = require('./db');

const app  = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------------------------------------------------------------
// API: Dashboard stats
// GET /api/stats
// ---------------------------------------------------------------
app.get('/api/stats', async (req, res) => {
  try {
    const [students, sections, rooms, exams] = await Promise.all([
      pool.query('SELECT COUNT(*) FROM student'),
      pool.query('SELECT COUNT(*) FROM section'),
      pool.query('SELECT COUNT(*) FROM room'),
      pool.query('SELECT COUNT(*) FROM exam'),
    ]);
    res.json({
      students: parseInt(students.rows[0].count),
      sections: parseInt(sections.rows[0].count),
      rooms:    parseInt(rooms.rows[0].count),
      exams:    parseInt(exams.rows[0].count),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------
// API: Upcoming exams list for dashboard
// GET /api/exams
// ---------------------------------------------------------------
app.get('/api/exams', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT e.exam_id, c.course_code, c.course_name,
             e.exam_type, e.exam_date, e.start_time, e.duration_minutes
      FROM exam e
      JOIN course c ON e.course_id = c.course_id
      ORDER BY e.exam_date, e.start_time
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------
// API: Rooms list (for seating chart dropdown)
// GET /api/rooms
// ---------------------------------------------------------------
app.get('/api/rooms', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT room_id, room_number, building FROM room ORDER BY building, room_number'
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------
// API: Seating chart for a given exam + room
// GET /api/seating?exam_id=1&room_id=1
// ---------------------------------------------------------------
app.get('/api/seating', async (req, res) => {
  const { exam_id, room_id } = req.query;
  if (!exam_id || !room_id) {
    return res.status(400).json({ error: 'exam_id and room_id are required' });
  }
  try {
    const result = await pool.query(`
      SELECT
        sa.seat_number,
        st.roll_number,
        st.full_name,
        sc.section_name,
        b.batch_name,
        CASE sa.seat_number % 2
          WHEN 1 THEN 'Group A'
          ELSE        'Group B'
        END AS seat_group
      FROM seat_allocation sa
      JOIN exam_schedule es ON sa.schedule_id = es.schedule_id
      JOIN student       st ON sa.student_id  = st.student_id
      JOIN section       sc ON st.section_id  = sc.section_id
      JOIN batch         b  ON sc.batch_id    = b.batch_id
      WHERE es.exam_id = $1 AND es.room_id = $2
      ORDER BY sa.seat_number
    `, [exam_id, room_id]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------
// API: Anti-cheating audit
// GET /api/audit
// ---------------------------------------------------------------
app.get('/api/audit', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        e.exam_id,
        c.course_code,
        e.exam_date,
        r.room_number,
        r.building,
        b.batch_name                         AS shared_batch,
        STRING_AGG(sc.section_name, ', ')    AS offending_sections
      FROM exam_schedule es1
      JOIN exam_schedule es2
        ON  es1.exam_id     = es2.exam_id
        AND es1.room_id     = es2.room_id
        AND es1.schedule_id < es2.schedule_id
      JOIN section sc1 ON es1.section_id = sc1.section_id
      JOIN section sc2 ON es2.section_id = sc2.section_id
      JOIN section sc  ON sc.section_id  IN (es1.section_id, es2.section_id)
      JOIN batch   b   ON sc1.batch_id   = sc2.batch_id AND b.batch_id = sc1.batch_id
      JOIN exam    e   ON es1.exam_id    = e.exam_id
      JOIN course  c   ON e.course_id    = c.course_id
      JOIN room    r   ON es1.room_id    = r.room_id
      GROUP BY e.exam_id, r.room_id, b.batch_id,
               c.course_code, e.exam_date, r.room_number, r.building, b.batch_name
      ORDER BY e.exam_date, r.room_number
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------
// API: Room fill report
// GET /api/room-fill
// ---------------------------------------------------------------
app.get('/api/room-fill', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        r.room_number,
        r.building,
        c.course_code,
        e.exam_date,
        e.start_time,
        r.capacity                                              AS total_seats,
        COUNT(sa.allocation_id)                                 AS allocated_seats,
        r.capacity - COUNT(sa.allocation_id)                    AS vacant_seats,
        ROUND(COUNT(sa.allocation_id) * 100.0 / r.capacity, 1) AS fill_pct
      FROM room r
      JOIN exam_schedule es ON r.room_id   = es.room_id
      JOIN exam          e  ON es.exam_id  = e.exam_id
      JOIN course        c  ON e.course_id = c.course_id
      LEFT JOIN seat_allocation sa ON es.schedule_id = sa.schedule_id
      GROUP BY r.room_id, e.exam_id, c.course_code,
               e.exam_date, e.start_time, r.capacity, r.room_number, r.building
      ORDER BY e.exam_date, r.room_number
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------
// API: Student lookup by roll number
// GET /api/student?roll=66A-001
// ---------------------------------------------------------------
app.get('/api/student', async (req, res) => {
  const { roll } = req.query;
  if (!roll) return res.status(400).json({ error: 'roll is required' });
  try {
    // Student info
    const studentResult = await pool.query(`
      SELECT st.student_id, st.roll_number, st.full_name, st.email,
             sc.section_name, b.batch_name
      FROM student st
      JOIN section sc ON st.section_id = sc.section_id
      JOIN batch   b  ON sc.batch_id   = b.batch_id
      WHERE st.roll_number = $1
    `, [roll]);

    if (studentResult.rows.length === 0) {
      return res.status(404).json({ error: 'Student not found' });
    }

    const student = studentResult.rows[0];

    // Exam schedule for this student
    const scheduleResult = await pool.query(`
      SELECT
        e.exam_date,
        e.start_time,
        e.duration_minutes,
        c.course_code,
        c.course_name,
        e.exam_type,
        r.room_number,
        r.building,
        sa.seat_number
      FROM seat_allocation sa
      JOIN exam_schedule es ON sa.schedule_id = es.schedule_id
      JOIN exam          e  ON es.exam_id     = e.exam_id
      JOIN course        c  ON e.course_id    = c.course_id
      JOIN room          r  ON es.room_id     = r.room_id
      WHERE sa.student_id = $1
      ORDER BY e.exam_date, e.start_time
    `, [student.student_id]);

    res.json({ student, exams: scheduleResult.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
