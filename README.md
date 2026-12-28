# Slip and Label Merger
Merges UPS label PDFs and packing slip PDFs onto Uline S-23658 sheets. Everything runs in the browser.

## Run
    npm install
    npm run dev      # local
    npm test         # matching rules

## Deploy to Vercel
    npx vercel --prod
Or push to GitHub and import the repo at vercel.com. The Vite preset is detected automatically
(build `npm run build`, output `dist`).

## Printing
Set Scale to Custom: 100.
