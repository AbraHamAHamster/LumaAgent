# LUMA

![LUMA · Solana model tracker](site/card.png)

A small language model for Solana, trained from scratch and runnable in a browser. Open **Open LUMA** to try a question or switch to **Raw** for verse completion. Click a generated word to see the probability distribution and context that produced it. No wallet or external inference service is needed.

**Release status** · This is a browser test. The tracker checks the actual 65 packed pieces locally with SHA-256. Solana Mainnet’s current slot is shown separately when available. No on-chain publication is claimed. The website reads slots from PublicNode. Prompts stay in the tab.

## Wallets

The wallet panel connects to a visitor's own Phantom or Solflare account. A visitor without a wallet can follow the official provider link to create one. The public address and QR code identify the connected account. The browser asks PublicNode for its mainnet balance. Check the address against the wallet before receiving SOL. LUMA does not request a signature, create transactions in the browser, hold keys, or require a deposit.

## What the model does

- 14,893 parameters, 401 vocabulary entries, four input positions, int8 weights.
- 218 original lines of verse and 25 short training answers. This is a limited experiment with memorization, not a general question-answering service.
- Chat matches a prompt to a known topic by keywords. The neural model generates one word at a time with a topic ID and three prior words. Raw mode uses four preceding words.
- Adjust temperature, top-p, repetition penalty, maximum length and seed. Try `/help`, `/raw`, `/chat`, `/again`, `/seed 42`, `/seed random` and `/new`.
- The signed 8-bit binary layout and training instructions are in [model/SPEC.md](model/SPEC.md).

## Run the site

The complete static site lives in [site/](site/). Serve that directory at the root of a host with HTTPS or use localhost for Web Crypto.

```sh
python3 -m http.server 3000 --directory site
```

Open http://localhost:3000/ or http://localhost:3000/#terminal. No package installation is required for static hosting. The offline completion page at model/run.html accepts model/weights.bin and model/vocab.txt together.

## Rebuild and test

Use Node 24.22 or later and npm. Python with NumPy 2.3.5 is only needed for retraining. The Node server supports /live and /terminal as well as the static interface. Install the zip command if using its local archive endpoint.

```sh
npm ci --ignore-scripts
python3 model/train.py
npm run pack
npm test
npm start
```

Packing refreshes release/ and site/files/. The tests check all topic answers, the raw decoder, static downloads, reconstruction of every archived file, tamper detection and a full 75-transaction rehearsal in a local Solana VM.

## Optional Mainnet publisher

The web page cannot submit transactions. The separate tools/write.mjs command checks the Mainnet genesis hash and requires an explicit send flag. It uses five zero-supply Token-2022 mints with fixed metadata pointers. Each account holds 13 numbered pieces. No tokens are issued. Each metadata field contains actual packed bytes. The first account links the other four. The packer uses Brotli for model and source files, gzip for the manifest and a seven-bit transport encoding with zero escaped as U+0080. The 65 pieces include weights, vocabulary, both training sets, inference and training code, tests, publishing tools, website source and the manifest. The social card, QR library, fonts, licenses, npm lockfile, generated receipts and README are distribution extras.

The separate CLI publisher is for an operator who deliberately chooses to publish. Mainnet publication costs real SOL. Do not use a visitor wallet. The --estimate option only reads account state and prints an estimate. The publisher requires an explicit flag, exact manifest root and operator budget. The network rent deposits become permanently locked when all five accounts are sealed. Do not run it without reviewing the code and cost. Never commit a keypair. No mainnet publication has been made as part of this website.

The Node server watches release/network.json for the publisher's public receipts and can load a completed release from Mainnet. A static deployment always runs browser verification against its packaged release.

To independently verify and recover a locked Mainnet archive, obtain the first mint address and trusted root hash independently. Use a new destination directory and review restored code before running it.

```sh
npm run verify -- FIRST_MINT MANIFEST_SHA256 ../restored
```

Inspired by the [Brok tracker](https://brok.agenc.ag/live) and [browser test](https://x.com/tetsuoai/status/2132794473746928122). LUMA is an independent project. Licenses for Inter, IBM Plex Mono and the QR code generator are in site/.
