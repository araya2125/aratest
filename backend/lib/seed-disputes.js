// Seed disputes covering each verdict, so the demo has content on first load.
// Each raw input is run through the same adjudicate() pipeline as live filings.
const seedInputs = [
  {
    id: 'FLP-1042',
    trader: '0x8a3f…c21b',
    market: 'BTC-PERP',
    liquidation_block_or_slot: 21874533,
    liquidation_ts: '2026-08-27T14:32:11Z',
    position_size: 84729,
    dex_oracle_price: 61180, // spikes well below the reference cluster (~63,290)
    true_price: 63290, // override fixture — reference cluster anchored here (no Surf call)
    fill_price: 63290,
    fill_size: 1.34,
    orderbookDepth: 54000, // ~64% of position → healthy book, isolates the oracle spike
  },
  {
    id: 'FLP-1043',
    trader: '0x1d77…9f04',
    market: 'ETH-PERP',
    liquidation_block_or_slot: 21874981,
    liquidation_ts: '2026-08-28T09:12:44Z',
    position_size: 152300,
    dex_oracle_price: 2447, // oracle in line with references
    true_price: 2447, // references cluster on the (correct) oracle price
    fill_price: 2402, // ~1.9% worse than best ref, thin book
    fill_size: 62.4,
    orderbookDepth: 41000, // ~27% of position → below depth threshold
  },
  {
    id: 'FLP-1044',
    trader: '0x9c02…4ab8',
    market: 'SOL-PERP',
    liquidation_block_or_slot: 21875220,
    liquidation_ts: '2026-08-28T22:05:03Z',
    position_size: 33500,
    dex_oracle_price: 168.4, // clean liquidation, everything in range
    true_price: 168.4,
    fill_price: 168.1,
    fill_size: 198,
    orderbookDepth: 28000, // ~84% depth → healthy
  },
]

module.exports = { seedInputs }
