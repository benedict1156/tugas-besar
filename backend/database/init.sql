CREATE DATABASE IF NOT EXISTS student_db;
USE student_db;

CREATE TABLE IF NOT EXISTS students (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nama VARCHAR(100) NOT NULL,
    jurusan VARCHAR(100) NOT NULL,
    semester INT NOT NULL
);

INSERT INTO students (nama, jurusan, semester) VALUES
('Budi Santoso', 'Sistem Informasi', 3),
('Ani Rahayu', 'Teknik Informatika', 5),
('Deni Kusuma', 'Manajemen Informatika', 2),
('Siti Lestari', 'Sistem Informasi', 7);