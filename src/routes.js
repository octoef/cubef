import { randomUUID } from 'node:crypto';

export function registerRoutes(app) {
  const db = app.db;

  const insertStmt = db.prepare(
    'INSERT INTO solves (id, created_at, scramble, solution, time_ms, cube_model, cross_ms, f2l_ms, oll_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const getStmt = db.prepare('SELECT * FROM solves WHERE id = ?');

  const phaseField = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

  app.post('/api/solves', async (req, reply) => {
    const { scramble, solution, time_ms, cube_model, cross_ms, f2l_ms, oll_ms } = req.body ?? {};
    if (typeof scramble !== 'string' || !scramble) return reply.code(400).send({ error: 'scramble required' });
    if (!Array.isArray(solution)) return reply.code(400).send({ error: 'solution must be an array' });
    if (!Number.isInteger(time_ms) || time_ms < 0) return reply.code(400).send({ error: 'time_ms must be a non-negative integer' });

    const id = randomUUID();
    const created_at = Date.now();
    insertStmt.run(
      id, created_at, scramble, JSON.stringify(solution), time_ms, cube_model ?? null,
      phaseField(cross_ms), phaseField(f2l_ms), phaseField(oll_ms),
    );
    return reply.code(201).send({ id, created_at });
  });

  app.get('/api/solves/:id', async (req, reply) => {
    const row = getStmt.get(req.params.id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    row.solution = JSON.parse(row.solution);
    return row;
  });

  app.get('/api/health', () => ({ status: 'ok', ts: new Date().toISOString() }));
}
