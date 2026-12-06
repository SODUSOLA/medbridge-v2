/** GET /api/health: confirms the MedBridge API layer is deployed. */
import { send } from './_lib/http.js';

export default function handler(req, res) {
  send(res, 200, { ok: true, service: 'medbridge-api', endpoints: ['/api/weather', '/api/who'], time: new Date().toISOString() });
}
