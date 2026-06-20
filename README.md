# 🏫 Sistem Integrasi Akademik Kampus

> Enterprise Integration Project — Integrasi SIAKAD + Keuangan/SPP + Perpustakaan

## 📋 Deskripsi

Proyek ini mengimplementasikan solusi **Enterprise Integration** yang menghubungkan 3 sistem informasi kampus yang terpisah (*information silos*) menjadi satu ekosistem terintegrasi menggunakan **microservices** dan **message broker**.

### Tema: Integrasi Sistem Akademik Kampus

| Sistem | Database | API Format | Port |
|--------|----------|------------|------|
| **SIAKAD (Backend)** | MySQL 8.0 | GraphQL | 4000 |
| **Keuangan/SPP** | SQLite | REST JSON | 5000 |
| **Perpustakaan** | PostgreSQL 15 | REST XML | 6000 |

---

## 🏗️ Arsitektur

```
┌─────────────┐         ┌──────────────────────┐
│   Client    │────────▶│   Nginx (port 8080)  │
│  (Browser)  │         │   Reverse Proxy      │
└─────────────┘         └──────┬───────────────┘
                               │
              ┌────────────────┼────────────────┐
              ▼                ▼                ▼
     ┌─────────────┐  ┌──────────────┐  ┌──────────────┐
     │   SIAKAD    │  │  Keuangan    │  │ Perpustakaan │
     │  (GraphQL)  │  │ (REST JSON)  │  │  (REST XML)  │
     │  Port 4000  │  │  Port 5000   │  │  Port 6000   │
     └──────┬──────┘  └──────▲───────┘  └──────▲───────┘
            │                │                  │
            │         ┌──────┴──────────────────┘
            ▼         │
     ┌─────────────┐  │  ┌────────────────────────┐
     │  RabbitMQ   │──┼─▶│  Integration Service   │
     │  (Broker)   │  │  │  - Content-Based Router │
     │  Port 5672  │  │  │  - Message Translator   │
     └─────────────┘  │  │  - Canonical Data Model │
                      │  │  - DLQ + Retry Logic    │
                      └──│  - Idempotency Guard    │
                         └────────────────────────┘
```

### Heterogenitas Data
- **SIAKAD → Keuangan**: JSON → JSON (field mapping via Canonical Data Model)
- **SIAKAD → Perpustakaan**: JSON → XML (format transformation)
- **Database**: MySQL ↔ SQLite ↔ PostgreSQL (3 jenis berbeda)

---

## 🔗 Enterprise Integration Patterns (EIP) yang Diterapkan

| # | Pattern | Implementasi |
|---|---------|-------------|
| 1 | **Message Channel** | RabbitMQ queue `student.events` |
| 2 | **Message Broker** | RabbitMQ sebagai perantara antar sistem |
| 3 | **Publish-Subscribe** | Backend mem-publish event, Integration Service consume |
| 4 | **Content-Based Router** | Routing event berdasarkan `event.type` |
| 5 | **Message Translator** | Transformasi JSON ↔ XML antar sistem |
| 6 | **Canonical Data Model** | Format pertukaran internal yang konsisten |
| 7 | **Dead Letter Channel** | Pesan gagal dikirim ke DLQ setelah max retry |
| 8 | **Adapter/Connector** | HTTP adapter ke Keuangan (JSON) dan Perpustakaan (XML) |
| 9 | **Idempotent Receiver** | Cek duplikat pesan berdasarkan message ID |
| 10 | **Retry Pattern** | Exponential backoff (1s → 3s → 5s) sebelum DLQ |

---

## 🚀 Cara Menjalankan

### Prasyarat
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) terinstall
- Virtualization (VT-x / AMD-V) diaktifkan di BIOS

### Langkah

```bash
# 1. Clone repository
git clone <repository-url>
cd tugas-besar

# 2. Jalankan semua service
docker-compose up --build -d

# 3. Tunggu semua service ready (~30-60 detik)
docker-compose ps

# 4. Buka di browser
# Client:      http://localhost:8080
# GraphQL:     http://localhost:4000/graphql
# Keuangan:    http://localhost:5000/api/tagihan
# Perpustakaan: http://localhost:6000/api/anggota
# RabbitMQ UI: http://localhost:15672 (guest/guest)
```

### Stop Semua Service

```bash
docker-compose down
# Untuk menghapus data (reset database):
docker-compose down -v
```

---

## 📡 Endpoint API

### SIAKAD Backend (GraphQL - Port 4000)

```graphql
# Query: Ambil semua mahasiswa
query {
  students {
    id, nama, jurusan, semester
  }
}

# Mutation: Tambah mahasiswa baru (trigger integrasi!)
mutation {
  addStudent(nama: "John Doe", jurusan: "Teknik Informatika", semester: 3) {
    id, nama, jurusan, semester
  }
}

# Mutation: Update mahasiswa
mutation {
  updateStudent(id: "1", nama: "John Updated") {
    id, nama
  }
}

# Mutation: Hapus mahasiswa
mutation {
  deleteStudent(id: "1")
}
```

### Keuangan Service (REST JSON - Port 5000)

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/tagihan` | Lihat semua tagihan |
| POST | `/api/tagihan` | Buat tagihan baru |

**Contoh Payload POST:**
```json
{
  "student_id": 1,
  "nama": "Budi Santoso",
  "jumlah": 5000000
}
```

### Perpustakaan Service (REST XML - Port 6000)

| Method | Endpoint | Deskripsi | Format |
|--------|----------|-----------|--------|
| GET | `/api/anggota` | Lihat semua anggota | JSON |
| POST | `/api/anggota` | Daftar anggota baru | XML |

**Contoh Payload POST (XML):**
```xml
<?xml version="1.0"?>
<anggota>
  <student_id>1</student_id>
  <nama>Budi Santoso</nama>
</anggota>
```

### Integration Monitoring Service (REST - Port 7000)

| Method | Endpoint | Deskripsi | Format |
|--------|----------|-----------|--------|
| GET | `/status` | Status kesehatan integrasi & koneksi RabbitMQ | JSON |
| GET | `/logs` | Riwayat log integrasi real-time (EIP) | JSON |

---

## 🔄 Alur Integrasi End-to-End

```
1. User menambah mahasiswa baru via Client (browser)
        │
        ▼
2. Client mengirim GraphQL Mutation ke SIAKAD Backend
        │
        ▼
3. Backend menyimpan data ke MySQL
   dan mem-publish event "student.registered" ke RabbitMQ
        │
        ▼
4. Integration Service menerima event dari RabbitMQ
        │
        ▼
5. Content-Based Router mengarahkan ke handler yang sesuai
        │
        ▼
6. Canonical Data Model — transform ke format internal
        │
        ├──▶ 7a. Message Translator: CDM → JSON
        │         → Kirim ke Keuangan Service
        │         → Tagihan SPP otomatis dibuat
        │
        └──▶ 7b. Message Translator: CDM → XML
                  → Kirim ke Perpustakaan Service
                  → Anggota perpustakaan otomatis terdaftar
```

---

## 📁 Struktur Proyek

```
tugas-besar/
├── docker-compose.yml          # Orchestrasi semua service
├── README.md                   # Dokumentasi ini
│
├── backend/                    # Sistem 1: SIAKAD (GraphQL + MySQL)
│   ├── Dockerfile
│   ├── package.json
│   ├── app.js                  # Express + Apollo Server
│   ├── rabbitmq.js             # RabbitMQ publisher
│   ├── database/
│   │   ├── db.js               # MySQL connection pool
│   │   └── init.sql            # Schema + seed data
│   └── graphql/
│       ├── schema/typeDefs.js  # GraphQL schema
│       └── resolvers/studentResolver.js
│
├── keuangan/                   # Sistem 2: Keuangan (REST JSON + SQLite)
│   ├── Dockerfile
│   ├── package.json
│   └── app.js
│
├── perpustakaan/               # Sistem 3: Perpustakaan (REST XML + PostgreSQL)
│   ├── Dockerfile
│   ├── package.json
│   ├── app.js
│   └── init.sql
│
├── integration/                # Integration Layer (Microservice)
│   ├── Dockerfile
│   ├── package.json
│   └── app.js                  # Router, Translator, CDM, DLQ, Retry
│
└── client/                     # Frontend (Nginx + Static HTML/JS/CSS)
    ├── Dockerfile
    ├── nginx.conf
    ├── index.html
    ├── style.css
    └── script.js
```

---

## 🛠️ Teknologi yang Digunakan

| Komponen | Teknologi |
|----------|-----------|
| Runtime | Node.js 18 |
| SIAKAD API | Express + Apollo Server (GraphQL) |
| Keuangan API | Express (REST) |
| Perpustakaan API | Express (REST + XML) |
| Message Broker | RabbitMQ 3 (with Management UI) |
| Database 1 | MySQL 8.0 |
| Database 2 | SQLite 3 |
| Database 3 | PostgreSQL 15 |
| Reverse Proxy | Nginx |
| Containerization | Docker + Docker Compose |
| Format Data | JSON, XML, GraphQL |
