// The result files write a player's country as the IOC does ("SUI", "GER", "GRE"); the snapshots hold ISO
// 3166-1 alpha-3 ("CHE", "DEU", "GRC"), which is what SofaScore sends and what the flags are keyed on.
// Only the codes that differ are listed: most are the same in both.
const IOC_TO_ISO3: Record<string, string> = {
  ALG: "DZA", ANG: "AGO", ANT: "ATG", ARU: "ABW", BAH: "BHS", BAN: "BGD", BAR: "BRB", BER: "BMU", BHU: "BTN",
  BIZ: "BLZ", BOT: "BWA", BRU: "BRN", BUL: "BGR", BUR: "BFA", CAM: "KHM", CAY: "CYM", CGO: "COG", CHA: "TCD",
  CHI: "CHL", CRC: "CRI", CRO: "HRV", DEN: "DNK", ESA: "SLV", FIJ: "FJI", GAM: "GMB", GER: "DEU", GRE: "GRC",
  GRN: "GRD", GUA: "GTM", HAI: "HTI", HON: "HND", INA: "IDN", IRI: "IRN", ISV: "VIR", KSA: "SAU", KUW: "KWT",
  LAT: "LVA", LBA: "LBY", LES: "LSO", LIB: "LBN", MAD: "MDG", MAS: "MYS", MAW: "MWI", MGL: "MNG", MON: "MCO",
  MRI: "MUS", MTN: "MRT", MYA: "MMR", NCA: "NIC", NED: "NLD", NEP: "NPL", NGR: "NGA", NIG: "NER", OMA: "OMN",
  PAR: "PRY", PHI: "PHL", PLE: "PSE", POR: "PRT", PUR: "PRI", RSA: "ZAF", SEY: "SYC", SLO: "SVN", SOL: "SLB",
  SRI: "LKA", SUD: "SDN", SUI: "CHE", TAN: "TZA", TGA: "TON", TOG: "TGO", TPE: "TWN", UAE: "ARE", URU: "URY",
  VAN: "VUT", VIE: "VNM", VIN: "VCT", ZAM: "ZMB", ZIM: "ZWE",
  // The same three letters name another country in ISO (IOC BRN is Bahrain, ISO BRN is Brunei), or none.
  BRN: "BHR", TRI: "TTO", SIN: "SGP", GUI: "GIN", GBS: "GNB", GEQ: "GNQ", SKN: "KNA", SAM: "WSM", ASA: "ASM",
  IVB: "VGB",
};

/** Three letters: the shape of a country code. The files hold blanks and the odd stray ("2H") too. */
export const isCountryCode = (code: string): boolean => /^[A-Z]{3}$/.test(code.trim().toUpperCase());

/** An IOC country code as ISO alpha-3. A code that is the same in both, or that this table does not know,
 *  comes back as written; something that is not a code at all comes back as "", which is how a snapshot
 *  says "no country". */
export const iocToIso3 = (ioc: string): string => {
  const code = ioc.trim().toUpperCase();
  return isCountryCode(code) ? IOC_TO_ISO3[code] ?? code : "";
};
