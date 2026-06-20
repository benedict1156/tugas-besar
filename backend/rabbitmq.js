const amqp = require("amqplib");

let channel = null;

async function connectRabbitMQ() {
  try {
    const amqpUrl = process.env.RABBITMQ_URL || "amqp://localhost:5672";
    const connection = await amqp.connect(amqpUrl);
    channel = await connection.createChannel();
    await channel.assertQueue("student.events", { durable: true });
    console.log("Terhubung ke RabbitMQ di", amqpUrl);
  } catch (error) {
    console.error("Gagal terhubung ke RabbitMQ:", error.message);
    // Retry connection after 5s
    setTimeout(connectRabbitMQ, 5000);
  }
}

function publishStudentEvent(eventData) {
  if (channel) {
    channel.sendToQueue(
      "student.events",
      Buffer.from(JSON.stringify(eventData)),
      { persistent: true }
    );
    console.log("Pesan dipublish ke RabbitMQ:", eventData);
  } else {
    console.warn("Koneksi RabbitMQ belum siap. Pesan tidak terkirim.");
  }
}

module.exports = {
  connectRabbitMQ,
  publishStudentEvent,
};
