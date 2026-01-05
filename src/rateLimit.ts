import { RateLimiterMemory } from "rate-limiter-flexible";

export const httpLimiter = new RateLimiterMemory({
  points: 60,
  duration: 60
});
