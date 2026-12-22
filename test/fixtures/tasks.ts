import { setSystemTime } from 'bun:test';
import { createApp } from '../../server/app.ts';
import { COOKIE } from '../../server/auth.ts';
import { seedUsers, userId } from '../../server/seed.ts';
import { sha256 } from '../../server/lib/ids.ts';

const apps:ReturnType<typeof createApp>[]=[];
export function cleanupTasks(){for(const app of apps.splice(0))app.db.close();setSystemTime();}
export function house() {
  // The wall's panel writes (the PIN door among them) are fenced to the kitchen's
  // networks; tests name loopback as the kitchen, which is where app.fetch lands.
  // Set per house() rather than at import time: the suite isolates process.env
  // around tests, so a module-level assignment is wiped before the first call.
  // Unconditional: a file earlier in the run may have left another network here,
  // and these tests knock on the wall from loopback.
  process.env.BURROW_WALL_NETS='127.0.0.1';
  setSystemTime(new Date('2026-10-24T16:00:00Z'));
  const app=createApp(':memory:');apps.push(app);seedUsers(app.db);
  const cookies=new Map<string,string>();
  const call=async(name:string,path:string,method='GET',body?:unknown,headers:Record<string,string>={})=>{
    let cookie=cookies.get(name);
    if(!cookie){const raw=crypto.randomUUID();app.db.query("INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES (?,?,?,'2099-01-01')").run(sha256(raw),userId(name),new Date().toISOString());cookie=`${COOKIE}=${raw}`;cookies.set(name,cookie);}
    return app.fetch(new Request(`http://burrow.local${path}`,{method,headers:{host:'burrow.local',cookie,'content-type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}));
  };
  return {app,call};
}
