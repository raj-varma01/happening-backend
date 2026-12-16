process.env.NODE_ENV = "test";
process.env.PORT = "3000";
process.env.DATABASE_URL = "postgresql://test-user:test-password@localhost/test";
process.env.JWT_SECRET = "test-only-jwt-secret-with-at-least-32-characters";
process.env.CORS_ORIGINS = "http://allowed.example.test";
