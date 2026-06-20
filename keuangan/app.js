const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
app.use(express.json());

// CORS
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    next();
});

// Initialize SQLite Database
const dbPath = path.join(__dirname, 'keuangan.db');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error connecting to SQLite:', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        db.run(`CREATE TABLE IF NOT EXISTS tagihan (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id INTEGER NOT NULL,
            nama VARCHAR(100) NOT NULL,
            jumlah REAL NOT NULL,
            status VARCHAR(20) DEFAULT 'BELUM DIBAYAR'
        )`);
    }
});

// Endpoint untuk membuat tagihan baru (dipanggil oleh Integration Service)
app.post('/api/tagihan', (req, res) => {
    const { student_id, nama, jumlah } = req.body;
    
    if (!student_id || !nama || !jumlah) {
        return res.status(400).json({ error: 'Data tidak lengkap' });
    }

    db.run(
        `INSERT INTO tagihan (student_id, nama, jumlah) VALUES (?, ?, ?)`,
        [student_id, nama, jumlah],
        function (err) {
            if (err) {
                return res.status(500).json({ error: err.message });
            }
            res.status(201).json({
                message: 'Tagihan berhasil dibuat',
                tagihan_id: this.lastID
            });
        }
    );
});

// Endpoint untuk melihat semua tagihan
app.get('/api/tagihan', (req, res) => {
    db.all(`SELECT * FROM tagihan`, [], (err, rows) => {
        if (err) {
            return res.status(500).json({ error: err.message });
        }
        res.json(rows);
    });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Keuangan Service berjalan di port ${PORT}`);
});
