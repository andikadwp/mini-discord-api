"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.httpLimiter = void 0;
const rate_limiter_flexible_1 = require("rate-limiter-flexible");
exports.httpLimiter = new rate_limiter_flexible_1.RateLimiterMemory({
    points: 60,
    duration: 60
});
