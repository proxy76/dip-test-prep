# Instrucțiuni pentru agentul de pe server

**Scop:** publică aplicația statică „DIP Grile” la `https://dip.razvanradulescu.ro` (DNS și proxy prin Cloudflare), pe acest VM Ubuntu, **fără să afectezi celelalte aplicații** care rulează deja aici.

## Ce este aplicația
- Doar frontend static: `public/index.html`, `public/app.js`, `public/data/q.json` (~250 KB, ~60 KB gzip). Nu are backend, bază de date, Node, Docker sau procese proprii.
- Se servește direct prin nginx-ul existent (un vhost nou). Consum suplimentar de RAM: zero (nu pornește niciun proces nou).
- Doar `public/` ajunge în webroot. `content/`, `tools/`, `deploy/` rămân în repo.

## Pași
1. **Inspectează înainte să modifici:**
   - `sudo nginx -T | grep -E "server_name|listen|ssl_certificate"`: cum sunt servite celelalte site-uri (porturi, SSL)?
   - `systemctl is-active nginx cloudflared caddy traefik apache2 2>/dev/null`: ce reverse proxy / tunel se folosește?
   - `ls /etc/nginx/sites-enabled/`: confirmă că nu există deja un vhost pentru `dip.razvanradulescu.ro`.
2. **Clonează sau actualizează repo-ul** (ex. `~/apps/dip-test-prep`): `git pull --ff-only`.
3. **Alege varianta potrivită serverului și rulează deploy-ul:**
   - **A. nginx ascultă pe 80/443 și Cloudflare face proxy direct la IP** (cazul obișnuit):
     - Dacă celelalte site-uri folosesc un certificat (Cloudflare Origin Certificate, de obicei wildcard `*.razvanradulescu.ro`, sau Let's Encrypt), refolosește-l:
       `sudo SSL_CERT=/cale/cert.pem SSL_KEY=/cale/key.pem ./deploy/deploy.sh`
     - Dacă nu există certificat (Cloudflare în modul SSL „Flexible”): `sudo ./deploy/deploy.sh` (doar portul 80).
   - **B. Cloudflare Tunnel (`cloudflared`)**: rulează `sudo ./deploy/deploy.sh`. În config-ul tunelului (ex. `/etc/cloudflared/config.yml`), adaugă **înaintea** regulii catch-all:
     ```yaml
     - hostname: dip.razvanradulescu.ro
       service: http://localhost:80
     ```
     Apoi `sudo systemctl restart cloudflared` și creează rutarea DNS: `cloudflared tunnel route dns <tunel> dip.razvanradulescu.ro` (sau CNAME în dashboard).
   - **C. Portul 80 e ocupat de alt proxy (Caddy/Traefik/Apache)**: fie rulează `sudo HTTP_PORT=8088 ./deploy/deploy.sh` și adaugă în proxy-ul existent un host `dip.razvanradulescu.ro` → `http://127.0.0.1:8088`, fie `sudo SKIP_NGINX=1 ./deploy/deploy.sh` (doar copiază fișierele în `/var/www/dip.razvanradulescu.ro`) și servește directorul ca site static din proxy-ul existent.
4. **DNS Cloudflare** (dacă nu e deja făcut): înregistrare `A` `dip` → IP-ul public al VM-ului, **Proxied (portocaliu)**. La varianta B: CNAME către tunel. Modul SSL/TLS trebuie să fie cel folosit și de celelalte subdomenii.
5. **Verifică:**
   - Scriptul face deja `curl -H "Host: dip.razvanradulescu.ro" http://127.0.0.1/` și `/data/q.json` → trebuie să dea 200.
   - `curl -sI https://dip.razvanradulescu.ro | head -5` → 200. Pagina trebuie să afișeze „Drept Internațional Public: grile”.
   - Celelalte site-uri răspund în continuare (`curl -sI` pe 1–2 dintre ele).

## Garanții ale scriptului `deploy/deploy.sh`
- Scrie doar în `/var/www/dip.razvanradulescu.ro` și `/etc/nginx/sites-{available,enabled}/dip.razvanradulescu.ro`.
- Rulează `nginx -t` înainte de reload. Dacă testul eșuează, restaurează vhost-ul anterior și se oprește, iar celelalte site-uri rămân neatinse.
- Instalează `nginx`/`rsync` doar dacă lipsesc. Nu modifică `nginx.conf`, firewall-ul sau alte vhost-uri.

## Update-uri ulterioare
- Pe server: `cd ~/apps/dip-test-prep && sudo ./deploy/deploy.sh` (face `git pull` și redeploy).
- De pe laptop: `./deploy/ssh-deploy.sh user@server`.
- Fișierele sunt servite cu `Cache-Control: no-cache` + ETag, deci update-urile apar imediat (nu e nevoie de purge în Cloudflare).

## Nu face
- Nu șterge și nu edita vhost-urile altor aplicații. Nu rula `apt upgrade`. Nu reporni alte servicii în afară de `nginx reload` (și `cloudflared`, doar la varianta B).
- Nu adăuga backend, Node sau Docker pentru această aplicație: nu e nevoie.
