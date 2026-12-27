/** Only enable public indexing on the canonical deployment, never an IP/stage/preview. */
export const canonicalSite = "https://midnt.ru";
export function indexedOrigin(env:NodeJS.ProcessEnv=process.env):string|null {
  if(env.PUBLIC_INDEXING!=="true"||env.POLNOCH_STAGING==="true")return null;
  try {const url=new URL(env.APP_URL||env.NEXT_PUBLIC_APP_URL||"");return url.origin===canonicalSite&&url.pathname==="/"&&!url.search&&!url.hash?canonicalSite:null; }
  catch {return null;}
}
export const publicStoryId=(id:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
