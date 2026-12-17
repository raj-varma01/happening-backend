process.env.NODE_ENV = "test";
process.env.PORT = "3000";
process.env.DATABASE_URL = "postgresql://test-user:test-password@localhost/test";
process.env.JWT_SECRET = "test-only-jwt-secret-with-at-least-32-characters";
process.env.CORS_ORIGINS = "http://allowed.example.test";

// Keep limiter tests independent of local demo settings and inherited CI values.
process.env.LOGIN_RATE_LIMIT_WINDOW_MS = "900000";
process.env.LOGIN_RATE_LIMIT_MAX = "10";
process.env.REGISTER_RATE_LIMIT_WINDOW_MS = "3600000";
process.env.REGISTER_RATE_LIMIT_MAX = "5";
