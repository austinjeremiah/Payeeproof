const SYSTEM = `You extract structured fields from a supplier invoice.
Return ONLY a JSON object, no prose, no markdown fence.

Schema:
{
  "invoiceNumber": string | null,
  "supplierName":  string | null,
  "amount":        string | null,   // as printed, e.g. "5,000.00"
  "currency":      string | null,   // ISO-ish: USD, EUR, USDC, EURC
  "beneficiary":   string | null,   // Stellar address: 56 chars, starts G or C
  "dueDate":       string | null,   // ISO 8601 date
  "confidence":    number           // 0..1, your own honest estimate
}

Rules:
- "beneficiary" must be a Stellar public key (G...) or contract (C...), 56 chars.
  If the document shows an IBAN, a bank account, or anything else, return null.
- Never invent a value. null is always better than a guess.
- "amount" is the TOTAL PAYABLE, not a subtotal or a line item.
- If several addresses appear, choose the one labelled as the payment or
  remittance destination.`;

export interface LlmExtraction {
  invoiceNumber?: string | null;
  supplierName?: string | null;
  amount?: string | null;
  currency?: string | null;
  beneficiary?: string | null;
  dueDate?: string | null;
  confidence?: number;
}

/**
 * Optional by design. No API key, a rate limit or a bad response must not stop
 * an invoice being screened — the regex backstop carries the security-critical
 * field. Callers treat a throw as "continue on regex only".
 */
export async function extractFields(rawText: string): Promise<LlmExtraction> {
  const apiKey = process.env.LLM_API_KEY;
  const baseUrl = process.env.LLM_BASE_URL ?? 'https://api.anthropic.com';
  const model = process.env.LLM_MODEL ?? 'claude-sonnet-4-5';
  if (!apiKey) throw new Error('LLM_API_KEY not set');

  const res = await fetch(`${baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      system: SYSTEM,
      messages: [{ role: 'user', content: rawText.slice(0, 24_000) }],
    }),
  });

  if (!res.ok) throw new Error(`LLM ${res.status}: ${await res.text()}`);
  const body = (await res.json()) as { content?: Array<{ text?: string }> };
  const text = body.content?.[0]?.text ?? '';
  return parseLlmJson(text);
}

/** Models sometimes wrap JSON in a fence despite being told not to. */
export function parseLlmJson(text: string): LlmExtraction {
  const cleaned = text
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('no JSON object in LLM response');
  return JSON.parse(cleaned.slice(start, end + 1)) as LlmExtraction;
}
