/** Public API of the inventory module (CodingStandards §3: other modules import only from here). */
export { type FeedItem, FeedStockService } from './services/feed-stock.service';
export { MedicineStockService, type StockItem, type TakenGoods } from './services/medicine-stock.service';
export { StockService } from './services/stock.service';
export { InventoryModule } from './inventory.module';
