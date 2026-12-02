import { handle } from '@/server/route-helpers';
import { PricesBody, pricesService } from '@/server/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  return handle(req, PricesBody, pricesService);
}
