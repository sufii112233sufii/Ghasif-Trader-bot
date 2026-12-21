# Ghasif Trader Bot (`Ghasif Live Signal`)

Multi-pair trading signal analyzer Android app (Vite + Capacitor) modeled after Quotex Demo Trade's pair list and the Ghost Live Signal interface.

## Features

- **58+ Pairs Across 4 Categories:** All `CURRENCIES` from the Quotex pair list (`USD/EGP (OTC)`, `USD/BRL (OTC)`, `USD/PKR (OTC)`, `EUR/USD`, `GBP/USD`, etc.), `CRYPTO` (`Cosmos (OTC)`, `BTC/USD`, `ETH/USD`, `SOL/USD`, etc.), `COMMODITIES`, and `STOCKS`.
- **Technical Signal Engine:** Computes **EMA(9/21)**, **RSI(14)**, **MACD(12, 26, 9)**, **Bollinger Bands(20, 2)**, and candlestick momentum to output:
  - **Direction:** `BUY` (`GO FOR UP`) or `SELL` (`GO FOR DOWN`)
  - **Recommended Duration:** Auto-selected (`1 min`, `2 min`, `3 min`, `5 min`) or manual (`30s` – `5m`)
  - **Entry Time & Confidence %**
- **All-Panel Scanner (`Scan All`):** Scans all pairs and ranks them by signal confidence with entry time and duration.
- **Transparent Data Feeds:** Uses live Binance public klines for Crypto and public FX spot rates for standard FX pairs (`LIVE`), while proprietary OTC / Commodities / Stocks pairs are clearly badged as `SIMULATED OTC`.
- **Bottom Signal Warning Note:** Always displays a risk and Demo-testing disclaimer at the bottom of the signal screen.

## Run Locally

```bash
pnpm install
pnpm test
pnpm dev
```

## Android APK Build

Pushing to `main` automatically runs `.github/workflows/android-apk.yml` and publishes `ghasif-trader-bot-v1.0.0.apk` to **GitHub Releases**.
