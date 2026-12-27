import {launchHeaders,FRAME_ANCESTORS,PRIVATE_ROUTES} from "../launch-headers";
import {indexedOrigin,publicStoryId} from "../launch-seo";
import {readFileSync,existsSync} from "node:fs";
const site={APP_URL:"https://midnt.ru",PUBLIC_INDEXING:"true"};
test("indexing is explicit and limited to the approved HTTPS production origin",()=>{
 expect(indexedOrigin(site)).toBe("https://midnt.ru");
 for(const env of [{...site,PUBLIC_INDEXING:"false"},{...site,POLNOCH_STAGING:"true"},{...site,APP_URL:"https://stories-stage.77.91.112.63.nip.io"},{...site,APP_URL:"http://midnt.ru"},{...site,APP_URL:"https://midnt.ru.evil.invalid"},{...site,APP_URL:"https://midnt.ru/foo"},{...site,APP_URL:"https://midnt.ru/?secret=1"}])expect(indexedOrigin(env)).toBeNull();
 expect(publicStoryId("not-id")).toBe(false);expect(publicStoryId("00000000-0000-0000-0000-000000000001")).toBe(true);
 expect(PRIVATE_ROUTES).toEqual(expect.arrayContaining(["admin","api","play","profile","payment","invite","compare"]));
});
test("production CSP does not allow arbitrary embedding but permits Telegram Web; HTTPS protection is scoped",()=>{
 const headers=Object.fromEntries(launchHeaders(true).map(h=>[h.key,h.value]));
 expect(headers["Content-Security-Policy"]).toContain(`frame-ancestors ${FRAME_ANCESTORS}`);
 expect(headers["Content-Security-Policy"]).toContain("https://web.telegram.org");
 expect(headers["Content-Security-Policy"]).not.toContain("unsafe-eval");
 expect(headers["Content-Security-Policy"]).toContain("object-src 'none'");
 expect(headers["X-Frame-Options"]).toBeUndefined();
 expect(headers["Strict-Transport-Security"]).toBe("max-age=15552000");
 expect(headers["X-Content-Type-Options"]).toBe("nosniff");
 expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
 expect(launchHeaders(false).some(h=>h.key==="Strict-Transport-Security")).toBe(false);
});
test("all favicon and install assets exist and the worker preloads the versioned icon",()=>{
 const manifest=JSON.parse(readFileSync("public/manifest.webmanifest","utf8"));
 expect(manifest.id).toBe("/");
 for(const i of manifest.icons){expect(i.src).toContain("polnoch-v2-");expect(existsSync("public"+i.src)).toBe(true);const b=readFileSync("public"+i.src);const n=Number(i.sizes.split("x")[0]);expect([b.readUInt32BE(16),b.readUInt32BE(20)]).toEqual([n,n]);}
 expect(existsSync("public/favicon.ico")).toBe(true);expect(existsSync("public/icons/polnoch-v2-180.png")).toBe(true);
 expect(readFileSync("public/sw.js","utf8")).toContain("polnoch-public-v2");
});
