const express = require('express');
const xmlparser = require('express-xml-bodyparser');

const app = express();

// Middleware to parse XML bodies
app.use(xmlparser());
app.use(express.json());

// CORS
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    next();
});

// PostgreSQL Connection
const { Pool } = require('pg');
const pool = new Pool({
    user: process.env.DB_USER || 'postgres',
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_NAME || 'perpustakaan_db',
    password: process.env.DB_PASSWORD || 'rootpassword',
    port: process.env.DB_PORT || 5432,
});

pool.query(`
    CREATE TABLE IF NOT EXISTS anggota (
        id SERIAL PRIMARY KEY,
        student_id INT NOT NULL UNIQUE,
        nama VARCHAR(100) NOT NULL,
        status_keanggotaan VARCHAR(50) DEFAULT 'AKTIF',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
`).then(() => console.log("PostgreSQL: Table 'anggota' ready"))
  .catch(err => console.error("PostgreSQL Error:", err));

// Endpoint untuk mendaftar anggota baru (Menerima XML)
app.post('/api/anggota', async (req, res) => {
    try {
        const data = req.body.anggota;
        if (!data || !data.student_id || !data.nama) {
            return res.status(400).type('application/xml').send(`
                <response>
                    <status>error</status>
                    <message>Format XML tidak valid atau data tidak lengkap</message>
                </response>
            `);
        }

        const student_id = data.student_id[0];
        const nama = data.nama[0];

        const result = await pool.query(
            'INSERT INTO anggota (student_id, nama) VALUES ($1, $2) RETURNING id',
            [student_id, nama]
        );

        res.status(201).type('application/xml').send(`
            <response>
                <status>success</status>
                <message>Anggota berhasil didaftarkan</message>
                <anggota_id>${result.rows[0].id}</anggota_id>
            </response>
        `);
    } catch (err) {
        // Handle duplicate student_id
        if (err.message && (err.message.includes('UNIQUE') || err.message.includes('duplicate'))) {
            return res.status(200).type('application/xml').send(`
                <response>
                    <status>exists</status>
                    <message>Anggota dengan student_id tersebut sudah terdaftar</message>
                </response>
            `);
        }
        res.status(500).type('application/xml').send(`
            <response>
                <status>error</status>
                <message>${err.message}</message>
            </response>
        `);
    }
});

// Endpoint untuk melihat semua anggota (mengembalikan JSON)
app.get('/api/anggota', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM anggota');
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

const PORT = process.env.PORT || 6000;
app.listen(PORT, () => {
    console.log(`Perpustakaan Service berjalan di port ${PORT}`);
});
