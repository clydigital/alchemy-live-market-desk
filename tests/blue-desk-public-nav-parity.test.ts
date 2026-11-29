import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { blueDeskHostAccess } from "../lib/blue-desk-host.ts";

const header = readFileSync(new URL("../components/blue-desk/BlueDeskHeader.tsx", import.meta.url), "utf8");
const homepage = readFileSync(new URL("../app/blue-desk/page.tsx", import.meta.url), "utf8");

test("all visible public header links target approved host paths and real anchors", () => {
  const match = header.match(/const PUBLIC_NAV = \[([\s\S]*?)\] as const;/);
  assert.ok(match, "public navigation must be explicitly enumerated");
  const hrefs = [...match[1].matchAll(/\["[^"]+",\s*"([^"]+)"\]/g)].map(m => m[1]);
  assert.deepEqual(hrefs, ["/markets", "/blue-desk/earnings", "/calendar"]);
  const more = header.match(/const PUBLIC_MORE = \[([\s\S]*?)\] as const;/);
  assert.ok(more, "secondary public research destinations must be explicit");
  const additional = [...more[1].matchAll(/\["[^"]+",\s*"([^"]+)"\]/g)].map(m=>m[1]);
  assert.deepEqual(additional, ["/newsroom", "/regime-watch", "/hormuz", "/learn"]);
  for (const href of additional) assert.equal(blueDeskHostAccess(href, "bluebelly-desk.vercel.app"), "public", href);
  for (const href of hrefs) {
    const url = new URL(href, "https://bluebelly-desk.vercel.app");
    const access = "public";
    assert.equal(blueDeskHostAccess(url.pathname, url.hostname), access, href);
    assert.equal(blueDeskHostAccess(url.pathname, "alchemy-live-market-desk.vercel.app"), access, href);
    if (url.hash) assert.match(homepage, new RegExp('id="' + url.hash.slice(1) + '"'));
    if (url.pathname === "/newsroom") {
      const page=readFileSync(new URL("../app/blue-desk/newsroom/page.tsx",import.meta.url),"utf8");
      assert.match(page,/data-public-newsroom="original-source-only"/);
    }
  }
});

test("private legacy navigation remains available only on owner host", () => {
  assert.match(header, /publicHost && !ownerWorkspace \? PUBLIC_NAV : PRIVATE_NAV/);
  assert.match(header, /activePath === "\/owner\/editorial"/);
  assert.match(header, /activePath === "\/owner\/presenter"/);
  assert.match(header, /isBlueDeskPublicReaderHost\(host\)/);
  const privateNav=header.split("const PRIVATE_NAV = [")[1]?.split("] as const;")[0]||"";
  const privateLinks=[...privateNav.matchAll(/\["[^"]+",\s*"([^"]+)"\]/g)].map(m=>m[1]);
  assert.deepEqual(privateLinks, ["/markets", "/blue-desk/earnings", "/blue-desk/calendar", "/my-reports"]);
  for(const privatePath of ["/articles","/data/macro","/concepts","/owner/daily-articles"]){
    assert.equal(blueDeskHostAccess(privatePath,"bluebelly-desk.vercel.app"),"blocked");
    assert.ok(!privateLinks.includes(privatePath),"legacy links stay outside the main navigation");
  }
  assert.equal(blueDeskHostAccess("/owner/x-wire","bluebelly-desk.vercel.app"),"private");
  assert.equal(blueDeskHostAccess("/market-tools","bluebelly-desk.vercel.app"),"public"); // exact route; private views gated at page
  assert.equal(blueDeskHostAccess("/owner/x-wire/","bluebelly-desk.vercel.app"),"blocked");
  assert.ok(!privateNav.includes("/owner/publications"));
  assert.ok(!privateNav.includes('["Presenter Prep", "/owner/presenter"]'));
  assert.doesNotMatch(header,/Presenter Prep|Writing Studio/);
  assert.ok(privateNav.includes('["My Desk", "/my-reports"]'));
  assert.ok(!privateNav.includes("Publish Reports"));
  assert.match(homepage, /publicHost \? \(/);
  assert.match(homepage, /data-home-market-first="source-dated-terminal"/);
  assert.match(homepage, /<Link href="\/my-reports">My Desk →<\/Link>/);
  assert.match(homepage, /<Link href="\/calendar">Public calendar →<\/Link>/);
  assert.match(homepage, /<Link href="\/markets">Public markets →<\/Link>/);
});

test("no dead public links are advertised in the homepage special panels", () => {
  assert.match(homepage, /publicHost \? blueDeskPublicHref\("\/blue-desk\/markets\?group=rates", host\) : "\/markets"/);
  assert.doesNotMatch(homepage, /listPublishedReports/);
  assert.match(homepage,/blueDeskPublicHref\("\/blue-desk\/newsroom",host\)\}>Explore sourced stories/);
  assert.doesNotMatch(homepage,/href="\/whats-new"/);
  assert.match(homepage,/<WhatsNewTrendDashboard/);
  assert.match(homepage, /publicHost \? "Explore public research" : "Dossier, research and saved editions"/);
  assert.match(homepage, /newsFeature\.sourceUrl/);
});

test("duplicate public Daily Report is retired without exposing owner reports", () => {
  const nav=header.split("const PUBLIC_NAV = [")[1]?.split("] as const;")[0]||"";
  assert.ok(!nav.includes('["Daily Report", "/daily-report"]'));
  assert.ok(!nav.includes('["My Desk", "/my-reports"]'));
  assert.match(header, /<Link className=\{chrome\.micro\} href="\/my-reports">My Desk/);
  const middleware=readFileSync(new URL("../middleware.ts",import.meta.url),"utf8");
  assert.ok(middleware.includes('pathname === "/daily-report" || pathname === "/blue-desk/daily-report"'));
  assert.match(middleware,/NextResponse\.redirect\("https:\/\/bluebelly-desk\.vercel\.app\/newsroom"/);
  assert.ok(middleware.includes("request.nextUrl.searchParams.has(key)"));
  assert.equal(blueDeskHostAccess("/daily-report","bluebelly-desk.vercel.app"),"public");
  assert.equal(blueDeskHostAccess("/owner/daily-report","bluebelly-desk.vercel.app"),"private");
  assert.equal(blueDeskHostAccess("/my-reports","bluebelly-desk.vercel.app"),"private");
});
