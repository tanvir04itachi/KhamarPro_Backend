import { type Body, type SyncWorld } from './sync-world';

/** The stored figures of a farm must be what the movements and lots add up to (INV-04). */
export async function expectBooksBalance(
  world: SyncWorld,
  farmId: string,
  financeOf: (batchId: string) => Promise<Body>,
): Promise<void> {
  const where = { farmId };
  const [balances, moves, lots] = [
    await world.admin.stockBalance.findMany({ where }),
    await world.admin.stockMovement.groupBy({ by: ['itemId'], where, _sum: { qty: true, value: true } }),
    await world.admin.stockMovement.groupBy({ by: ['lotId'], where, _sum: { qty: true } }),
  ];
  for (const b of balances) {
    const sums = moves.find((m) => m.itemId === b.itemId)?._sum;
    expect([b.qtyOnHand.toFixed(3), b.value.toFixed(2)]).toEqual([
      sums?.qty?.toFixed(3) ?? '0.000',
      sums?.value?.toFixed(2) ?? '0.00',
    ]);
  }
  for (const lot of await world.admin.stockLot.findMany({ where })) {
    const sum = lots.find((l) => l.lotId === lot.id)?._sum.qty;
    expect(lot.qtyRemaining.toFixed(3)).toBe(sum?.toFixed(3));
  }
  for (const { id } of await world.admin.batch.findMany({ where })) {
    const stored = await world.admin.batchKpi.findUniqueOrThrow({ where: { batchId: id } });
    expect(stored.costToDate.toFixed(2)).toBe((await financeOf(id))['costToDate']);
  }
}
