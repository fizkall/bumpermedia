// ABD eyaleti / Kanada eyaleti / Avustralya eyaleti kisaltmalarini tam ada cevirir.
// TBA eski takimlarda "CA", yenilerde "California" yaziyor; ayni yer iki ayri grup gibi sayilmasin.
const US = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico", GU: "Guam", VI: "U.S. Virgin Islands", AS: "American Samoa", MP: "Northern Mariana Islands" };
const CA = { AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick", NL: "Newfoundland and Labrador", NS: "Nova Scotia", NT: "Northwest Territories", NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec", SK: "Saskatchewan", YT: "Yukon" };
const AU = { NSW: "New South Wales", VIC: "Victoria", QLD: "Queensland", WA: "Western Australia", SA: "South Australia", TAS: "Tasmania", ACT: "Australian Capital Territory", NT: "Northern Territory" };
const BY = { usa: US, canada: CA, australia: AU };
const ALT = { "Québec": "Quebec", "Yukon Territory": "Yukon", "Newfoundland": "Newfoundland and Labrador", "Washington DC": "District of Columbia", "Washington D.C.": "District of Columbia", "D.C.": "District of Columbia" };
const lc = (s) => String(s || "").trim().toLowerCase();
// Ulkeye gore tam ad; ulke bilinmiyorsa ABD+Kanada (kisaltmalar cakismaz)
function stateName(country, s) {
  const v = String(s || "").trim().replace(/\.$/, ""); if (!v) return v;
  if (ALT[v]) return ALT[v];
  const k = v.toUpperCase(), m = BY[lc(country)];
  if (m) return m[k] || v;
  if (!country) return US[k] || CA[k] || v;
  return v;
}
module.exports = { stateName, US, CA, AU };
