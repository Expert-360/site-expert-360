// TEST TEMPORAIRE — à supprimer : prévision Google (Keyword Planner Forecast) pour comparer au réel.
const API = "https://googleads.googleapis.com/v24";
const CLE = "t7Kq29xPw4Lm";
async function tok() {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_ADS_CLIENT_ID, client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET, refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN, grant_type: "refresh_token" }) });
  return (await r.json()).access_token;
}
async function prevision(token, kws, lang, matchType, budgetJour, cpcMax) {
  const cid = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID;
  const d = new Date(); d.setUTCMonth(d.getUTCMonth() + 1, 1);
  const f = (x) => x.toISOString().slice(0, 10);
  const fin = new Date(d); fin.setUTCMonth(fin.getUTCMonth() + 1, 0);
  const micros = (v) => String(Math.round(v * 1e6));
  const r = await fetch(`${API}/customers/${cid}:generateKeywordForecastMetrics`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "login-customer-id": cid, "Content-Type": "application/json" },
    body: JSON.stringify({
      currencyCode: "CAD",
      forecastPeriod: { startDate: f(d), endDate: f(fin) },
      campaign: {
        keywordPlanNetwork: "GOOGLE_SEARCH",
        languageConstants: [lang],
        geoModifiers: [{ geoTargetConstant: "geoTargetConstants/20123" }],
        biddingStrategy: { manualCpcBiddingStrategy: { dailyBudgetMicros: micros(budgetJour), maxCpcBidMicros: micros(cpcMax) } },
        adGroups: [{ maxCpcBidMicros: micros(cpcMax), biddableKeywords: kws.map((k) => ({ keyword: { text: k, matchType }, maxCpcBidMicros: micros(cpcMax) })) }],
      },
    }),
  });
  const t = await r.text();
  if (!r.ok) return { erreur: r.status, detail: t.slice(0, 2500) };
  const m = (JSON.parse(t).campaignForecastMetrics) || {};
  return { impressions: Number(m.impressions || 0), clics: Number(m.clicks || 0), cout: Number(m.costMicros || 0) / 1e6, brut: m };
}
export default async (req) => {
  const u = new URL(req.url);
  if (u.searchParams.get("k") !== CLE) return new Response("non", { status: 403 });
  const b = await req.json();
  const token = await tok();
  if (b.raw) {
    const cid = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID;
    const r = await fetch(`https://googleads.googleapis.com/${b.v || "v24"}/customers/${cid}:generateKeywordForecastMetrics`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "login-customer-id": cid, "Content-Type": "application/json" }, body: JSON.stringify(b.raw) });
    return Response.json({ status: r.status, texte: (await r.text()).slice(0, 3000) });
  }
  const sortie = {};
  for (const mt of b.types || ["EXACT", "PHRASE", "BROAD"]) {
    const fr = b.fr?.length ? await prevision(token, b.fr, "languageConstants/1002", mt, b.budget || 1000, b.cpc || 30) : null;
    const en = b.en?.length ? await prevision(token, b.en, "languageConstants/1000", mt, b.budget || 1000, b.cpc || 30) : null;
    sortie[mt] = { fr, en };
  }
  return Response.json(sortie);
};
export const config = { path: "/api/prevision-test" };
