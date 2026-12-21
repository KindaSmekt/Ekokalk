// Regelvärden per inkomstår, med källa. Verifierade 2026-12-21 mot primärkällor.
// Lägg till ett nytt år genom att kopiera senaste blocket och byta värdena.
// Saknas ett år används närmaste tidigare år (eller senaste kända år för framtida år).

export const VERIFIED = '2026-12-21';

export const YEARS = {
  2026: {
    pbb: 59200, ibb: 83400,                  // Skatteverket, SKV 433 utg. 36
    skiktgrans: 643000, statligSkatt: 20,     // SKV 433 2026 s. 13
    kommunalskatt: 32.38, begravning: 0.292,  // SCB (kommun + region); Skatteverket
    olderAge: 66,                              // förhöjt grundavdrag och seniorers jobbskatteavdrag från denna ålder vid årets ingång
    olderRulesVerified: false,                 // seniorformler för 2026 ej lästa, 2027 års koefficienter används
    pensionFee: 7, pensionFeeCapIbb: 8.07,     // allmän pensionsavgift, högst 47 100 kr
    publicServiceCapIbb: 1.42,                 // högst 1 184 kr
    iskRate: 1.065,                            // statslåneränta 2,55 % + 1 pe = 3,55 % × 30 % (Skatteverket)
    iskFree: 300000,
    deductionLimit: 100000, deductionLow: 30, deductionHigh: 21,
    csnRate: 2.135, csnMinShare: 0.15,         // CSN: minsta årsbelopp 15 % av PBB = 8 880 kr
    childBenefit: 1250,                        // Försäkringskassan, kr per barn och månad
    sources: {
      'Skatt': 'https://skatteverket.se/download/18.1522bf3f19aea8075ba55c/1766385913260/teknisk-beskrivning-skv-433-2026-utgava-36.pdf',
      'Kommunalskatt': 'https://www.scb.se/hitta-statistik/statistik-efter-amne/offentlig-ekonomi/finanser-for-den-kommunala-sektorn/kommunalskatterna/pong/statistiknyhet/kommunalskatterna-2026/',
      'ISK': 'https://www.skatteverket.se/investeringssparkonto',
    },
  },
  2027: {
    pbb: 59600, ibb: 86600,                  // SKV 433 utg. 37
    skiktgrans: 660300, statligSkatt: 20,
    kommunalskatt: 32.40, begravning: 0.293,  // SCB 2026-12-14
    olderAge: 67,
    olderRulesVerified: true,
    pensionFee: 7, pensionFeeCapIbb: 8.07,     // högst 48 900 kr
    publicServiceCapIbb: 1.42,                 // högst 1 229 kr
    iskRate: 1.164,                            // statslåneränta 2,88 % (Riksgälden via Placera/EFN) + 1 pe, × 30 %
    iskFree: 300000,
    deductionLimit: 100000, deductionLow: 30, deductionHigh: 21,
    csnRate: 2.002, csnMinShare: 0.15,         // 8 940 kr
    childBenefit: 1250,                        // ingen ändring aviserad
    sources: {
      'Skatt': 'https://www.skatteverket.se/download/18.57256371a2661eba5b44a/1797273848289/teknisk-beskrivning-skv-433-2027-utgava-37.pdf',
      'Kommunalskatt': 'https://www.scb.se/hitta-statistik/statistik-efter-amne/offentlig-ekonomi/finanser-for-den-kommunala-sektorn/kommunalskatterna/pong/statistiknyhet/kommunalskatterna-2027/',
      'ISK': 'https://placera.se/nyheter/rekordhog-isk-skatt-sa-mycket-betalar-du-nasta-ar-2026-11-26',
    },
  },
};

export const yearsKnown = () => Object.keys(YEARS).map(Number).sort((a, b) => a - b);

/** Parametrar för ett år. extrapolated = true om året saknas och närmaste år används. */
export function paramsFor(year) {
  const ys = yearsKnown();
  const y = ys.filter(k => k <= year).pop() ?? ys[0];
  return { ...YEARS[y], year, sourceYear: y, extrapolated: y !== year };
}

// Flerbarnstillägg per månad efter antal barn med barnbidrag (Försäkringskassan 2026).
// Från femte barnet: +1 250 kr per ytterligare barn.
export const LARGE_FAMILY = [0, 0, 150, 730, 1740, 2990];
export const largeFamilySupplement = k => k <= 5 ? LARGE_FAMILY[Math.max(0, k)] : LARGE_FAMILY[5] + (k - 5) * 1250;

// ---------- Bolåneregler med giltighetsdatum ----------
// Gällande regler läst i lag (2026:226). Äldre regler är ur minnet och markerade som okontrollerade.
export const MORTGAGE_RULES = [
  { from: '2016-06-01', verified: false, maxLtv: 85, topUpMaxLtv: 85, amort: [[70, 2], [50, 1]], dtiLimit: 4.5, dtiExtra: 1, revalueYears: null,
    note: 'FI:s föreskrifter (äldre regler, datum ur minnet och okontrollerade)' },
  { from: '2026-04-01', verified: true, maxLtv: 90, topUpMaxLtv: 80, amort: [[70, 2], [50, 1]], dtiLimit: null, dtiExtra: 0, revalueYears: 5,
    note: 'Lag (2026:226) om begränsning av bostadskrediter',
    source: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-2026226-om-begransning-av-bostadskrediter_sfs-2026-226/' },
];
export const mortgageRulesAt = date => MORTGAGE_RULES.filter(r => r.from <= date).pop() || MORTGAGE_RULES[0];

// ---------- Bostadsförsäljning (Skatteverket) ----------
export const HOME_SALE = { taxShare: 22 / 30, capitalTax: 30, lossDeductible: 50, deferralCap: 3000000, deferralMin: 50000 };

// ---------- Konsumentverket: beräknade hushållskostnader 2027, kr/månad ----------
// https://publikationer.konsumentverket.se/downloads/beraknade-hushallskostnader/2989/view (publicerad 17 nov 2026)
export const KV = {
  year: 2027,
  source: 'https://www.konsumentverket.se/ekonomi/vilka-kostnader-har-ett-hushall/',
  // [minÅlder, maxÅlder, etikett, mat allt hemma, mat utom lunch vardagar, övrigt individuellt]
  individual: [
    [0, 0, '0 år', 1050, 720, 3030],
    [1, 3, '1–3 år', 1120, 840, 2820],
    [4, 6, '4–6 år', 1730, 1340, 2030],
    [7, 10, '7–10 år', 2160, 1670, 2140],
    [11, 14, '11–14 år', 2680, 2070, 2150],
    [15, 17, '15–17 år', 3090, 2390, 2490],
    [18, 24, '18–24 år', 2870, 2220, 2290],
    [25, 50, '25–50 år', 2760, 2130, 2250],
    [51, 70, '51–70 år', 2530, 1950, 2150],
    [71, 200, '71+ år', 2480, 1920, 1980],
  ],
  // per hushållsstorlek 1–7 personer
  common: {
    'Förbrukningsvaror': [210, 310, 470, 570, 700, 800, 910],
    'Hemutrustning': [930, 1040, 1320, 1580, 1800, 1970, 2070],
    'Internet och mobilabonnemang': [1010, 1240, 1470, 1710, 1940, 2170, 2410],
    'Övriga medietjänster': [730, 780, 830, 830, 830, 830, 980],
    'Hushållsel': [500, 660, 880, 1090, 1270, 1440, 1610],
    'Vatten och avlopp': [230, 460, 690, 930, 1140, 1380, 1610],
    'Hemförsäkring': [150, 170, 210, 260, 300, 350, 390],
  },
  youngChildDiscount: 229, // internet/mobil, hushåll med barn under 8 år
  // Räknas inte med: varierar för mycket med boende och elområde. Läggs in som driftskostnader i stället (Alex beslut 2026-12-21).
  excluded: ['Hushållsel', 'Hemförsäkring'],
};

// ---------- Prognosantaganden ----------
export const INFLATION_TARGET = 2; // Riksbanken, KPIF
// Pensionsmyndigheten, Pensionssystemets framtid i tre scenarier (april 2026), tabell 2. Real avkastning efter fondavgift.
export const PM_SCENARIOS = { lo: 1.0, base: 3.9, hi: 5.5, wageLo: 1.0, wageBase: 1.8, wageHi: 2.0 };

export const KALKYLRANTA_DEFAULT = 7; // antagande, bankernas spann har historiskt varit 6–8 %
