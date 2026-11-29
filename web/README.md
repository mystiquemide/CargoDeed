# CargoDeed web app

Reads CargoDeed straight from the QoreChain testnet: a deed explorer, an in-browser document verifier and the end-to-end proof runs. No backend and no keys: every value comes from the chain's public EVM RPC and REST API, or from the proof logs in `../demo/proof`.

```sh
pnpm install
pnpm dev      # http://localhost:5173
pnpm build    # static site in dist/
```

| Route | What it does |
|---|---|
| `/` | The product, with a live deed and live testnet figures |
| `/explorer` | Look up a deed by number or bill of lading on any CargoDeed contract: holder, status, sealed-documents hash and every transaction |
| `/verify` | Drop a `.qoreseal` envelope: its SHA-256 is computed in the browser and matched against the deeds on chain |
| `/proof` | Each end-to-end testnet run, step by step, with the attacks the contract refused |
