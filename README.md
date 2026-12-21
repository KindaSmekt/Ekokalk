# Ekonomi – PWA

En enkel app för privatekonomi som fungerar offline. All data sparas lokalt i webbläsaren (IndexedDB). Inget byggsteg, inga beroenden.

## Sidor
- **Översikt** – vad som är kvar i månaden och vart resten gick, hushållets planerade månad, boendekostnad, sex månaders historik och kapitalprognos.
- **Månad** (`#/manad?m=2026-12`) – budget mot utfall per kategori, sparkvot och alla poster per dag. Återkommande poster kan kopieras från förra månaden.
- **Hushåll** – personer och löner, lön efter skatt enligt Skatteverkets tekniska beskrivning, bidrag, CSN-lån och Konsumentverkets levnadskostnader.
- **Boende** – lån, ränteavdrag, räntekänslighet, amorteringsplan, bolånetak och amorteringskrav enligt lag (2026:226), KALP, bostadsförsäljning och driftskostnader.
- **Prognos** – placeringar med avkastning, avgift och skatt, i tre scenarier och i dagens penningvärde.
- **Inställningar** – säkerhetskopia, moduler, kategorier, antaganden och regelvärden per år.

De gamla adresserna `#/privat` och `#/lan` leder till Månad och Boende.

## Regler i gränssnittet
- Resultat först. Inmatning sker i paneler (`openSheet` i `js/ui.js`) som stängs med Stäng, Esc eller bakåt.
- I kronfält är punkt följd av tre siffror tusental (12.500 = 12 500). I procentfält är punkt decimaltecken. Det som inte går att tolka ger ett fel under fältet och sparas inte (`parseNum` i `js/util.js`).
- Kategorier som är märkta som sparande räknas in i sparkvoten, inte som utgifter: (kvar + sparat) / inkomster. Kategorin Sparande är märkt från början.
- Rött används bara när något är fel eller över budget.
- Borttagna poster går att ångra.

## Spärr mot utgående trafik
`index.html` har en Content Security Policy (CSP) som gör att webbläsaren bara tillåter skript, bilder, typsnitt och anrop från appens egen domän.
- Inline-skript och `onclick="…"` i HTML blockeras. Använd `addEventListener`. Inline `style` är tillåtet, eftersom diagram och staplar behöver det.
- CSP:n stoppar inte vanliga länkar eller sidbyten till andra webbplatser.
- Service workern omfattas inte av taggen. `sw.js` ska därför bara hämta från den egna domänen.

## Köra lokalt
En PWA måste serveras över http(s), inte öppnas som fil:

    cd ekonomi-pwa
    python3 -m http.server 8000

Öppna http://localhost:8000. För att installera på mobilen behövs https, t.ex. via GitHub Pages, Netlify eller Cloudflare Pages.

## Filer
- `index.html`, `styles.css` – skal och utseende
- `js/app.js` – sidor och router
- `js/ui.js` – fält, felmeddelanden, paneler och statusmeddelanden
- `js/charts.js` – diagram som ritas i verklig bredd och går att läsa av
- `js/util.js` – formatering och tolkning av tal och datum
- `fonts/` – Familjen Grotesk (SIL Open Font License, se `OFL.txt`)
- `js/params.js` – regelvärden per inkomstår med källor (2026, 2027), bolåneregler med giltighetsdatum, Konsumentverkets tabeller. Lägg till ett nytt år här.
- `js/tax.js` – skatt på lön enligt SKV 433, testad mot Skatteverkets räkneexempel
- `js/calc.js` – beräkningar (lån, avdrag, prognos, KALP, amorteringskrav, bostadsförsäljning, CSN)
- `js/db.js` – IndexedDB
- `sw.js`, `manifest.webmanifest` – offline och installation. Höj `CACHE` i `sw.js` vid ändringar.

## Uppdatera till ett nytt år
Kopiera senaste årsblocket i `js/params.js` och byt värdena när Skatteverket publicerar SKV 433 (december), SCB kommunalskatterna (december), Riksgälden statslåneräntan 30 november och Konsumentverket hushållskostnaderna (november). Höj sedan `CACHE` i `sw.js`.
