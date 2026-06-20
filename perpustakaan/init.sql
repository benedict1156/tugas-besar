-- Inisialisasi database perpustakaan
CREATE TABLE IF NOT EXISTS anggota (
    id SERIAL PRIMARY KEY,
    student_id INT NOT NULL UNIQUE,
    nama VARCHAR(100) NOT NULL,
    status_keanggotaan VARCHAR(50) DEFAULT 'AKTIF',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Data awal untuk demo
INSERT INTO anggota (student_id, nama) VALUES
(1, 'Budi Santoso'),
(2, 'Ani Rahayu')
ON CONFLICT (student_id) DO NOTHING;
