import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../env.js';
import { fail, invalid, ok } from '../reply.js';
import { askCopilot } from '../services/copilot.js';

/**
 * Ask the copilot about anything this system did.
 *
 * Its tools are read-only by construction, so this route cannot move money
 * however it is prompted. See services/copilot.ts.
 */

const AskBody = z.object({
  question: z.string().min(1).max(2_000),
  /** Prior turns, so a follow-up like "and the one before it?" works. */
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8_000),
      }),
    )
    .max(20)
    .optional(),
});

export async function copilotRoutes(app: FastifyInstance) {
  app.post('/api/v1/copilot/ask', async (req, reply) => {
    const body = AskBody.safeParse(req.body);
    if (!body.success) return invalid(reply, body.error, 'Ask a question of 1 to 2,000 characters.');

    if (env.USE_FIXTURES) {
      return ok(reply, {
        answer:
          'The copilot needs a live database and a model key; this server is ' +
          'answering from fixtures.',
        steps: [],
      });
    }

    try {
      const { answer, steps } = await askCopilot(body.data.question, body.data.history ?? []);
      return ok(reply, { answer, steps });
    } catch (e) {
      const message = (e as Error).message;
      // A missing key is a configuration problem, not a bad request: say which.
      if (message.includes('OPENAI_API_KEY')) {
        return fail(
          reply,
          503,
          'LLM_NOT_CONFIGURED',
          'The copilot needs OPENAI_API_KEY set on the API.',
        );
      }
      return fail(reply, 502, 'COPILOT_FAILED', message);
    }
  });
}
