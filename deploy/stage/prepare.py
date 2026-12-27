#!/usr/bin/env python3
"""Generate isolated staging credentials/certificates on the target host; never print them."""
import argparse, base64, json, os, re, secrets, shutil, subprocess, tempfile
from pathlib import Path
from urllib.parse import urlparse

def run(*args, input=None):
    return subprocess.run(args,input=input,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE).stdout

def tlv(buf,pos=0):
    tag=buf[pos]; n=buf[pos+1]; p=pos+2
    if n & 0x80:
        count=n & 0x7f; n=int.from_bytes(buf[p:p+count],"big");p+=count
    return tag,buf[p:p+n],p+n

def vapid(directory):
    key=directory/"vapid-temporary.pem"
    run("openssl","ecparam","-name","prime256v1","-genkey","-noout","-out",str(key))
    raw=run("openssl","ec","-in",str(key),"-outform","DER")
    _,seq,_=tlv(raw);_,_,p=tlv(seq);tag,private,_=tlv(seq,p)
    assert tag==4 and len(private)==32
    pub=run("openssl","ec","-in",str(key),"-pubout","-outform","DER")
    _,seq,_=tlv(pub);_,_,p=tlv(seq);tag,public,_=tlv(seq,p)
    assert tag==3 and public[0]==0 and public[1]==4 and len(public)==66
    key.unlink()
    encode=lambda b:base64.urlsafe_b64encode(b).decode().rstrip("=")
    return encode(public[1:]),encode(private)

def validate_url(value):
    p=urlparse(value)
    if p.username or p.password or p.query or p.fragment or p.path not in ("","/"):
        raise ValueError("APP_URL must be an origin")
    if p.scheme=="http" and p.hostname=="127.0.0.1" and p.port==3218: return value.rstrip("/")
    if p.scheme!="https" or not p.hostname or p.port not in (None,443) or not re.fullmatch(r"[a-z0-9.-]+",p.hostname):
        raise ValueError("HTTPS staging host or http://127.0.0.1:3218 required")
    if not p.hostname.startswith(("stage.","stories-stage.","polnoch-stage.")):
        raise ValueError("Use a separate stage-prefixed domain; never the production host")
    return value.rstrip("/")

def write(path, data, mode=0o600):
    with path.open("x") as f:f.write(data)
    path.chmod(mode)

def prepare(state,origin):
    if state.exists():
        if not (state/"stage.env").is_file():raise ValueError("Existing directory is not an initialized stage. Refusing to overwrite.")
        if state.is_symlink() or state.stat().st_mode & 0o077:raise ValueError("Existing state must be private")
        recorded=dict(line.split("=",1) for line in (state/"stage.env").read_text().splitlines() if "=" in line and not line.startswith("#"))
        if recorded.get("POLNOCH_STAGING")!="true" or recorded.get("APP_URL")!=origin or recorded.get("STAGE_STATE_DIR")!=str(state):raise ValueError("Existing stage configuration differs. No changes made.")
        print("Existing stage config preserved; no credentials rotated.");return
    state.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".polnoch-stage-",dir=state.parent) as tmp:
        directory=Path(tmp)/"state"; directory.mkdir(mode=0o700)
        public,private=vapid(directory)
        smtp_pass,ui_pass,admin_pass,proxy_pass=[secrets.token_hex(24) for _ in range(4)]
        values={
          "STAGE_STATE_DIR":str(state),"APP_URL":origin,"NODE_ENV":"production","POLNOCH_STAGING":"true",
          "ALLOW_WEB_GUESTS":"true","DATA_SOURCE":"postgres","POSTGRES_PASSWORD":secrets.token_hex(32),
          "SESSION_SECRET":secrets.token_hex(32),"ADMIN_PASSWORD":admin_pass,"CRON_SECRET":secrets.token_hex(32),
          "TELEGRAM_WEBHOOK_SECRET":secrets.token_hex(32),"PAYMENTS_ENABLED":"false","TELEGRAM_BOT_TOKEN":"",
          "ROBO_ENABLED":"false","ROBO_MODE":"test","ROBO_HASH":"sha256","ROBO_MERCHANT_LOGIN":"",
          "ROBO_TEST_PASSWORD1":"","ROBO_TEST_PASSWORD2":"","ROBO_PASSWORD1":"","ROBO_PASSWORD2":"",
          "ROBO_SKIP_KOPECKS":"100","ROBO_PASS_CAP_KOPECKS":"500","ROBO_ARCHIVE_KOPECKS":"1500","ROBO_RECEIPT_SNO":"","ROBO_RECEIPT_TAX":"","ROBO_RECEIPT_OBJECT":"",
          "SMTP_HOST":"mailpit","SMTP_PORT":"587","SMTP_USER":"stage","SMTP_PASSWORD":smtp_pass,
          "SMTP_FROM":"polnoch-stage@example.invalid","VAPID_PUBLIC_KEY":public,"VAPID_PRIVATE_KEY":private,
          "VAPID_SUBJECT":origin if origin.startswith("https://") else "mailto:polnoch-stage@example.invalid",
          "SUPPORT_EMAIL":"","FREE_ACCESS":"false","DEFAULT_WAIT_HOURS":"12"
        }
        write(directory/"stage.env","\n".join(f"{k}={v}" for k,v in values.items())+"\n")
        write(directory/"smtp.auth",f"stage:{smtp_pass}\n",0o644)
        write(directory/"ui.auth","stage:"+run("openssl","passwd","-6","-stdin",input=(ui_pass+"\n").encode()).decode().strip()+"\n",0o644)
        write(directory/"nginx-stage.htpasswd","stage:"+run("openssl","passwd","-apr1","-stdin",input=(proxy_pass+"\n").encode()).decode().strip()+"\n",0o640)
        write(directory/"local-login.txt",f"Stage studio password: {admin_pass}\nMailpit UI user: stage\nMailpit UI password: {ui_pass}\nStage proxy user: stage\nStage proxy password: {proxy_pass}\n")
        # Private CA scoped to staging, trusted only by Node inside stage container.
        run("openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","365",
            "-subj","/CN=Polnoch staging SMTP CA","-addext","basicConstraints=critical,CA:TRUE","-addext","keyUsage=critical,keyCertSign,cRLSign",
            "-keyout",str(directory/"ca.key"),"-out",str(directory/"stage-ca.crt"))
        run("openssl","req","-new","-newkey","rsa:2048","-nodes","-subj","/CN=mailpit",
            "-keyout",str(directory/"smtp.key"),"-out",str(directory/"smtp.csr"))
        write(directory/"smtp.ext","subjectAltName=DNS:mailpit\nextendedKeyUsage=serverAuth\nbasicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\n")
        run("openssl","x509","-req","-in",str(directory/"smtp.csr"),"-CA",str(directory/"stage-ca.crt"),
            "-CAkey",str(directory/"ca.key"),"-CAcreateserial","-days","300","-extfile",str(directory/"smtp.ext"),"-out",str(directory/"smtp.crt"))
        run("openssl","verify","-CAfile",str(directory/"stage-ca.crt"),"-verify_hostname","mailpit",str(directory/"smtp.crt"))
        for file in ("ca.key","stage-ca.srl","smtp.csr","smtp.ext"):
            (directory/file).unlink(missing_ok=True)
        for file in ("smtp.key","smtp.crt","stage-ca.crt"):(directory/file).chmod(0o644)
        if origin.startswith("https://"):
            host=urlparse(origin).hostname
            # Template only. Never installs/reloads host nginx on its own.
            write(directory/"nginx-stage.conf.template",f"""# New dedicated server only, install after issuing the separate certificate.
server {{
    listen 443 ssl;
    server_name {host};
    ssl_certificate /etc/letsencrypt/live/{host}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/{host}/privkey.pem;
    add_header X-Robots-Tag "noindex, nofollow" always;
    auth_basic "Private Polnoch staging";
    auth_basic_user_file /etc/nginx/polnoch-stage.htpasswd;
    location = /api/payments/robokassa/result {{
        auth_basic off;
        proxy_pass http://127.0.0.1:3218;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
    }}
    location / {{
        proxy_pass http://127.0.0.1:3218;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }}
}}
""",0o600)
        # Atomic install, same filesystem. Refuse existing destination.
        if state.exists():raise ValueError("Stage state already exists; refusing to overwrite")
        directory.rename(state)
    print("Stage configuration generated. SMTP captures mail locally; VAPID generated; Stars/live payments disabled.")

if __name__=="__main__":
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument("--state",default="/var/lib/polnoch-stage")
    parser.add_argument("--origin",default="http://127.0.0.1:3218")
    a=parser.parse_args()
    state=Path(a.state).absolute()
    if not re.fullmatch(r"/[A-Za-z0-9_./-]+",str(state)) or state.name!="polnoch-stage" and not state.name.startswith("polnoch-stage-"):
        parser.error("Use a dedicated absolute polnoch-stage directory")
    if any(str(state.resolve()).startswith(p) for p in ("/opt/polnoch-stories","/etc/polnoch-stories","/var/lib/polnoch-stories")):
        parser.error("Refusing production directories")
    prepare(state,validate_url(a.origin))
