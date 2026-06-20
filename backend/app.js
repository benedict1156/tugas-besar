const express = require("express");
const { ApolloServer } = require("apollo-server-express");
const typeDefs = require("./graphql/schema/typeDefs");
const studentResolver = require("./graphql/resolvers/studentResolver");
const { connectRabbitMQ } = require("./rabbitmq");

async function startServer() {
  const app = express();

  // Izinkan request dari client HTML (CORS)
  app.use((req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Headers", "Content-Type");
    next();
  });

  const server = new ApolloServer({
    typeDefs,
    resolvers: studentResolver,
  });

  await server.start();
  server.applyMiddleware({ app, path: "/graphql" });

  await connectRabbitMQ();

  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}/graphql`);
  });
}

startServer().catch((err) => {
  console.error("Gagal menjalankan server:", err);
});