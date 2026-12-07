# DIP Grile

Aplicație web statică (fără backend) pentru pregătirea testului de Drept Internațional Public: grile semideschise (1–3 variante corecte) din Cursurile 1–8, până la succesiunea statelor, și din spețele 1–13.

**Moduri:** pe secțiuni · simulare test (20 de grile / 60 min, proporțional din toată materia; opțional 40/60/100/toate) · toate grilele · refă greșelile. Feedback și explicație după fiecare grilă (sau la final, opțional). Progresul se salvează în `localStorage`.

## Structură
```
public/            ← singurul director care ajunge pe server
  index.html       (UI + CSS inline)
  app.js           (logica, vanilla JS, fără dependențe)
  data/q.json      (grilele, generat)
content/*.md       ← sursa grilelor (editabile)
tools/build.mjs    ← validează și generează public/data/q.json
deploy/deploy.sh   ← deploy pe server (nginx vhost + copiere fișiere)
deploy/ssh-deploy.sh ← rulează deploy-ul de pe laptop, prin SSH
DEPLOY_AGENT.md    ← instrucțiuni pentru agentul de pe server
```

## Editare grile
Format în `content/*.md`:
```
Q: enunț
+ variantă corectă
- variantă greșită
E: explicație
```
Apoi `node tools/build.mjs`. Scriptul verifică 4 variante, 1–3 corecte, explicația și duplicatele, apoi regenerează `public/data/q.json`. Commit-ul trebuie să includă și `q.json`, pentru că serverul nu are nevoie de Node.

## Local
`cd public && python3 -m http.server 8000` → http://localhost:8000

## Deploy
```
# prima dată
REPO_URL=git@github.com:<user>/dip-test-prep.git ./deploy/ssh-deploy.sh user@server
# ulterior
./deploy/ssh-deploy.sh user@server
# sau direct pe server
sudo ./deploy/deploy.sh                                   # doar HTTP :80 (Cloudflare Flexible / tunel)
sudo SSL_CERT=/etc/ssl/cf/origin.pem SSL_KEY=/etc/ssl/cf/origin.key ./deploy/deploy.sh   # + 443
```
Detalii (Cloudflare, tunel, proxy existent): vezi `DEPLOY_AGENT.md`.
