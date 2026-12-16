import type { Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

const FINANCE_DOMAINS = [
  "economictimes.indiatimes.com",
  "m.economictimes.com",
  "moneycontrol.com",
  "livemint.com",
  "ndtvprofit.com",
  "business-standard.com",
  "cnbctv18.com",
  "financialexpress.com",
  "reuters.com"
];

function cleanSnippet(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\[?\.\.\.\]*/g, " ")
    .replace(/Image \d+:[^\n]*/gi, "")
    .replace(/^#+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220) + (raw.length > 220 ? "..." : "");
}

export default async (req: Request, context: Context) => {
  try {
    const tavilyKey = process.env.TAVILY_API_KEY;
    const store = getStore("market-data");
    let newsItems: any[] = [];
    let sourceLabel = "Tavily News API";

    if (tavilyKey) {
      try {
        const tavilyRes = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: tavilyKey,
            query: "Sensex Nifty 50 Indian stock market FII DII Reserve Bank of India equity markets news",
            include_domains: FINANCE_DOMAINS,
            time_range: "month",
            max_results: 10,
            search_depth: "basic"
          })
        });

        if (tavilyRes.ok) {
          const tavilyData = await tavilyRes.json();
          const todayIso = new Date().toISOString().split("T")[0];
          newsItems = (tavilyData.results || []).map((r: any) => {
            let host = "Market News";
            try {
              host = new URL(r.url).hostname.replace(/^(www|m)\./, "");
            } catch (_) {}
            return {
              title: r.title || "Market Update",
              url: r.url || "#",
              snippet: cleanSnippet(r.content || ""),
              source: host,
              publishedAt: r.published_date
                ? new Date(r.published_date).toISOString().split("T")[0]
                : todayIso
            };
          });
        }
      } catch (err) {
        console.warn("Tavily news refresh failed:", err);
      }
    }

    // Update Netlify Blobs snapshot if we got fresh news, or fall back to cached snapshot news
    let dailySnapshot: any = null;
    try {
      dailySnapshot = await store.get("daily-snapshot", { type: "json" }) as any;
    } catch (_) {}

    if (newsItems.length > 0) {
      if (dailySnapshot && typeof dailySnapshot === "object") {
        dailySnapshot.news = newsItems;
        dailySnapshot.meta = {
          ...(dailySnapshot.meta || {}),
          newsRefreshedAt: new Date().toISOString()
        };
        try {
          await store.setJSON("daily-snapshot", dailySnapshot);
        } catch (_) {}
      }
    } else if (dailySnapshot && Array.isArray(dailySnapshot.news)) {
      newsItems = dailySnapshot.news;
      sourceLabel = "Snapshot Cache";
    }

    return new Response(
      JSON.stringify({
        news: newsItems,
        source: sourceLabel,
        refreshedAt: new Date().toISOString()
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": "*"
        }
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err.message || "Failed to refresh market news" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
