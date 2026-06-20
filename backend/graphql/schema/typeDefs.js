const { gql } = require("apollo-server-express");

const typeDefs = gql`
  type Student {
    id: ID!
    nama: String!
    jurusan: String!
    semester: Int!
  }

  type Query {
    students: [Student!]!
    student(id: ID!): Student
  }

  type Mutation {
    addStudent(nama: String!, jurusan: String!, semester: Int!): Student!
    updateStudent(id: ID!, nama: String, jurusan: String, semester: Int): Student!
    deleteStudent(id: ID!): String!
  }
`;

module.exports = typeDefs;