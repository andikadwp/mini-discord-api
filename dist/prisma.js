"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prisma = void 0;
const client_1 = require("@prisma/client");
const adapter_libsql_1 = require("@prisma/adapter-libsql");
const url = process.env.DATABASE_URL || "file:./dev.db";
const adapter = new adapter_libsql_1.PrismaLibSql({ url });
exports.prisma = new client_1.PrismaClient({ adapter });
