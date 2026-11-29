# I.A.N MEBEL — sayt + server

## Kompyuterda sinab ko‘rish
1. Node.js 18+ o‘rnating (nodejs.org)
2. Shu papkada:  `npm install`  keyin  `ADMIN_PIN=IAN987 node server.js`
3. Brauzerda http://localhost:3000 ni oching. Admin → PIN.

## Internetga chiqarish (Railway misolida, rasmlar saqlanib qolishi uchun "Volume" kerak)
1. Papkani GitHub’ga yuklang.
2. railway.app → New Project → Deploy from GitHub.
3. Variables: `ADMIN_PIN` = o‘zingizning PIN, `SECRET` = uzun tasodifiy matn, `DATA_DIR` = `/data`.
4. Settings → Volumes → yangi Volume, Mount path: `/data`.
5. Settings → Networking → Generate Domain. Havola tayyor — Telegram’ga qo‘ying.

Eslatma: Volume bo‘lmasa, server qayta ishga tushganda yuklangan rasmlar yo‘qoladi.
