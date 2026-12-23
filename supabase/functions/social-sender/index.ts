// Supabase Edge Function entry. Deploy with JWT checking off: the scheduled job sends its own secret instead.
import { handle } from './sender.js';
Deno.serve((request: Request) => handle(request, Deno.env.toObject()));
