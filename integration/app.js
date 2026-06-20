const amqp = require('amqplib');
const axios = require('axios');
const express = require('express');
const { create } = require('xmlbuilder2');

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost:5672';
const KEUANGAN_URL = process.env.KEUANGAN_URL || 'http://localhost:5000/api/tagihan';
const PERPUSTAKAAN_URL = process.env.PERPUSTAKAAN_URL || 'http://localhost:6000/api/anggota';
const WEBHOOK_PORT = process.env.WEBHOOK_PORT || 7000;

// Memory storage for integration activity logs
const integrationLogs = [];
let rabbitmqStatus = 'disconnected';
let processedCount = 0;

// ══════════════════════════════════════════════════════════════
//  STRUCTURED LOGGING & MONITORING
// ══════════════════════════════════════════════════════════════
function log(level, message, data = null) {
    const entry = {
        timestamp: new Date().toISOString(),
        service: 'integration-service',
        level,
        message,
    };
    if (data) entry.data = data;
    
    // Print to console (Docker standard log collection)
    console.log(JSON.stringify(entry));
    
    // Save to memory logs for dashboard visualization
    integrationLogs.push(entry);
    if (integrationLogs.length > 50) {
        integrationLogs.shift();
    }
}

// ══════════════════════════════════════════════════════════════
//  CANONICAL DATA MODEL (CDM)
//  Format pertukaran internal yang konsisten antar semua sistem
// ══════════════════════════════════════════════════════════════
function toCanonicalModel(eventData) {
    const student = eventData.data;
    return {
        canonicalId: `STU-${student.id}`,
        source: 'SIAKAD',
        timestamp: eventData.timestamp || new Date().toISOString(),
        eventType: eventData.event,
        entity: {
            id: parseInt(student.id, 10),
            fullName: student.nama,
            department: student.jurusan || null,
            semester: student.semester || null,
        }
    };
}

// ══════════════════════════════════════════════════════════════
//  MESSAGE TRANSLATOR: CDM → Keuangan (JSON)
// ══════════════════════════════════════════════════════════════
function translateToKeuangan(canonical) {
    return {
        student_id: canonical.entity.id,
        nama: canonical.entity.fullName,
        jumlah: 5000000  // Tagihan SPP default
    };
}

// ══════════════════════════════════════════════════════════════
//  MESSAGE TRANSLATOR: CDM → Perpustakaan (XML)
// ══════════════════════════════════════════════════════════════
function translateToPerpustakaan(canonical) {
    const xmlDoc = create({ version: '1.0' })
        .ele('anggota')
            .ele('student_id').txt(String(canonical.entity.id)).up()
            .ele('nama').txt(canonical.entity.fullName).up()
        .up();
    return xmlDoc.end({ prettyPrint: true });
}

// ══════════════════════════════════════════════════════════════
//  IDEMPOTENCY TRACKER
//  Mencegah duplikat pemrosesan pesan yang sama
// ══════════════════════════════════════════════════════════════
const processedMessages = new Set();

function isAlreadyProcessed(messageId) {
    if (processedMessages.has(messageId)) {
        log('WARN', `Pesan duplikat terdeteksi: ${messageId}. Mengabaikan pesan.`);
        return true;
    }
    processedMessages.add(messageId);
    processedCount++;
    if (processedMessages.size > 1000) {
        const first = processedMessages.values().next().value;
        processedMessages.delete(first);
    }
    return false;
}

// ══════════════════════════════════════════════════════════════
//  CONTENT-BASED ROUTER
//  Mengarahkan pesan ke handler yang sesuai berdasarkan event type
// ══════════════════════════════════════════════════════════════
const eventHandlers = {
    'student.registered': handleStudentRegistered,
    'student.updated': handleStudentUpdated,
    'student.deleted': handleStudentDeleted, // Support student deletion sync if needed
};

async function routeMessage(eventData) {
    const handler = eventHandlers[eventData.event];
    if (handler) {
        log('INFO', `[ROUTER] Mengarahkan event '${eventData.event}' ke handler terkait.`);
        await handler(eventData);
    } else {
        log('WARN', `[ROUTER] Tidak ditemukan handler untuk tipe event: ${eventData.event}`);
    }
}

// ══════════════════════════════════════════════════════════════
//  EVENT HANDLERS
// ══════════════════════════════════════════════════════════════
async function handleStudentRegistered(eventData) {
    const canonical = toCanonicalModel(eventData);
    log('INFO', '[CDM] Mentransformasikan payload ke Canonical Data Model (CDM)', canonical);

    // 1. Kirim ke Keuangan (JSON via REST API)
    try {
        const keuanganPayload = translateToKeuangan(canonical);
        log('INFO', '[TRANSLATOR] Menerjemahkan CDM ke format JSON Keuangan', keuanganPayload);
        await axios.post(KEUANGAN_URL, keuanganPayload);
        log('INFO', '[ADAPTER] ✅ Sukses sinkronisasi data ke Sistem Keuangan');
    } catch (err) {
        log('ERROR', `[ADAPTER] ❌ Gagal sinkronisasi ke Sistem Keuangan: ${err.message}`);
        throw err; // Trigger retry logic
    }

    // 2. Kirim ke Perpustakaan (XML via REST API)
    try {
        const xmlPayload = translateToPerpustakaan(canonical);
        log('INFO', '[TRANSLATOR] Menerjemahkan CDM ke format XML Perpustakaan', { xml: xmlPayload.replace(/\n/g, '') });
        await axios.post(PERPUSTAKAAN_URL, xmlPayload, {
            headers: { 'Content-Type': 'application/xml' }
        });
        log('INFO', '[ADAPTER] ✅ Sukses sinkronisasi data ke Sistem Perpustakaan');
    } catch (err) {
        log('ERROR', `[ADAPTER] ❌ Gagal sinkronisasi ke Sistem Perpustakaan: ${err.message}`);
        throw err; // Trigger retry logic
    }
}

async function handleStudentUpdated(eventData) {
    const canonical = toCanonicalModel(eventData);
    log('INFO', '[CDM] Student update event terdeteksi di CDM', canonical);
    // update logic can be extended here if needed
}

async function handleStudentDeleted(eventData) {
    const canonical = toCanonicalModel(eventData);
    log('INFO', '[CDM] Student delete event terdeteksi di CDM', canonical);
}

// ══════════════════════════════════════════════════════════════
//  DEAD LETTER QUEUE (DLQ) & RETRY LOGIC (EIP)
// ══════════════════════════════════════════════════════════════
const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 3000, 5000];

async function startRabbitMQMode() {
    try {
        log('INFO', `Mencoba menghubungkan ke RabbitMQ di: ${RABBITMQ_URL}`);
        const connection = await amqp.connect(RABBITMQ_URL);
        const channel = await connection.createChannel();
        
        rabbitmqStatus = 'connected';
        log('INFO', '✅ Berhasil terhubung ke RabbitMQ');

        const dlxExchange = 'student.dlx';
        const dlqQueue = 'student.events.dlq';
        const mainQueue = 'student.events';

        // Setup DLX & DLQ
        await channel.assertExchange(dlxExchange, 'fanout', { durable: true });
        await channel.assertQueue(dlqQueue, { durable: true });
        await channel.bindQueue(dlqQueue, dlxExchange, '');

        // Setup Main Queue pointing to DLX
        await channel.assertQueue(mainQueue, {
            durable: true,
            arguments: {
                'x-dead-letter-exchange': dlxExchange,
            }
        });

        await channel.prefetch(1);
        log('INFO', `Menunggu pesan masuk di queue '${mainQueue}'...`);

        channel.consume(mainQueue, async (msg) => {
            if (msg === null) return;

            const content = msg.content.toString();
            const headers = msg.properties.headers || {};
            const retryCount = headers['x-retry-count'] || 0;

            log('INFO', `📥 Menerima event dari queue (Percobaan retry: ${retryCount})`);

            try {
                const eventData = JSON.parse(content);
                const messageId = `${eventData.event}-${eventData.data?.id}-${eventData.timestamp}`;

                // Idempotency check
                if (isAlreadyProcessed(messageId)) {
                    channel.ack(msg);
                    return;
                }

                // Route message to adapters
                await routeMessage(eventData);
                channel.ack(msg);
                log('INFO', '✅ Pesan diproses dengan sukses dan di-acknowledge.');

            } catch (err) {
                log('ERROR', `Gagal memproses pesan: ${err.message}`);

                if (retryCount < MAX_RETRIES) {
                    const delay = RETRY_DELAYS[retryCount] || 5000;
                    log('WARN', `Menjadwalkan retry ${retryCount + 1}/${MAX_RETRIES} dalam ${delay}ms...`);

                    setTimeout(() => {
                        channel.sendToQueue(mainQueue, msg.content, {
                            persistent: true,
                            headers: { ...headers, 'x-retry-count': retryCount + 1 }
                        });
                        channel.ack(msg);
                    }, delay);

                } else {
                    log('ERROR', `Batas percobaan (${MAX_RETRIES}) terlampaui. Mengirim pesan ke Dead Letter Queue (DLQ).`);
                    // nack with requeue=false pushes to DLX (which routes to DLQ)
                    channel.nack(msg, false, false);
                }
            }
        });

        // Listen for DLQ messages to log them
        channel.consume(dlqQueue, (msg) => {
            if (msg === null) return;
            log('ERROR', '[DLQ ALERT] Pesan dialihkan ke Dead Letter Queue!', {
                content: msg.content.toString(),
                reason: 'Max retries exceeded'
            });
            channel.ack(msg);
        });

        connection.on('close', () => {
            rabbitmqStatus = 'disconnected';
            log('WARN', 'Koneksi ke RabbitMQ terputus. Menghubungkan kembali dalam 5 detik...');
            setTimeout(startRabbitMQMode, 5000);
        });

    } catch (error) {
        rabbitmqStatus = 'disconnected';
        log('ERROR', `Gagal menginisialisasi modul RabbitMQ: ${error.message}`);
        log('INFO', 'Mencoba kembali dalam 5 detik...');
        setTimeout(startRabbitMQMode, 5000);
    }
}

// ══════════════════════════════════════════════════════════════
//  HTTP SERVER (MONITORING & STATUS API)
// ══════════════════════════════════════════════════════════════
const app = express();
app.use(express.json());

// Enable CORS
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
    next();
});

// Endpoint status dashboard
app.get('/status', (req, res) => {
    res.json({
        service: 'integration-service',
        status: 'running',
        rabbitmq: rabbitmqStatus,
        processedCount: processedCount,
        timestamp: new Date().toISOString()
    });
});

// Endpoint untuk mengambil log aktivitas integrasi
app.get('/logs', (req, res) => {
    res.json(integrationLogs);
});

// Jalankan HTTP server untuk web dashboard/Nginx
app.listen(WEBHOOK_PORT, () => {
    log('INFO', `Web monitoring server berjalan di port ${WEBHOOK_PORT}`);
    log('INFO', `Status endpoint: http://localhost:${WEBHOOK_PORT}/status`);
    log('INFO', `Logs endpoint: http://localhost:${WEBHOOK_PORT}/logs`);
});

// Jalankan RabbitMQ consumer di background
startRabbitMQMode();
