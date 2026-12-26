// Jest ignores `testTimeout` inside a project entry (it is a global option), so each project sets it
// here. Integration tests create a database on the local PostgreSQL and apply migrations in beforeAll.
jest.setTimeout(120_000);
