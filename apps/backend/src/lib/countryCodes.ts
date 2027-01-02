// Le pays de l'App Store arrive en trois lettres (« USA » : StoreKit), celui
// du téléphone en deux (« US »). Tout est ramené à deux lettres (ISO 3166-1).
const THREE_LETTERS =
  "AFG:AF ALB:AL DZA:DZ AGO:AO AIA:AI ATG:AG ARG:AR ARM:AM AUS:AU AUT:AT AZE:AZ BHS:BS BHR:BH BGD:BD BRB:BB BLR:BY BEL:BE BLZ:BZ BEN:BJ BMU:BM BTN:BT BOL:BO BIH:BA BWA:BW BRA:BR VGB:VG BRN:BN BGR:BG BFA:BF KHM:KH CMR:CM CAN:CA CPV:CV CYM:KY TCD:TD CHL:CL CHN:CN COL:CO COD:CD COG:CG CRI:CR CIV:CI HRV:HR CYP:CY CZE:CZ DNK:DK DMA:DM DOM:DO ECU:EC EGY:EG SLV:SV EST:EE SWZ:SZ FJI:FJ FIN:FI FRA:FR GAB:GA GMB:GM GEO:GE DEU:DE GHA:GH GRC:GR GRD:GD GUM:GU GTM:GT GNB:GW GUY:GY HND:HN HKG:HK HUN:HU ISL:IS IND:IN IDN:ID IRQ:IQ IRL:IE ISR:IL ITA:IT JAM:JM JPN:JP JOR:JO KAZ:KZ KEN:KE KOR:KR XKS:XK KWT:KW KGZ:KG LAO:LA LVA:LV LBN:LB LBR:LR LBY:LY LTU:LT LUX:LU MAC:MO MDG:MG MWI:MW MYS:MY MDV:MV MLI:ML MLT:MT MRT:MR MUS:MU MEX:MX FSM:FM MDA:MD MNG:MN MNE:ME MSR:MS MAR:MA MOZ:MZ MMR:MM NAM:NA NRU:NR NPL:NP NLD:NL NZL:NZ NIC:NI NER:NE NGA:NG MKD:MK NOR:NO OMN:OM PAK:PK PLW:PW PAN:PA PNG:PG PRY:PY PER:PE PHL:PH POL:PL PRI:PR PRT:PT QAT:QA ROU:RO RUS:RU RWA:RW SAU:SA SEN:SN SRB:RS SYC:SC SLE:SL SGP:SG SVK:SK SVN:SI SLB:SB ZAF:ZA ESP:ES LKA:LK KNA:KN LCA:LC VCT:VC SUR:SR SWE:SE CHE:CH STP:ST TWN:TW TJK:TJ TZA:TZ THA:TH TON:TO TTO:TT TUN:TN TUR:TR TKM:TM TCA:TC UGA:UG UKR:UA ARE:AE GBR:GB USA:US URY:UY UZB:UZ VUT:VU VEN:VE VIR:VI VNM:VN YEM:YE ZMB:ZM ZWE:ZW ASM:AS MNP:MP";

const TWO_LETTERS = new Map(THREE_LETTERS.split(" ").map((entry) => entry.split(":") as [string, string]));

/** Les territoires américains : mêmes lois fédérales, mêmes refus. */
const AMERICAN_TERRITORIES: ReadonlySet<string> = new Set(["PR", "GU", "VI", "AS", "MP", "UM"]);
/** Codes qui ne sont pas un pays (union, région inconnue). */
const NOT_A_COUNTRY: ReadonlySet<string> = new Set(["EU", "EZ", "UN", "ZZ"]);
const COUNTRY_NAMES = new Intl.DisplayNames(["fr"], { type: "region", fallback: "none" });

/** « USA », « us » ou « US » → « US ». Inconnu ou absent : null. */
export function countryCode(value: string | null | undefined): string | null {
  const code = value?.trim().toUpperCase() ?? "";
  const two = code.length === 3 ? TWO_LETTERS.get(code) : /^[A-Z]{2}$/.test(code) ? code : undefined;
  if (!two || NOT_A_COUNTRY.has(two) || !COUNTRY_NAMES.of(two)) return null;
  return two === "UK" ? "GB" : two;
}

/** Le pays dont la loi s'applique : un territoire américain compte comme les États-Unis. */
export function rulingCountry(country: string): string {
  return AMERICAN_TERRITORIES.has(country) ? "US" : country;
}
