#!/usr/bin/env python3
"""Stage-only interactive Robokassa setup. Secrets entered in the server terminal, never chat/git."""
import argparse,getpass,os,re,tempfile
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument("--state",default="/var/lib/polnoch-stage")
args=parser.parse_args()
state=Path(args.state).resolve()
env=state/"stage.env"
if not state.name.startswith("polnoch-stage") or state.stat().st_mode & 0o077 or env.is_symlink():raise SystemExit("Unsafe stage path")
lines=env.read_text().splitlines()
values=dict(s.split("=",1) for s in lines if s and not s.startswith("#") and "=" in s)
if values.get("POLNOCH_STAGING")!="true" or values.get("ROBO_MODE")!="test" or values.get("PAYMENTS_ENABLED")!="false" or values.get("ROBO_PASSWORD1") or values.get("ROBO_PASSWORD2") or values.get("TELEGRAM_BOT_TOKEN"):raise SystemExit("Not a safe isolated test stage")
if input("Это отдельный магазин/тестовый контур «Полночи», не магазин других игр? Введите TEST: ").strip()!="TEST":raise SystemExit("Cancelled without change")
merchant=input("MerchantLogin отдельного тестового магазина: ").strip()
p1=getpass.getpass("Тестовый пароль №1: ")
p2=getpass.getpass("Тестовый пароль №2: ")
pattern=r"[A-Za-z0-9._~!@%+=-]{8,128}"
if not re.fullmatch(r"[A-Za-z0-9_.-]{1,128}",merchant) or not re.fullmatch(pattern,p1) or not re.fullmatch(pattern,p2) or p1==p2:raise SystemExit("Use two distinct generated test passwords with safe characters. No changes.")
algo=input("Алгоритм подписи (sha256/md5/sha512), точно как в кабинете: ").strip().lower()
sno=input("СНО (default — использовать режим в кабинете, в т.ч. НПД): ").strip()
tax=input("Налоговая ставка из настроек чека: ").strip()
obj=input("Предмет расчёта из настроек чека: ").strip()
if algo not in ("sha256","md5","sha512") or sno not in ("default","osn","usn_income","usn_income_outcome","esn","patent") or not all(re.fullmatch(r"[a-z0-9_]{1,40}",v) for v in (tax,obj)):raise SystemExit("Invalid receipt/hash values. No changes.")
updates={"ROBO_MERCHANT_LOGIN":merchant,"ROBO_TEST_PASSWORD1":p1,"ROBO_TEST_PASSWORD2":p2,"ROBO_HASH":algo,"ROBO_RECEIPT_SNO":sno,"ROBO_RECEIPT_TAX":tax,"ROBO_RECEIPT_OBJECT":obj,"ROBO_ENABLED":"true"}
os.umask(0o077)
fd,path=tempfile.mkstemp(prefix=".stage-env-",dir=state,text=True)
try:
 with os.fdopen(fd,"w") as f:
  for line in lines:
   key=line.split("=",1)[0]
   f.write(key+"="+updates.pop(key)+"\n" if key in updates else line+"\n")
  for key,val in updates.items():f.write(key+"="+val+"\n")
 os.replace(path,env)
except BaseException:
 Path(path).unlink(missing_ok=True);raise
print("Robokassa TEST settings stored. No live passwords or payments enabled.")
