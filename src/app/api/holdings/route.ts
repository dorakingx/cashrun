import { handle } from '@/server/route-helpers';
import { HoldingsBody, holdingsService } from '@/server/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  return handle(req, HoldingsBody, holdingsService);
}
