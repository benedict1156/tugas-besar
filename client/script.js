// ══════════════════════════════════════════════════════════
//  DYNAMIC ENDPOINTS (Nginx proxy or direct local fallback)
// ══════════════════════════════════════════════════════════
const SIAKAD_API = window.location.port === "8080" ? "/graphql" : "http://localhost:4000/graphql";
const KEUANGAN_API = window.location.port === "8080" ? "/api/keuangan/tagihan" : "http://localhost:5000/api/tagihan";
const PERPUSTAKAAN_API = window.location.port === "8080" ? "/api/perpustakaan/anggota" : "http://localhost:6000/api/anggota";
const INTEGRATION_API = window.location.port === "8080" ? "/api/integration" : "http://localhost:7000";

// State to keep track of logs to avoid drawing duplicate entries in console
let lastLoggedTime = "";

// ══════════════════════════════════════════════════════════
//  GRAPHQL REQUEST HELPER
// ══════════════════════════════════════════════════════════
async function graphqlRequest(query, variables = {}) {
  const response = await fetch(SIAKAD_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const data = await response.json();
  if (data.errors) throw new Error(data.errors[0].message);
  return data.data;
}

// ══════════════════════════════════════════════════════════
//  HEALTH MONITOR & CONNECTION STATUS
// ══════════════════════════════════════════════════════════
function setStatus(elementId, isOnline) {
  const el = document.getElementById(elementId);
  if (!el) return;
  if (isOnline) {
    el.classList.add("online");
    el.classList.remove("offline");
  } else {
    el.classList.add("offline");
    el.classList.remove("online");
  }
}

async function checkHealth() {
  // 1. Check SIAKAD (GraphQL)
  try {
    const query = "{ students { id } }";
    await graphqlRequest(query);
    setStatus("status-siakad", true);
  } catch (e) {
    setStatus("status-siakad", false);
  }

  // 2. Check Keuangan
  try {
    const res = await fetch(KEUANGAN_API);
    if (res.ok) setStatus("status-keuangan", true);
    else setStatus("status-keuangan", false);
  } catch (e) {
    setStatus("status-keuangan", false);
  }

  // 3. Check Perpustakaan
  try {
    const res = await fetch(PERPUSTAKAAN_API);
    if (res.ok) setStatus("status-perpustakaan", true);
    else setStatus("status-perpustakaan", false);
  } catch (e) {
    setStatus("status-perpustakaan", false);
  }

  // 4. Check Integration & RabbitMQ
  try {
    const res = await fetch(`${INTEGRATION_API}/status`);
    if (res.ok) {
      const data = await res.json();
      setStatus("status-integration", true);
      setStatus("status-rabbitmq", data.rabbitmq === "connected");
      
      // Update message counter on bottom console
      document.getElementById("processed-counter").textContent = `Pesan Diproses: ${data.processedCount || 0}`;
    } else {
      setStatus("status-integration", false);
      setStatus("status-rabbitmq", false);
    }
  } catch (e) {
    setStatus("status-integration", false);
    setStatus("status-rabbitmq", false);
  }
}

// ══════════════════════════════════════════════════════════
//  LOAD DATA: SIAKAD (MySQL)
// ══════════════════════════════════════════════════════════
async function loadStudents() {
  const query = `
    query {
      students {
        id
        nama
        jurusan
        semester
      }
    }
  `;

  try {
    const data = await graphqlRequest(query);
    renderStudentTable(data.students);
  } catch (err) {
    console.error("Gagal memuat data mahasiswa:", err);
    document.getElementById("student-list").innerHTML = `
      <tr>
        <td colspan="5" style="text-align:center; color: var(--danger)">
          Gagal terhubung ke SIAKAD
        </td>
      </tr>`;
  }
}

function renderStudentTable(students) {
  const tbody = document.getElementById("student-list");
  tbody.innerHTML = "";

  if (students.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center">Tidak ada data mahasiswa</td></tr>`;
    return;
  }

  students.forEach((s) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${s.id}</strong></td>
      <td>${s.nama}</td>
      <td>${s.jurusan}</td>
      <td style="text-align: center">${s.semester}</td>
      <td>
        <button class="btn-edit" onclick="openEditModal(${s.id}, '${s.nama.replace(/'/g, "\\'")}', '${s.jurusan.replace(/'/g, "\\'")}', ${s.semester})">✏️</button>
        <button class="btn-delete" onclick="deleteStudent(${s.id})">🗑️</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

// ══════════════════════════════════════════════════════════
//  LOAD DATA: KEUANGAN (SQLite)
// ══════════════════════════════════════════════════════════
async function loadBilling() {
  try {
    const response = await fetch(KEUANGAN_API);
    if (!response.ok) throw new Error("Server error");
    const bills = await response.json();
    renderBillingTable(bills);
  } catch (err) {
    console.error("Gagal memuat tagihan Keuangan:", err);
    document.getElementById("billing-list").innerHTML = `
      <tr>
        <td colspan="4" style="text-align:center; color: var(--danger)">
          Gagal memuat data Keuangan
        </td>
      </tr>`;
  }
}

function renderBillingTable(bills) {
  const tbody = document.getElementById("billing-list");
  tbody.innerHTML = "";

  if (bills.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color: var(--text-muted)">Belum ada tagihan SPP dibuat</td></tr>`;
    return;
  }

  bills.forEach((b) => {
    const formattedJumlah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(b.jumlah);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${b.student_id}</strong></td>
      <td>${b.nama}</td>
      <td>${formattedJumlah}</td>
      <td><span class="status-badge status-unpaid">${b.status}</span></td>
    `;
    tbody.appendChild(tr);
  });
}

// ══════════════════════════════════════════════════════════
//  LOAD DATA: PERPUSTAKAAN (PostgreSQL)
// ══════════════════════════════════════════════════════════
async function loadLibrary() {
  try {
    const response = await fetch(PERPUSTAKAAN_API);
    if (!response.ok) throw new Error("Server error");
    const members = await response.json();
    renderLibraryTable(members);
  } catch (err) {
    console.error("Gagal memuat anggota perpustakaan:", err);
    document.getElementById("library-list").innerHTML = `
      <tr>
        <td colspan="3" style="text-align:center; color: var(--danger)">
          Gagal memuat data Perpustakaan
        </td>
      </tr>`;
  }
}

function renderLibraryTable(members) {
  const tbody = document.getElementById("library-list");
  tbody.innerHTML = "";

  if (members.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" style="text-align:center; color: var(--text-muted)">Belum ada anggota perpustakaan terdaftar</td></tr>`;
    return;
  }

  members.forEach((m) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${m.student_id}</strong></td>
      <td>${m.nama}</td>
      <td><span class="status-badge status-active">${m.status_keanggotaan}</span></td>
    `;
    tbody.appendChild(tr);
  });
}

// ══════════════════════════════════════════════════════════
//  LOAD DATA: INTEGRATION LOGS
// ══════════════════════════════════════════════════════════
async function loadIntegrationLogs() {
  try {
    const response = await fetch(`${INTEGRATION_API}/logs`);
    if (!response.ok) return;
    const logs = await response.json();
    
    const consoleDiv = document.getElementById("console-logs");
    
    // Clear out placeholder or reset
    if (logs.length === 0 && consoleDiv.children.length <= 1) {
      return;
    }
    
    // Process new logs
    logs.forEach(log => {
      const logKey = `${log.timestamp}-${log.message}`;
      // Basic check: if this timestamp/message combination hasn't been rendered yet, add it
      if (logKey > lastLoggedTime) {
        const line = document.createElement("div");
        let className = "console-line";
        
        if (log.level === "ERROR") className += " error-line";
        else if (log.level === "WARN") className += " warn-line";
        else if (log.level === "INFO") className += " info-line";
        
        // Pretty print timestamp and data if any
        const time = log.timestamp.split('T')[1].slice(0, 8);
        let detailString = "";
        if (log.data) {
          detailString = `\n  └─ Payload: ${JSON.stringify(log.data)}`;
        }
        
        line.className = className;
        line.innerText = `[${time}] [${log.level}] ${log.message}${detailString}`;
        consoleDiv.appendChild(line);
        
        // Auto scroll console
        consoleDiv.scrollTop = consoleDiv.scrollHeight;
        
        lastLoggedTime = logKey;
      }
    });
  } catch (err) {
    // Sliently fail logs retrieval if integration service is down
  }
}

// Clear Console Action
document.getElementById("btn-clear-logs").addEventListener("click", () => {
  const consoleDiv = document.getElementById("console-logs");
  consoleDiv.innerHTML = `<div class="console-line system-line">[SYSTEM] Console log dibersihkan. Menunggu event baru...</div>`;
  // Reset logs checkpoint
  lastLoggedTime = new Date().toISOString();
});

// ══════════════════════════════════════════════════════════
//  FORM ACTIONS (Dafrat, Edit, Hapus)
// ══════════════════════════════════════════════════════════
document.getElementById("form-add").addEventListener("submit", async (e) => {
  e.preventDefault();

  const nama = document.getElementById("nama").value.trim();
  const jurusan = document.getElementById("jurusan").value.trim();
  const semester = parseInt(document.getElementById("semester").value);

  const mutation = `
    mutation AddStudent($nama: String!, $jurusan: String!, $semester: Int!) {
      addStudent(nama: $nama, jurusan: $jurusan, semester: $semester) {
        id
        nama
      }
    }
  `;

  try {
    await graphqlRequest(mutation, { nama, jurusan, semester });
    showToast("message", "🎉 Mahasiswa baru berhasil ditambahkan!", false);
    e.target.reset();
    
    // Instant refresh
    loadStudents();
    setTimeout(() => {
      loadBilling();
      loadLibrary();
      loadIntegrationLogs();
    }, 1500); // Give the event queue a second to sync
  } catch (err) {
    showToast("message", "❌ Gagal mendaftarkan mahasiswa: " + err.message, true);
  }
});

function openEditModal(id, nama, jurusan, semester) {
  document.getElementById("edit-id").value = id;
  document.getElementById("edit-nama").value = nama;
  document.getElementById("edit-jurusan").value = jurusan;
  document.getElementById("edit-semester").value = semester;

  document.getElementById("modal-overlay").style.display = "flex";
}

function closeModal() {
  document.getElementById("modal-overlay").style.display = "none";
  document.getElementById("message-edit").textContent = "";
}

// Close modal if clicked outside
document.getElementById("modal-overlay").addEventListener("click", function (e) {
  if (e.target === this) closeModal();
});

document.getElementById("form-edit").addEventListener("submit", async (e) => {
  e.preventDefault();

  const id = document.getElementById("edit-id").value;
  const nama = document.getElementById("edit-nama").value.trim();
  const jurusan = document.getElementById("edit-jurusan").value.trim();
  const semester = parseInt(document.getElementById("edit-semester").value);

  const mutation = `
    mutation UpdateStudent($id: ID!, $nama: String, $jurusan: String, $semester: Int) {
      updateStudent(id: $id, nama: $nama, jurusan: $jurusan, semester: $semester) {
        id
        nama
      }
    }
  `;

  try {
    await graphqlRequest(mutation, { id: String(id), nama, jurusan, semester });
    showToast("message-edit", "✅ Data mahasiswa sukses diperbarui!", false);
    setTimeout(() => {
      closeModal();
      loadStudents();
    }, 1000);
  } catch (err) {
    showToast("message-edit", "❌ Gagal memperbarui data: " + err.message, true);
  }
});

async function deleteStudent(id) {
  if (!confirm(`Apakah Anda yakin ingin menghapus mahasiswa ID ${id}?`)) return;

  const mutation = `
    mutation DeleteStudent($id: ID!) {
      deleteStudent(id: $id)
    }
  `;

  try {
    const data = await graphqlRequest(mutation, { id: String(id) });
    showToast("message", "🗑️ " + data.deleteStudent, false);
    loadStudents();
  } catch (err) {
    showToast("message", "❌ Gagal menghapus mahasiswa: " + err.message, true);
  }
}

// ══════════════════════════════════════════════════════════
//  HELPERS & INITIALIZATION
// ══════════════════════════════════════════════════════════
function showToast(elementId, msg, isError = false) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.textContent = msg;
  el.style.color = isError ? "var(--danger)" : "var(--success)";
  setTimeout(() => (el.textContent = ""), 4000);
}

// Set log checkpoint upon page loading
lastLoggedTime = new Date().toISOString();

// Start periodic checks & syncing
checkHealth();
loadStudents();
loadBilling();
loadLibrary();
loadIntegrationLogs();

// Set intervals for real-time polling
setInterval(checkHealth, 3000);
setInterval(loadIntegrationLogs, 2500);
setInterval(loadBilling, 4000);
setInterval(loadLibrary, 4000);
setInterval(loadStudents, 6000); // Polling students slightly slower