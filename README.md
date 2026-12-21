# Ekonomi – PWA

En enkel app för privatekonomi som fungerar offline. All data sparas lokalt i webbläsaren (IndexedDB). Inget byggsteg, inga beroenden.

## Sidor
- **Översikt** – månadens inkomster, utgifter och budget, sex månaders historik, boendekostnad och kapitalprognos.
- **Hushåll** – personer och löner, lön efter skatt enligt Skatteverkets tekniska beskrivning (grundavdrag, jobbskatteavdrag, statlig skatt, pensionsavgift, ränteavdrag), barnbidrag och flerbarnstillägg, bostadsbidrag, CSN-lån och Konsumentverkets levnadskostnader per ålder och hushållsstorlek.
- **Privat** – transaktioner (in/ut), budget per kategori mot utfall, fasta poster som kan kopieras till nästa månad.
- **Lån & drift** – lån med rak amortering, annuitet eller bara ränta; ränteavdrag; räntekänslighet; amorteringsplan; bolånetak och amorteringskrav enligt lag (2026:226); KALP med valfri kalkylränta; skatt och uppskov vid bostadsförsäljning; driftskostnader per månad/kvartal/år.
- **Prognos** – placeringar med startkapital, månadssparande, avkastning, avgift och skatt (ISK/KF-schablon med skattefritt belopp, ingen skatt eller egen sats). Tre scenarier (± valfritt antal procentenheter), ISK-skatt per kalenderår och dagens penningvärde.
- **Inställningar** – moduler (vilka kort som visas; dolda kort med beräkningar räknas inte med), beräkningsår, tabell med regelvärden per år, egna värden, kategorier, säkerhetskopia (JSON), CSV-export.

## Köra lokalt
En PWA måste serveras över http(s), inte öppnas som fil:

    cd ekonomi-pwa
    python3 -m http.server 8000

Öppna http://localhost:8000. För att installera på mobilen behövs https, t.ex. via GitHub Pages, Netlify eller Cloudflare Pages.

## Filer
- `index.html`, `styles.css` – skal och utseende
- `js/app.js` – sidor och router
- `js/params.js` – regelvärden per inkomstår med källor (2026, 2027), bolåneregler med giltighetsdatum, Konsumentverkets tabeller. Lägg till ett nytt år här.
- `js/tax.js` – skatt på lön enligt SKV 433, testad mot Skatteverkets räkneexempel
- `js/calc.js` – beräkningar (lån, avdrag, prognos, KALP, amorteringskrav, bostadsförsäljning, CSN)
- `js/db.js` – IndexedDB
- `sw.js`, `manifest.webmanifest` – offline och installation. Höj `CACHE` i `sw.js` vid ändringar.

## Uppdatera till ett nytt år
Kopiera senaste årsblocket i `js/params.js` och byt värdena när Skatteverket publicerar SKV 433 (december), SCB kommunalskatterna (december), Riksgälden statslåneräntan 30 november och Konsumentverket hushållskostnaderna (november). Höj sedan `CACHE` i `sw.js`.
